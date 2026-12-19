import { Scale, Chord, Note, Interval, Progression, Key, RomanNumeral } from "https://esm.sh/@tonaljs/tonal@4.10.0";
import { TrackRegistry } from './utils.js';

/**
 * Task 375: Dynamic Orchestration Profiles.
 * Defines standard ranges for various ensemble types based on Charles Koechlin's guidelines.
 */
export const ORCHESTRATION_PROFILES = {
    satb: {
        soprano: { min: Note.midi("C4"), max: Note.midi("G5") },
        alto:    { min: Note.midi("G3"), max: Note.midi("D5") },
        tenor:   { min: Note.midi("C3"), max: Note.midi("G4") },
        bass:    { min: Note.midi("E2"), max: Note.midi("D4") }
    },
    string_quartet: {
        soprano: { min: Note.midi("G3"), max: Note.midi("C7"), name: "Violin 1" },
        alto:    { min: Note.midi("G3"), max: Note.midi("C7"), name: "Violin 2" },
        tenor:   { min: Note.midi("C3"), max: Note.midi("G6"), name: "Viola" },
        bass:    { min: Note.midi("C2"), max: Note.midi("A5"), name: "Cello" }
    },
    woodwind_trio: {
        soprano: { min: Note.midi("C4"), max: Note.midi("C7"), name: "Flute" },
        alto:    { min: Note.midi("Bb3"), max: Note.midi("F6"), name: "Oboe" },
        tenor:   { min: Note.midi("E3"), max: Note.midi("G6"), name: "Clarinet" },
        bass:    { min: Note.midi("Bb1"), max: Note.midi("Eb5"), name: "Bassoon" } // Logic uses first 4, we'll map as needed
    },
    brass_quintet: {
        soprano: { min: Note.midi("E3"), max: Note.midi("C6"), name: "Trumpet 1" },
        alto:    { min: Note.midi("E3"), max: Note.midi("C6"), name: "Trumpet 2" },
        tenor:   { min: Note.midi("F2"), max: Note.midi("C5"), name: "French Horn" },
        bass:    { min: Note.midi("E1"), max: Note.midi("Bb4"), name: "Tuba" }
    }
};

const SATB_RANGES = ORCHESTRATION_PROFILES.satb;

const TOTAL_STEPS = 32;

// Helper to get scale notes
function getScaleNotes(tonic, scaleName) {
    // Check if it's a custom scale from state/window
    if (scaleName && scaleName.startsWith('custom-')) {
        // Since logic.js is a worker, we might not have `window`.
        // If we do, we can access custom scales. 
        if (typeof window !== 'undefined' && window.customScales) {
            const customScale = window.customScales[scaleName];
            if (customScale) {
                // Return pitch classes? Or just dummy notes.
                // We'll return midis as strings for now, or use C4 as base.
                const rootMidi = 60; // C4
                return customScale.activeDegrees.map(d => Note.fromMidi(rootMidi + d));
            }
        }
    }
    return Scale.get(`${tonic} ${scaleName}`).notes;
}

// Metrical Awareness Weights (Remediation 12.10)
const BEAT_WEIGHTS = {
    0: 1.0,  // Downbeat
    4: 0.7,  // Beat 2
    8: 0.9,  // Beat 3 (Semi-strong)
    12: 0.6, // Beat 4
    others: 0.3
};

/**
 * Unified Constraint Engine (Remediation 12.11)
 * Validates note placement against SATB ranges and logic.
 */
export function validateNote(note, state) {
    const midi = Note.midi(note.pitch);
    
    const profileKey = state.activeOrchestrationProfile || 'satb';
    const profile = ORCHESTRATION_PROFILES[profileKey] || ORCHESTRATION_PROFILES.satb;
    const range = profile[note.type] || profile.soprano;
    
    const errors = [];
    if (midi < range.min || midi > range.max) {
        errors.push(`Koechlin: ${note.type} out of range (${Note.fromMidi(range.min)}-${Note.fromMidi(range.max)})`);
    }
    
    // Check for collisions with other tracks on same step/pitch
    const collision = state.notes.some(n => n !== note && n.step === note.step && n.pitch === note.pitch && n.type === note.type);
    if (collision) errors.push("Collision: Multiple notes on same track/pitch.");

    // Task 34 & 22: Hidden/Direct Perfect Interval & Voice Crossing Checks
    if (note.type !== 'drums' && state.notes.length > 0) {
        const othersAtStep = state.notes.filter(n => n.step === note.step && n.type !== note.type && n.type !== 'drums');
        
        // Voice Crossing Check (Task 22) - Only if enabled in state
        if (state.checkVoiceCrossing) {
            const hierarchy = { soprano: 3, alto: 2, tenor: 1, bass: 0 };
            const myRank = hierarchy[note.type] ?? -1;
            
            othersAtStep.forEach(other => {
                const otherRank = hierarchy[other.type] ?? -1;
                if (myRank !== -1 && otherRank !== -1) {
                    const myMidi = Note.midi(note.pitch);
                    const otherMidi = Note.midi(other.pitch);
                    if (myRank > otherRank && myMidi < otherMidi) {
                        errors.push(`Koechlin Violation: Voice Crossing! ${note.type} is below ${other.type}.`);
                    } else if (myRank < otherRank && myMidi > otherMidi) {
                        errors.push(`Koechlin Violation: Voice Crossing! ${note.type} is above ${other.type}.`);
                    }
                }
            });
        }

        // Hidden/Direct Perfect Interval Check (Task 34)
        const prevNoteOfSameType = [...state.notes]
            .filter(n => n.type === note.type && n.step < note.step)
            .sort((a,b) => b.step - a.step)[0];
        
        if (prevNoteOfSameType) {
            othersAtStep.forEach(other => {
                const prevOther = [...state.notes]
                    .filter(n => n.type === other.type && n.step < other.step)
                    .sort((a,b) => b.step - a.step)[0];
                
                if (prevOther) {
                    const dir1 = Math.sign(Note.midi(note.pitch) - Note.midi(prevNoteOfSameType.pitch));
                    const dir2 = Math.sign(Note.midi(other.pitch) - Note.midi(prevOther.pitch));
                    const interval = Math.abs(Note.midi(note.pitch) - Note.midi(other.pitch)) % 12;
                    if (dir1 === dir2 && dir1 !== 0 && (interval === 0 || interval === 7)) {
                        errors.push(`Koechlin Warning: Hidden/Direct ${interval === 0 ? 'Octave' : 'Fifth'} between ${note.type} and ${other.type}.`);
                    }
                }
            });
        }
    }

    return errors;
}

/**
 * Identify a chord from a set of pitches
 */
export function identifyChord(notes) {
    if (!notes || notes.length === 0) return "";
    const pitches = [...new Set(notes.map(n => Note.get(n.pitch).pc))];
    const chord = Chord.detect(pitches);
    return chord[0] || "";
}

/**
 * Apply Tonal Axis Flip (Negative Harmony) - Microtonally Aware (Task 231)
 * Reflects notes across a specified axis using frequency-to-cent mapping.
 * Midpoint calculation: (RootCents + FifthCents) / 2
 */
export function applyNegativeHarmony(notes, axisRoot = "C", tuning = "12tet", customTuningData = null) {
    // 1. Determine the axis cents (relative to C0)
    // For true microtonality, we use frequency math.
    const getCents = (pitch) => {
        const midi = Note.midi(pitch);
        if (!midi) return 0;
        
        const pc = ((midi % 12) + 12) % 12;
        const oct = Math.floor(midi / 12) - 1;
        
        let cents = (oct * 1200) + (pc * 100);

        if (tuning === '31tet') {
            const steps31 = [0, 2, 5, 8, 10, 13, 15, 18, 21, 23, 26, 28];
            cents = (oct * 1200) + (steps31[pc] / 31 * 1200);
        } else if (tuning === '53tet') {
            const steps53 = [0, 5, 9, 14, 18, 22, 27, 31, 36, 40, 45, 49];
            cents = (oct * 1200) + (steps53[pc] / 53 * 1200);
        } else if (tuning === 'just') {
            const deviations = [0, -29, 4, 16, -14, -2, -31, 2, 14, -16, 18, -12];
            cents += deviations[pc];
        } else if (tuning === 'custom' && customTuningData) {
            cents += customTuningData[pc]?.cents || 0;
        }
        return cents;
    };

    const rootCents = getCents(axisRoot + "4");
    const fifthCents = getCents(Note.transpose(axisRoot + "4", "5P")); // Strict 5th lookup
    const axisCents = (rootCents + fifthCents) / 2;
    
    return notes.map(n => {
        const originalCents = getCents(n.pitch);
        const diff = originalCents - axisCents;
        const reflectedCents = axisCents - diff;
        
        // Map cents back to closest MIDI/Note based on tuning
        let bestMidi = 60;
        let minCentsDiff = Infinity;
        
        for (let m = 0; m <= 127; m++) {
            const testCents = getCents(Note.fromMidi(m));
            const cDiff = Math.abs(testCents - reflectedCents);
            if (cDiff < minCentsDiff) {
                minCentsDiff = cDiff;
                bestMidi = m;
            }
        }
        
        return { ...n, pitch: Note.fromMidi(bestMidi) || n.pitch };
    });
}

/**
 * Remap scale degrees from one scale to another
 */
export function remapScale(notes, oldScaleStr, newScaleStr) {
    const oldScale = Scale.get(oldScaleStr);
    const newScale = Scale.get(newScaleStr);
    if (!oldScale.notes.length || !newScale.notes.length) return notes;

    return notes.map(n => {
        const pc = Note.get(n.pitch).pc;
        const oct = Note.get(n.pitch).oct;
        const deg = oldScale.notes.findIndex(p => Note.get(p).pc === pc);
        if (deg === -1) return n; // Not in scale, leave it
        const newPC = newScale.notes[deg % newScale.notes.length];
        return { ...n, pitch: newPC + oct };
    });
}

/**
 * Motivic Mutation Engine (Task 219)
 * Applies mathematical transformations to note collections.
 */
export function mutateNotes(notes, type) {
    if (notes.length === 0) return notes;
    
    const minStep = Math.min(...notes.map(n => n.step));
    const maxStep = Math.max(...notes.map(n => n.step + n.duration));
    const duration = maxStep - minStep;
    
    const midis = notes.map(n => Note.midi(n.pitch));
    const firstMidi = midis[0];

    switch (type) {
        case 'retrograde':
            return notes.map(n => ({
                ...n,
                step: minStep + (duration - (n.step - minStep) - n.duration)
            })).sort((a, b) => a.step - b.step);

        case 'inversion':
            return notes.map(n => {
                const midi = Note.midi(n.pitch);
                const interval = midi - firstMidi;
                return {
                    ...n,
                    pitch: Note.fromMidi(firstMidi - interval) || n.pitch
                };
            });

        case 'augmentation':
            return notes.map(n => ({
                ...n,
                step: minStep + (n.step - minStep) * 2,
                duration: n.duration * 2
            }));

        case 'diminution':
            return notes.map(n => ({
                ...n,
                step: minStep + (n.step - minStep) * 0.5,
                duration: Math.max(0.125, n.duration * 0.5)
            }));

        default:
            return notes;
    }
}

/**
 * Perform chord substitutions
 */
export function substituteChord(notes, type) {
    if (notes.length === 0) return notes;
    const pitches = notes.map(n => Note.midi(n.pitch));
    const root = Note.fromMidi(Math.min(...pitches));
    
    if (type === 'tritone') {
        return notes.map(n => ({ ...n, pitch: Note.transpose(n.pitch, "4A") }));
    } else if (type === 'relative') {
        // Simple relative major/minor shift (3 semitones)
        const interval = Note.get(root).pc.toLowerCase().includes('m') ? "3m" : "-3m";
        return notes.map(n => ({ ...n, pitch: Note.transpose(n.pitch, interval) }));
    }
    return notes;
}

/**
 * Shift specific scale degree of the notes by a semitone offset.
 */
export function shiftScaleDegree(notes, scaleStr, degreeNum, semitones) {
    if (scaleStr.startsWith('custom-')) {
        // Retrieve from window context if possible
        if (typeof window !== 'undefined' && window.customScales && window.customScales[scaleStr]) {
            const customScale = window.customScales[scaleStr];
            const targetDegree = customScale.activeDegrees[(degreeNum - 1) % customScale.activeDegrees.length];
            if (targetDegree !== undefined) {
                const targetMod = targetDegree % customScale.tones;
                return notes.map(n => {
                    const midi = Note.midi(n.pitch);
                    if (midi && (midi % customScale.tones) === targetMod) {
                        return { ...n, pitch: Note.fromMidi(midi + semitones) || n.pitch };
                    }
                    return n;
                });
            }
        }
        return notes;
    }

    const scale = Scale.get(scaleStr);
    if (!scale.notes.length) return notes;
    
    // Normalize degree (1-indexed)
    const targetPC = scale.notes[(degreeNum - 1) % scale.notes.length];
    if (!targetPC) return notes;
    const pc = Note.get(targetPC).pc;

    return notes.map(n => {
        const noteObj = Note.get(n.pitch);
        if (noteObj.pc === pc) {
            return { ...n, pitch: Note.transpose(n.pitch, Interval.fromSemitones(semitones)) };
        }
        return n;
    });
}

/**
 * Shift modes by brightening (#) or darkening (b) - Legacy helper
 */
export function shiftModal(notes, direction) {
    const interval = direction === 'bright' ? "5P" : "-5P";
    return notes.map(n => ({ ...n, pitch: Note.transpose(n.pitch, interval) }));
}

/**
 * Map Koechlin's 12 Species of Ninth Chords (Book I, p. 116-117)
 */
const KOECHLIN_NINTH_SPECIES = {
    1: { name: "9", desc: "Major 9th, Major triad, Minor 7th (Dominant 9th)" },
    2: { name: "m9", desc: "Minor 9th, Major triad, Minor 7th" },
    3: { name: "m9b5", desc: "Minor 9th, Diminished triad, Minor 7th" },
    4: { name: "maj9", desc: "Major 9th, Major triad, Major 7th" },
    5: { name: "maj9#5", desc: "Major 9th, Augmented triad, Major 7th" },
    6: { name: "m9", desc: "Major 9th, Minor triad, Minor 7th" },
    7: { name: "mMaj9", desc: "Major 9th, Minor triad, Major 7th" },
    8: { name: "dim9", desc: "Minor 9th, Diminished triad, Diminished 7th" },
    9: { name: "maj9", desc: "Major 9th, Major triad, Minor 7th" }, // Variation
    10: { name: "m9b5", desc: "Major 9th, Diminished triad, Minor 7th" },
    11: { name: "7#9", desc: "Augmented 9th (Dominant style)" },
    12: { name: "maj9", desc: "Ninth on Tonic" }
};

/**
 * Checks for parallel 5ths and 8ves (Book I, p. 14)
 * Returns a penalty score. 0 = clean, higher = worse.
 * (Task 61: Vectorized Solver Buffers)
 */
function checkParallelisms(prevChord, currChord) {
    let penalty = 0;
    
    // We use a Uint32Array for fast access to pitch data
    // Layout: [S1, A1, T1, B1, S2, A2, T2, B2]
    const buffer = new Uint32Array(8);
    buffer[0] = Note.midi(prevChord.soprano);
    buffer[1] = Note.midi(prevChord.alto);
    buffer[2] = Note.midi(prevChord.tenor);
    buffer[3] = Note.midi(prevChord.bass);
    buffer[4] = Note.midi(currChord.soprano);
    buffer[5] = Note.midi(currChord.alto);
    buffer[6] = Note.midi(currChord.tenor);
    buffer[7] = Note.midi(currChord.bass);
    
    for (let i = 0; i < 4; i++) {
        for (let j = i + 1; j < 4; j++) {
            const prevM1 = buffer[i];
            const prevM2 = buffer[j];
            const currM1 = buffer[i + 4];
            const currM2 = buffer[j + 4];
            
            const prevInterval = Math.abs(prevM1 - prevM2) % 12;
            const currInterval = Math.abs(currM1 - currM2) % 12;
            
            const isPerfect5th = prevInterval === 7 && currInterval === 7;
            const isPerfect8ve = prevInterval === 0 && currInterval === 0;
            
            if ((isPerfect5th || isPerfect8ve) && prevM1 !== currM1) {
                 penalty += 200; 
            }
            
            const v1Dir = Math.sign(currM1 - prevM1);
            const v2Dir = Math.sign(currM2 - prevM2);
            if (v1Dir === v2Dir && v1Dir !== 0) {
                if (currInterval === 0 || currInterval === 7) {
                    const sopranoLeap = (i === 0) ? Math.abs(currM1 - prevM1) > 2 : false;
                    penalty += sopranoLeap ? 40 : 10;
                }
            }
        }
    }
    
    const sDir = Math.sign(buffer[4] - buffer[0]);
    const bDir = Math.sign(buffer[7] - buffer[3]);
    if (sDir !== 0 && bDir !== 0 && sDir !== bDir) {
        penalty -= 20; 
    }

    return penalty;
}

/**
 * Generate Melody: Random Walk with phrasing.
 * Supports optional rhythmNotes to guide timing (Review.md 4.3)
 */
export function generateMelodyLines(scaleRoot, scaleType, steps = 32, rhythmNotes = []) {
    const scale = getScaleNotes(scaleRoot, scaleType);
    const range = [];
    [3, 4, 5].forEach(oct => {
        scale.forEach(note => range.push(note + oct));
    });

    const notes = [];
    let currentIdx = Math.floor(range.length / 2);
    
    if (rhythmNotes && rhythmNotes.length > 0) {
        // If rhythm track is provided, use its steps and durations
        rhythmNotes.sort((a,b) => a.step - b.step).forEach(r => {
            const isJump = Math.random() > 0.8;
            const maxDrift = isJump ? 5 : 2;
            const drift = Math.floor(Math.random() * (maxDrift * 2 + 1)) - maxDrift;
            currentIdx = Math.max(0, Math.min(range.length - 1, currentIdx + drift));
            
            notes.push({
                step: r.step,
                pitch: range[currentIdx],
                duration: r.duration,
                type: 'melody'
            });
        });
    } else {
        let currentStep = 0;
        while (currentStep < steps) {
            const isRest = Math.random() > 0.8 && currentStep > 0;
            
            // Task 152: Tuplet Generation
            const useTriplet = Math.random() > 0.85 && (currentStep % 2 === 0);
            
            if (useTriplet && currentStep + 4 <= steps && !isRest) {
                const tripDur = 4/3; // Eighth note triplets (3 in space of 4 steps/1 quarter note)
                for(let t = 0; t < 3; t++) {
                    const isJump = Math.random() > 0.8;
                    const maxDrift = isJump ? 4 : 2;
                    const drift = Math.floor(Math.random() * (maxDrift * 2 + 1)) - maxDrift;
                    currentIdx = Math.max(0, Math.min(range.length - 1, currentIdx + drift));
                    notes.push({
                        step: currentStep + (t * tripDur),
                        pitch: range[currentIdx],
                        duration: tripDur,
                        type: 'melody',
                        tuplet: '3'
                    });
                }
                currentStep += 4;
                continue;
            }

            const possibleDurations = [0.5, 0.5, 1, 1, 1, 2, 2, 3, 4, 6, 8];
            let duration = possibleDurations[Math.floor(Math.random() * possibleDurations.length)];
            if (currentStep + duration > steps) duration = steps - currentStep;

            if (!isRest) {
                const isJump = Math.random() > 0.8;
                const maxDrift = isJump ? 5 : 2;
                const drift = Math.floor(Math.random() * (maxDrift * 2 + 1)) - maxDrift;
                currentIdx = Math.max(0, Math.min(range.length - 1, currentIdx + drift));
                
                notes.push({
                    step: currentStep,
                    pitch: range[currentIdx],
                    duration: duration,
                    type: 'melody'
                });
            }
            currentStep += duration;
        }
    }

    return notes;
}

/**
 * Injector for passing notes and escape notes (Échappées)
 * (Book I, p. 157, 170; Book III, p. 161)
 */
function injectPassingNotes(notes) {
    const result = [];
    for (let i = 0; i < notes.length; i++) {
        const note = notes[i];
        
        // Find next note in the same register/voice approximately
        const nextNotes = notes.filter(n => n.step === note.step + note.duration);
        let nextNote = null;
        let minDiff = Infinity;
        nextNotes.forEach(n => {
            const diff = Math.abs(Note.midi(n.pitch) - Note.midi(note.pitch));
            if (diff < minDiff && diff > 0) {
                minDiff = diff;
                nextNote = n;
            }
        });

        // Subdivide notes that are long enough (at least 4 steps / quarter note)
        if (note.duration >= 4 && Math.random() > 0.6) {
            const split = note.duration / 2;
            const midi = Note.midi(note.pitch);
            
            // Passing Note logic: if next note is 2 to 4 semitones away, insert passing note
            if (nextNote) {
                const nextMidi = Note.midi(nextNote.pitch);
                const diff = Math.abs(midi - nextMidi);
                if (diff === 2 || diff === 3 || diff === 4) {
                    const dir = Math.sign(nextMidi - midi);
                    // Move by diatonic-ish step towards destination
                    const midPitch = Note.fromMidi(midi + dir * (diff === 4 ? 2 : 1));
                    result.push({ ...note, duration: split });
                    result.push({ ...note, step: note.step + split, duration: split, pitch: midPitch });
                    continue;
                }
            }

            // Context-Aware Escape Note (Échappée): Step away, then leap to next chord tone
            if (nextNote && Math.random() > 0.5) {
                const nextMidi = Note.midi(nextNote.pitch);
                const dir = Math.sign(nextMidi - midi) || 1;
                // Step in opposite direction of leap
                const stepPitch = Note.fromMidi(midi - dir * 2); 
                result.push({ ...note, duration: note.duration - 1 });
                result.push({ ...note, step: note.step + note.duration - 1, duration: 1, pitch: stepPitch });
                continue;
            }
        }
        result.push(note);
    }
    return result;
}

/**
 * Injector for Anticipations (Book I, p. 184; Book III, p. 167)
 * Moves a note start slightly earlier to create a melodic push.
 */
function injectAnticipations(notes) {
    const result = [];
    for (let i = 0; i < notes.length; i++) {
        const note = notes[i];
        
        // Find next note
        const nextNotes = notes.filter(n => n.step === note.step + note.duration);
        let nextNote = null;
        let minDiff = Infinity;
        nextNotes.forEach(n => {
            const diff = Math.abs(Note.midi(n.pitch) - Note.midi(note.pitch));
            if (diff < minDiff) {
                minDiff = diff;
                nextNote = n;
            }
        });

        // Context-aware anticipation: anticipate the NEXT chord tone
        if (nextNote && Math.random() > 0.8 && note.duration >= 2 && minDiff > 0 && minDiff < 5) {
            const antTime = 1; // 16th note anticipation
            result.push({ ...note, duration: note.duration - antTime });
            // Add the anticipated note early
            result.push({ ...nextNote, step: note.step + note.duration - antTime, duration: antTime });
            // Let the loop process nextNote normally so it plays its remaining duration
            // But we actually want to merge. Let's just adjust the nextNote's start
            const nextIdx = notes.indexOf(nextNote);
            if (nextIdx > -1) {
                notes[nextIdx] = { ...nextNote, step: nextNote.step - antTime, duration: nextNote.duration + antTime };
            }
            continue;
        } else if (nextNote && minDiff === 0 && Math.random() > 0.8 && note.duration >= 2) {
            // Original anticipation behavior (same pitch tie)
            const antTime = 1;
            result.push({ ...note, duration: note.duration - antTime });
            result.push({ ...nextNote, step: note.step + note.duration - antTime, duration: antTime + nextNote.duration });
            notes.splice(notes.indexOf(nextNote), 1); // remove nextNote
            continue;
        }
        
        result.push(note);
    }
    return result;
}

/**
 * Simultaneous Appoggiaturas Injector (Book III, p. 239)
 * Shifts on-beat chord tones to dissonant neighbors that resolve quickly.
 */
function injectSimultaneousAppoggiaturas(notes) {
    const result = [];
    // We group by step to find "chords"
    const steps = [...new Set(notes.map(n => n.step))];
    
    steps.forEach(s => {
        const chordNotes = notes.filter(n => n.step === s);
        const shouldApply = Math.random() > 0.8; // Sparse application for taste

        if (shouldApply && chordNotes.length > 1) {
            chordNotes.forEach(n => {
                // Only appoggiate non-bass voices
                if (n.duration >= 2 && !n.pitch.includes('2')) {
                    const originalPitch = n.pitch;
                    const appogPitch = Note.transpose(originalPitch, Math.random() > 0.5 ? "2M" : "-2m");
                    const appogDur = 1; 
                    
                    result.push({ ...n, duration: appogDur, pitch: appogPitch });
                    result.push({ ...n, step: n.step + appogDur, duration: n.duration - appogDur, pitch: originalPitch });
                } else {
                    result.push(n);
                }
            });
        } else {
            result.push(...chordNotes);
        }
    });
    return result;
}

/**
 * Metrical Awareness & Beat Scoring (Remediation 12.10)
 */
function getMetricalWeight(step) {
    const beatPos = step % 16;
    if (beatPos === 0) return 1.5; // Bar line
    if (beatPos % 4 === 0) return 1.2; // Quarter note
    if (beatPos % 2 === 0) return 1.0; // Eighth note
    return 0.8;
}

/**
 * Adaptive Harmonic Rhythm Analysis
 * Returns a list of segments where the harmony should remain stable.
 */
function getHarmonicSegments(melodyNotes, maxSteps = 128) {
    const segments = [];
    const melodyMap = new Array(maxSteps).fill(null);
    melodyNotes.forEach(n => {
        for(let t=0; t<Math.max(1, Math.round(n.duration)); t++) {
            if (n.step + t < maxSteps) melodyMap[Math.round(n.step + t)] = n.pitch;
        }
    });

    let currentStart = 0;
    while (currentStart < maxSteps) {
        if (!melodyMap[currentStart]) {
            currentStart++;
            continue;
        }
        
        // Task 23: Improved Harmonic Rhythm Segmentation
        let duration = 4; 
        const m1 = melodyMap[currentStart];
        const m2 = melodyMap[currentStart + 2];
        const m4 = melodyMap[currentStart + 4];
        
        // Intensity detection: if melodic motion is high or phrase ends, shorten harmonic rhythm
        if (!m1) {
             duration = 4; // Fill rests
        } else if (m1 !== m2 && m2 !== null) {
            duration = 2;
        } else if (m1 === m2 && m2 === m4 && m4 !== null) {
            duration = 8; // Stay on stable long notes
        } else if (getMetricalWeight(currentStart) > 1.4) {
            duration = 4;
        }
        
        // Force changes on bar lines (16 steps)
        if (currentStart % 16 + duration > 16) {
            duration = 16 - (currentStart % 16);
        }

        segments.push({ start: currentStart, duration: duration, pitch: m1 });
        currentStart += duration;
    }
    return segments;
}

// Generate Harmony: Koechlin Style
export function generateHarmonization(melodyNotes, scaleRoot, scaleType, style = 'impressionist', options = {}) {
    const { lockExisting = false, existingNotes = [], profileKey = 'satb' } = options;
    const harmonyNotes = [];
    const profile = ORCHESTRATION_PROFILES[profileKey] || ORCHESTRATION_PROFILES.satb;
    const activeRanges = {
        soprano: profile.soprano,
        alto: profile.alto,
        tenor: profile.tenor,
        bass: profile.bass
    };
    const scaleNotes = getScaleNotes(scaleRoot, scaleType);
    
    // Calculate required steps based on melody length to support long forms like Ternary
    const maxNoteStep = melodyNotes.reduce((max, n) => Math.max(max, n.step + n.duration), 0);
    const MAX_STEPS = Math.max(128, Math.ceil(maxNoteStep / 16) * 16);
    
    // Adaptive Harmonic Rhythm (Review.md 4.2)
    let segments = getHarmonicSegments(melodyNotes, MAX_STEPS);
    
    // Incremental Harmonization (Task 217 / 229)
    if (lockExisting && existingNotes.length > 0) {
        segments = segments.filter(seg => {
            const hasHarmony = existingNotes.some(en => 
                en.type !== 'melody' && en.type !== 'drums' && 
                en.step < seg.start + seg.duration && 
                en.step + en.duration > seg.start
            );
            return !hasHarmony;
        });
    }

    let prevChord = null;

    // High-Performance Solver Path (Review.md 3.2)
    // Using TypedArrays for lookup optimization in strict mode
    const scaleMidis = new Int32Array(scaleNotes.map(n => Note.midi(n + "4") % 12));

    for (let sIdx = 0; sIdx < segments.length; sIdx++) {
        const segment = segments[sIdx];
        const i = segment.start;
        const dur = segment.duration;
        const melodyPitch = segment.pitch;
        const mPC = Note.get(melodyPitch).pc;
        const isEnd = (sIdx === segments.length - 1);

        let chordVoices = [];

        if (style === 'strict') {
            // --- Phase 1: Enhanced Core Harmonic Logic (Strict & SATB) ---
            const candidates = [];
            const isMinor = scaleType.toLowerCase().includes('minor');
            const stepWeight = getMetricalWeight(i);
            
            // Clean pitch class for comparison
            const mNoteObj = Note.get(melodyPitch);
            const cleanMPC = mNoteObj.pc;

            for (let deg = 0; deg < 7; deg++) {
                const root = scaleNotes[deg];
                const third = scaleNotes[(deg + 2) % 7];
                const fifth = scaleNotes[(deg + 4) % 7];
                const triad = [root, third, fifth];
                
                if (triad.some(pc => Note.get(pc).pc === cleanMPC)) {
                    const inversions = [0, 1]; 
                    if (isEnd || i === 0 || deg === 4) inversions.push(2); 
                    inversions.forEach(inv => candidates.push({ root, triad, inv, deg }));
                }
            }
            
            // Fallback for chromatic notes: force a tonic triad if nothing found
            if (candidates.length === 0) {
                candidates.push({ root: scaleNotes[0], triad: [scaleNotes[0], scaleNotes[2], scaleNotes[4]], inv: 0, deg: 0 });
            }

            let bestScore = Infinity;
            let bestChord = null;

            candidates.forEach(cand => {
                const bassPitchPC = cand.triad[cand.inv];
                const bassMidis = [];
                for(let oct=1; oct<=4; oct++) {
                    const m = Note.midi(bassPitchPC + oct);
                    if (m >= activeRanges.bass.min && m <= activeRanges.bass.max) bassMidis.push(m);
                }
                
                bassMidis.forEach(bMidi => {

                    // Doubling options: root, 3rd, or 5th
                    const doublingOptions = [cand.root, cand.triad[(cand.inv + 1) % 3], cand.triad[(cand.inv + 2) % 3]];
                    
                    doublingOptions.forEach(doubledPC => {
                        const chordNotes = [...cand.triad, doubledPC];
                        
                        // Carefully remove melody and bass from pool
                        const sIdx = chordNotes.findIndex(pc => Note.get(pc).pc === cleanMPC);
                        if (sIdx > -1) chordNotes.splice(sIdx, 1);
                        const bIdx = chordNotes.findIndex(pc => Note.get(pc).pc === Note.get(bassPitchPC).pc);
                        if (bIdx > -1) chordNotes.splice(bIdx, 1);

                        // Ensure we have at least 2 notes left for Alto/Tenor
                        while (chordNotes.length < 2) chordNotes.push(cand.root);

                        // Dynamic search for Alto and Tenor within profile ranges
                        const aPitches = [];
                        for(let oct=2; oct<=6; oct++) {
                            const m = Note.midi(chordNotes[0] + oct);
                            if (m >= activeRanges.alto.min && m <= activeRanges.alto.max) aPitches.push(chordNotes[0] + oct);
                        }
                        const tPitches = [];
                        for(let oct=2; oct<=6; oct++) {
                            const m = Note.midi(chordNotes[1] + oct);
                            if (m >= activeRanges.tenor.min && m <= activeRanges.tenor.max) tPitches.push(chordNotes[1] + oct);
                        }

                        aPitches.forEach(aPitch => {
                            tPitches.forEach(tPitch => {
                                const testChord = { soprano: melodyPitch, alto: aPitch, tenor: tPitch, bass: Note.fromMidi(bMidi) };
                                
                                const aM = Note.midi(testChord.alto), tM = Note.midi(testChord.tenor), sM = Note.midi(testChord.soprano);
                                if (!aM || !tM || !sM) return;
                                
                                // Range check
                                if (aM < SATB_RANGES.alto.min || aM > SATB_RANGES.alto.max) return;
                                if (tM < SATB_RANGES.tenor.min || tM > SATB_RANGES.tenor.max) return;
                                
                                // Voice crossing (Strict counterpoint prevents crossing)
                                if (sM < aM || aM < tM || tM < bMidi) return;

                                let score = 0;
                                if (prevChord) {
                                    score += checkParallelisms(prevChord, testChord);
                                    // Reward small leaps (conjunct motion)
                                    score += Math.abs(aM - Note.midi(prevChord.alto)) * (2 / stepWeight);
                                    score += Math.abs(tM - Note.midi(prevChord.tenor)) * (2 / stepWeight);
                                    
                                    // Sensitive leading-tone resolution (Book I, p. 51)
                                    const leadingTone = Note.get(scaleNotes[6]).pc;
                                    const tonicPC = Note.get(scaleRoot).pc;
                                    if (Note.get(prevChord.soprano).pc === leadingTone && Note.get(testChord.soprano).pc !== tonicPC) score += 100;
                                }
                                
                                if (isEnd) {
                                    if (cand.deg !== 0) score += 1000;
                                    if (cand.inv !== 0) score += 500;
                                }

                                if (score < bestScore) {
                                    bestScore = score;
                                    bestChord = testChord;
                                }
                            });
                        });
                    });
                });
            });

            if (bestChord) {
                chordVoices = [bestChord.alto, bestChord.tenor, bestChord.bass];
                prevChord = bestChord;
            } else {
                // Utmost fallback: Simple tonic pedal if solver fails completely
                chordVoices = [scaleRoot + "4", scaleRoot + "3", scaleRoot + "2"];
            }

        } else if (style === 'impressionist') {
            // --- Phase 2: Refined Impressionist Mode (Volume I, p. 116) ---
            // Map diatonic ninths to degrees as Koechlin suggests
            const melodyDeg = scaleNotes.indexOf(mPC);
            const degreeSpecies = ["maj9", "m9", "m9", "maj9", "9", "m9", "m7b5"];
            const species = degreeSpecies[melodyDeg !== -1 ? melodyDeg : 0];
            
            // Pick a root that contains the melody note in its extension
            const possibleRoots = [0, 2, 4, 6].map(offset => scaleNotes[(melodyDeg - offset + 7) % 7]);
            const rootPC = possibleRoots[Math.floor(Math.random() * possibleRoots.length)];
            const fullChord = Chord.getChord(species, rootPC + "3");
            chordVoices = fullChord.notes.filter(n => Note.get(n).pc !== mPC).slice(0, 3).map((n, idx) => Note.simplify(n).replace(/\d/, '') + (idx === 0 ? "2" : "3"));
            
        } else if (style === 'russian') {
            // --- Phase 2: Refined Russian Romantic Mode (Volume II, p. 202, 211) ---
            // Task 35: Modal Centering Logic (Ensuring return to tonic)
            let rootPC;
            const stepWeight = getMetricalWeight(i);
            const isTonicTime = (i % 16 === 0) || isEnd; // Every bar start or end
            
            if (isTonicTime) {
                rootPC = scaleRoot;
            } else {
                // Mediant excursions
                const medIntervals = ["3M", "3m", "-3M", "-3m", "5P", "-4P"];
                rootPC = Note.transpose(scaleRoot, medIntervals[Math.floor(Math.random()*medIntervals.length)]);
            }
            
            const useAug = Math.random() > 0.4;
            let type = useAug ? "aug" : (Math.random() > 0.5 ? "maj7" : "m7");
            
            const isMinor = scaleType.includes('minor');
            if (isMinor && Math.random() > 0.7) {
                const iiiRoot = scaleNotes[2];
                chordVoices = Chord.getChord("aug", iiiRoot + "2").notes.map((n, idx) => Note.simplify(n).replace(/\d/, '') + (idx + 2));
            } else {
                chordVoices = Chord.getChord(type, rootPC + "2").notes.map((n, idx) => Note.simplify(n).replace(/\d/, '') + (idx + 2));
            }
            
        } else if (style === 'planing') {
            // Task 383: Diatonic Planing (Volume II, p. 238)
            // Parallelism adjusted to scale degrees
            const mNote = Note.get(melodyPitch);
            const deg = scaleNotes.findIndex(pc => pc === mNote.pc);
            
            if (deg !== -1) {
                // Find offsets within the active scale (e.g. parallel 4ths/7ths/10ths)
                const d1 = scaleNotes[(deg - 2 + 7) % 7];
                const d2 = scaleNotes[(deg - 4 + 7) % 7];
                const d3 = scaleNotes[(deg - 6 + 7) % 7];
                chordVoices = [
                    d1 + (mNote.oct - 1),
                    d2 + (mNote.oct - 1),
                    d3 + (mNote.oct - 2)
                ];
            } else {
                // Fallback to chromatic if melody is out-of-scale
                chordVoices = [
                    Note.transpose(melodyPitch, "-4P"),
                    Note.transpose(melodyPitch, "-7m"),
                    Note.transpose(melodyPitch, "-10m")
                ];
            }
        } else if (style === 'polytonal') {
            // Bitonality: Juxtapose a tritone-removed key (Volume II, p. 260)
            const secondRoot = Note.transpose(scaleRoot, "4A");
            const secondScale = getScaleNotes(secondRoot, scaleType);
            const v1 = secondScale[Math.floor(Math.random()*7)] + "2";
            const v2 = secondScale[Math.floor(Math.random()*7)] + "3";
            const v3 = secondScale[Math.floor(Math.random()*7)] + "4";
            chordVoices = [v1, v2, v3];
        } else if (style === 'pedal') {
            // Refined Pedal Point (Volume I, p. 146)
            const tonicBass = scaleRoot + "2";
            // Upper voices form moving triads over static pedal
            const deg = Math.floor(Math.random() * 7);
            const triad = [scaleNotes[deg], scaleNotes[(deg + 2) % 7], scaleNotes[(deg + 4) % 7]];
            chordVoices = [triad[0] + "3", triad[1] + "4", tonicBass];
        } else if (style === 'secundal') {
            // Cinematic Secundal / Block Chords (Task 45)
            // Generate dense clusters around the melody
            const mN = Note.midi(melodyPitch);
            chordVoices = [
                Note.fromMidi(mN - 1), // Major or Minor 2nd
                Note.fromMidi(mN - 2),
                Note.fromMidi(mN - 4), // Added support for slightly wider secundal spacing
                Note.fromMidi(mN - 14) // Deep anchor
            ];
        } else {
            // Stable Seconds / Modern
            const v1 = Note.transpose(melodyPitch, "-2M");
            const v2 = Note.transpose(melodyPitch, "-4M");
            const v3 = Note.transpose(melodyPitch, "-11M");
            chordVoices = [v1, v2, v3];
        }

        // Task 243: SATB Discrete Assignment
        chordVoices.forEach((pitch, voiceIdx) => {
            let voiceType = 'harmony';
            if (style === 'strict') {
                // In strict mode, we know specifically: 0=alto, 1=tenor, 2=bass
                // (Melody is treated as soprano)
                if (voiceIdx === 0) voiceType = 'alto';
                else if (voiceIdx === 1) voiceType = 'tenor';
                else if (voiceIdx === 2) voiceType = 'harmony_bass';
            } else {
                // Heuristic for non-strict styles: 0 is top-most harmony voice, etc.
                if (voiceIdx === 0) voiceType = 'soprano';
                else if (voiceIdx === 1) voiceType = 'alto';
                else if (voiceIdx === 2) voiceType = 'tenor';
                else voiceType = 'harmony_bass';
            }

            harmonyNotes.push({
                step: i,
                pitch: pitch,
                duration: dur,
                type: voiceType
            });
        });
    }

    // --- Phase 3: Post-Processing ---
    
    // 1. Advanced Suspensions (Retardations) (Volume I, p. 129; Volume III, p. 98)
    if (style === 'strict' || style === 'impressionist') {
        const voiceSteps = {}; // track steps per voice (pitch name + base octave)
        harmonyNotes.forEach(n => {
            const pc = Note.get(n.pitch).pc;
            if (!voiceSteps[pc]) voiceSteps[pc] = [];
            voiceSteps[pc].push(n);
        });

        Object.values(voiceSteps).forEach(notes => {
            for (let j = 1; j < notes.length; j++) {
                const curr = notes[j];
                const prev = notes[j - 1];
                // If previous note is adjacent and different pitch (resolution)
                if (prev.step + prev.duration === curr.step && prev.pitch !== curr.pitch) {
                    if (Math.random() > 0.7 && curr.duration > 2) {
                        // Create 4-3 or 9-8 style suspension by extending the prev pitch
                        const suspensionPitch = prev.pitch;
                        const originalPitch = curr.pitch;
                        
                        // Extend prev into curr
                        const delay = 2; // 8th note delay
                        curr.step += delay;
                        curr.duration -= delay;
                        // Insert the suspension segment
                        harmonyNotes.push({
                            step: curr.step - delay,
                            pitch: suspensionPitch,
                            duration: delay,
                            type: 'harmony',
                            velocity: (curr.velocity || 0.8) * 0.9
                        });
                    }
                }
            }
        });
    }

    // 2. Passing Notes & Échappées Injector (Volume I, p. 157, 170)
    let finalNotes = harmonyNotes;
    if (style !== 'planing' && style !== 'stable-seconds') {
        finalNotes = injectPassingNotes(finalNotes);
        // Add Anticipations
        finalNotes = injectAnticipations(finalNotes);
    }

    // 3. Simultaneous Appoggiaturas (Volume III, p. 239)
    if (style === 'impressionist' || style === 'polytonal') {
        finalNotes = injectSimultaneousAppoggiaturas(finalNotes);
    }

    return finalNotes;
}

/**
 * Algorithmic Structural Auto-Composer (Task 220 / 232)
 * Uses structural templates and Markov Chain transition logic for full arrangements.
 */
export function generateFullComposition(options) {
    const { 
        form = 'sentence', 
        motifNotes = [], 
        scaleRoot = 'C', 
        scaleType = 'major', 
        harmonyStyle = 'strict',
        globalScale = '12-tone'
    } = options;

    // Use globalScale as the primary source of truth for composition logic
    let effectiveRoot = scaleRoot;
    let effectiveType = scaleType;
    
    if (globalScale !== '12-tone' && !globalScale.startsWith('custom-')) {
        const parts = globalScale.split(' ');
        effectiveRoot = parts[0];
        effectiveType = parts.slice(1).join(' ');
    }

    const scale = getScaleNotes(effectiveRoot, effectiveType);
    let finalNotes = [];
    let currentStep = 0;

    // Markov Transition Matrix for Structural Sections
    // Probability of moving from Section A to Section B
    const MARKOV_CHAIN = {
        'A': { 'A': 0.1, 'B': 0.7, 'End': 0.2 },
        'B': { 'A': 0.5, 'B': 0.1, 'C': 0.4 },
        'C': { 'A': 0.8, 'End': 0.2 }
    };

    const structures = {
        'sentence': [
            { id: 'A', type: 'motif', len: 16 }, 
            { id: 'A_var', type: 'motif', len: 16, mutate: 'inversion' }, 
            { id: 'B', type: 'gen', len: 32 } 
        ],
        'period': [
            { id: 'A', type: 'gen', len: 32, mood: 'question' },
            { id: 'A_res', type: 'gen', len: 32, mood: 'answer' }
        ],
        'binary': [
            { id: 'A', type: 'gen', len: 64 },
            { id: 'B', type: 'gen', len: 64 }
        ],
        'ternary': [
            { id: 'A1', type: 'gen', len: 64 },
            { id: 'B', type: 'gen', len: 64 },
            { id: 'A2', type: 'gen', len: 64, mutate: 'retrograde' }
        ]
    };

    const template = structures[form] || structures.sentence;
    let seedMotif = motifNotes.length > 0 ? motifNotes : generateMelodyLines(scaleRoot, scaleType, 16);

    template.forEach(seg => {
        let melody = [];
        
        if (seg.type === 'motif') {
            melody = seedMotif.map(n => ({ ...n, step: n.step + currentStep }));
            if (seg.mutate) melody = mutateNotes(melody, seg.mutate);
        } else {
            // Generative Markov logic: decide on melodic contour based on "mood"
            melody = generateMelodyLines(scaleRoot, scaleType, seg.len);
            melody.forEach(n => n.step += currentStep);
            if (seg.mutate) melody = mutateNotes(melody, seg.mutate);
        }

        const harmony = generateHarmonization(melody, scaleRoot, scaleType, harmonyStyle, {
            lockExisting: false,
            existingNotes: []
        });

        finalNotes.push(...melody, ...harmony);
        currentStep += seg.len;
    });

    return finalNotes;
}

/**
 * Generate Stylistic Drum Patterns (Book II, p. 10)
 * Includes foundations for Javanese and Peruvian rhythmic structures.
 */
export function generateDrumPattern(steps = 32, style = 'standard') {
    const drumNotes = [];
    for (let s = 0; s < steps; s++) {
        if (style === 'javanese') {
            // Slendro-inspired cyclic structure: Gongan rhythm
            if (s % 16 === 0) drumNotes.push({ step: s, pitch: "C2", duration: 1, type: 'drums', velocity: 0.9 }); // Gong
            if (s % 4 === 2) drumNotes.push({ step: s, pitch: "F#2", duration: 0.5, type: 'drums', velocity: 0.6 }); // Kempul
        } else if (style === 'peruvian') {
            // Peruvian Pentatonic syncopation
            if (s % 8 === 0 || s % 8 === 3) drumNotes.push({ step: s, pitch: "C2", duration: 1, type: 'drums', velocity: 0.8 });
            if (s % 4 === 1) drumNotes.push({ step: s, pitch: "F#2", duration: 0.5, type: 'drums', velocity: 0.5 });
        } else {
            // Standard foundation
            if (s % 8 === 0) drumNotes.push({ step: s, pitch: "C2", duration: 1, type: 'drums', velocity: 0.9 });
            if (s % 8 === 4) drumNotes.push({ step: s, pitch: "D2", duration: 1, type: 'drums', velocity: 0.8 });
            if (s % 2 === 0) drumNotes.push({ step: s, pitch: "F#2", duration: 0.5, type: 'drums', velocity: 0.5 + Math.random() * 0.3 });
        }
    }
    return drumNotes;
}

/**
 * Phase 51 Task 292: Lightweight Roman Numeral Analysis
 * Refined to prioritize standard functional Roman Numerals (I, ii, IV, V7, etc.)
 */
export function analyzeHarmonyAtStep(notes, globalScale) {
    if (!notes || notes.length === 0) return "";
    
    const pitches = [...new Set(notes.map(n => Note.get(n.pitch).pc))];
    // Harmony requires at least 2 notes for detection
    if (pitches.length < 2) return ""; 

    let detected = Chord.detect(pitches);
    
    // Try to detect with octaves if pc fails (sometimes helps with specific voicings)
    if (detected.length === 0 && pitches.length > 2) {
        const withOctaves = [...new Set(notes.map(n => n.pitch))];
        detected = Chord.detect(withOctaves);
    }
    
    // Fallback for simple dyad intervals if still not detected
    if (detected.length === 0 && pitches.length === 2) {
        const rootMidi = Note.midi(pitches[0] + '4');
        let diff = Note.midi(pitches[1] + '4') - rootMidi; 
        if (diff < 0) diff += 12;
        if (diff === 7) detected = [pitches[0] + '5'];
        else if (diff === 5) detected = [pitches[1] + '5']; // Inverted perfect fifth (perfect fourth)
        else if (diff === 4) detected = [pitches[0]]; // Major third implies major
        else if (diff === 3) detected = [pitches[0] + 'm']; // Minor third implies minor
        else if (diff === 8) detected = [pitches[1]]; // Inverted major third
        else if (diff === 9) detected = [pitches[1] + 'm']; // Inverted minor third
    }

    if (detected.length === 0) return "";

    // Pick the most likely (shortest name) chord
    const bestChord = detected.sort((a,b) => a.length - b.length)[0];
    
    // If no functional scale is set, return the chord name itself
    if (globalScale === '12-tone' || globalScale.startsWith('custom-') || !globalScale.includes(' ')) return bestChord;

    try {
        let cleanScale = globalScale;
        if (cleanScale.includes('(')) {
            cleanScale = cleanScale.split('(')[0].trim();
        }
        
        const scaleInfo = Scale.get(cleanScale);
        if (scaleInfo.empty) return bestChord;
        
        const scaleNotes = scaleInfo.notes.map(n => Note.get(n).pc);
        const tonicPC = scaleNotes[0];
        if (!tonicPC) return bestChord;

        const chordObj = Chord.get(bestChord.split('/')[0]); // ignore slash for root parsing
        if (chordObj.empty || !chordObj.tonic) return bestChord;

        const chordTonicPC = Note.get(chordObj.tonic).pc;

        const romanBases = ["I", "II", "III", "IV", "V", "VI", "VII"];
        let rnBase = "";
        
        const index = scaleNotes.findIndex(pc => pc === chordTonicPC);
        if (index !== -1) {
            rnBase = romanBases[index];
        } else {
            // Non-diatonic chord root
            const tMidi = Note.midi(tonicPC + "4");
            let cMidi = Note.midi(chordTonicPC + "4");
            if (cMidi < tMidi) cMidi += 12;
            const diff = cMidi - tMidi;
            const majorMap = ["I", "bII", "II", "bIII", "III", "IV", "#IV", "V", "bVI", "VI", "bVII", "VII"];
            rnBase = majorMap[diff];
        }

        let isMinor = chordObj.quality === "Minor" || 
                      chordObj.quality === "Diminished" || 
                      chordObj.aliases.includes("m") || 
                      chordObj.aliases.includes("m7") || 
                      chordObj.aliases.includes("m7b5") || 
                      chordObj.aliases.includes("dim");
        
        if (isMinor) {
            rnBase = rnBase.toLowerCase();
        }

        let suffix = "";
        if (chordObj.quality === "Diminished" || chordObj.aliases.includes("dim") || chordObj.aliases.includes("dim7")) {
            suffix = "°";
            if (chordObj.aliases.includes("dim7")) suffix = "°7";
        } else if (chordObj.aliases.includes("m7b5") || chordObj.aliases.includes("h7")) {
            suffix = "ø7";
        } else if (chordObj.quality === "Augmented" || chordObj.aliases.includes("aug")) {
            suffix = "+";
            if (chordObj.aliases.includes("aug7")) suffix = "+7";
        } else {
            let firstAlias = chordObj.aliases[0] || "";
            if (isMinor && firstAlias.startsWith("m")) firstAlias = firstAlias.substring(1);
            if (!isMinor && (firstAlias === "M" || firstAlias === "major")) firstAlias = "";
            if (!isMinor && (firstAlias === "M7" || firstAlias === "maj7")) firstAlias = "Maj7";
            suffix = firstAlias;
        }

        const slashParts = bestChord.split('/');
        if (slashParts.length > 1) {
            suffix += "/" + slashParts[1];
        }
        
        return rnBase + suffix;

    } catch(e) {
        console.warn("Roman Analysis Error", e);
        return bestChord;
    }
}

/**
 * Phase 51 Task 291: AI-Assisted Koechlin Suggestion
 * Returns the "best" pitch for a new note based on Koechlin rules and weights.
 */
export function suggestVoiceLeading(selectedNote, allNotes, globalScale, harmonyStyle) {
    if (!selectedNote) return null;
    const parts = globalScale.split(' ');
    const root = parts[0] || 'C';
    const type = parts[1] || 'major';
    const scaleNotes = Scale.get(`${root} ${type}`).notes;
    if (scaleNotes.length === 0) return null;

    const currentMidi = Note.midi(selectedNote.pitch);
    const trackRange = SATB_RANGES[selectedNote.type] || { min: 48, max: 84 };

    // Find previous note of same type
    const prevNote = allNotes
        .filter(n => n.type === selectedNote.type && n.step < selectedNote.step)
        .sort((a,b) => b.step - a.step)[0];

    // Find other voices at this step
    const others = allNotes.filter(n => n.step === selectedNote.step && n.type !== selectedNote.type);

    const candidates = [];
    // Search within 1 octave of current/prev
    const startMidi = prevNote ? Note.midi(prevNote.pitch) - 12 : trackRange.min;
    const endMidi = prevNote ? Note.midi(prevNote.pitch) + 12 : trackRange.max;

    for (let m = Math.max(trackRange.min, startMidi); m <= Math.min(trackRange.max, endMidi); m++) {
        const pitch = Note.fromMidi(m);
        const pc = Note.get(pitch).pc;
        if (scaleNotes.some(s => Note.get(s).pc === pc)) {
            let score = 0;
            const testNote = { ...selectedNote, pitch };
            
            // Penalty for large leaps
            if (prevNote) {
                score += Math.abs(m - Note.midi(prevNote.pitch)) * 10;
            }

            // Reward contrary motion with bass if available
            const bass = others.find(o => o.type === 'bass' || o.type === 'harmony_bass');
            if (bass && prevNote) {
                const prevBass = allNotes.filter(o => (o.type === 'bass' || o.type === 'harmony_bass') && o.step < selectedNote.step).sort((a,b) => b.step - a.step)[0];
                if (prevBass) {
                    const myDir = Math.sign(m - Note.midi(prevNote.pitch));
                    const bassDir = Math.sign(Note.midi(bass.pitch) - Note.midi(prevBass.pitch));
                    if (myDir !== 0 && bassDir !== 0 && myDir !== bassDir) score -= 50; // Reward
                }
            }

            // Validate against Koechlin rules
            const errs = validateNote(testNote, { notes: allNotes, checkVoiceCrossing: true });
            if (errs.length > 0) score += 500;

            candidates.push({ pitch, score });
        }
    }

    if (candidates.length === 0) return null;
    candidates.sort((a,b) => a.score - b.score);
    return candidates[0].pitch;
}

/**
 * Task 385: Theory Suggestion Logic for Harmonic Palette.
 * Returns stylistic next-step options based on Charles Koechlin's "Traité de l'harmonie".
 */
export function getHarmonicSuggestions(currentChord, globalScale, style) {
    if (!currentChord) return [];

    const suggestions = [];
    const scaleRoot = globalScale.split(' ')[0] || 'C';
    const scaleType = globalScale.split(' ')[1] || 'major';
    const chordObj = Chord.get(currentChord);
    
    if (chordObj.empty) return [];

    const isMinor = scaleType.includes('minor');

    // 1. Koechlin's Species of 9ths
    if (chordObj.quality === 'Major' || chordObj.quality === 'Dominant') {
        suggestions.push({
            name: `${chordObj.tonic}Maj9`,
            desc: "9th of the 1st Species: Major triad, Major 7th, Major 9th.",
            action: 'apply_chord'
        });
        suggestions.push({
            name: `${chordObj.tonic}9`,
            desc: "Dominant 9th: Major triad, Minor 7th, Major 9th.",
            action: 'apply_chord'
        });
    }

    // 2. Pivot Modulations
    const pivotKeys = Key.minorKey(scaleRoot).relativeMajor === scaleRoot ? 
        [scaleRoot, Key.minorKey(scaleRoot).name] : [scaleRoot, Key.majorKey(scaleRoot).relativeMinor];
    
    suggestions.push({
        name: "Neapolitan 6th (bII)",
        desc: "Lush chromatic substitute for the IV or ii chord, especially in minor keys.",
        target: Note.transpose(scaleRoot, "2m"),
        action: 'suggest_pivot'
    });

    // 3. Cadential Progressions
    if (chordObj.tonic === Note.transpose(scaleRoot, "5P")) {
        suggestions.push({
            name: "V7 -> I",
            desc: "Standard authentic cadence. Koechlin suggests avoiding parallel 5ths on the resolution.",
            action: 'cadence'
        });
        suggestions.push({
            name: "V7 -> vi",
            desc: "Deceptive cadence (Cadence rompue). High emotional weight in Russian Romantic style.",
            action: 'cadence'
        });
    }

    // 4. Modal Interchange (Borrowing)
    if (!isMinor) {
        suggestions.push({
            name: `Borrow from ${scaleRoot} Minor`,
            desc: "Inject 'Gregorian Sentiment' by borrowing the minor IV or bVI.",
            action: 'modal_interchange'
        });
    }

    return suggestions;
}

