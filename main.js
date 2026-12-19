import * as Tone from 'tone';
import { Note } from "tonal";
import { Midi } from "@tonejs/midi";
import { produce, enablePatches, applyPatches, enableMapSet } from "immer";
import Vex from "vexflow";
import * as THREE from 'three';

import { audioEngine } from './audio.js';
import { PianoRoll } from './canvas.js';
import { generateMelodyLines, generateHarmonization, generateDrumPattern, validateNote, applyNegativeHarmony, remapScale, substituteChord, shiftModal, shiftScaleDegree, mutateNotes, analyzeHarmonyAtStep, suggestVoiceLeading, getHarmonicSuggestions } from './logic.js';
import { UIController } from './ui.js';
import { NotationEngine } from './notationEngine.js';
import { ProjectManager } from './project.js';
import { SessionController } from './SessionController.js';
import { MidiManager } from './MidiManager.js';
import { MicManager } from './MicManager.js';
import { ArrangementView } from './arrangement.js';
import { WavetableEditor } from './wavetable.js';
import { SampleProcessor } from './sampleProcessor.js';
import { ProjectCoordinator } from './ProjectCoordinator.js';
import { stepsEqual, quantizeStep, TrackRegistry, getNoteCoordKey, TICKS_PER_STEP } from './utils.js';
import { BinauralPathEditor, applyBinauralPathsToPlayback } from './binauralPath.js';
import { dbService } from './db.js';
import { MODELED_INSTRUMENTS } from './modeledInstruments.js';

enableMapSet();
enablePatches();

function getWebsimSafe() {
    try {
        return window.websim || null;
    } catch (e) {
        return null;
    }
}

export function showErrorModal(errorText) {
    const modal = document.getElementById('error-modal');
    const textNode = document.getElementById('error-message-text');
    if (modal && textNode) {
        if (!modal.classList.contains('hidden')) {
            textNode.textContent += '\n\n---\n\n' + errorText;
        } else {
            textNode.textContent = errorText;
            modal.classList.remove('hidden');
        }
    } else {
        console.error("Error modal not found:", errorText);
    }
}

window.onerror = function(message, source, lineno, colno, error) {
    const errStr = `Error: ${message}\nSource: ${source}:${lineno}:${colno}\nStack: ${error ? error.stack : 'N/A'}`;
    showErrorModal(errStr);
    return true; // prevent default silent error
};

window.addEventListener('unhandledrejection', function(event) {
    const errStr = `Unhandled Promise Rejection: ${event.reason ? (event.reason.stack || event.reason) : 'N/A'}`;
    showErrorModal(errStr);
});

document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('btn-copy-error')?.addEventListener('click', () => {
        const text = document.getElementById('error-message-text').textContent;
        navigator.clipboard.writeText(text).then(() => {
            const btn = document.getElementById('btn-copy-error');
            const origText = btn.innerText;
            btn.innerText = "Copied!";
            setTimeout(() => btn.innerText = origText, 2000);
        }).catch(err => {
            console.error('Failed to copy', err);
        });
    });
});

const project = new ProjectManager();

/**
 * Phase 54: Factory Phrase Definitions (Task 305)
 */
const FACTORY_PHRASES = [
    {
        id: 'f1', name: "Arp: C Maj Ascending", color: "#c5a059",
        notes: [
            { step: 0, pitch: "C4", duration: 1, type: "melody", groupNoteId: "a1" },
            { step: 1, pitch: "E4", duration: 1, type: "melody", groupNoteId: "a2" },
            { step: 2, pitch: "G4", duration: 1, type: "melody", groupNoteId: "a3" },
            { step: 3, pitch: "C5", duration: 1, type: "melody", groupNoteId: "a4" }
        ]
    },
    {
        id: 'f2', name: "Arp: C Min Ascending", color: "#c5a059",
        notes: [
            { step: 0, pitch: "C4", duration: 1, type: "melody", groupNoteId: "am1" },
            { step: 1, pitch: "Eb4", duration: 1, type: "melody", groupNoteId: "am2" },
            { step: 2, pitch: "G4", duration: 1, type: "melody", groupNoteId: "am3" },
            { step: 3, pitch: "C5", duration: 1, type: "melody", groupNoteId: "am4" }
        ]
    },
    {
        id: 'f3', name: "Arp: C Diminished", color: "#c5a059",
        notes: [
            { step: 0, pitch: "C4", duration: 1, type: "melody", groupNoteId: "ad1" },
            { step: 1, pitch: "Eb4", duration: 1, type: "melody", groupNoteId: "ad2" },
            { step: 2, pitch: "Gb4", duration: 1, type: "melody", groupNoteId: "ad3" },
            { step: 3, pitch: "Bbb4", duration: 1, type: "melody", groupNoteId: "ad4" }
        ]
    },
    {
        id: 'f4', name: "Ost: Bolero Rhythm", color: "#5d7c80",
        notes: [
            { step: 0, pitch: "C3", duration: 0.66, type: "rhythm", groupNoteId: "o1" },
            { step: 0.66, pitch: "C3", duration: 0.66, type: "rhythm", groupNoteId: "o2" },
            { step: 1.32, pitch: "C3", duration: 0.66, type: "rhythm", groupNoteId: "o3" },
            { step: 2, pitch: "C3", duration: 2, type: "rhythm", groupNoteId: "o4" }
        ]
    },
    {
        id: 'f5', name: "Ost: Walking Bass (C)", color: "#8b5cf6",
        notes: [
            { step: 0, pitch: "C2", duration: 4, type: "bass", groupNoteId: "wb1" },
            { step: 4, pitch: "E2", duration: 4, type: "bass", groupNoteId: "wb2" },
            { step: 8, pitch: "G2", duration: 4, type: "bass", groupNoteId: "wb3" },
            { step: 12, pitch: "A2", duration: 4, type: "bass", groupNoteId: "wb4" }
        ]
    },
    {
        id: 'f6', name: "Motif: Fate (Beethoven)", color: "#c5a059",
        notes: [
            { step: 0, pitch: "G4", duration: 1, type: "melody", groupNoteId: "b1" },
            { step: 1, pitch: "G4", duration: 1, type: "melody", groupNoteId: "b2" },
            { step: 2, pitch: "G4", duration: 1, type: "melody", groupNoteId: "b3" },
            { step: 3, pitch: "Eb4", duration: 4, type: "melody", groupNoteId: "b4" }
        ]
    },
    {
        id: 'f7', name: "Motif: Bach Toccata", color: "#c5a059",
        notes: [
            { step: 0, pitch: "A4", duration: 0.5, type: "melody", groupNoteId: "bt1" },
            { step: 0.5, pitch: "G4", duration: 0.5, type: "melody", groupNoteId: "bt2" },
            { step: 1, pitch: "A4", duration: 2, type: "melody", groupNoteId: "bt3" }
        ]
    },
    {
        id: 'f8', name: "Motif: Debussy Clair", color: "#ec4899",
        notes: [
            { step: 0, pitch: "Ab4", duration: 4, type: "melody", groupNoteId: "dc1" },
            { step: 4, pitch: "F4", duration: 2, type: "melody", groupNoteId: "dc2" },
            { step: 6, pitch: "Eb4", duration: 2, type: "melody", groupNoteId: "dc3" },
            { step: 8, pitch: "Db4", duration: 8, type: "melody", groupNoteId: "dc4" }
        ]
    }
];

// Controller & Logic State
let session, midi, micManager, pianoRoll, arrangement, wavetableEditor, sampleProcessor, coordinator, binauralPathEditor;
const sampleBufferCache = new Map(); // Cache for thumbnails to avoid frozen state issues
const samplesLoading = new Set(); // Track loading state without mutating frozen state

let pickingMode = {
    active: false,
    groupId: null,
    instanceId: null,
    type: null,
    mode: 'add'
};

function setPickingMode(active, ghost = null, mode = 'add') {
    pickingMode.active = active;
    pickingMode.mode = mode;
    if (active && ghost) {
        pickingMode.groupId = ghost.id;
        pickingMode.instanceId = ghost.instanceId;
        pickingMode.type = ghost.type;
        pianoRoll.setPickingMode(true, mode === 'add' ? ghost.color : '#ff5555');
        const msg = mode === 'add' ? 
            "PICK MODE: Click notes to add them to this group. Right-click or Esc to finish." :
            "REMOVE MODE: Click notes to remove them from this group. Right-click or Esc to finish.";
        updateAnalysisOverlay(msg);
    } else {
        pickingMode.groupId = null;
        pickingMode.instanceId = null;
        pickingMode.type = null;
        pickingMode.mode = 'add';
        pianoRoll.setPickingMode(false);
    }
}

/**
 * Routine to recalculate and set the bounds of ghosted boxes 
 * based on the notes currently associated with each instance.
 */
function deleteInstance(instanceId) {
    updateState(draft => {
        // Remove notes for this instance
        draft.notes = draft.notes.filter(n => {
            const isPrimary = String(n.instanceId) === String(instanceId);
            if (isPrimary) return false;
            
            // If it has memberships, remove it from the array
            if (n.memberships) {
                n.memberships = n.memberships.filter(m => String(m.instanceId) !== String(instanceId));
            }
            return true;
        });
        
        // Remove instance metadata
        if (draft.instances) {
            draft.instances = draft.instances.filter(i => String(i.id) !== String(instanceId));
        }

        // Task 395: Prune orphaned spatial nodes
        const coords = new Set(draft.notes.map(n => getNoteCoordKey(n)));
        draft.spatialNodes = (draft.spatialNodes || []).filter(node => coords.has(node.noteCoord));
    });
    
    if (pianoRoll) pianoRoll.setNotes(state.notes);
    syncPlayback();
    syncGhostGroups();
    ['phrases', 'melodies', 'tuningGroups'].forEach(t => renderLibrary(t));
    updateAnalysisOverlay("Instance Deleted");
}

function deleteCollection(groupId, type) {
    updateState(draft => {
        // Delete ALL sequence notes belonging to any instance of this group
        draft.notes = draft.notes.filter(n => {
            const isPrimary = String(n.groupId) === String(groupId);
            if (isPrimary) return false;
            
            if (n.memberships) {
                n.memberships = n.memberships.filter(m => String(m.groupId) !== String(groupId));
            }
            return true;
        });
        
        // Delete ALL instances associated with this group
        if (draft.instances) {
            draft.instances = draft.instances.filter(i => String(i.groupId) !== String(groupId));
        }
        
        // Delete the collection from the library container
        if (type && draft[type]) {
            draft[type] = draft[type].filter(g => String(g.id) !== String(groupId));
        }

        // Task 395: Prune orphaned spatial nodes
        const coords = new Set(draft.notes.map(n => getNoteCoordKey(n)));
        draft.spatialNodes = (draft.spatialNodes || []).filter(node => coords.has(node.noteCoord));
    });
    
    if (pianoRoll) pianoRoll.setNotes(state.notes);
    syncPlayback();
    syncGhostGroups();
    if (type) renderLibrary(type);
    updateAnalysisOverlay("Collection and all instances deleted");
    // Persist deletion to IndexedDB
    const storeMap = { phrases: 'deletePhrase', melodies: 'deleteMelody', tuningGroups: 'deleteTuning', multiCollections: 'deleteMulti' };
    const method = storeMap[type];
    if (method && dbService[method]) dbService[method](String(groupId)).catch(() => {});
}

function recalculateGhostBounds(instanceId = null, dStep = 0, dPitch = 0) {
    if (!pianoRoll) return; // Prevent early access during initialization
    let affectedTypes = new Set();
    updateState(draft => {
        if (!draft.instances) return;
        const instancesToUpdate = instanceId 
            ? draft.instances.filter(i => String(i.id) === String(instanceId))
            : draft.instances;
            
        instancesToUpdate.forEach(inst => {
            affectedTypes.add(inst.type);
            // Task 206 & current instruction: If we are actively drawing into an instance, don't let it shrink to notes
            const isCreationMode = pianoRoll && pianoRoll.tool === 'draw' && String(pianoRoll.activeDrawInstanceId) === String(inst.id);
            
            // Find all sequence notes belonging to this specific instance (Primary or in memberships)
            const instNotes = draft.notes.filter(n => 
                String(n.instanceId) === String(inst.id) || 
                (n.memberships && n.memberships.some(m => String(m.instanceId) === String(inst.id)))
            );
            
            if (instNotes.length > 0) {
                const minStep = Math.min(...instNotes.map(n => n.step));
                const maxStep = Math.max(...instNotes.map(n => n.step + n.duration));
                const midis = instNotes.map(n => Note.midi(n.pitch)).filter(m => m !== null);
                
                if (midis.length > 0) {
                    let startStep = minStep;
                    let endStep = maxStep;

                    // Special anchor handling for Drum Patterns to prevent drift/overlap when adding/removing notes in sequencer
                    if (inst.type === 'drumPatterns') {
                        const noteWithId = instNotes.find(n => n.groupNoteId && n.groupNoteId.startsWith('dn_'));
                        if (noteWithId) {
                            const parts = noteWithId.groupNoteId.split('_');
                            const relStep = parseInt(parts[2]); // dn_part_step
                            if (!isNaN(relStep)) {
                                startStep = noteWithId.step - relStep;
                                const group = draft.drumPatterns?.find(p => String(p.id) === String(inst.groupId));
                                const patternLen = (group?.grid?.[0]?.length) || 16;
                                endStep = startStep + patternLen;
                            }
                        }
                    }

                    const calcBounds = {
                        startStep: startStep,
                        endStep: endStep,
                        minMidi: Math.min(...midis),
                        maxMidi: Math.max(...midis)
                    };

                    if (isCreationMode && inst.baseBounds) {
                        // Expand if notes go outside, but don't shrink
                        inst.baseBounds.startStep = Math.min(inst.baseBounds.startStep, calcBounds.startStep);
                        inst.baseBounds.endStep = Math.max(inst.baseBounds.endStep, calcBounds.endStep);
                        inst.baseBounds.minMidi = Math.min(inst.baseBounds.minMidi, calcBounds.minMidi);
                        inst.baseBounds.maxMidi = Math.max(inst.baseBounds.maxMidi, calcBounds.maxMidi);
                    } else {
                        inst.baseBounds = calcBounds;
                    }
                    inst.stepOffset = 0;
                    inst.pitchOffset = 0;
                }
            } else if (inst.baseBounds && (dStep !== 0 || dPitch !== 0)) {
                // Maintenance for empty ghost boxes being moved
                inst.baseBounds.startStep += dStep;
                inst.baseBounds.endStep += dStep;
                inst.baseBounds.minMidi += dPitch;
                inst.baseBounds.maxMidi += dPitch;
                inst.stepOffset = 0;
                inst.pitchOffset = 0;
            }
        });
    }, false); // Internal maintenance update, skip history
    
    // Refresh the ghosts array used by the renderer
    syncGhostGroups();
    
    // Explicitly trigger a redraw of the canvas to reflect updated bounds
    affectedTypes.forEach(t => renderLibrary(t));
    if (pianoRoll) pianoRoll.triggerRedraw();
}
let logicWorker;
let workerMsgId = 0;
const workerCallbacks = new Map();
let sharedNotesBuffer = null;
let playbackParts = [];

// Phase 67: Task 381 - Undo Tree System
const historyTree = {
    'root': { 
        id: 'root', 
        parentId: null, 
        children: [], 
        patches: [], 
        inversePatches: [], 
        timestamp: Date.now(), 
        label: 'Initial State' 
    }
};
let currentHistoryId = 'root';

let scalaTuningData = null;
const customTuningData = new Array(12).fill(0).map((_, i) => ({
    pitch: Note.fromMidi(60 + i),
    cents: 0
}));

// Reactive State & Session Persistence (Remediation 12.17)
let state = {
    notes: [],
    markers: [],
    isPlaying: false,
    isRecording: false,
    tempo: 100,
    currentStep: 0,
    harmonyStyle: 'strict',
    globalScale: '12-tone',
    scale: 'C major',
    theme: 'dark',
    reverb: 'default',
    minimapPosition: 'bottom-right',
    courseMode: false,
    checkVoiceCrossing: false,
    lockExistingHarmony: false,
    useFlats: false,
    showChordLabels: false,
    showAnnotationsAlways: true,
    chordLabelMode: 'vertical',
    chordRespell: 'auto',
    mergeLabels: false,
    showGhostLabels: false,
    disambiguateOverlaps: false,
    tuning: '12tet',
    phrases: [],
    melodies: [],
    tuningGroups: [],
    instances: [],
    sampleBanks: [], // { id, name, layers: [{ sampleId, minVel, maxVel }] }
    activeOrchestrationProfile: 'satb',
    drumPatterns: [
        { 
            id: 101, 
            name: "Classic 4-on-the-Floor", 
            grid: [
                [true, false, false, false, true, false, false, false, true, false, false, false, true, false, false, false], // Kick
                [false, false, false, false, true, false, false, false, false, false, false, false, true, false, false, false], // Snare
                [true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true], // Closed Hat
                [false, false, false, false, false, false, false, false, false, false, false, false, false, false, false, false], // Open Hat
                [false, false, false, false, false, false, false, false, false, false, false, false, false, false, false, false]  // Perc
            ]
        },
        { 
            id: 102, 
            name: "Standard Backbeat", 
            grid: [
                [true, false, false, false, false, false, false, false, true, false, true, false, false, false, false, false], // Kick
                [false, false, false, false, true, false, false, false, false, false, false, false, true, false, false, false], // Snare
                [true, false, true, false, true, false, true, false, true, false, true, false, true, false, true, false], // Closed Hat
                [false, false, false, false, false, false, false, false, false, false, false, false, false, false, false, false], // Open Hat
                [false, false, false, false, false, false, false, false, false, false, false, false, false, false, false, false]  // Perc
            ]
        }
    ],
    activeDrumPatternId: 101,
    multiCollections: [],
    metadata: {
        title: '',
        author: '',
        copyright: '',
        description: ''
    },
    annotations: [],
    samples: [], // { id, name, url, root, size, trimStart: 0, trimEnd: 1 }
    macroSettings: {
        'dur-double': { label: 'Double Duration', key: '', pinned: false, icon: 'x2' },
        'dur-halve': { label: 'Halve Duration', key: '', pinned: false, icon: '/2' },
        'oct-up': { label: 'Octave Up', key: '', pinned: true, icon: '8va' },
        'oct-down': { label: 'Octave Down', key: '', pinned: true, icon: '8vb' },
        'vel-max': { label: 'Velocity Max', key: '', pinned: false, icon: 'V+' },
        'vel-min': { label: 'Velocity Min', key: '', pinned: false, icon: 'V-' },
        'quantize-16': { label: 'Quantize 1/16', key: '', pinned: true, icon: 'Q16' },
        'quantize-8': { label: 'Quantize 1/8', key: '', pinned: false, icon: 'Q8' },
        'vis-show-all': { label: 'Show All Tracks', key: '', pinned: false, icon: 'Show All' },
        'vis-show-selected-tracks': { label: 'Show Only Selected Tracks', key: '', pinned: false, icon: 'Iso' },
        'vis-hide-selected-tracks': { label: 'Hide Selected Tracks', key: '', pinned: false, icon: 'Hide' },
        'vis-with-notes': { label: 'Show Only Tracks with Notes', key: '', pinned: false, icon: 'Notes' },
        'vis-focus-range': { label: 'Vertical Focus (Range)', key: '', pinned: false, icon: 'Range' },
        'vis-undo': { label: 'Undo Visibility', key: '', pinned: false, icon: 'V-Undo' },
        'vis-redo': { label: 'Redo Visibility', key: '', pinned: false, icon: 'V-Redo' },
        'space-drop-2': { label: 'Voicing: Drop 2', key: '', pinned: false, icon: 'D2' },
        'space-drop-3': { label: 'Voicing: Drop 3', key: '', pinned: false, icon: 'D3' },
        'spread-r5': { label: 'Spread Root/5th', key: '', pinned: false, icon: 'R5' },
        'spread-37': { label: 'Spread 3rd/7th', key: '', pinned: false, icon: '37' },
        'gen-maj3': { label: 'Add Major 3rd', key: '', pinned: false, icon: '+M3' },
        'gen-min3': { label: 'Add Minor 3rd', key: '', pinned: false, icon: '+m3' },
        'gen-p5': { label: 'Add Perfect 5th', key: '', pinned: false, icon: '+P5' },
        'gen-7th': { label: 'Add 7th', key: '', pinned: false, icon: '+7' },
        'gen-11th': { label: 'Add 11th', key: '', pinned: false, icon: '+11' },
        'gen-13th': { label: 'Add 13th', key: '', pinned: false, icon: '+13' },
        'gen-sus2': { label: 'Add Sus2', key: '', pinned: false, icon: '+2' },
        'gen-sus4': { label: 'Add Sus4', key: '', pinned: false, icon: '+4' },
        'gen-maj3-below': { label: 'Add Maj3 Below', key: '', pinned: false, icon: '-M3' },
        'gen-min3-below': { label: 'Add Min3 Below', key: '', pinned: false, icon: '-m3' },
        'gen-chord-maj': { label: 'Generate Maj Chord', key: '', pinned: false, icon: 'MAJ' },
        'gen-chord-min': { label: 'Generate Min Chord', key: '', pinned: false, icon: 'MIN' },
        'legato': { label: 'Legato', key: '', pinned: false, icon: 'LG' },
        'staccato': { label: 'Staccato (50%)', key: '', pinned: false, icon: 'ST' },
        'tenuto': { label: 'Tenuto', key: '', pinned: false, icon: 'TN' },
        'crescendo': { label: 'Crescendo', key: '', pinned: false, icon: 'Cresc' },
        'diminuendo': { label: 'Diminuendo', key: '', pinned: false, icon: 'Dim' },
        'randomize-velocity': { label: 'Randomize Velocity', key: '', pinned: false, icon: 'V~' },
        'arpeggiate': { label: 'Arpeggiate', key: '', pinned: false, icon: 'ARP' },
        'roll': { label: 'Roll (Tremolo)', key: '', pinned: false, icon: 'ROL' },
        'swing': { label: 'Swing 8ths', key: '', pinned: false, icon: 'SW' },
        'quantize-starts': { label: 'Quantize Starts', key: '', pinned: false, icon: 'Q>S' },
        'quantize-ends': { label: 'Quantize Ends', key: '', pinned: false, icon: 'Q>E' },
        'double-time': { label: 'Double Time', key: '', pinned: false, icon: '2x' },
        'half-time': { label: 'Half Time', key: '', pinned: false, icon: '/2T' },
        'mirror-pitch': { label: 'Mirror Pitch', key: '', pinned: false, icon: 'MIR' },
        'compress-velocity': { label: 'Compress Velocity', key: '', pinned: false, icon: 'V<>' },
        'expand-velocity': { label: 'Expand Velocity', key: '', pinned: false, icon: 'V><' },
        'nudge-r-16': { label: 'Nudge R 1/16', key: '', pinned: false, icon: '→16' },
        'nudge-r-8': { label: 'Nudge R 1/8', key: '', pinned: false, icon: '→8' },
        'nudge-r-4': { label: 'Nudge R 1/4', key: '', pinned: false, icon: '→4' },
        'nudge-r-2': { label: 'Nudge R 1/2', key: '', pinned: false, icon: '→2' },
        'nudge-r-1w': { label: 'Nudge R 1W', key: '', pinned: false, icon: '→W' },
        'nudge-r-2w': { label: 'Nudge R 2W', key: '', pinned: false, icon: '→2W' },
        'nudge-l-16': { label: 'Nudge L 1/16', key: '', pinned: false, icon: '←16' },
        'nudge-l-8': { label: 'Nudge L 1/8', key: '', pinned: false, icon: '←8' },
        'nudge-l-4': { label: 'Nudge L 1/4', key: '', pinned: false, icon: '←4' },
        'nudge-l-2': { label: 'Nudge L 1/2', key: '', pinned: false, icon: '←2' },
        'nudge-l-1w': { label: 'Nudge L 1W', key: '', pinned: false, icon: '←W' },
        'nudge-l-2w': { label: 'Nudge L 2W', key: '', pinned: false, icon: '←2W' },
        'shift-all-1m': { label: 'Shift All +1m', key: '', pinned: false, icon: 'ALL+1' },
        'shift-all-2m': { label: 'Shift All +2m', key: '', pinned: false, icon: 'ALL+2' },
        'shift-sel-1m': { label: 'Shift Sel +1m', key: '', pinned: false, icon: 'SEL+1' },
        'shift-sel-2m': { label: 'Shift Sel +2m', key: '', pinned: false, icon: 'SEL+2' },
        'seq-reverse': { label: 'Reverse Order', key: '', pinned: false, icon: 'REV' },
        'spatial-chain-tracks': { label: 'Auto-Chain Tracks', key: '', pinned: false, icon: 'CHN' },
        'spatial-randomize-roots': { label: 'Random Spatial', key: '', pinned: false, icon: 'RND' },
        'manage-rename': { label: 'Rename Collection', key: '', pinned: false, icon: 'REN' }
    },
    snapshots: [],
    sampleBanks: [], // { id, name, layers: [{ sampleId, minVel, maxVel }] }
    activeOrchestrationProfile: 'satb',
    currentView: 'piano-roll', // 'piano-roll' or 'arrangement'
    mutedTracks: new Set(),
    soloTracks: new Set(),
    arrangementOrder: [], // Persistent lane order for Task 256
    hiddenTracks: new Set(), // Task 297: Track visibility state
    visHistory: [], // Task 300: Discrete visibility undo/redo
    visHistoryIndex: -1,
    moveSnapMode: 'none',
    panLockMode: 'both',
    
    wavetables: [], // { id, name, frames: [[]], morphMode }
    spatialNodes: [], // { id, noteCoord, parentId, color }
    showSpatialRouting: true,
    spatialRouteMode: 'place', // 'place', 'link', 'unlink', 'delete'
    spatialAutoChain: false,
    lastPlacedNodeId: null,
    automationCurves: {}, // { [trackId]: { [param]: [{ step, value, type }] } }
    automationTarget: 'volume',
    mixer: TrackRegistry.getTrackIds().reduce((acc, id) => {
        const track = TrackRegistry.getTrack(id);
        acc[id] = { volume: track.defaultVolume, pan: 0, dist: 0, height: 0, irMix: 1, eq: { low: 0, mid: 0, high: 0 }, instrument: track.defaultInstrument };
        return acc;
    }, {})
};

window.koechlinState = state;



function updateKeyboardTargetList() {
    const select = document.getElementById('kb-target-select');
    if (!select) return;
    
    const currentVal = select.value;
    select.innerHTML = '<option value="none">Canvas (No Group)</option>';
    
    const types = ['phrases', 'melodies', 'tuningGroups', 'multiCollections'];
    types.forEach(type => {
        const items = state[type] || [];
        if (items.length > 0) {
            const group = document.createElement('optgroup');
            group.label = type.charAt(0).toUpperCase() + type.slice(1);
            items.forEach(item => {
                const inst = (state.instances || []).find(i => String(i.groupId) === String(item.id));
                if (inst) {
                    const opt = document.createElement('option');
                    opt.value = `${type}|${item.id}|${inst.id}`;
                    opt.textContent = item.name;
                    group.appendChild(opt);
                }
            });
            select.appendChild(group);
        }
    });
    
    if (Array.from(select.options).some(o => o.value === currentVal)) {
        select.value = currentVal;
    }
}

function updateState(recipe, trackHistory = true, actionLabel = 'Edit') {
    const prevState = state;
    state = produce(state, recipe, (patches, inversePatches) => {
        if (trackHistory && patches.length > 0) {
            const id = 'h_' + Date.now() + Math.random().toString(36).substr(2, 4);
            historyTree[id] = {
                id,
                parentId: currentHistoryId,
                children: [],
                patches,
                inversePatches,
                timestamp: Date.now(),
                label: actionLabel
            };
            if (historyTree[currentHistoryId]) {
                historyTree[currentHistoryId].children.push(id);
            }
            currentHistoryId = id;
            console.log(`[History] Node Added: ${actionLabel} (${id})`);
        }
    });
    // Expose final state to window so components like canvas can access it robustly
    window.koechlinState = state;

    if (pianoRoll) {
        // Sync UI properties that may have changed via Undo/Redo or load
        pianoRoll.showAnnotationsAlways = (state.showAnnotationsAlways !== undefined) ? !!state.showAnnotationsAlways : true;
        pianoRoll.useFlats = !!state.useFlats;
        pianoRoll.showChordLabels = !!state.showChordLabels;
        pianoRoll.mergeLabels = !!state.mergeLabels;
        pianoRoll.showGhostLabels = !!state.showGhostLabels;
    }

    // Reactivity checks
    const notesChanged = state.notes !== prevState.notes;
    const hiddenTracksChanged = state.hiddenTracks !== prevState.hiddenTracks;
    const annosChanged = state.annotations !== prevState.annotations;
    const collectionsChanged = state.phrases !== prevState.phrases || state.melodies !== prevState.melodies || 
                               state.tuningGroups !== prevState.tuningGroups || state.instances !== prevState.instances ||
                               state.multiCollections !== prevState.multiCollections;

    if (collectionsChanged || notesChanged || annosChanged) {
        syncGhostGroups();
        if (collectionsChanged) updateKeyboardTargetList();
    }
    
    if (annosChanged || notesChanged) {
        renderAnnotationsList();
    }
    
    // Force sync with PianoRoll if sequence or annotations changed
    if (pianoRoll && (notesChanged || annosChanged || hiddenTracksChanged)) {
        pianoRoll.hiddenTracks = state.hiddenTracks;
        pianoRoll.setNotes(state.notes, state.annotations);
        if (notesChanged && typeof updateHarmonicAnalysis === 'function') {
            updateHarmonicAnalysis();
        }
    }
    
    const nodesChanged = state.spatialNodes !== prevState.spatialNodes;
    if (pianoRoll && nodesChanged) {
        pianoRoll.setSpatialNodes(state.spatialNodes);
        if (document.getElementById('tab-content-spatial')?.classList.contains('active')) {
            renderSpatialNodesRegistry();
        }
    }
    
    // Auto-save on change
    project.saveToLocalStorage(state);
    if (typeof debouncedIndexedDBAutoSave === 'function') debouncedIndexedDBAutoSave();
    return state;
}

// Ensure binauralPaths is in default state
if (!('binauralPaths' in state)) {
    state = produce(state, draft => { draft.binauralPaths = []; });
}

// Initial Load (Task 9: Legacy Deprecation complete)
let saved = project.loadFromLocalStorage();

// Phase 78: Debounced auto-save to IndexedDB
let _indexedDBAutoSaveTimer = null;
function debouncedIndexedDBAutoSave() {
    if (_indexedDBAutoSaveTimer) clearTimeout(_indexedDBAutoSaveTimer);
    _indexedDBAutoSaveTimer = setTimeout(() => {
        project.persistCollections(state).catch(() => {});
        _indexedDBAutoSaveTimer = null;
    }, 5000);
}

if (saved) {
    state = produce(state, draft => {
        Object.assign(draft, saved);
        // Ensure nested objects aren't missing if loaded from older save
        if (!draft.macroSettings) {
            draft.macroSettings = {
                'dur-double': { label: 'Double Duration', key: '', pinned: false, icon: 'x2' },
                'dur-halve': { label: 'Halve Duration', key: '', pinned: false, icon: '/2' },
                'oct-up': { label: 'Octave Up', key: '', pinned: true, icon: '8va' },
                'oct-down': { label: 'Octave Down', key: '', pinned: true, icon: '8vb' },
                'vel-max': { label: 'Velocity Max', key: '', pinned: false, icon: 'V+' },
                'vel-min': { label: 'Velocity Min', key: '', pinned: false, icon: 'V-' },
                'quantize-16': { label: 'Quantize 1/16', key: '', pinned: true, icon: 'Q16' },
                'quantize-8': { label: 'Quantize 1/8', key: '', pinned: false, icon: 'Q8' },
                'gen-maj3': { label: 'Add Major 3rd', key: '', pinned: false, icon: '+M3' },
                'gen-min3': { label: 'Add Minor 3rd', key: '', pinned: false, icon: '+m3' },
                'gen-p5': { label: 'Add Perfect 5th', key: '', pinned: false, icon: '+P5' },
                'gen-7th': { label: 'Add 7th', key: '', pinned: false, icon: '+7' },
                'gen-11th': { label: 'Add 11th', key: '', pinned: false, icon: '+11' },
                'gen-13th': { label: 'Add 13th', key: '', pinned: false, icon: '+13' },
                'gen-sus2': { label: 'Add Sus2', key: '', pinned: false, icon: '+2' },
                'gen-sus4': { label: 'Add Sus4', key: '', pinned: false, icon: '+4' },
                'gen-maj3-below': { label: 'Add Maj3 Below', key: '', pinned: false, icon: '-M3' },
                'gen-min3-below': { label: 'Add Min3 Below', key: '', pinned: false, icon: '-m3' },
                'gen-chord-maj': { label: 'Generate Maj Chord', key: '', pinned: false, icon: 'MAJ' },
                'gen-chord-min': { label: 'Generate Min Chord', key: '', pinned: false, icon: 'MIN' },
                'legato': { label: 'Legato', key: '', pinned: false, icon: 'LG' },
                'staccato': { label: 'Staccato (50%)', key: '', pinned: false, icon: 'ST' },
                'tenuto': { label: 'Tenuto', key: '', pinned: false, icon: 'TN' },
                'crescendo': { label: 'Crescendo', key: '', pinned: false, icon: 'Cresc' },
                'diminuendo': { label: 'Diminuendo', key: '', pinned: false, icon: 'Dim' },
                'randomize-velocity': { label: 'Randomize Velocity', key: '', pinned: false, icon: 'V~' },
                'arpeggiate': { label: 'Arpeggiate', key: '', pinned: false, icon: 'ARP' },
                'roll': { label: 'Roll (Tremolo)', key: '', pinned: false, icon: 'ROL' },
                'swing': { label: 'Swing 8ths', key: '', pinned: false, icon: 'SW' },
                'quantize-starts': { label: 'Quantize Starts', key: '', pinned: false, icon: 'Q>S' },
                'quantize-ends': { label: 'Quantize Ends', key: '', pinned: false, icon: 'Q>E' },
                'double-time': { label: 'Double Time', key: '', pinned: false, icon: '2x' },
                'half-time': { label: 'Half Time', key: '', pinned: false, icon: '/2T' },
                'mirror-pitch': { label: 'Mirror Pitch', key: '', pinned: false, icon: 'MIR' },
                'compress-velocity': { label: 'Compress Velocity', key: '', pinned: false, icon: 'V<>' },
                'expand-velocity': { label: 'Expand Velocity', key: '', pinned: false, icon: 'V><' }
            };
        }
        if (!draft.phrases) draft.phrases = [];
        if (!draft.melodies) draft.melodies = [];
        if (!draft.tuningGroups) draft.tuningGroups = [];
        if (!draft.wavetables) draft.wavetables = [];
        if (!draft.multiCollections) draft.multiCollections = [];
        if (!draft.instances) draft.instances = [];
        if (!draft.metadata) {
            draft.metadata = { title: '', author: '', copyright: '', description: '' };
        }
        if (!draft.annotations) draft.annotations = [];
        if (!draft.samples) draft.samples = [];
        if (!draft.sampleBanks) draft.sampleBanks = [];
        if (!draft.binauralPaths) draft.binauralPaths = [];
        if (!draft.activeOrchestrationProfile) draft.activeOrchestrationProfile = 'satb';
        if (!draft.mixer) draft.mixer = {};
        TrackRegistry.getTrackIds().forEach(id => {
            if (!draft.mixer[id]) {
                const track = TrackRegistry.getTrack(id);
                draft.mixer[id] = { volume: track.defaultVolume, pan: 0, dist: 0, height: 0, irMix: 1, eq: { low: 0, mid: 0, high: 0 }, instrument: track.defaultInstrument };
            }
            if (draft.mixer[id].irMix === undefined) draft.mixer[id].irMix = 1;
        });
        // Task Fix: Restore Sets from saved Arrays (fixing Script Error on load)
        draft.mutedTracks = new Set(Array.isArray(saved.mutedTracks) ? saved.mutedTracks : []);
        draft.soloTracks = new Set(Array.isArray(saved.soloTracks) ? saved.soloTracks : []);
        draft.hiddenTracks = new Set(Array.isArray(saved.hiddenTracks) ? saved.hiddenTracks : []);

        // Phase 53: Ensure visibility history properties exist for legacy loads
        if (!draft.visHistory) draft.visHistory = [];
        if (draft.visHistoryIndex === undefined) draft.visHistoryIndex = -1;
        
        // Ensure new visibility macro definitions exist in state
        const visMacros = {
            'shift-all-1m': { label: 'Shift All +1m', key: '', pinned: false, icon: 'ALL+1' },
            'shift-all-2m': { label: 'Shift All +2m', key: '', pinned: false, icon: 'ALL+2' },
            'shift-sel-1m': { label: 'Shift Sel +1m', key: '', pinned: false, icon: 'SEL+1' },
            'shift-sel-2m': { label: 'Shift Sel +2m', key: '', pinned: false, icon: 'SEL+2' },
            'seq-reverse': { label: 'Reverse Order', key: '', pinned: false, icon: 'REV' },
            'spatial-chain-tracks': { label: 'Auto-Chain Tracks', key: '', pinned: false, icon: 'CHN' },
            'spatial-randomize-roots': { label: 'Random Spatial', key: '', pinned: false, icon: 'RND' },
            'vis-show-all': { label: 'Show All Tracks', key: '', pinned: false, icon: 'Show All' },
            'vis-show-selected-tracks': { label: 'Show Only Selected Tracks', key: '', pinned: false, icon: 'Iso' },
            'vis-hide-selected-tracks': { label: 'Hide Selected Tracks', key: '', pinned: false, icon: 'Hide' },
            'vis-with-notes': { label: 'Show Only Tracks with Notes', key: '', pinned: false, icon: 'Notes' },
            'vis-focus-range': { label: 'Vertical Focus (Range)', key: '', pinned: false, icon: 'Range' },
            'vis-undo': { label: 'Undo Visibility', key: '', pinned: false, icon: 'V-Undo' },
            'vis-redo': { label: 'Redo Visibility', key: '', pinned: false, icon: 'V-Redo' }
        };
        Object.entries(visMacros).forEach(([id, data]) => {
            if (!draft.macroSettings[id]) draft.macroSettings[id] = data;
        });
    });

    // Apply Side-Effects for Environment Settings
    window.koechlinState = state;
    if (state.theme && state.theme !== 'dark') {
        document.body.classList.add(`theme-${state.theme}`);
    }
    if (state.reverb && state.reverb !== 'default') {
        audioEngine.setReverb(state.reverb);
    }
    // Note: pianoRoll dependent side-effects are moved to the bottom of the file
}



/**
 * Phase 65: Task 378.2 - Tick-Based Scheduling
 */
function syncPlayback() {
    if (state.isPlaying) {
        playbackParts.forEach(part => part.dispose());
        playbackParts = [];
        
        audioEngine.updatePlaybackBuffer(state.notes);

        const maxTicks = state.notes.reduce((max, n) => {
            const end = (n.ticks || (n.step * TICKS_PER_STEP)) + (n.durationTicks || (n.duration * TICKS_PER_STEP));
            return Math.max(max, end);
        }, 32 * TICKS_PER_STEP);
        
        const loopEndTicks = Math.ceil(maxTicks / (16 * TICKS_PER_STEP)) * (16 * TICKS_PER_STEP);
        Tone.Transport.loopEnd = loopEndTicks + "i";
        
        const events = state.notes.map(n => {
            const ticks = Math.round(n.ticks !== undefined ? n.ticks : (n.step * TICKS_PER_STEP));
            let durTicks = Math.round(n.durationTicks !== undefined ? n.durationTicks : (n.duration * TICKS_PER_STEP));
            // Task 402: Include pitch_bend in event metadata
            
            if (ticks >= loopEndTicks) return null;
            if (ticks + durTicks > loopEndTicks) {
                durTicks = loopEndTicks - ticks;
            }
            if (durTicks <= 0) durTicks = 1;

            // Task 330: Resolve spatial inheritance during scheduling
            let spatial = n.spatial;
            const node = state.spatialNodes.find(sn => sn.noteCoord === getNoteCoordKey(n));
            if (node) {
                // Follow chain to root
                let rootNode = node;
                let visited = new Set([node.id]);
                while (rootNode.parentId) {
                    const parent = state.spatialNodes.find(p => p.id === rootNode.parentId);
                    if (!parent || visited.has(parent.id)) break;
                    rootNode = parent;
                    visited.add(parent.id);
                }
                // Root note provides the override data
                const rootNoteData = state.notes.find(rn => getNoteCoordKey(rn) === rootNode.noteCoord);
                if (rootNoteData && rootNoteData.spatial && rootNoteData.spatial.enabled) {
                    spatial = { ...rootNoteData.spatial };
                }
            }

            let noteTuning = state.tuning;
            if (n.tuningGroup) {
                const group = state.tuningGroups.find(g => g.id === n.tuningGroup);
                if (group && group.tuning) {
                    noteTuning = group.tuning;
                }
            }

            return {
                time: ticks + "i",
                duration: durTicks + "i",
                note: n,
                tuning: noteTuning,
                spatialOverride: spatial,
                wavetableMorph: n.wavetableMorph, // Task 339.2
                pitch_bend: n.pitch_bend // Task 402: MPE pitch bend
            };
        }).filter(Boolean);

        const part = new Tone.Part((time, value) => {
            let pitch = audioEngine.getFrequency(value.note.pitch, value.tuning, scalaTuningData, customTuningData);
            // Task 402: Apply MPE pitch bend as frequency detune
            if (value.pitch_bend !== undefined && value.pitch_bend !== 0) {
                const semitones = value.pitch_bend * 2;
                const ratio = Math.pow(2, semitones / 12);
                pitch = typeof pitch === 'number' ? pitch * ratio : pitch;
            }
            audioEngine.playNote(pitch, value.duration, time, value.note.type, value.note.velocity || 1, {
                spatialOverride: value.spatialOverride || value.note.spatial,
                wavetableMorph: value.wavetableMorph,
                pitch_bend: value.pitch_bend
            });
        }, events);
        
        part.loop = true;
        part.loopEnd = loopEndTicks + "i";
        part.start(0);
        playbackParts.push(part);
    }
}


function undo() {
    const node = historyTree[currentHistoryId];
    if (node && node.parentId) {
        state = applyPatches(state, node.inversePatches);
        currentHistoryId = node.parentId;
        if (pianoRoll) {
            pianoRoll.setNotes(state.notes, state.annotations);
            if (pianoRoll.onSelectNote) pianoRoll.onSelectNote({ hideInspector: true });
        }
        syncPlayback();
        updateAnalysisOverlay("Undo: " + node.label);
    }
}

function redo() {
    const node = historyTree[currentHistoryId];
    if (node && node.children.length > 0) {
        // Redo standard: pick the most recent child
        const nextId = node.children[node.children.length - 1];
        const nextNode = historyTree[nextId];
        state = applyPatches(state, nextNode.patches);
        currentHistoryId = nextId;
        if (pianoRoll) {
            pianoRoll.setNotes(state.notes, state.annotations);
            if (pianoRoll.onSelectNote) pianoRoll.onSelectNote({ hideInspector: true });
        }
        syncPlayback();
        updateAnalysisOverlay("Redo: " + nextNode.label);
    }
}

function jumpToHistory(nodeId) {
    if (!historyTree[nodeId]) return;

    // 1. Reset to root
    let resetRecipe = (draft) => {
        const savedRoot = historyTree['root'];
        // This is tricky with patches. 
        // Better: Traverse from current back to common ancestor, then forward to target.
    };

    // Simplify: Since we have full snapshots occasionally or can re-apply from root:
    // For this prototype, we'll re-apply from root to target to ensure consistency.
    
    // Get path from root to target
    const path = [];
    let curr = historyTree[nodeId];
    while(curr) {
        path.unshift(curr);
        curr = historyTree[curr.parentId];
    }

    // Re-initialize state from a baseline if possible, or just start applying.
    // In this app, 'state' is the baseline. 
    // To 'jump', we actually need a way to revert everything or re-load project then apply.
    // Optimal way: find path from currentId to nodeId.
    
    // Simple way for now: inverse apply current -> root, then forward apply root -> target
    let walk = historyTree[currentHistoryId];
    while(walk && walk.id !== 'root') {
        state = applyPatches(state, walk.inversePatches);
        walk = historyTree[walk.parentId];
    }
    path.forEach(node => {
        if (node.patches.length > 0) {
            state = applyPatches(state, node.patches);
        }
    });

    currentHistoryId = nodeId;
    if (pianoRoll) pianoRoll.setNotes(state.notes, state.annotations);
    syncPlayback();
    updateAnalysisOverlay("Jumped to History: " + historyTree[nodeId].label);
}

function renderHistoryBrowser() {
    const container = document.getElementById('history-tree-container');
    if (!container) return;
    container.innerHTML = '';

    // Flat list representation of the tree with indentation/branch markers
    const renderNode = (nodeId, depth = 0) => {
        const node = historyTree[nodeId];
        if (!node) return;

        const div = document.createElement('div');
        div.className = 'library-item';
        div.style.marginLeft = (depth * 20) + 'px';
        div.style.padding = '8px 12px';
        
        const isCurrent = nodeId === currentHistoryId;
        const isBranch = node.children.length > 1;

        if (isCurrent) div.style.borderColor = 'var(--accent-gold)';
        if (isBranch) div.style.borderLeft = '4px solid #38bdf8';

        div.innerHTML = `
            <div class="library-info" style="cursor:pointer;">
                <div class="library-title" style="font-size:0.75rem; color:${isCurrent ? 'var(--accent-gold)' : 'inherit'};">
                    ${isCurrent ? '▶ ' : ''}${node.label.toUpperCase()}
                </div>
                <div class="library-meta" style="font-size:0.55rem;">
                    ${new Date(node.timestamp).toLocaleTimeString()} • ID: ${node.id.slice(-4)}
                </div>
            </div>
            <button class="secondary-btn" style="font-size:0.5rem; padding:2px 6px;">JUMP</button>
        `;

        div.querySelector('.secondary-btn').onclick = () => {
            jumpToHistory(nodeId);
            renderHistoryBrowser();
        };

        container.appendChild(div);
        
        // Render children
        node.children.forEach(childId => renderNode(childId, depth + 1));
    };

    renderNode('root');
}

// UI Setup
const notationEngine = new NotationEngine('notation-container', (note) => {
    // Task 40: Bidirectional Selection Sync
    pianoRoll.panX = note.step * pianoRoll.colWidth - (pianoRoll.width / 2);
    const midi = Tone.Frequency(note.pitch).toMidi();
    const rowIndex = pianoRoll.visibleRange.max - midi - 1;
    pianoRoll.panY = rowIndex * pianoRoll.rowHeight - (pianoRoll.height / 2);
    pianoRoll.clampPan();
    syncAnalysisScroll();
    
    const actualNote = pianoRoll.notes.find(sn => getNoteCoordKey(sn) === getNoteCoordKey(note));
    if (actualNote) {
        pianoRoll.selectedNotes = [actualNote];
        document.querySelectorAll('.tool-btn').forEach(b => {
            b.classList.remove('active');
            if (b.dataset.tool === 'select') b.classList.add('active');
        });
        pianoRoll.setTool('select', { hideInspector: true });
    }
    pianoRoll.triggerRedraw();
});
const ui = new UIController(() => state, {
    startPlayback,
    stopPlayback,
    onResize: () => pianoRoll.resize(),
    updateSettings: (newSet) => {
        const newState = updateState(draft => { Object.assign(draft, newSet); });
        if (newSet.tuning) {
            pianoRoll.activeTuning = newSet.tuning;
            pianoRoll.bgNeedsUpdate = true;
            audioEngine.setTuning(newSet.tuning, scalaTuningData, customTuningData);
        }
        updateAnalysisOverlay();
    },
    updateInstrument: (track, inst) => {
        updateState(draft => { draft.mixer[track].instrument = inst; });
        audioEngine.setInstrument(track, inst);
    }
});



function getGroupType(groupId, st = state) {
    if (!st) return null;
    if (st.phrases && st.phrases.some(g => String(g.id) === String(groupId))) return 'phrases';
    if (st.melodies && st.melodies.some(g => String(g.id) === String(groupId))) return 'melodies';
    if (st.tuningGroups && st.tuningGroups.some(g => String(g.id) === String(groupId))) return 'tuningGroups';
    if (st.drumPatterns && st.drumPatterns.some(g => String(g.id) === String(groupId))) return 'drumPatterns';
    if (st.multiCollections && st.multiCollections.some(g => String(g.id) === String(groupId))) return 'multiCollections';
    return null;
}



arrangement = new ArrangementView('arrangement-view-container', {
    getState: () => state,
    onSelectNote: (notes) => {
        pianoRoll.selectedNotes = notes;
        pianoRoll.triggerRedraw();
    },
    onSeek: (step) => {
        const ticks = Math.round(step * (Tone.Transport.PPQ / 4));
        Tone.Transport.seconds = Tone.Transport.ticksToSeconds(ticks);
    },
    onReorderLanes: (newOrder) => {
        updateState(draft => {
            draft.arrangementOrder = newOrder;
        }, false); // UI state, don't flood history
    },
    onSliceInstance: (instanceId, step) => {
        sliceInstanceAtStep(instanceId, step);
    },
    onAddAutomationNode: (trackId, param, step, value, curveType = 'linear') => {
        updateState(draft => {
            if (!draft.automationCurves) draft.automationCurves = {};
            if (!draft.automationCurves[trackId]) draft.automationCurves[trackId] = {};
            if (!draft.automationCurves[trackId][param]) draft.automationCurves[trackId][param] = [];
            
            // Add point and sort
            draft.automationCurves[trackId][param].push({ step, value, type: curveType });
            draft.automationCurves[trackId][param].sort((a,b) => a.step - b.step);
        }, true, `Add ${param} node`);
    },
    onMoveAutomationNode: (trackId, param, nodeIdx, step, value, isFinal = false) => {
        updateState(draft => {
            const curve = draft.automationCurves?.[trackId]?.[param];
            if (curve && curve[nodeIdx]) {
                curve[nodeIdx].step = Math.max(0, step);
                curve[nodeIdx].value = Math.max(0, Math.min(1, value));
                // If it's final, we sort to ensure logical ordering remains
                if (isFinal) curve.sort((a,b) => a.step - b.step);
            }
        }, isFinal, `Move ${param} node`);
    },
    onDeleteAutomationNode: (trackId, param, nodeIdx) => {
        updateState(draft => {
            if (nodeIdx === -1) {
                // Clear all nodes for this track/param
                if (draft.automationCurves?.[trackId]?.[param]) {
                    draft.automationCurves[trackId][param] = [];
                }
            } else {
                const curve = draft.automationCurves?.[trackId]?.[param];
                if (curve) {
                    curve.splice(nodeIdx, 1);
                }
            }
        }, true, `Delete ${param} node`);
    },
    onSetAutomationCurveType: (trackId, param, nodeIdx, curveType) => {
        updateState(draft => {
            const curve = draft.automationCurves?.[trackId]?.[param];
            if (curve && curve[nodeIdx]) {
                curve[nodeIdx].type = curveType;
            }
        }, true, `Set ${param} curve type: ${curveType}`);
    }
});

function sliceInstanceAtStep(instanceId, step) {
    updateState(draft => {
        const instIdx = draft.instances.findIndex(i => String(i.id) === String(instanceId));
        if (instIdx === -1) return;
        const inst = draft.instances[instIdx];

        const secondInstId = Date.now() + Math.floor(Math.random() * 1000);
        
        // Split sequence notes
        draft.notes.forEach(n => {
            const isMatch = String(n.instanceId) === String(instanceId) || 
                           (n.memberships && n.memberships.some(m => String(m.instanceId) === String(instanceId)));
            
            if (isMatch && n.step >= step) {
                if (String(n.instanceId) === String(instanceId)) {
                    n.instanceId = secondInstId;
                } else {
                    const m = n.memberships.find(m => String(m.instanceId) === String(instanceId));
                    m.instanceId = secondInstId;
                }
            }
        });

        // Create new instance metadata
        const newInst = { ...inst, id: secondInstId };
        draft.instances.splice(instIdx + 1, 0, newInst);
    });
    recalculateGhostBounds();
    pianoRoll.setNotes(state.notes);
    updateAnalysisOverlay("Clip Sliced");
}

function wouldCreateSpatialCycle(nodes, parentId, childId) {
    const visited = new Set();
    let cursor = nodes.find(n => String(n.id) === String(parentId));
    while (cursor) {
        if (String(cursor.id) === String(childId)) return true;
        if (visited.has(String(cursor.id))) return true;
        visited.add(String(cursor.id));
        cursor = cursor.parentId
            ? nodes.find(n => String(n.id) === String(cursor.parentId))
            : null;
    }
    return false;
}

pianoRoll = new PianoRoll('piano-roll', {
    onScroll: () => syncAnalysisScroll(),
    onInstanceResized: (instanceId, dEnd) => {
        updateState(draft => {
            const inst = draft.instances.find(i => String(i.id) === String(instanceId));
            if (!inst) return;
            
            if (inst.type === 'drumPatterns') {
                // Task 284: Smart Resizing for Tiled Drums
                const group = draft.drumPatterns.find(p => String(p.id) === String(inst.groupId));
                if (!group) return;
                
                const patternLen = (group.grid && group.grid[0]) ? group.grid[0].length : 16;
                const currentWidth = (inst.baseBounds?.endStep - inst.baseBounds?.startStep) || patternLen;
                const newWidth = Math.max(patternLen, currentWidth + dEnd);
                
                if (!inst.baseBounds) inst.baseBounds = { startStep: 0, endStep: patternLen, minMidi: 36, maxMidi: 49 };
                inst.baseBounds.endStep = inst.baseBounds.startStep + newWidth;

                // Sync tiled notes
                const offset = inst.baseBounds.startStep + (inst.stepOffset || 0);
                draft.notes = draft.notes.filter(n => String(n.instanceId) !== String(inst.id));
                
                for (let t = 0; t < newWidth; t += patternLen) {
                    group.notes.forEach(gn => {
                        if (gn.step + t < newWidth) {
                            draft.notes.push({
                                ...gn,
                                step: gn.step + t + offset,
                                instanceId: inst.id,
                                groupId: inst.groupId
                            });
                        }
                    });
                }
            } else {
                // Regular instance resize (logical bounds only)
                if (!inst.baseBounds) recalculateGhostBounds(instanceId);
                if (inst.baseBounds) inst.baseBounds.endStep += dEnd;
            }
        });
        recalculateGhostBounds(instanceId);
        pianoRoll.setNotes(state.notes);
        syncPlayback();
    },
    onAnnotationClicked: (annoId) => {
        updateState(draft => {
            const anno = draft.annotations.find(a => a.id === annoId);
            if (anno && anno.type === 'selection') {
                anno.manuallyVisible = !anno.manuallyVisible;
            }
        }, false);
        pianoRoll.setNotes(state.notes, state.annotations);
        renderAnnotationsList();
    },
    onNoteAnnotationToggle: (annoId) => {
        // If annotations are always shown, clicking a note shouldn't "stick" its individual visibility state
        // because it overrides the global toggle when the toggle is turned off later.
        if (state.showAnnotationsAlways) return;

        updateState(draft => {
            const anno = draft.annotations.find(a => a.id === annoId);
            if (anno && anno.type === 'selection') {
                anno.manuallyVisible = !anno.manuallyVisible;
            }
        }, false);
        // Explicitly sync back to piano roll and refresh UI list
        if (pianoRoll) {
            pianoRoll.setNotes(state.notes, state.annotations);
            // If toggling ON, ensure we can see it
            if (state.annotations.find(a => a.id === annoId)?.manuallyVisible) {
                const note = state.notes.find(n => n.annotationId === annoId);
                if (note) {
                    const midi = Note.midi(note.pitch);
                    const row = pianoRoll.getRowFromMidi(midi);
                    // Minimal pan to ensure note is visible if it was off-screen
                    if (row === -1 || (note.step * pianoRoll.colWidth) < pianoRoll.panX || (note.step * pianoRoll.colWidth) > pianoRoll.panX + pianoRoll.width) {
                         pianoRoll.panX = (note.step * pianoRoll.colWidth) - (pianoRoll.width / 2);
                         if (row !== -1) pianoRoll.panY = (row * pianoRoll.rowHeight) - (pianoRoll.height / 2);
                         pianoRoll.clampPan();
                    }
                }
            }
        }
        renderAnnotationsList();
    },
    onAnnotationPlaced: (step, midi) => {
        showAnnotationInputModal({
            title: "New Canvas Annotation",
            text: "",
            color: "#c5a059",
            onSave: (data) => {
                updateState(draft => {
                    draft.annotations.push({
                        id: 'anno_' + Date.now(),
                        type: 'freeform',
                        step,
                        midi,
                        text: data.text,
                        color: data.color,
                        manuallyVisible: true
                    });
                });
                pianoRoll.setNotes(state.notes, state.annotations);
                renderAnnotationsList();
                updateAnalysisOverlay("Annotation Placed");
            }
        });
        pianoRoll.setTool('select');
    },
    onInstanceMoved: (instanceId, dStep, dPitch, isCompleted = false) => {
        let instType = null;
        updateState(draft => {
            // 1. Find the instance and update its metadata first
            const inst = (draft.instances || []).find(i => String(i.id) === String(instanceId));
            if (!inst) return;
            instType = inst.type;

            // 2. Move all sequence notes belonging to this instance within the draft
            if (!isCompleted) {
                draft.notes.forEach(n => {
                    const inInst = String(n.instanceId) === String(instanceId) || 
                                  (n.memberships && n.memberships.some(m => String(m.instanceId) === String(instanceId)));
                    if (inInst) {
                        n.step += dStep;
                        const midi = Note.midi(n.pitch);
                        if (midi !== null) {
                            const newPitch = Note.fromMidi(midi + dPitch);
                            if (newPitch) n.pitch = newPitch;
                        }
                    }
                });
            } else {
                // Task 278: Resolve instance drift by snapping back to anchor positions based on total move
                const groupType = getGroupType(inst.groupId, draft);
                if (groupType) {
                    const group = draft[groupType].find(g => String(g.id) === String(inst.groupId));
                    if (group) {
                        // Apply the net offset to the stepOffset and pitchOffset
                        inst.stepOffset = (inst.stepOffset || 0) + dStep;
                        inst.pitchOffset = (inst.pitchOffset || 0) + dPitch;
                        
                        // Overwrite sequence notes with anchored values
                        draft.notes.forEach(n => {
                            const inInst = String(n.instanceId) === String(instanceId) || 
                                          (n.memberships && n.memberships.some(m => String(m.instanceId) === String(instanceId)));
                            if (inInst) {
                                const oldCoord = getNoteCoordKey(n);
                                const targetGnid = String(n.instanceId) === String(instanceId) ? n.groupNoteId : n.memberships.find(m => String(m.instanceId) === String(instanceId)).groupNoteId;
                                const gn = group.notes.find(gNote => gNote.groupNoteId === targetGnid);
                                if (gn) {
                                    n.step = gn.step + inst.stepOffset;
                                    n.pitch = Note.fromMidi(Note.midi(gn.pitch) + inst.pitchOffset) || gn.pitch;
                                    const newCoord = getNoteCoordKey(n);
                                    draft.spatialNodes.forEach(sn => {
                                        if (sn.noteCoord === oldCoord) sn.noteCoord = newCoord;
                                    });
                                }
                            }
                        });
                    }
                }
            }

            // 3. Recalculate bounds to ensure the ghosting box matches the new state
            const instNotes = draft.notes.filter(n => n.instanceId != null && String(n.instanceId) === String(inst.id));
            if (instNotes.length > 0) {
                const minStep = Math.min(...instNotes.map(n => n.step));
                const maxStep = Math.max(...instNotes.map(n => n.step + n.duration));
                const midis = instNotes.map(n => Note.midi(n.pitch)).filter(m => m !== null);
                
                inst.baseBounds = {
                    startStep: minStep,
                    endStep: maxStep,
                    minMidi: Math.min(...midis),
                    maxMidi: Math.max(...midis)
                };
                inst.stepOffset = 0;
                inst.pitchOffset = 0;
            } else if (inst.baseBounds) {
                // If it's an empty box, shift the logical bounds directly
                inst.baseBounds.startStep += dStep;
                inst.baseBounds.endStep += dStep;
                inst.baseBounds.minMidi += dPitch;
                inst.baseBounds.maxMidi += dPitch;
                inst.stepOffset = 0;
                inst.pitchOffset = 0;
            }
        });
        if (instType) {
            renderLibrary(instType);
        }
    },
    onToolChanged: () => {
        recalculateGhostBounds();
    },
    onEmptyBoxCreated: (libType, name, minS, maxS, minM, maxM, forceGId, forceIId) => {
        updateState(draft => {
            const groupId = forceGId || Date.now();
            const instanceId = forceIId || (groupId + 1);
            draft[libType].push({ 
                id: groupId, 
                name, 
                color: libType === 'phrases' ? '#c5a059' : (libType === 'melodies' ? '#5d7c80' : '#8b5cf6'), 
                showGhost: true, 
                notes: [] 
            });
            if(!draft.instances) draft.instances = [];
            draft.instances.push({ 
                id: instanceId, 
                groupId, 
                type: libType, 
                stepOffset: 0, 
                pitchOffset: 0, 
                baseBounds: { 
                    startStep: minS, 
                    endStep: maxS, 
                    minMidi: minM, 
                    maxMidi: maxM 
                } 
            });
        });
        syncGhostGroups(); 
        renderLibrary(libType);
    },
    onNewGroupStarted: (libType, name, groupId, instanceId, startStep = 0, endStep = 16, minMidi = 60, maxMidi = 72) => {
        updateState(draft => {
            draft[libType].push({
                id: groupId,
                name,
                color: libType === 'phrases' ? '#c5a059' : (libType === 'melodies' ? '#5d7c80' : '#8b5cf6'),
                showGhost: true,
                notes: []
            });
            if(!draft.instances) draft.instances = [];
            draft.instances.push({
                id: instanceId,
                groupId,
                type: libType,
                stepOffset: 0,
                pitchOffset: 0,
                baseBounds: {
                    startStep: startStep,
                    endStep: Math.max(startStep + 4, endStep),
                    minMidi: minMidi - 2,
                    maxMidi: maxMidi + 2
                }
            });
        });
        pianoRoll.activeDrawInstanceId = instanceId;
        syncGhostGroups();
        renderLibrary(libType);
    },
    onNotesEdited: (editedNotes, initialStates) => {
        if (!editedNotes || !initialStates) return;
        updateState(draft => {
            editedNotes.forEach((n, i) => {
                const init = initialStates[i];
                if (!init) return;
                const dStep = n.step - init.step;
                const dPitch = Note.midi(n.pitch) - Note.midi(init.pitch);
                const dDur = n.duration - init.duration;

                const targetNote = draft.notes.find(dn => 
                    getNoteCoordKey(dn) === getNoteCoordKey(init)
                );
                
                if (targetNote) {
                    const oldCoord = getNoteCoordKey(targetNote);
                    targetNote.step = n.step;
                    targetNote.pitch = n.pitch;
                    targetNote.duration = n.duration;
                    const newCoord = getNoteCoordKey(targetNote);

                    // Sync spatial nodes attached to this note so routing doesn't break
                    draft.spatialNodes.forEach(sn => {
                        if (sn.noteCoord === oldCoord) sn.noteCoord = newCoord;
                    });

                    // Sync selection-linked annotation targets
                    draft.annotations.forEach(a => {
                        if (a.targets && a.targets.includes(oldCoord)) {
                            a.targets = a.targets.map(t => t === oldCoord ? newCoord : t);
                        }
                    });

                    // Preserve metadata from original note clones
                    if (n.highlightColor) targetNote.highlightColor = n.highlightColor;
                    if (n.annotationId) targetNote.annotationId = n.annotationId;
                    if (n.spatial) targetNote.spatial = n.spatial;
                }
                
                // Task 201: Update minimaps reactively
                const members = n.memberships ? [...n.memberships] : [];
                if (n.groupId) members.push({ groupId: n.groupId });
                members.forEach(m => {
                    const type = getGroupType(m.groupId, draft);
                    if (type) renderLibrary(type);
                });

                // Propagate through all memberships (Primary + memberships array)
                const memberships = n.memberships ? [...n.memberships] : [];
                if (n.groupId) memberships.push({ groupId: n.groupId, instanceId: n.instanceId, groupNoteId: n.groupNoteId });

                memberships.forEach(m => {
                    const groupType = getGroupType(m.groupId, draft);
                    if (!groupType) return;
                    const group = draft[groupType].find(g => String(g.id) === String(m.groupId));
                    if (group) {
                        const gn = group.notes.find(gNote => gNote.groupNoteId === m.groupNoteId);
                        if (gn) {
                            gn.step += dStep;
                            const newGnPictch = Note.fromMidi(Note.midi(gn.pitch) + dPitch);
                            if (newGnPictch) gn.pitch = newGnPictch;
                            gn.duration += dDur;
                            
                            // Propagate change to all other instances of this grouped note
                            draft.notes.forEach(other => {
                                // Check primary or array memberships for matching groupNoteId
                                const match = (other.groupNoteId === m.groupNoteId && String(other.instanceId) !== String(m.instanceId)) ||
                                             (other.memberships && other.memberships.some(om => om.groupNoteId === m.groupNoteId && String(om.instanceId) !== String(m.instanceId)));
                                if (match) {
                                    other.step += dStep;
                                    const newOtherPitch = Note.fromMidi(Note.midi(other.pitch) + dPitch);
                                    if (newOtherPitch) other.pitch = newOtherPitch;
                                    other.duration += dDur;
                                }
                            });
                        }
                    }
                });
            });
        });
        // Call the routine after moving a collection of selected notes that are part of a note group
        recalculateGhostBounds();

        // Task Fix: Selection restoration is handled automatically by pianoRoll.setNotes(state.notes)
        // using coordinate matching against cloned notes. Manual assignment from state.notes
        // would introduce frozen Immer objects and cause "readonly property" errors.
    },
    onNotesDeleted: (deletedNotes) => {
        if (!deletedNotes || deletedNotes.length === 0) return;
        updateState(draft => {
            const groupNoteIdsToRemove = new Set();

            const sequenceNotesToProcess = deletedNotes.map(n => {
                return draft.notes.find(dn => 
                    stepsEqual(dn.step, n.step) && 
                    dn.pitch === n.pitch && 
                    dn.type === n.type
                );
            }).filter(Boolean);

            const annotationIdsPotentiallyRemoved = new Set();
            sequenceNotesToProcess.forEach(n => {
                if (n.annotationId) annotationIdsPotentiallyRemoved.add(n.annotationId);

                const memberships = n.memberships ? [...n.memberships] : [];
                if (n.groupId && n.groupNoteId) {
                    memberships.push({ groupId: n.groupId, groupNoteId: n.groupNoteId });
                }

                memberships.forEach(m => {
                    if (m.groupNoteId) {
                        groupNoteIdsToRemove.add(m.groupNoteId);
                        const groupType = getGroupType(m.groupId, draft);
                        if (groupType) {
                            const group = draft[groupType].find(g => String(g.id) === String(m.groupId));
                            if (group) {
                                group.notes = group.notes.filter(gn => gn.groupNoteId !== m.groupNoteId);
                            }
                        }
                    }
                });
            });

            // Standardize coordinate key usage for deletion mapping
            const targetCoords = new Set(sequenceNotesToProcess.map(n => getNoteCoordKey(n)));

            draft.notes = draft.notes.filter(dn => {
                if (targetCoords.has(getNoteCoordKey(dn))) return false;
                if (dn.groupNoteId && groupNoteIdsToRemove.has(dn.groupNoteId)) return false;
                if (dn.memberships && dn.memberships.some(m => groupNoteIdsToRemove.has(m.groupNoteId))) return false;
                return true;
            });

            // Clean up annotations ONLY if they are selection-linked and no remaining notes reference them.
            // FREEFORM annotations (pined to canvas coordinates) must persist.
            annotationIdsPotentiallyRemoved.forEach(annoId => {
                const anno = draft.annotations.find(a => a.id === annoId);
                if (anno && anno.type === 'selection') {
                    const stillExists = draft.notes.some(dn => dn.annotationId === annoId);
                    if (!stillExists) {
                        draft.annotations = draft.annotations.filter(a => a.id !== annoId);
                    }
                }
            });

            // 3. Metadata Cleanup: Prune instances that are now empty (except those currently being drawn)
            if (draft.instances) {
                const remainingInstIds = new Set();
                draft.notes.forEach(dn => {
                    if (dn.instanceId) remainingInstIds.add(String(dn.instanceId));
                    if (dn.memberships) dn.memberships.forEach(m => { if(m.instanceId) remainingInstIds.add(String(m.instanceId)); });
                });
                
                draft.instances = draft.instances.filter(inst => {
                    const hasNotes = remainingInstIds.has(String(inst.id));
                    const isCreation = pianoRoll && pianoRoll.tool === 'draw' && String(pianoRoll.activeDrawInstanceId) === String(inst.id);
                    return hasNotes || isCreation;
                });
            }

            // Task 395: Prune orphaned spatial nodes
            const remainingNoteCoords = new Set(draft.notes.map(n => getNoteCoordKey(n)));
            draft.spatialNodes = (draft.spatialNodes || []).filter(node => remainingNoteCoords.has(node.noteCoord));
        });

        recalculateGhostBounds();
        syncPlayback();
        ['phrases', 'melodies', 'tuningGroups', 'multiCollections'].forEach(t => renderLibrary(t));
    },
    onGhostLongPress: (ghost, screenX, screenY) => {
        showGhostContextMenu(ghost, screenX, screenY);
    },
    onNoteAdded: (note) => {
        const groupNoteId = note.groupNoteId || 'n_' + Math.random().toString(36).substr(2, 9);
        updateState(draft => {
            if (!note.groupId || !note.instanceId) return;
            
            const groupType = getGroupType(note.groupId, draft);
            if (!groupType) return;
            const group = draft[groupType].find(g => String(g.id) === String(note.groupId));
            const inst = draft.instances.find(i => String(i.id) === String(note.instanceId));
            if (!group || !inst) return;

            // 1. Tag or Add the note to the current instance
            let draftNote = draft.notes.find(n => stepsEqual(n.step, note.step) && n.pitch === note.pitch && n.type === note.type);
            
            if (!draftNote) {
                draftNote = { ...note, groupNoteId };
                draft.notes.push(draftNote);
            } else {
                const alreadyPrimary = String(draftNote.groupId) === String(note.groupId) && String(draftNote.instanceId) === String(note.instanceId);
                const alreadyMember = draftNote.memberships && draftNote.memberships.some(m => String(m.groupId) === String(note.groupId) && String(m.instanceId) === String(note.instanceId));
                
                if (!alreadyPrimary && !alreadyMember) {
                    if (!draftNote.groupId) {
                        draftNote.groupNoteId = groupNoteId;
                        draftNote.groupId = note.groupId;
                        draftNote.instanceId = note.instanceId;
                    } else {
                        if (!draftNote.memberships) draftNote.memberships = [];
                        draftNote.memberships.push({ groupId: note.groupId, instanceId: note.instanceId, groupNoteId: groupNoteId });
                    }
                }
            }

            // 2. Determine offset of this instance relative to the canonical group
            let currentInstStepOffset = inst.stepOffset || 0;
            let currentInstPitchOffset = inst.pitchOffset || 0;
            
            // Find an existing note in this instance that maps to a canonical note to accurately determine the offset
            const existingInstNote = draft.notes.find(n => 
                (String(n.groupId) === String(note.groupId) && String(n.instanceId) === String(note.instanceId) && n.groupNoteId !== groupNoteId) || 
                (n.memberships && n.memberships.some(m => String(m.groupId) === String(note.groupId) && String(m.instanceId) === String(note.instanceId) && m.groupNoteId !== groupNoteId))
            );

            if (existingInstNote) {
                const targetMembership = String(existingInstNote.groupId) === String(note.groupId) 
                    ? { groupNoteId: existingInstNote.groupNoteId } 
                    : existingInstNote.memberships.find(m => String(m.groupId) === String(note.groupId) && String(m.instanceId) === String(note.instanceId));
                
                const gn = group.notes.find(g => g.groupNoteId === targetMembership.groupNoteId);
                if (gn) {
                    currentInstStepOffset = existingInstNote.step - gn.step;
                    currentInstPitchOffset = Note.midi(existingInstNote.pitch) - Note.midi(gn.pitch);
                }
            }

            // Update the canonical group definition
            const canonicalStep = note.step - currentInstStepOffset;
            const canonicalMidi = Note.midi(note.pitch) - currentInstPitchOffset;
            
            if (!group.notes.some(gn => gn.groupNoteId === groupNoteId)) {
                group.notes.push({
                    ...note,
                    step: canonicalStep,
                    pitch: Note.fromMidi(canonicalMidi) || note.pitch,
                    groupNoteId: groupNoteId,
                    memberships: [] 
                });
            }

            // 3. Propagate to all other instances of this group
            draft.instances.forEach(otherInst => {
                if (String(otherInst.groupId) === String(note.groupId) && String(otherInst.id) !== String(note.instanceId)) {
                    let otherStepOffset = otherInst.stepOffset || 0;
                    let otherPitchOffset = otherInst.pitchOffset || 0;
                    
                    const existingOtherNote = draft.notes.find(n => 
                        (String(n.groupId) === String(note.groupId) && String(n.instanceId) === String(otherInst.id)) || 
                        (n.memberships && n.memberships.some(m => String(m.groupId) === String(note.groupId) && String(m.instanceId) === String(otherInst.id)))
                    );

                    if (existingOtherNote) {
                        const targetMembership = String(existingOtherNote.groupId) === String(note.groupId) 
                            ? { groupNoteId: existingOtherNote.groupNoteId } 
                            : existingOtherNote.memberships.find(m => String(m.groupId) === String(note.groupId) && String(m.instanceId) === String(otherInst.id));
                        
                        const gn = group.notes.find(g => g.groupNoteId === targetMembership.groupNoteId);
                        if (gn) {
                            otherStepOffset = existingOtherNote.step - gn.step;
                            otherPitchOffset = Note.midi(existingOtherNote.pitch) - Note.midi(gn.pitch);
                        }
                    }

                    const targetStep = canonicalStep + otherStepOffset;
                    const targetMidi = canonicalMidi + otherPitchOffset;
                    const targetPitch = Note.fromMidi(targetMidi) || note.pitch;
                    
                    const existingClone = draft.notes.find(n => stepsEqual(n.step, targetStep) && n.pitch === targetPitch && n.type === note.type);
                    
                    if (existingClone) {
                        if (!existingClone.groupId) {
                            existingClone.groupId = note.groupId;
                            existingClone.instanceId = otherInst.id;
                            existingClone.groupNoteId = groupNoteId;
                        } else if (!existingClone.memberships || !existingClone.memberships.some(m => String(m.groupId) === String(note.groupId))) {
                            if (!existingClone.memberships) existingClone.memberships = [];
                            existingClone.memberships.push({ groupId: note.groupId, instanceId: otherInst.id, groupNoteId: groupNoteId });
                        }
                    } else {
                        draft.notes.push({
                            ...note,
                            step: targetStep,
                            pitch: targetPitch,
                            instanceId: otherInst.id,
                            groupId: note.groupId,
                            groupNoteId: groupNoteId,
                            memberships: []
                        });
                    }
                }
            });
        });
        recalculateGhostBounds();
    },
    onGhostDeleted: (instanceId, groupId, type) => {
        // Erase tool logic: ask which one to delete
        const choice = confirm(`Delete only this specific instance?\n(Cancel to delete entire collection and all its instances)`);
        if (choice) {
            deleteInstance(instanceId);
        } else {
            if (confirm(`Are you sure you want to delete the entire collection and ALL its instances?`)) {
                deleteCollection(groupId, type);
            }
        }
    },
    onLibraryDrop: (libType, id, dropStep, dropPitch) => {
        let list = state[libType];
        let item = null;
        
        if (libType === 'factoryPhrases') {
            item = FACTORY_PHRASES.find(i => String(i.id) === String(id));
            if (item) {
                updateState(draft => {
                    const newGroupId = Date.now();
                    const newInstId = newGroupId + 1;
                    const localItem = {
                        ...item,
                        id: newGroupId,
                        name: item.name + " (Instance)",
                        notes: item.notes.map(n => ({...n, groupNoteId: 'n_'+Math.random().toString(36).substr(2,9)})),
                        showGhost: true
                    };
                    draft.phrases.push(localItem);
                    const minStep = Math.min(...localItem.notes.map(n => n.step));
                    const firstMidi = Note.midi(localItem.notes[0].pitch);
                    const stepOffset = quantizeStep(dropStep - minStep, pianoRoll.snap);
                    const pitchOffset = Note.midi(dropPitch) - firstMidi;
                    if (!draft.instances) draft.instances = [];
                    draft.instances.push({ id: newInstId, groupId: newGroupId, type: 'phrases', stepOffset, pitchOffset });
                    localItem.notes.forEach(gn => {
                        draft.notes.push({
                            ...gn,
                            step: Math.max(0, gn.step + stepOffset),
                            pitch: Note.fromMidi(Note.midi(gn.pitch) + pitchOffset) || gn.pitch,
                            groupId: newGroupId,
                            instanceId: newInstId,
                            groupNoteId: gn.groupNoteId
                        });
                    });
                });
                syncGhostGroups();
                pianoRoll.setNotes(state.notes);
                updateAnalysisOverlay(`Added Factory Phrase: ${item.name}`);
                return;
            }
        }

        if (libType === 'multiCollections') {
            const multi = state.multiCollections.find(m => String(m.id) === String(id));
            if (multi) {
                updateState(draft => {
                    const newBaseId = Date.now();
                    const minStep = Math.min(...multi.notes.map(n => n.step));
                    const firstNote = [...(multi.notes || [])].sort((a,b) => a.step - b.step)[0];
                    const firstMidi = firstNote ? Note.midi(firstNote.pitch) : 60;
                    
                    const stepOffset = quantizeStep(dropStep - minStep, pianoRoll.snap);
                    const pitchOffset = Note.midi(dropPitch) - firstMidi;

                    // Remap notes to new scale if needed (Task 325)
                    let notesToDrop = JSON.parse(JSON.stringify(multi.notes));
                    if (multi.sourceScale && multi.sourceScale !== state.scale) {
                        notesToDrop = remapScale(notesToDrop, multi.sourceScale, state.scale);
                    }

                    // 1. Re-instantiate constituent collections (Phrases, Melodies, etc.)
                    const idMap = new Map(); // oldGroupId -> newGroupId
                    const instMap = new Map(); // oldInstId -> newInstId

                    if (multi.constituentGroups) {
                        multi.constituentGroups.forEach(cg => {
                            const newGId = newBaseId + Math.floor(Math.random() * 100000);
                            idMap.set(cg.id, newGId);
                            draft[cg.type].push({ ...cg, id: newGId, notes: cg.notes.map(n => ({...n, groupNoteId: 'n_'+Math.random().toString(36).substr(2,9)})) });
                        });
                    }

                    // 2. Add sequence notes and map their memberships
                    notesToDrop.forEach((n, idx) => {
                        const newNote = { ...n };
                        newNote.step = Math.max(0, n.step + stepOffset);
                        newNote.pitch = Note.fromMidi(Note.midi(n.pitch) + pitchOffset) || n.pitch;
                        
                        // Remap group IDs
                        if (newNote.groupId && idMap.has(newNote.groupId)) {
                            if (!instMap.has(newNote.instanceId)) {
                                instMap.set(newNote.instanceId, newBaseId + idx + 200000);
                            }
                            newNote.groupId = idMap.get(newNote.groupId);
                            newNote.instanceId = instMap.get(newNote.instanceId);
                        }
                        
                        if (newNote.memberships) {
                            newNote.memberships.forEach(m => {
                                if (idMap.has(m.groupId)) {
                                    if (!instMap.has(m.instanceId)) {
                                        instMap.set(m.instanceId, newBaseId + idx + 300000);
                                    }
                                    m.groupId = idMap.get(m.groupId);
                                    m.instanceId = instMap.get(m.instanceId);
                                }
                            });
                        }

                        draft.notes.push(newNote);
                    });

                    // 3. Re-instantiate instances metadata
                    if (multi.constituentInstances) {
                        multi.constituentInstances.forEach(ci => {
                            const newInstId = instMap.get(ci.id);
                            if (newInstId) {
                                draft.instances.push({
                                    ...ci,
                                    id: newInstId,
                                    groupId: idMap.get(ci.groupId),
                                    stepOffset: (ci.stepOffset || 0) + stepOffset,
                                    pitchOffset: (ci.pitchOffset || 0) + pitchOffset
                                });
                            }
                        });
                    }
                });
                syncGhostGroups();
                pianoRoll.setNotes(state.notes);
                updateAnalysisOverlay(`Dropped Multi-Collection: ${multi.name}`);
                return;
            }
        }

        if (libType === 'drumPatterns') {
            const pattern = DRUM_PRESETS.find(p => String(p.id) === String(id)) || state.drumPatterns.find(p => String(p.id) === String(id));
            if (pattern) {
                updateState(draft => {
                    const newGroupId = Date.now();
                    const newInstId = newGroupId + 1;
                    const color = '#4ade80';
                    
                    const patternNotes = [];
                    pattern.grid.forEach((row, pIdx) => {
                        row.forEach((active, s) => {
                            if (active) patternNotes.push({ 
                                step: s, 
                                pitch: Note.fromMidi(drumSeq.pitches[pIdx]), 
                                duration: 1, 
                                type: 'drums',
                                groupNoteId: `dn_${pIdx}_${s}`
                            });
                        });
                    });

                    const localItem = {
                        id: newGroupId,
                        name: pattern.name,
                        notes: patternNotes,
                        color: color,
                        showGhost: true
                    };
                    if (!draft.drumPatterns) draft.drumPatterns = [];
                    // We treat the "instanced" version as a standalone collection to use existing ghost logic
                    // but we put it in 'phrases' for ghost box rendering compatibility if needed, 
                    // or just ensure drumPatterns is supported by getGroupType.
                    draft.drumPatterns.push(localItem);

                    const stepOffset = quantizeStep(dropStep, pianoRoll.snap);
                    
                    // Task Fix: Drum patterns use specific MIDI mapping (36-49). 
                    // Force pitchOffset to 0 to ensure Kick/Snare rows remain correct regardless of drop Y.
                    const pitchOffset = 0; 

                    if (!draft.instances) draft.instances = [];
                    draft.instances.push({ id: newInstId, groupId: newGroupId, type: 'drumPatterns', stepOffset, pitchOffset });

                    patternNotes.forEach(gn => {
                        draft.notes.push({
                            ...gn,
                            step: gn.step + stepOffset,
                            pitch: gn.pitch, // Fixed pitches for drums
                            groupId: newGroupId,
                            instanceId: newInstId,
                            groupNoteId: gn.groupNoteId
                        });
                    });
                });
                syncGhostGroups();
                pianoRoll.setNotes(state.notes);
                updateAnalysisOverlay("Drum Clip added to canvas");
                return;
            }
        }

        if (libType === 'globalLibrary') {
            item = globalLocalLibrary.find(i => i.id === id);
            if (item) {
                // If it's from global, we definitely create a local standalone group
                updateState(draft => {
                    const newGroupId = Date.now();
                    const newInstId = newGroupId + 1;
                    const color = item.color || '#c5a059';
                    
                    const localItem = {
                        id: newGroupId,
                        name: item.name,
                        notes: item.notes.map(n => ({...n, groupNoteId: 'n_'+Math.random().toString(36).substr(2,9)})),
                        color: color,
                        showGhost: true
                    };
                    draft.phrases.push(localItem);

                    const minStep = Math.min(...localItem.notes.map(n => n.step));
                    const firstMidi = Note.midi(localItem.notes[0].pitch);
                    
                    const stepOffset = quantizeStep(dropStep - minStep, pianoRoll.snap);
                    const pitchOffset = Note.midi(dropPitch) - firstMidi;

                    if (!draft.instances) draft.instances = [];
                    draft.instances.push({ id: newInstId, groupId: newGroupId, type: 'phrases', stepOffset, pitchOffset });

                    localItem.notes.forEach(gn => {
                        draft.notes.push({
                            ...gn,
                            step: Math.max(0, gn.step + stepOffset),
                            pitch: Note.fromMidi(Note.midi(gn.pitch) + pitchOffset) || gn.pitch,
                            groupId: newGroupId,
                            instanceId: newInstId,
                            groupNoteId: gn.groupNoteId
                        });
                    });
                });
                updateAnalysisOverlay("Cloud Motif added as standalone group");
            }
        } else {
            if (!list) return;
            item = list.find(i => i.id === id);
            
            if (item) {
                // Dragging from local library tabs now ALWAYS creates a new standalone collection (standalone group)
                updateState(draft => {
                    const newGroupId = Date.now();
                    const newInstId = newGroupId + 1;
                    
                    const standaloneItem = { 
                        ...item, 
                        id: newGroupId, 
                        name: item.name + " (Copy)",
                        notes: item.notes.map(n => ({...n, groupNoteId: 'n_'+Math.random().toString(36).substr(2,9)})) 
                    };
                    draft[libType].push(standaloneItem);
                    
                    const minStep = Math.min(...standaloneItem.notes.map(n => n.step));
                    const firstMidi = Note.midi(standaloneItem.notes[0].pitch);
                    
                    const stepOffset = quantizeStep(dropStep - minStep, pianoRoll.snap);
                    const pitchOffset = Note.midi(dropPitch) - firstMidi;

                    if (!draft.instances) draft.instances = [];
                    draft.instances.push({ id: newInstId, groupId: newGroupId, type: libType, stepOffset, pitchOffset });

                    standaloneItem.notes.forEach(gn => {
                        const newNote = {
                            ...gn,
                            step: Math.max(0, gn.step + stepOffset),
                            pitch: Note.fromMidi(Note.midi(gn.pitch) + pitchOffset) || gn.pitch,
                            groupId: newGroupId,
                            instanceId: newInstId,
                            groupNoteId: gn.groupNoteId
                        };
                        if (libType === 'tuningGroups' && item.tuning) newNote.tuningGroup = newGroupId;
                        draft.notes.push(newNote);
                    });
                });
            }
        }

        pianoRoll.setNotes(state.notes);
        syncGhostGroups();
        syncPlayback();
        
        // Task 203: Immediate Tab Update
        if (libType === 'drumPatterns') renderDrumLibrary();
        else renderLibrary(libType);
        
        updateAnalysisOverlay(`Added ${item.name || 'Drum Pattern'} to canvas`);
    },
    onUnfoldRequired: () => {
        updateState(draft => { draft.globalScale = '12-tone'; });
        document.getElementById('global-scale-select').value = '12-tone';
        pianoRoll.setGlobalScale('12-tone');
        ui.updateMelodyModeDropdown('12-tone', state.scale);
        updateAnalysisOverlay("Auto-unfolded to 12-tone to show chromatic notes");
    },
    onSingletonLabelClicked: (ghost) => {
        // Task 367: Focus Singleton collection in tab
        focusCollectionInTab(ghost.id, ghost.type);
        updateAnalysisOverlay(`Focused library item: ${ghost.type}`);
    },
    onDisambiguateRequired: (overlappingGhosts, screenX, screenY, forMenu = false) => {
        // Phase 62 Task 365
        showGhostDisambiguationModal(overlappingGhosts, screenX, screenY, forMenu);
    },
    onChange: (notes) => {
        // Real-Time Pedagogy & Unified Constraints (Remediation 12.9, 12.11)
        if (state.courseMode) {
            let allErrors = [];
            // Validate all notes for full violations panel (Task 66)
            notes.forEach(n => {
                const errs = validateNote(n, { ...state, notes });
                allErrors.push(...errs);
            });
            ui.updateViolationsPanel(allErrors);
            
            if (allErrors.length > 0) {
                ui.updateAnalysisOverlay("Rule Infractions Detected!", true);
            }
        } else {
            ui.updateViolationsPanel([]);
        }

        const newState = updateState(draft => {
            draft.notes = notes;
        });
        pianoRoll.setNotes(newState.notes);
        syncPlayback();
    },
    onPreview: (pitch, type = 'melody') => {
        audioEngine.ensureSelectedInstrument(type)
            .then(() => audioEngine.playNote(pitch, "8n", Tone.now(), type))
            .catch(error => console.warn(`[audio] Preview instrument restore failed for ${type}:`, error));
    },
    onZoomChange: (zoom) => {
        const zoomSelect = document.getElementById('zoom-select');
        let closestDist = Infinity;
        let closestVal = "1";
        Array.from(zoomSelect.options).forEach(opt => {
            const dist = Math.abs(parseFloat(opt.value) - zoom);
            if (dist < closestDist) {
                closestDist = dist;
                closestVal = opt.value;
            }
        });
        zoomSelect.value = closestVal;
        // Ensure analysis labels re-align to new grid width
        updateHarmonicAnalysis();
    },
    onNodePlacedOnNote: (note) => {
        const coord = getNoteCoordKey(note);
        if (state.spatialNodes.some(sn => sn.noteCoord === coord)) {
            updateAnalysisOverlay("Note already has a node", true);
            return;
        }
        const newNodeId = 'snode_' + Date.now();
        updateState(draft => {
            const autoParent = (state.spatialAutoChain && state.lastPlacedNodeId) ? state.lastPlacedNodeId : null;
            const newNode = {
                id: newNodeId,
                noteCoord: coord,
                parentId: autoParent && !wouldCreateSpatialCycle(draft.spatialNodes, autoParent, newNodeId) ? autoParent : null,
                color: '#' + Math.floor(Math.random()*16777215).toString(16).padStart(6, '0')
            };
            draft.spatialNodes.push(newNode);
            draft.lastPlacedNodeId = newNodeId;
        }, true);
        updateAnalysisOverlay("Node placed" + (state.spatialAutoChain ? " and linked" : ""));
    },
    onNodeToNodeLinked: (parentNote, childNote) => {
        const parentCoord = getNoteCoordKey(parentNote);
        const childCoord = getNoteCoordKey(childNote);
        let cyclePrevented = false;
        updateState(draft => {
            let parentNode = draft.spatialNodes.find(n => n.noteCoord === parentCoord);
            let childNode = draft.spatialNodes.find(n => n.noteCoord === childCoord);
            
            if (!childNode) {
                childNode = {
                    id: 'snode_' + Date.now(),
                    noteCoord: childCoord,
                    parentId: null,
                    color: '#' + Math.floor(Math.random()*16777215).toString(16).padStart(6, '0')
                };
                draft.spatialNodes.push(childNode);
            }

            if (parentNode && childNode && parentNode.id !== childNode.id) {
                // Binaural cycle detection: reject if childNode already sits in the
                // parent chain, which would create a circular inheritance loop and
                // crash the recursive color resolver (Phase 83 / Logic Flaw Registry).
                const safe = !wouldCreateSpatialCycle(draft.spatialNodes, parentNode.id, childNode.id);
                if (safe) {
                    childNode.parentId = parentNode.id;
                } else {
                    cyclePrevented = true;
                }
            }
        }, true);
        if (cyclePrevented) updateAnalysisOverlay("Link rejected: circular spatial route");
        else updateAnalysisOverlay("Nodes connected");
    },
    onNodeUnlinked: (note) => {
        const coord = getNoteCoordKey(note);
        updateState(draft => {
            const node = draft.spatialNodes.find(n => n.noteCoord === coord);
            if (node) node.parentId = null;
        }, true);
        updateAnalysisOverlay("Node disconnected");
    },
    onNodeDelete: (nodeId) => {
        updateState(draft => {
            draft.spatialNodes = draft.spatialNodes.filter(n => n.id !== nodeId);
            draft.spatialNodes.forEach(n => {
                if (n.parentId === nodeId) n.parentId = null;
            });
        }, true);
        updateAnalysisOverlay("Node Deleted");
    },
    onSelectNote: (options = {}) => {
        if (options.finishPicking) {
            setPickingMode(false);
            updateAnalysisOverlay("Picking Mode Finished");
            return;
        }
        const inspector = document.getElementById('property-inspector');

        // Task 1 Refined: Open inspector only if the specific tool is active
        const isInspectorTool = pianoRoll.tool === 'inspect';
        if (!isInspectorTool && !pickingMode.active) {
            inspector.classList.add('hidden');
            return;
        }

        if (pickingMode.active && pianoRoll.lastClickedNote) {
            const note = pianoRoll.lastClickedNote;
            const targetGid = pickingMode.groupId;
            const targetInstId = pickingMode.instanceId;
            const groupType = pickingMode.type;

            if (pickingMode.mode === 'add') {
                const actualNote = state.notes.find(n => stepsEqual(n.step, note.step) && n.pitch === note.pitch && n.type === note.type);
                if (actualNote && pianoRoll.onNoteAdded) {
                    pianoRoll.onNoteAdded({ ...actualNote, groupId: targetGid, instanceId: targetInstId });
                }
                updateAnalysisOverlay("Note added & propagated");
            } else {
                updateState(draft => {
                    // Locate the clicked note in the current draft state
                    const dn = draft.notes.find(n => stepsEqual(n.step, note.step) && n.pitch === note.pitch && n.type === note.type);
                    if (dn) {
                        const targetGnid = (String(dn.groupId) === String(targetGid)) ? dn.groupNoteId : 
                                         (dn.memberships && dn.memberships.find(m => String(m.groupId) === String(targetGid))?.groupNoteId);
                        
                        if (!targetGnid) return;

                        const libType = groupType || getGroupType(targetGid, draft);
                        if (!libType) return;
                        
                        const group = draft[libType].find(g => String(g.id) === String(targetGid));
                        if (!group) return;

                        // Track original position from the canonical collection definition
                        const canonicalNote = group.notes.find(gn => gn.groupNoteId === targetGnid);
                        const hasHistory = !!canonicalNote;
                        const origStep = hasHistory ? canonicalNote.step : null;
                        const origPitch = hasHistory ? canonicalNote.pitch : null;

                        // 1. Remove the note from the group's canonical definition
                        group.notes = group.notes.filter(gn => gn.groupNoteId !== targetGnid);

                        // 2. Process all occurrences of this grouped note in the sequence
                        draft.notes = draft.notes.filter(other => {
                            const isPrimaryMatch = (other.groupNoteId === targetGnid && String(other.groupId) === String(targetGid));
                            const memberIdx = other.memberships ? other.memberships.findIndex(m => m.groupNoteId === targetGnid && String(m.groupId) === String(targetGid)) : -1;
                            const isMemberMatch = memberIdx !== -1;

                            if (!isPrimaryMatch && !isMemberMatch) return true;

                            // If this is the specific instance we clicked, keep it as the standalone detached note
                            if (other === dn) {
                                if (hasHistory) {
                                    // Move to original coordinates relative to the collection definition
                                    other.step = origStep;
                                    other.pitch = origPitch;
                                }
                                
                                // Strip group association metadata
                                if (isPrimaryMatch) {
                                    delete other.groupId; delete other.instanceId; delete other.groupNoteId;
                                } else {
                                    other.memberships.splice(memberIdx, 1);
                                }
                                return true;
                            } else {
                                // For other instances of the same grouped note: remove from this group
                                if (isPrimaryMatch) {
                                    // Promote next membership if available, else remove note
                                    if (other.memberships && other.memberships.length > 0) {
                                        const next = other.memberships.shift();
                                        other.groupId = next.groupId;
                                        other.instanceId = next.instanceId;
                                        other.groupNoteId = next.groupNoteId;
                                        return true;
                                    }
                                    return false; 
                                } else {
                                    // Remove membership from this specific group
                                    other.memberships.splice(memberIdx, 1);
                                    return true;
                                }
                            }
                        });
                    }
                });
                
                pianoRoll.selectedNotes = pianoRoll.selectedNotes.filter(sn => 
                    !(stepsEqual(sn.step, note.step) && sn.pitch === note.pitch && sn.type === note.type)
                );
                updateAnalysisOverlay("Note removed to original position & instances cleaned");
            }
            
            pianoRoll.setNotes(state.notes);
            recalculateGhostBounds();
            renderLibrary(groupType || getGroupType(targetGid));
            pianoRoll.lastClickedNote = null;
            return;
        }

        if (pianoRoll.selectedNotes.length === 0) {
            document.getElementById('ghost-context-menu')?.classList.add('hidden');
        }
        
        // Task refinement: Update library highlights when selection changes
        const activeTab = document.querySelector('.tab-btn.active')?.dataset.tab;
        if (activeTab === 'phrases' || activeTab === 'melodies' || activeTab === 'tunings' || activeTab === 'multis') {
            renderLibrary(activeTab === 'tunings' ? 'tuningGroups' : (activeTab === 'multis' ? 'multiCollections' : activeTab));
        }
        if (!options.hideInspector && pianoRoll.tool === 'inspect' && pianoRoll.selectedNotes.length === 1) {
            const note = pianoRoll.selectedNotes[0];

            inspector.classList.remove('hidden');

            // Prevent interaction bubbling to canvas while using properties
            inspector.onmousedown = (e) => e.stopPropagation();
            inspector.ontouchstart = (e) => e.stopPropagation();
            inspector.onwheel = (e) => e.stopPropagation();

            document.getElementById('prop-track').value = note.type;
            document.getElementById('prop-pitch').value = note.pitch;
            document.getElementById('prop-step').value = note.step;
            document.getElementById('prop-dur').value = note.duration;
            document.getElementById('prop-velocity').value = (note.velocity || 1).toFixed(2);
            document.getElementById('prop-wt-morph').value = (note.wavetableMorph || 0).toFixed(2);
            
            // Task 80 & 331: Binaural Override UI Sync with Inheritance
            let spatial = note.spatial || { enabled: false, x: 0, y: 0, z: 1 };
            
            // Task 331: If linked to a node, populate UI from node
            if (note.spatialNodeId) {
                const node = state.spatialNodes.find(n => n.id === note.spatialNodeId);
                if (node) {
                    spatial = { ...spatial, x: node.x, y: node.y, z: node.z, inherited: true };
                }
            }

            const spatialEnable = document.getElementById('prop-spatial-enable');
            const spatialCont = document.getElementById('spatial-controls');
            spatialEnable.checked = spatial.enabled;
            spatialCont.style.opacity = spatial.enabled ? '1' : '0.5';
            spatialCont.style.pointerEvents = spatial.enabled ? 'auto' : 'none';
            
            document.getElementById('prop-spatial-x').value = spatial.x;
            document.getElementById('prop-spatial-x-num').value = spatial.x;
            document.getElementById('prop-spatial-y').value = spatial.y;
            document.getElementById('prop-spatial-y-num').value = spatial.y;
            document.getElementById('prop-spatial-z').value = spatial.z;
            document.getElementById('prop-spatial-z-num').value = spatial.z;

            if (spatial.inherited) {
                document.getElementById('spatial-controls').style.border = '1px solid var(--accent-gold)';
                updateAnalysisOverlay("Showing inherited spatial data from Node");
            } else {
                document.getElementById('spatial-controls').style.border = 'none';
            }

            inspector.dataset.activeNoteStr = JSON.stringify(note);

            // Task 140: CSS Anchor Positioning (Reverted to dynamic JS for compatibility)
            const noteX = (note.step * pianoRoll.colWidth - pianoRoll.panX + pianoRoll.keysWidth);
            const midi = Tone.Frequency(note.pitch).toMidi();
            const rowIndex = pianoRoll.getRowFromMidi(midi);
            const noteY = (rowIndex * pianoRoll.rowHeight - pianoRoll.panY);

            inspector.style.positionAnchor = ''; // Clear anchor if it was set
            
            // Use explicit positioning and viewport clamping
            // Task Fix: Offset inspector below the note to avoid obscuring floating labels above it (Req 1)
            const nw = (note.duration * pianoRoll.colWidth);
            let leftPos = noteX;
            let topPos = noteY + pianoRoll.rowHeight + 10;
            
            // Apply initial position so it renders and we can measure it
            inspector.style.left = `${leftPos}px`;
            inspector.style.top = `${topPos}px`;
            
            // Group Management (Task 162)
            const groupsContainer = document.getElementById('prop-groups-list');

            // Fix 4: AI Suggest Button (Static binding instead of dynamic creation)
            const aiBtn = document.getElementById('btn-prop-ai-suggest');
            if (aiBtn) {
                aiBtn.onclick = (e) => {
                    e.stopPropagation();
                    const suggestion = suggestVoiceLeading(note, state.notes, state.globalScale, state.harmonyStyle);
                    if (suggestion) {
                        document.getElementById('prop-pitch').value = suggestion;
                        applyInspectorChanges();
                        updateAnalysisOverlay(`AI Suggestion: ${suggestion}`);
                    } else {
                        updateAnalysisOverlay("No clear suggestion found", true);
                    }
                };
            }

            if (groupsContainer) {
                groupsContainer.innerHTML = '';
                const overlaps = (pianoRoll.ghostGroups || []).filter(g => {
                    return note.step >= g.startStep && note.step < g.endStep &&
                           Note.midi(note.pitch) >= g.minMidi && Note.midi(note.pitch) <= g.maxMidi;
                });
                overlaps.forEach(g => {
                    const groupItem = state[g.type].find(gi => gi.id === g.id);
                    if (!groupItem) return;
                    const inGroup = (String(note.groupId) === String(g.id) && String(note.instanceId) === String(g.instanceId)) ||
                                    (note.memberships && note.memberships.some(m => String(m.groupId) === String(g.id) && String(m.instanceId) === String(g.instanceId)));

                    const btn = document.createElement('button');
                    btn.className = 'secondary-btn';
                    btn.style.fontSize = '0.6rem';
                    btn.style.padding = '2px 5px';
                    btn.innerText = inGroup ? `Remove from ${groupItem.name}` : `Add to ${groupItem.name}`;
                    btn.onclick = () => {
                        if (inGroup) {
                            updateState(draft => {
                                const draftNote = draft.notes.find(n => stepsEqual(n.step, note.step) && n.pitch === note.pitch && n.type === note.type);
                                if (draftNote) {
                                    const targetGnid = (String(draftNote.groupId) === String(g.id)) ? draftNote.groupNoteId : 
                                                     (draftNote.memberships && draftNote.memberships.find(m => String(m.groupId) === String(g.id))?.groupNoteId);
                                    
                                    if (targetGnid) {
                                        const groupType = getGroupType(g.id, draft);
                                        if (groupType) {
                                            const group = draft[groupType].find(gr => String(gr.id) === String(g.id));
                                            if (group) group.notes = group.notes.filter(gn => gn.groupNoteId !== targetGnid);
                                        }

                                        draft.notes = draft.notes.filter(other => {
                                            const isMember = (other.groupNoteId === targetGnid) || 
                                                           (other.memberships && other.memberships.some(m => m.groupNoteId === targetGnid));
                                            if (!isMember) return true;

                                            const isCurrentInst = (String(other.instanceId) === String(g.instanceId)) ||
                                                                 (other.memberships && other.memberships.some(m => String(m.instanceId) === String(g.instanceId)));

                                            if (isCurrentInst) {
                                                if (other.groupNoteId === targetGnid) {
                                                    delete other.groupId; delete other.instanceId; delete other.groupNoteId;
                                                }
                                                if (other.memberships) {
                                                    other.memberships = other.memberships.filter(m => m.groupNoteId !== targetGnid);
                                                }
                                                return true;
                                            } else {
                                                if (other.groupNoteId === targetGnid) {
                                                    if (other.memberships && other.memberships.length > 0) {
                                                        const next = other.memberships.shift();
                                                        other.groupId = next.groupId;
                                                        other.instanceId = next.instanceId;
                                                        other.groupNoteId = next.groupNoteId;
                                                        return true;
                                                    }
                                                    return false; 
                                                } else {
                                                    other.memberships = other.memberships.filter(m => m.groupNoteId !== targetGnid);
                                                    return true;
                                                }
                                            }
                                        });
                                    }
                                }
                            });
                            recalculateGhostBounds(g.instanceId);
                            renderLibrary(getGroupType(g.id));
                        } else {
                            const draftNote = state.notes.find(n => stepsEqual(n.step, note.step) && n.pitch === note.pitch && n.type === note.type);
                            if (pianoRoll.onNoteAdded && draftNote) {
                                // Explicitly passing the targeted IDs for this membership
                                pianoRoll.onNoteAdded({ ...draftNote, groupId: g.id, instanceId: g.instanceId });
                            }
                        }
                        pianoRoll.setNotes(state.notes);
                        pianoRoll.onSelectNote();
                    };
                    groupsContainer.appendChild(btn);
                });
            }

            requestAnimationFrame(() => {
                const rect = inspector.getBoundingClientRect();
                const parentRect = pianoRoll.canvas.parentElement.getBoundingClientRect();
                
                if (leftPos + rect.width > parentRect.width) {
                    // Flip to left of note if no space on right
                    leftPos = noteX - rect.width - 10;
                }
                if (leftPos < 0) leftPos = 10;

                if (topPos + rect.height > parentRect.height) {
                    topPos = noteY - rect.height - 10; // Flip above note if no space below
                }
                if (topPos < 0) topPos = 10;
                
                inspector.style.left = `${leftPos}px`;
                inspector.style.top = `${topPos}px`;
            });
        } else {
            inspector.classList.add('hidden');
            inspector.dataset.activeNoteStr = "";
        }
    }
});

// Task 65: History Throttler
let mixerThrottler = null;
function throttledUpdateState(recipe) {
    if (mixerThrottler) clearTimeout(mixerThrottler);
    mixerThrottler = setTimeout(() => {
        updateState(recipe);
        mixerThrottler = null;
        updateHarmonicAnalysis();
    }, 100);
}

// Task 292: Analysis Strip Logic
let analysisThrottler = null;

function syncAnalysisScroll() {
    const container = document.getElementById('analysis-labels-container');
    if (container && pianoRoll) {
        // Use translate3d for hardware acceleration
        // The container scrolls by -panX. Since its parent (viewport) starts at left=0 (relative to left sidebar)
        // we just translate it.
        container.style.transform = `translate3d(${-pianoRoll.panX}px, 0, 0)`;
    }
}

function updateHarmonicAnalysis() {
    if (analysisThrottler) clearTimeout(analysisThrottler);
    analysisThrottler = setTimeout(() => {
        const container = document.getElementById('analysis-labels-container');
        if (!container) return;
        container.innerHTML = '';
        
        if (!state || !state.notes || state.notes.length === 0) {
            analysisThrottler = null;
            return;
        }

        // Sample every beat (4 steps) for performance
        const lastStep = Math.max(...state.notes.map(n => n.step + n.duration));
        const colWidth = pianoRoll.colWidth;
        
        for (let s = 0; s < lastStep; s += 4) {
            const notesAt = state.notes.filter(n => n.step <= s && (n.step + n.duration) > s && n.type !== 'drums');
            if (notesAt.length > 0) {
                const scaleToUse = state.globalScale !== '12-tone' ? state.globalScale : (state.scale || 'C major');
                const labelText = analyzeHarmonyAtStep(notesAt, scaleToUse);
                if (labelText) {
                    const label = document.createElement('div');
                    label.className = 'analysis-label';
                    label.innerText = labelText;
                    // Position absolutely within the container; container transform handles panning.
                    label.style.left = `${s * colWidth}px`;
                    container.appendChild(label);
                }
            }
        }
        syncAnalysisScroll();
        analysisThrottler = null;
    }, 200);
}

// Intercept scroll/pan to update analysis strip
const originalPianoRollResize = pianoRoll.resize.bind(pianoRoll);
pianoRoll.resize = () => {
    originalPianoRollResize();
    updateHarmonicAnalysis();
};

let inspectorThrottler = null;
function applyInspectorChanges() {
    const inspector = document.getElementById('property-inspector');
    if (inspector.classList.contains('hidden') || !inspector.dataset.activeNoteStr) return;
    
    const newTrack = document.getElementById('prop-track').value;
    const newPitch = document.getElementById('prop-pitch').value;
    const newStep = parseFloat(document.getElementById('prop-step').value);
    const newDur = parseFloat(document.getElementById('prop-dur').value);
    const newVel = parseFloat(document.getElementById('prop-velocity').value);
    const newMorph = parseFloat(document.getElementById('prop-wt-morph').value);
    
    const spatialEnabled = document.getElementById('prop-spatial-enable').checked;
    const spatialX = parseFloat(document.getElementById('prop-spatial-x').value);
    const spatialY = parseFloat(document.getElementById('prop-spatial-y').value);
    const spatialZ = parseFloat(document.getElementById('prop-spatial-z').value);

    // Immediate UI update for the spatial controls panel
    const spatialCont = document.getElementById('spatial-controls');
    spatialCont.style.opacity = spatialEnabled ? '1' : '0.5';
    spatialCont.style.pointerEvents = spatialEnabled ? 'auto' : 'none';

    if (inspectorThrottler) clearTimeout(inspectorThrottler);
    inspectorThrottler = setTimeout(() => {
        const initialStates = pianoRoll.selectedNotes.map(sn => ({...sn}));
        const editedNotes = pianoRoll.selectedNotes.map(sn => {
            const newN = {...sn};
            newN.type = newTrack;
            newN.pitch = newPitch;
            newN.step = newStep;
            newN.duration = newDur;
            newN.velocity = isNaN(newVel) ? 1 : Math.max(0, Math.min(1, newVel));
            newN.wavetableMorph = isNaN(newMorph) ? 0 : Math.max(0, Math.min(1, newMorph));
            newN.spatial = {
                enabled: spatialEnabled,
                x: spatialX,
                y: spatialY,
                z: spatialZ
            };
            return newN;
        });

        if (pianoRoll.onNotesEdited) {
            pianoRoll.onNotesEdited(editedNotes, initialStates);
        }
        
        // Ensure spatial props propagate as well, since onNotesEdited only propagates step/pitch/duration
        updateState(draft => {
            editedNotes.forEach((n, i) => {
                const init = initialStates[i];
                const targetNote = draft.notes.find(dn => 
                    stepsEqual(dn.step, n.step) && 
                    dn.pitch === n.pitch && 
                    dn.type === init.type
                );
                if (targetNote) {
                    targetNote.velocity = n.velocity;
                    targetNote.spatial = n.spatial;
                    targetNote.wavetableMorph = n.wavetableMorph;
                    
                    // Propagate velocity and spatial
                    const memberships = n.memberships ? [...n.memberships] : [];
                    if (n.groupId) memberships.push({ groupId: n.groupId, instanceId: n.instanceId, groupNoteId: n.groupNoteId });

                    memberships.forEach(m => {
                        draft.notes.forEach(other => {
                            const match = (other.groupNoteId === m.groupNoteId && String(other.instanceId) !== String(m.instanceId)) ||
                                         (other.memberships && other.memberships.some(om => om.groupNoteId === m.groupNoteId && String(om.instanceId) !== String(m.instanceId)));
                            if (match) {
                                other.velocity = n.velocity;
                                other.spatial = n.spatial;
                                other.wavetableMorph = n.wavetableMorph;
                            }
                        });
                        
                        // Update canonical group
                        const groupType = getGroupType(m.groupId, draft);
                        if (groupType) {
                            const group = draft[groupType].find(g => String(g.id) === String(m.groupId));
                            if (group) {
                                const gn = group.notes.find(gNote => gNote.groupNoteId === m.groupNoteId);
                                if (gn) {
                                    gn.velocity = n.velocity;
                                    gn.spatial = n.spatial;
                                    gn.wavetableMorph = n.wavetableMorph;
                                }
                            }
                        }
                    });
                }
            });
        });

        pianoRoll.setNotes(state.notes);
        syncPlayback();
        
        if (pianoRoll.selectedNotes.length > 0) {
            const firstSelectedMatch = `${pianoRoll.selectedNotes[0].step}-${pianoRoll.selectedNotes[0].pitch}-${pianoRoll.selectedNotes[0].type}`;
            // Use local cloned notes to avoid frozen Immer objects in the inspector string
            const first = pianoRoll.notes.find(n => `${n.step}-${n.pitch}-${n.type}` === firstSelectedMatch);
            if (first) inspector.dataset.activeNoteStr = JSON.stringify(first);
        }
    }, 100);
}

// Inspector Event Listeners
['prop-track', 'prop-pitch', 'prop-step', 'prop-dur', 'prop-velocity', 'prop-wt-morph', 'prop-spatial-enable', 'prop-spatial-x', 'prop-spatial-y', 'prop-spatial-z'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('change', applyInspectorChanges);
});

document.getElementById('prop-delete')?.addEventListener('click', () => {
    if (pianoRoll.selectedNotes.length > 0) {
        const notesToDelete = [...pianoRoll.selectedNotes];
        
        if (pianoRoll.onNotesDeleted) {
            pianoRoll.onNotesDeleted(notesToDelete);
        }

        pianoRoll.selectedNotes = [];
        pianoRoll.onSelectNote({ hideInspector: true });
        updateAnalysisOverlay("Note Deleted");
    }
});

// Spatial num input sync
['x', 'y', 'z'].forEach(dim => {
    const slider = document.getElementById(`prop-spatial-${dim}`);
    const num = document.getElementById(`prop-spatial-${dim}-num`);
    slider.addEventListener('input', () => { num.value = slider.value; applyInspectorChanges(); });
    num.addEventListener('input', () => { slider.value = num.value; applyInspectorChanges(); });
});

document.getElementById('zoom-select').addEventListener('change', (e) => {
    pianoRoll.setZoom(parseFloat(e.target.value));
});

document.getElementById('btn-toggle-course').addEventListener('click', (e) => {
    updateState(draft => {
        draft.courseMode = !draft.courseMode;
    }, false);
    e.target.innerText = `Course: ${state.courseMode ? 'ON' : 'OFF'}`;
    e.target.style.borderColor = state.courseMode ? 'var(--accent-gold)' : '#555';
    updateAnalysisOverlay(state.courseMode ? "Course Mode: Analysis Active" : "Course Mode Disabled");
});

document.getElementById('check-voice-crossing').addEventListener('change', (e) => {
    updateState(draft => {
        draft.checkVoiceCrossing = e.target.checked;
    }, false);
    updateAnalysisOverlay(state.checkVoiceCrossing ? "Voice Crossing Check Enabled" : "Voice Crossing Check Disabled");
});

document.getElementById('check-lock-harmony')?.addEventListener('change', (e) => {
    updateState(draft => {
        draft.lockExistingHarmony = e.target.checked;
    }, false);
    updateAnalysisOverlay(state.lockExistingHarmony ? "Incremental Harmony (Gaps Only)" : "Harmonization: Overwrite Mode");
});

document.getElementById('check-use-flats').addEventListener('change', (e) => {
    updateState(draft => {
        draft.useFlats = e.target.checked;
    }, false);
    pianoRoll.useFlats = state.useFlats;
    pianoRoll.bgNeedsUpdate = true;
    pianoRoll.triggerRedraw();
    updateAnalysisOverlay(state.useFlats ? "Enharmonics: Flats" : "Enharmonics: Sharps");
});

document.getElementById('snap-select').addEventListener('change', (e) => {
    pianoRoll.setSnap(parseFloat(e.target.value));
});

document.getElementById('automation-select').addEventListener('change', (e) => {
    pianoRoll.automationTarget = e.target.value;
    pianoRoll.triggerRedraw();
});

document.getElementById('check-show-labels').addEventListener('change', (e) => {
    updateState(draft => {
        draft.showChordLabels = e.target.checked;
    }, false);
    pianoRoll.showChordLabels = state.showChordLabels;
    pianoRoll.triggerRedraw();
    // Sync strip visibility with chord label toggle
    updateHarmonicAnalysis();
});

document.getElementById('chord-label-mode')?.addEventListener('change', (e) => {
    updateState(draft => {
        draft.chordLabelMode = e.target.value;
    });
    pianoRoll.chordLabelMode = state.chordLabelMode;
    pianoRoll.triggerRedraw();
});

document.getElementById('chord-respell-select').addEventListener('change', (e) => {
    updateState(draft => {
        draft.chordRespell = e.target.value;
    });
    pianoRoll.chordRespell = state.chordRespell;
    pianoRoll.triggerRedraw();
});

document.getElementById('check-merge-labels')?.addEventListener('change', (e) => {
    updateState(draft => {
        draft.mergeLabels = e.target.checked;
    }, false);
    pianoRoll.mergeLabels = state.mergeLabels;
    pianoRoll.triggerRedraw();
});

document.getElementById('check-ghost-labels')?.addEventListener('change', (e) => {
    updateState(draft => {
        draft.showGhostLabels = e.target.checked;
    }, false);
    pianoRoll.showGhostLabels = state.showGhostLabels;
    pianoRoll.triggerRedraw();
});

document.getElementById('check-disambiguate')?.addEventListener('change', (e) => {
    updateState(draft => {
        draft.disambiguateOverlaps = e.target.checked;
    }, false);
    pianoRoll.disambiguateOverlaps = state.disambiguateOverlaps;
    updateAnalysisOverlay(state.disambiguateOverlaps ? "Disambiguation Enabled" : "Disambiguation Disabled");
});

/**
 * Phase 80.5: Time-aware / multi-note macros. Returns { initialStates, editedNotes }
 * for the whole selection, or null to let the default per-note transform handle it.
 * These need cross-note context (next note in track, ordering, median velocity).
 */
function applyMacroNotes(macroType, selected, snapState) {
    const TIME_SENSITIVE = ['legato','staccato','tenuto','crescendo','diminuendo',
        'randomize-velocity','arpeggiate','roll','swing','mirror-pitch',
        'compress-velocity','expand-velocity'];
    if (!selected || !selected.length || !TIME_SENSITIVE.includes(macroType)) return null;

    const initialStates = selected.map(n => ({ ...n }));
    const edited = selected.map(n => ({ ...n }));
    const grid = snapState.gridSnap > 0 ? snapState.gridSnap : 0.25;
    const grid8 = 0.5; // eighth-note grid for swing
    const quant = (v, g) => quantizeStep(v, g || grid);
    const clamp01 = v => Math.min(1, Math.max(0.05, v));

    // Time-ordered indices
    const timeSorted = edited.map((n, i) => ({ n, i })).sort((a, b) => a.n.step - b.n.step || a.i - b.i);

    // Next-note-in-track boundary map (built from full note set for legato/tenuto)
    const byTrack = {};
    (snapState.notes || []).forEach(nn => { (byTrack[nn.type] = byTrack[nn.type] || []).push(nn); });
    Object.keys(byTrack).forEach(t => byTrack[t].sort((a, b) => a.step - b.step));
    const nextInTrack = (n) => {
        const arr = byTrack[n.type] || [];
        return arr.find(nt => nt !== n && nt.step >= n.step + n.duration - 0.0001 &&
            !(nt.step === n.step && nt.pitch === n.pitch)) || null;
    };

    if (macroType === 'legato' || macroType === 'staccato' || macroType === 'tenuto') {
        edited.forEach(n => {
            if (macroType === 'staccato') {
                n.duration = Math.max(0.0625, (n.duration || 0.5) * 0.5);
            } else {
                const next = nextInTrack(n);
                const target = next ? next.step - n.step : null;
                if (target !== null && target > n.duration) {
                    n.duration = macroType === 'legato' ? target : Math.max(n.duration, target * 0.95);
                }
            }
            n.ticks = Math.round(n.step * TICKS_PER_STEP);
            n.durationTicks = Math.round(n.duration * TICKS_PER_STEP);
        });
    } else if (macroType === 'crescendo' || macroType === 'diminuendo') {
        const N = timeSorted.length;
        timeSorted.forEach(({ n, i }, idx) => {
            const t = N === 1 ? 0.5 : idx / (N - 1);
            n.velocity = macroType === 'crescendo' ? clamp01(0.15 + 0.85 * t) : clamp01(1 - 0.85 * t);
        });
    } else if (macroType === 'randomize-velocity') {
        edited.forEach(n => { n.velocity = clamp01((n.velocity || 0.5) + (Math.random() * 2 - 1) * 0.15); });
    } else if (macroType === 'arpeggiate') {
        const arpStep = Math.max(0.0625, grid / 2);
        const groups = {};
        timeSorted.forEach(({ n }, idx) => {
            const key = quant(n.step, grid);
            (groups[key] = groups[key] || []).push(idx);
        });
        Object.values(groups).forEach(indices => {
            indices.forEach((selIdx, k) => {
                const note = edited[selIdx];
                note.step = quant(note.step, grid) + k * arpStep;
                note.ticks = Math.round(note.step * TICKS_PER_STEP);
            });
        });
    } else if (macroType === 'roll') {
        const rStart = Math.min(...edited.map(n => n.step));
        const rEnd = Math.max(...edited.map(n => n.step + n.duration));
        const spacing = Math.max(0.0625, grid / 2);
        edited.forEach((n, k) => {
            n.step = rStart + k * spacing;
            n.duration = Math.max(0.0625, spacing);
            n.ticks = Math.round(n.step * TICKS_PER_STEP);
            n.durationTicks = Math.round(n.duration * TICKS_PER_STEP);
        });
    } else if (macroType === 'swing') {
        const swingAmt = grid8 * 0.6;
        edited.forEach(n => {
            const q8 = Math.round((n.step - 0.0001) / grid8);
            if (Math.abs(n.step - q8 * grid8) < grid8 * 0.5 / 2) {
                if (q8 % 2 === 1) { // off-beat eighths get swung
                    n.step = q8 * grid8 + swingAmt;
                    n.ticks = Math.round(n.step * TICKS_PER_STEP);
                }
            }
        });
    } else if (macroType === 'mirror-pitch') {
        const midis = edited.map(n => Note.midi(n.pitch || 'C4')).filter(m => Number.isFinite(m));
        if (midis.length) {
            const center = (Math.min(...midis) + Math.max(...midis)) / 2;
            edited.forEach(n => {
                const m = Note.midi(n.pitch || 'C4');
                if (Number.isFinite(m)) n.pitch = Note.fromMidi(2 * center - m).note || n.pitch;
            });
        }
    } else if (macroType === 'compress-velocity' || macroType === 'expand-velocity') {
        const vs = edited.map(n => n.velocity || 1).sort((a, b) => a - b);
        const median = vs.length ? vs[Math.floor(vs.length / 2)] : 0.6;
        edited.forEach(n => {
            const dev = (n.velocity || 1) - median;
            n.velocity = clamp01(median + dev * (macroType === 'compress-velocity' ? 0.5 : 1.6));
        });
    }

    return { initialStates, editedNotes: edited };
}

function applyMacro(macroType) {
    // Phase 71: Structural Shifting & Routing Macros
    if (macroType === 'seq-reverse') {
        const maxStep = state.notes.reduce((max, n) => Math.max(max, n.step + n.duration), 0);
        const loopEnd = Math.ceil(maxStep / 16) * 16;
        
        updateState(draft => {
            const oldToNewCoord = new Map();

            draft.notes.forEach(n => {
                const oldCoord = getNoteCoordKey(n);
                n.step = loopEnd - n.step - n.duration;
                if (n.ticks !== undefined) n.ticks = Math.round(n.step * TICKS_PER_STEP);
                oldToNewCoord.set(oldCoord, getNoteCoordKey(n));
            });

            draft.markers.forEach(m => m.step = loopEnd - m.step);
            
            draft.annotations.forEach(a => {
                if (a.step !== undefined) a.step = loopEnd - a.step;
                if (a.targets) {
                    a.targets = a.targets.map(coord => oldToNewCoord.get(coord) || coord);
                }
            });

            draft.spatialNodes.forEach(node => {
                if (oldToNewCoord.has(node.noteCoord)) {
                    node.noteCoord = oldToNewCoord.get(node.noteCoord);
                }
            });

            if (draft.instances) {
                draft.instances.forEach(inst => {
                    if (inst.baseBounds) {
                        const oldStart = inst.baseBounds.startStep;
                        const oldEnd = inst.baseBounds.endStep;
                        inst.baseBounds.startStep = loopEnd - oldEnd;
                        inst.baseBounds.endStep = loopEnd - oldStart;
                    }
                });
            }
        }, true, "Reverse Composition");
        
        pianoRoll.setNotes(state.notes);
        recalculateGhostBounds();
        syncPlayback();
        updateAnalysisOverlay("Composition Reversed (Retrograde)");
        return;
    }

    if (macroType === 'spatial-chain-tracks') {
        updateState(draft => {
            draft.spatialNodes = []; // Clear existing routing
            const tracks = TrackRegistry.getTrackIds();
            
            tracks.forEach(track => {
                const tNotes = draft.notes.filter(n => n.type === track).sort((a,b) => a.step - b.step);
                if (tNotes.length === 0) return;
                
                let prevNodeId = null;
                const trackColor = TrackRegistry.getColor(track);
                
                tNotes.forEach((n, idx) => {
                    const coord = getNoteCoordKey(n);
                    const nodeId = `snode_${track}_${idx}_${Date.now()}`;
                    draft.spatialNodes.push({
                        id: nodeId,
                        noteCoord: coord,
                        parentId: prevNodeId,
                        color: trackColor
                    });
                    prevNodeId = nodeId;
                });
            });
        }, true, "Auto-Chain Spatial Nodes");
        updateAnalysisOverlay("Created per-track binaural node chains");
        return;
    }

    if (macroType === 'spatial-randomize-roots') {
        updateState(draft => {
            const roots = draft.spatialNodes.filter(sn => !sn.parentId);
            roots.forEach(rn => {
                const note = draft.notes.find(n => getNoteCoordKey(n) === rn.noteCoord);
                if (note) {
                    note.spatial = {
                        enabled: true,
                        x: (Math.random() * 2 - 1),
                        y: (Math.random() * 2 - 1),
                        z: (Math.random() * 2)
                    };
                }
            });
        }, true, "Randomize Spatial Roots");
        pianoRoll.setNotes(state.notes);
        updateAnalysisOverlay("Randomized binaural overrides for root nodes");
        return;
    }

    if (macroType.startsWith('shift-all-')) {
        const measures = macroType.endsWith('1m') ? 1 : 2;
        const offsetSteps = measures * 16;
        const offsetTicks = offsetSteps * TICKS_PER_STEP;
        
        updateState(draft => {
            draft.notes.forEach(n => {
                n.step += offsetSteps;
                if (n.ticks !== undefined) n.ticks += offsetTicks;
            });
            draft.markers.forEach(m => m.step += offsetSteps);
            draft.annotations.forEach(a => {
                if (a.step !== undefined) a.step += offsetSteps;
                // Update selection-linked annotation targets
                if (a.targets) {
                    a.targets = a.targets.map(coord => {
                        const parts = coord.split('-');
                        if (parts.length >= 3) {
                            const nt = Math.round(parseFloat(parts[0]) + offsetTicks);
                            return `${nt}-${parts[1]}-${parts[2]}`;
                        }
                        return coord;
                    });
                }
            });
            if (draft.instances) {
                draft.instances.forEach(inst => {
                    if (inst.baseBounds) {
                        inst.baseBounds.startStep += offsetSteps;
                        inst.baseBounds.endStep += offsetSteps;
                    }
                });
            }
            // Reposition Spatial Nodes for Shift All
            if (draft.spatialNodes) {
                draft.spatialNodes.forEach(node => {
                    const parts = node.noteCoord.split('-');
                    if (parts.length >= 3) {
                        const newTicks = Math.round(parseFloat(parts[0]) + offsetTicks);
                        node.noteCoord = `${newTicks}-${parts[1]}-${parts[2]}`;
                    }
                });
            }
        }, true, `Shift All +${measures}m`);
        
        pianoRoll.setNotes(state.notes);
        recalculateGhostBounds();
        syncPlayback();
        updateAnalysisOverlay(`Shifted entire composition right ${measures} measure(s)`);
        return;
    }

    // Phase 54: Spacing and Voicing Macros
    if (['space-drop-2', 'space-drop-3', 'spread-r5', 'spread-37'].includes(macroType)) {
        if (pianoRoll.selectedNotes.length === 0) return;
        const initialStates = pianoRoll.selectedNotes.map(n => ({...n}));
        const editedNotes = pianoRoll.selectedNotes.map(n => ({...n}));
        
        // Group by step for vertical spacing
        const groups = {};
        editedNotes.forEach(n => {
            if (!groups[n.step]) groups[n.step] = [];
            groups[n.step].push(n);
        });

        Object.values(groups).forEach(stack => {
            stack.sort((a,b) => Note.midi(b.pitch) - Note.midi(a.pitch)); // Sort high to low
            
            if (macroType === 'space-drop-2' && stack.length >= 2) {
                stack[1].pitch = Note.transpose(stack[1].pitch, "-8P");
            } else if (macroType === 'space-drop-3' && stack.length >= 3) {
                stack[2].pitch = Note.transpose(stack[2].pitch, "-8P");
            } else if (macroType === 'spread-r5') {
                // Find root and fifth (roughly)
                const midis = stack.map(n => Note.midi(n.pitch));
                const minMidi = Math.min(...midis);
                stack.forEach(n => {
                    const m = Note.midi(n.pitch);
                    const rel = (m - minMidi) % 12;
                    if (rel === 0 || rel === 7) n.pitch = Note.transpose(n.pitch, "-8P");
                });
            } else if (macroType === 'spread-37') {
                const midis = stack.map(n => Note.midi(n.pitch));
                const minMidi = Math.min(...midis);
                stack.forEach(n => {
                    const m = Note.midi(n.pitch);
                    const rel = (m - minMidi) % 12;
                    if (rel === 3 || rel === 4 || rel === 10 || rel === 11) n.pitch = Note.transpose(n.pitch, "-8P");
                });
            }
        });

        if (pianoRoll.onNotesEdited) pianoRoll.onNotesEdited(editedNotes, initialStates);
        updateAnalysisOverlay(`Applied Voicing: ${macroType}`);
        return;
    }

    // Task 301: Visibility Macros
    // Phase 60: Rename Collection Macro
    if (macroType === 'manage-rename') {
        let targetGroupId = state.selectedGhostId;
        let targetType = null;
        
        // If no box selected, try first selected note's group
        if (!targetGroupId && pianoRoll.selectedNotes.length > 0) {
            targetGroupId = pianoRoll.selectedNotes[0].groupId;
        }

        if (!targetGroupId) {
            updateAnalysisOverlay("Select a collection or note within a group to rename", true);
            return;
        }

        targetType = getGroupType(targetGroupId);
        if (!targetType) return;

        const group = state[targetType].find(g => String(g.id) === String(targetGroupId));
        if (!group) return;

        const newName = prompt(`Rename collection "${group.name}" to:`, group.name);
        if (newName && newName !== group.name) {
            updateState(draft => {
                const g = draft[targetType].find(i => String(i.id) === String(targetGroupId));
                if (g) g.name = newName;
            });
            renderLibrary(targetType);
            updateAnalysisOverlay(`Renamed collection to: ${newName}`);
        }
        return;
    }

    if (macroType.startsWith('vis-')) {
        const allTracks = TrackRegistry.getTrackIds();
        
        if (macroType === 'vis-undo') { undoVisibility(); return; }
        if (macroType === 'vis-redo') { redoVisibility(); return; }

        pushVisibilityHistory();
        updateState(draft => {
            if (macroType === 'vis-show-all') {
                if (draft.hiddenTracks instanceof Set) draft.hiddenTracks.clear();
                else draft.hiddenTracks = new Set();
            } else if (macroType === 'vis-show-selected-tracks') {
                const selectedTracks = new Set(pianoRoll.selectedNotes.map(n => n.type));
                if (selectedTracks.size === 0) return;
                draft.hiddenTracks = new Set(allTracks.filter(t => !selectedTracks.has(t)));
            } else if (macroType === 'vis-hide-selected-tracks') {
                const selectedTracks = new Set(pianoRoll.selectedNotes.map(n => n.type));
                selectedTracks.forEach(t => draft.hiddenTracks.add(t));
            } else if (macroType === 'vis-with-notes') {
                const tracksWithNotes = new Set(state.notes.map(n => n.type));
                draft.hiddenTracks = new Set(allTracks.filter(t => !tracksWithNotes.has(t)));
            } else if (macroType === 'vis-focus-range') {
                if (pianoRoll.selectedNotes.length === 0) return;
                const minS = Math.min(...pianoRoll.selectedNotes.map(n => n.step));
                const maxS = Math.max(...pianoRoll.selectedNotes.map(n => n.step + n.duration));
                const tracksInRange = new Set(state.notes.filter(n => n.step < maxS && n.step + n.duration > minS).map(n => n.type));
                draft.hiddenTracks = new Set(allTracks.filter(t => !tracksInRange.has(t)));
            }
        }, false);

        updateMixerUI();
        updateAnalysisOverlay(`Applied Vis Macro: ${macroType}`);
        return;
    }

    if (pianoRoll.selectedNotes.length === 0) {
        updateAnalysisOverlay("Please select notes to apply macro", true);
        return;
    }

    // Phase 55: Generation Macros
    if (macroType.startsWith('gen-')) {
        const selected = pianoRoll.selectedNotes;
        updateState(draft => {
            selected.forEach(sn => {
                const addInterval = (interval) => {
                    const newPitch = Note.transpose(sn.pitch, interval);
                    const newNote = { ...sn, pitch: newPitch };
                    // If note is part of a group, we should ideally handle group logic, 
                    // but for simple generation macros we add to the global sequence
                    delete newNote.groupNoteId;
                    delete newNote.groupId;
                    delete newNote.instanceId;
                    delete newNote.memberships;
                    draft.notes.push(newNote);
                };

                switch (macroType) {
                    case 'gen-maj3': addInterval("3M"); break;
                    case 'gen-min3': addInterval("3m"); break;
                    case 'gen-p5': addInterval("5P"); break;
                    case 'gen-7th': addInterval("7m"); break;
                    case 'gen-11th': addInterval("11P"); break;
                    case 'gen-13th': addInterval("13M"); break;
                    case 'gen-sus2': addInterval("2M"); break;
                    case 'gen-sus4': addInterval("4P"); break;
                    case 'gen-maj3-below': addInterval("-3M"); break;
                    case 'gen-min3-below': addInterval("-3m"); break;
                    case 'gen-chord-maj':
                        addInterval("3M");
                        addInterval("5P");
                        break;
                    case 'gen-chord-min':
                        addInterval("3m");
                        addInterval("5P");
                        break;
                }
            });
        });
        pianoRoll.setNotes(state.notes);
        syncPlayback();
        updateAnalysisOverlay(`Generated intervals/chords: ${macroType}`);
        return;
    }
    
    const initialStatesDefault = pianoRoll.selectedNotes.map(n => ({...n}));
    const editedNotes = pianoRoll.selectedNotes.map(n => {
        const newN = {...n};

        // Phase 60: Nudging Logic
        if (macroType.startsWith('shift-sel-')) {
            const offset = macroType.endsWith('1m') ? 16 : 32;
            newN.step += offset;
            if (newN.ticks !== undefined) newN.ticks += (offset * TICKS_PER_STEP);
        } else if (macroType.startsWith('nudge-')) {
            const parts = macroType.split('-');
            const dir = parts[1]; // 'r' or 'l'
            const val = parts[2];
            let offset = 0;
            if (val === '16') offset = 0.25;
            else if (val === '8') offset = 0.5;
            else if (val === '4') offset = 1;
            else if (val === '2') offset = 2;
            else if (val === '1w') offset = 4;
            else if (val === '2w') offset = 8;
            
            newN.step += (dir === 'r' ? offset : -offset);
            if (newN.step < 0) newN.step = 0;
        }

        const dur = newN.duration || 1;
        if (macroType === 'dur-double') newN.duration = dur * 2;
        else if (macroType === 'dur-halve') newN.duration = Math.max(0.125, dur / 2);
        else if (macroType === 'double-time') { newN.duration = Math.max(0.125, dur / 2); newN.ticks = Math.round(newN.step * TICKS_PER_STEP); }
        else if (macroType === 'half-time') { newN.duration = dur * 2; newN.ticks = Math.round(newN.step * TICKS_PER_STEP); }
        else if (macroType === 'oct-up') newN.pitch = Tone.Frequency(newN.pitch).transpose(12).toNote();
        else if (macroType === 'oct-down') newN.pitch = Tone.Frequency(newN.pitch).transpose(-12).toNote();
        else if (macroType === 'vel-max') newN.velocity = 1;
        else if (macroType === 'vel-min') newN.velocity = 0.1;
        else if (macroType === 'quantize-16') newN.step = quantizeStep(newN.step, 0.25);
        else if (macroType === 'quantize-8') newN.step = quantizeStep(newN.step, 0.5);
        else if (macroType === 'quantize-starts') newN.step = quantizeStep(newN.step, state.gridSnap > 0 ? state.gridSnap : 0.25);
        else if (macroType === 'quantize-ends') newN.duration = Math.max(0.125, quantizeStep(newN.step + newN.duration, state.gridSnap > 0 ? state.gridSnap : 0.25) - newN.step);
        return newN;
    });

    // --- Phase 80.5: Time-aware multi-note macros (legato, tenuto, articulation,
    //     dynamics ramps, arpeggiate, roll, swing, mirror, velocity shaping) ---
    // These need the whole selection (next-note / index / median context), so they
    // are computed separately and replace editedNotes when applicable.
    const newMacroResult = applyMacroNotes(macroType, pianoRoll.selectedNotes, state);
    const initialStates = newMacroResult ? newMacroResult.initialStates : initialStatesDefault;
    const finalEditedNotes = newMacroResult ? newMacroResult.editedNotes : editedNotes;
    const _ = initialStatesDefault; // (retained for clarity)

    if (finalEditedNotes.length === 0 && pianoRoll.selectedNotes.length > 0) {
        updateAnalysisOverlay(`Applied Macro: ${macroType}`);
        return;
    }



    if (pianoRoll.onNotesEdited) {
        pianoRoll.onNotesEdited(finalEditedNotes, initialStates);

        // Phase 60/71: Sync Spatial Nodes and Annotation targets after nudge or structural selection shift
        if (macroType.startsWith('nudge-') || macroType.startsWith('shift-sel-')) {
            updateState(draft => {
                finalEditedNotes.forEach((n, i) => {
                    const oldCoord = getNoteCoordKey(initialStates[i]);
                    const newCoord = getNoteCoordKey(n);
                    draft.spatialNodes.forEach(sn => {
                        if (sn.noteCoord === oldCoord) sn.noteCoord = newCoord;
                    });
                    draft.annotations.forEach(a => {
                        if (a.targets && a.targets.includes(oldCoord)) {
                            a.targets = a.targets.map(t => t === oldCoord ? newCoord : t);
                        }
                    });
                });
            });
        }
    }
    
    // Handle velocity specifically for macros
    if (macroType === 'vel-max' || macroType === 'vel-min') {
        updateState(draft => {
            finalEditedNotes.forEach((n, i) => {
                const targetNote = draft.notes.find(dn => 
                    getNoteCoordKey(dn) === getNoteCoordKey(n)
                );
                if (targetNote) {
                    targetNote.velocity = n.velocity;
                    const memberships = n.memberships ? [...n.memberships] : [];
                    if (n.groupId) memberships.push({ groupId: n.groupId, instanceId: n.instanceId, groupNoteId: n.groupNoteId });

                    memberships.forEach(m => {
                        draft.notes.forEach(other => {
                            const match = (other.groupNoteId === m.groupNoteId && String(other.instanceId) !== String(m.instanceId)) ||
                                         (other.memberships && other.memberships.some(om => om.groupNoteId === m.groupNoteId && String(om.instanceId) !== String(m.instanceId)));
                            if (match) other.velocity = n.velocity;
                        });
                    });
                }
            });
        });
        pianoRoll.setNotes(state.notes);
    }

    syncPlayback();
    updateAnalysisOverlay(`Applied Macro: ${macroType}`);
}

document.getElementById('btn-macro-apply')?.addEventListener('click', () => {
    const select = document.getElementById('macro-select');
    if (select && select.value) {
        applyMacro(select.value);
        select.value = ""; // Reset after applying
    }
});
// Draw Context Menu
const drawContextMenu = document.createElement('div');
drawContextMenu.id = 'draw-context-menu';
drawContextMenu.className = 'hidden';
drawContextMenu.style.cssText = 'position: absolute; background: var(--bg-panel); border: 1px solid var(--accent-gold); border-radius: 4px; z-index: 1000; padding: 5px; display: flex; flex-direction: column; gap: 2px; min-width: 150px; max-height: 80vh; overflow-y: auto; overscroll-behavior: contain; box-shadow: 0 5px 20px rgba(0,0,0,0.5);';
document.body.appendChild(drawContextMenu);

const drawOptions = [
    { label: 'Draw Empty Phrase Box', mode: 'draw_empty_phrase' },
    { label: 'Draw Empty Melody Box', mode: 'draw_empty_melody' },
    { label: 'Draw Empty Tuning Box', mode: 'draw_empty_tuning' },
    { label: 'Draw New Phrase', mode: 'new_phrase' },
    { label: 'Draw New Melody', mode: 'new_melody' },
    { label: 'Draw New Tuning', mode: 'new_tuning' }
];

drawOptions.forEach(opt => {
    const btn = document.createElement('button');
    btn.className = 'secondary-btn';
    btn.style.fontSize = '0.8rem';
    btn.style.textAlign = 'left';
    btn.style.border = '1px solid var(--accent-gold-dim)';
    btn.style.margin = '2px';
    btn.style.fontFamily = "'Lato', sans-serif";
    btn.style.padding = '8px 12px';
    btn.style.minHeight = '36px';
    btn.style.width = '100%';
    btn.innerText = opt.label;
    btn.onclick = () => {
        pianoRoll.drawMode = opt.mode;
        pianoRoll.activeDrawGroupId = null;
        pianoRoll.activeDrawInstanceId = null;
        drawContextMenu.classList.add('hidden');
        updateAnalysisOverlay(`Draw Mode: ${opt.label}`);
        if (pianoRoll.onToolChanged) pianoRoll.onToolChanged();
    };
    drawContextMenu.appendChild(btn);
});

const closeDrawMenu = (e) => {
    if (!e.target.closest('#draw-context-menu') && !e.target.closest('[data-tool="draw"]')) {
        drawContextMenu.classList.add('hidden');
    }
    if (!e.target.closest('#move-context-menu') && !e.target.closest('[data-tool="move"]')) {
        moveContextMenu.classList.add('hidden');
    }
    if (!e.target.closest('#pan-context-menu') && !e.target.closest('[data-tool="pan"]')) {
        panContextMenu.classList.add('hidden');
    }
    if (!e.target.closest('#resize-context-menu') && !e.target.closest('[data-tool="resize"]')) {
        resizeContextMenu.classList.add('hidden');
    }
    if (!e.target.closest('#visibility-context-menu') && !e.target.closest('[data-tool="visibility-main"]')) {
        visibilityContextMenu.classList.add('hidden');
    }
};
document.addEventListener('click', closeDrawMenu);
document.addEventListener('mousedown', closeDrawMenu);
document.addEventListener('touchstart', closeDrawMenu, { passive: true });

// Note: pinned macro buttons listener is attached dynamically in renderPinnedMacros

function renderPinnedMacros() {
    const container = document.getElementById('pinned-macros');
    if (!container) return;
    container.innerHTML = '';
    
    Object.entries(state.macroSettings || {}).forEach(([id, data]) => {
        if (data.pinned) {
            const btn = document.createElement('button');
            btn.className = 'edit-tool-btn macro-btn';
            btn.dataset.macro = id;
            btn.title = data.label;
            btn.innerText = data.icon || data.label;
            btn.onclick = () => applyMacro(id);
            container.appendChild(btn);
        }
    });
}

document.getElementById('btn-macro-bindings').addEventListener('click', () => {
    const modal = document.getElementById('macro-bindings-modal');
    const list = document.getElementById('macro-bindings-list');
    list.innerHTML = '';
    
    Object.entries(state.macroSettings || {}).forEach(([id, data]) => {
        const div = document.createElement('div');
        div.style.display = 'flex';
        div.style.justifyContent = 'space-between';
        div.style.alignItems = 'center';
        div.style.background = 'rgba(0,0,0,0.2)';
        div.style.padding = '5px';
        div.style.borderRadius = '4px';
        div.style.marginBottom = '4px';
        
        div.innerHTML = `
            <span style="color: var(--text-main); font-size: 0.8rem; flex: 1;">${data.label}</span>
            <label style="font-size: 0.7rem; display: flex; align-items: center; gap: 5px; margin-right: 15px; cursor: pointer;">
                <input type="checkbox" class="pin-cb" ${data.pinned ? 'checked' : ''}> Pin
            </label>
            <input type="text" class="key-input" value="${data.key}" readonly placeholder="Press key..." style="width: 100px; background: #111; color: #fff; border: 1px solid #444; padding: 2px 5px; font-size: 0.7rem; cursor: pointer;">
        `;
        
        const input = div.querySelector('.key-input');
        input.addEventListener('keydown', (e) => {
            e.preventDefault();
            const keyStr = (e.ctrlKey ? 'Ctrl+' : '') + (e.shiftKey ? 'Shift+' : '') + (e.altKey ? 'Alt+' : '') + e.key.toUpperCase();
            if (e.key === 'Control' || e.key === 'Shift' || e.key === 'Alt') return;
            input.value = keyStr;
            updateState(draft => { draft.macroSettings[id].key = keyStr; });
        });
        
        const cb = div.querySelector('.pin-cb');
        cb.addEventListener('change', (e) => {
            updateState(draft => { draft.macroSettings[id].pinned = e.target.checked; });
            renderPinnedMacros();
        });
        
        list.appendChild(div);
    });
    
    modal.classList.remove('hidden');
});



// Virtual Keyboard (Task 218)
const KB_MAP = {
    'A': 'C', 'W': 'C#', 'S': 'D', 'E': 'D#', 'D': 'E', 'F': 'F', 'T': 'F#',
    'G': 'G', 'Y': 'G#', 'H': 'A', 'U': 'A#', 'J': 'B', 'K': 'C', 'O': 'C#', 'L': 'D'
};

let kbOctave = 4;
let activeKBNotes = new Map();
let kbEntryStep = 0;

function initVirtualKeyboard() {
    const kb = document.getElementById('piano-keyboard');
    if (!kb) return;

    // 2.5 Octaves: C to G (31 semitones)
    const notes = [];
    const notePattern = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
    for (let i = 0; i < 31; i++) {
        notes.push(notePattern[i % 12]);
    }

    const keys = [
        'A', 'W', 'S', 'E', 'D', 'F', 'T', 'G', 'Y', 'H', 'U', 'J', 
        'K', 'O', 'L', 'P', ';', '[', "'", ']', '\\', 
        'Z', 'X', 'C', 'V', 'B', 'N', 'M', ',', '.', '/'
    ];
    
    const whiteKeys = notes.filter(n => !n.includes('#'));
    const totalWhite = whiteKeys.length;
    let whiteIdx = 0;

    notes.forEach((noteName, i) => {
        const isBlack = noteName.includes('#');
        const key = document.createElement('div');
        key.className = `kb-key ${isBlack ? 'black' : 'white'}`;
        const shortcut = keys[i] || '';
        key.dataset.key = shortcut;
        key.setAttribute('data-key', shortcut);

        if (isBlack) {
            // Position black key absolutely between white keys for a truly flush layout
            const widthPct = (100 / totalWhite) * 0.65;
            key.style.width = `${widthPct}%`;
            key.style.left = `${(whiteIdx / totalWhite) * 100 - (widthPct / 2)}%`;
        } else {
            whiteIdx++;
        }
        
        const noteOn = (e) => {
            if (e) e.preventDefault();
            const octaveAdjust = Math.floor(i / 12);
            const pitch = noteName + (kbOctave + octaveAdjust);
            const track = document.getElementById('track-select')?.value || 'melody';
            const durMode = document.getElementById('kb-dur-select').value;
            const entryMode = document.getElementById('kb-mode-select').value;
            const targetGroupVal = document.getElementById('kb-target-select').value;
            
            key.classList.add('active');
            audioEngine.triggerAttack(pitch, Tone.now(), track);

            let snappedStep;
            if (entryMode === 'live') {
                const nowStep = state.isPlaying ? pianoRoll.playheadStep : Math.floor(pianoRoll.getStepAt(pianoRoll.width / 2 + pianoRoll.panX));
                snappedStep = pianoRoll.snap > 0 ? Math.round(nowStep / pianoRoll.snap) * pianoRoll.snap : nowStep;
            } else {
                snappedStep = kbEntryStep;
            }
            
            activeKBNotes.set(keys[i], {
                pitch,
                track,
                startTime: Tone.now(),
                startStep: snappedStep,
                durMode,
                entryMode,
                targetGroupVal
            });

            if (durMode !== 'free') {
                // UI Visual feedback trigger
                setTimeout(() => {
                    const el = kb.querySelector(`[data-key="${keys[i]}"]`);
                    if (el) el.classList.remove('active');
                }, 100);

                const dur = parseFloat(durMode);
                if (midi.isRecording) {
                    updateState(draft => {
                        const newNote = { step: snappedStep, pitch, duration: dur, type: track };
                        if (targetGroupVal !== 'none') {
                            const [type, gId, iId] = targetGroupVal.split('|');
                            newNote.groupId = parseInt(gId);
                            newNote.instanceId = parseInt(iId);
                            newNote.groupNoteId = 'n_' + Math.random().toString(36).substr(2, 9);
                        }
                        draft.notes.push(newNote);
                    });
                    
                    if (targetGroupVal !== 'none') {
                        recalculateGhostBounds(parseInt(targetGroupVal.split('|')[2]));
                    }
                    pianoRoll.setNotes(state.notes);
                    
                    if (entryMode === 'sequential') {
                        kbEntryStep += dur;
                        updateAnalysisOverlay(`KB Sequential Step: ${kbEntryStep.toFixed(2)}`);
                    }
                }
                setTimeout(() => audioEngine.triggerRelease(pitch, Tone.now(), track), 200); 
            }
        };

        const noteOff = (e) => {
            if (e) e.preventDefault();
            const data = activeKBNotes.get(keys[i]);
            if (!data) return;

            key.classList.remove('active');
            audioEngine.triggerRelease(data.pitch, Tone.now(), data.track);

            if (data.durMode === 'free' && midi.isRecording) {
                const durationSteps = (Tone.now() - data.startTime) / ((60 / state.tempo) / 4);
                let finalDur = pianoRoll.snap > 0 ? Math.max(pianoRoll.snap, Math.round(durationSteps / pianoRoll.snap) * pianoRoll.snap) : Math.max(0.25, durationSteps);
                
                updateState(draft => {
                    const newNote = { step: data.startStep, pitch: data.pitch, duration: finalDur, type: data.track };
                    if (data.targetGroupVal !== 'none') {
                        const [type, gId, iId] = data.targetGroupVal.split('|');
                        newNote.groupId = parseInt(gId);
                        newNote.instanceId = parseInt(iId);
                        newNote.groupNoteId = 'n_' + Math.random().toString(36).substr(2, 9);
                    }
                    draft.notes.push(newNote);
                });
                
                if (data.targetGroupVal !== 'none') {
                    recalculateGhostBounds(parseInt(data.targetGroupVal.split('|')[2]));
                }
                pianoRoll.setNotes(state.notes);
                
                if (data.entryMode === 'sequential') {
                    kbEntryStep += finalDur;
                    updateAnalysisOverlay(`KB Sequential Step: ${kbEntryStep.toFixed(2)}`);
                }
            }
            activeKBNotes.delete(keys[i]);
        };

        key.addEventListener('mousedown', noteOn);
        key.addEventListener('touchstart', noteOn, {passive: false});
        key.addEventListener('mouseup', noteOff);
        key.addEventListener('touchend', noteOff);
        key.addEventListener('mouseleave', noteOff);
        kb.appendChild(key);
    });

    // Keyboard Toolbar Logic
    document.getElementById('btn-kb-oct-down').onclick = () => {
        kbOctave = Math.max(0, kbOctave - 1);
        document.getElementById('kb-oct-val').innerText = kbOctave;
    };
    document.getElementById('btn-kb-oct-up').onclick = () => {
        kbOctave = Math.min(8, kbOctave + 1);
        document.getElementById('kb-oct-val').innerText = kbOctave;
    };
    document.getElementById('kb-mode-select').onchange = (e) => {
        if (e.target.value !== 'live') {
            const nowStep = state.isPlaying ? pianoRoll.playheadStep : Math.floor(pianoRoll.getStepAt(pianoRoll.width / 2 + pianoRoll.panX));
            kbEntryStep = pianoRoll.snap > 0 ? Math.round(nowStep / pianoRoll.snap) * pianoRoll.snap : nowStep;
            updateAnalysisOverlay(`KB Entry Step Locked at: ${kbEntryStep.toFixed(2)}`);
        }
    };
    document.getElementById('btn-kb-sync-step').onclick = () => {
        const nowStep = state.isPlaying ? pianoRoll.playheadStep : Math.floor(pianoRoll.getStepAt(pianoRoll.width / 2 + pianoRoll.panX));
        kbEntryStep = pianoRoll.snap > 0 ? Math.round(nowStep / pianoRoll.snap) * pianoRoll.snap : nowStep;
        updateAnalysisOverlay(`KB Entry Step Synced: ${kbEntryStep.toFixed(2)}`);
    };
    document.getElementById('btn-kb-midi-rec').onclick = (e) => {
        midi.toggleRecording(e.target);
        document.getElementById('btn-midi-record').classList.toggle('active', midi.isRecording);
    };

    // Toggle nav visibility
    const container = document.getElementById('keyboard-container');
    const toggleBtn = document.getElementById('btn-kb-toggle-nav');
    
    if (toggleBtn) {
        toggleBtn.onclick = (e) => {
            e.stopPropagation();
            container.classList.toggle('nav-collapsed');
            toggleBtn.innerText = container.classList.contains('nav-collapsed') ? '➕' : '↕';
            requestAnimationFrame(() => pianoRoll.resize());
        };
    }

    window.addEventListener('keydown', (e) => {
        if (e.target.tagName === 'INPUT' || e.repeat) return;
        const key = e.key.toUpperCase();
        if (KB_MAP[key]) {
            const el = kb.querySelector(`[data-key="${key}"]`);
            if (el) el.dispatchEvent(new Event('mousedown'));
        }
    });
    window.addEventListener('keyup', (e) => {
        if (e.target.tagName === 'INPUT') return;
        const key = e.key.toUpperCase();
        if (KB_MAP[key]) {
            const el = kb.querySelector(`[data-key="${key}"]`);
            if (el) el.dispatchEvent(new Event('mouseup'));
        }
    });
}

document.getElementById('btn-toggle-keyboard')?.addEventListener('click', (e) => {
    const container = document.getElementById('keyboard-container');
    const isHidden = container.classList.toggle('hidden');
    e.target.classList.toggle('active', !isHidden);
    if (!isHidden && !container.dataset.inited) {
        initVirtualKeyboard();
        container.dataset.inited = "true";
    }
    requestAnimationFrame(() => pianoRoll.resize());
});


document.getElementById('btn-transform-apply').addEventListener('click', () => {
    if (pianoRoll.selectedNotes.length === 0) {
        updateAnalysisOverlay("Please select notes to transform", true);
        return;
    }

    const type = document.getElementById('transform-type').value;
    
    // Dynamic Parameter Gathering
    let targetScale = null;
    let axisRoot = null;
    if (type === 'remap') {
        targetScale = prompt("Enter target scale (e.g. D dorian, F minor):", "C minor");
        if (!targetScale) return;
    }
    if (type === 'negative') {
        axisRoot = prompt("Enter axis root note (default C):", "C") || "C";
    }

    const initialStates = pianoRoll.selectedNotes.map(n => ({...n}));
    let editedNotes = pianoRoll.selectedNotes.map(n => ({...n}));

    if (type === 'negative') {
        const transformed = applyNegativeHarmony(editedNotes, axisRoot, state.tuning, customTuningData);
        editedNotes.forEach((tn, i) => Object.assign(editedNotes[i], tn));
    } else if (type === 'remap') {
        const transformed = remapScale(editedNotes, state.scale, targetScale);
        editedNotes.forEach((tn, i) => Object.assign(editedNotes[i], tn));
    } else if (type.startsWith('sharpen-') || type.startsWith('flatten-')) {
        const parts = type.split('-');
        const degree = parseInt(parts[1]);
        const semitones = parts[0] === 'sharpen' ? 1 : -1;
        const transformed = shiftScaleDegree(editedNotes, state.scale, degree, semitones);
        editedNotes.forEach((tn, i) => Object.assign(editedNotes[i], tn));
    } else if (type === 'sub-tritone') {
        const transformed = substituteChord(editedNotes, 'tritone');
        editedNotes.forEach((tn, i) => Object.assign(editedNotes[i], tn));
    } else if (type === 'sub-relative') {
        const transformed = substituteChord(editedNotes, 'relative');
        editedNotes.forEach((tn, i) => Object.assign(editedNotes[i], tn));
    }

    if (pianoRoll.onNotesEdited) {
        pianoRoll.onNotesEdited(editedNotes, initialStates);
    }

    syncPlayback();
    updateAnalysisOverlay(`Applied ${type} transform`);
});

const selectPopupMenu = document.createElement('div');
selectPopupMenu.id = 'select-popup-menu';
selectPopupMenu.className = 'hidden';
selectPopupMenu.style.cssText = 'position: absolute; background: var(--bg-panel); border: 1px solid var(--accent-gold); border-radius: 4px; z-index: 1000; padding: 5px; display: flex; flex-direction: column; gap: 2px; min-width: 120px; max-height: 80vh; overflow-y: auto; overscroll-behavior: contain; box-shadow: 0 5px 20px rgba(0,0,0,0.5);';
document.body.appendChild(selectPopupMenu);

const selectOptions = [
    { label: 'Explode Harmony to SATB', action: 'explode_harmony' },
    { label: 'Select All Annotations', action: 'select_annotations' },
    { divider: true },
    { label: 'Select Melody', type: 'melody' },
    { label: 'Select Harmony', type: 'harmony' },
    { label: 'Select Soprano', type: 'soprano' },
    { label: 'Select Alto', type: 'alto' },
    { label: 'Select Tenor', type: 'tenor' },
    { label: 'Select Bass (Harmony)', type: 'harmony_bass' },
    { label: 'Select Bass Track', type: 'bass' },
    { label: 'Select Pad Track', type: 'pad' },
    { label: 'Select Rhythm Guide', type: 'rhythm' },
    { label: 'Select Drum Track', type: 'drums' },
    { label: 'Select Inverse', action: 'inverse' },
    { label: 'Toggle Additive Select', action: 'toggle_additive' }
];

selectOptions.forEach(opt => {
    if (opt.divider) {
        const div = document.createElement('div');
        div.style.cssText = 'height: 1px; background: rgba(255,255,255,0.1); margin: 4px 0;';
        selectPopupMenu.appendChild(div);
        return;
    }
    const btn = document.createElement('button');
    btn.className = 'secondary-btn';
    btn.style.fontSize = '0.8rem';
    btn.style.textAlign = 'left';
    btn.style.border = '1px solid var(--accent-gold-dim)';
    btn.style.margin = '2px';
    btn.style.fontFamily = "'Lato', sans-serif";
    btn.style.padding = '8px 12px';
    btn.style.minHeight = '36px';
    btn.style.width = '100%';
    btn.innerText = opt.label;
    btn.onclick = () => {
        setPickingMode(false);
        if (opt.action === 'select_annotations') {
            pianoRoll.selectedNotes = [];
            pianoRoll.selectedAnnotations = new Set(state.annotations.map(a => a.id));
            pianoRoll.triggerRedraw();
            selectPopupMenu.classList.add('hidden');
            updateAnalysisOverlay("Selected all annotations");
            return;
        }

        if (opt.action === 'toggle_additive') {
            pianoRoll.additiveSelect = !pianoRoll.additiveSelect;
            btn.innerText = pianoRoll.additiveSelect ? 'Disable Additive Select' : 'Enable Additive Select';
            updateAnalysisOverlay(pianoRoll.additiveSelect ? "Additive Select Enabled" : "Additive Select Disabled");
            selectPopupMenu.classList.add('hidden');
            return;
        }

        if (opt.action === 'explode_harmony') {
            explodeHarmony();
            selectPopupMenu.classList.add('hidden');
            return;
        }

        if (opt.action === 'inverse') {
            const currentSelectedStrs = pianoRoll.selectedNotes.map(n => getNoteCoordKey(n));
            pianoRoll.selectedNotes = pianoRoll.notes.filter(n => !currentSelectedStrs.includes(getNoteCoordKey(n)));
        } else {
            pianoRoll.selectedNotes = pianoRoll.notes.filter(n => n.type === opt.type);
        }
        document.querySelectorAll('.tool-btn').forEach(b => {
            b.classList.remove('active');
            if (b.dataset.tool === 'select') b.classList.add('active');
        });
        pianoRoll.setTool('select', { hideInspector: true });
        pianoRoll.triggerRedraw();
        selectPopupMenu.classList.add('hidden');
        updateAnalysisOverlay(`Applied: ${opt.label}`);
    };
    selectPopupMenu.appendChild(btn);
});

const closeSelectMenu = (e) => {
    if (!e.target.closest('#select-popup-menu') && !e.target.closest('[data-tool="select"]')) {
        selectPopupMenu.classList.add('hidden');
    }
};
document.addEventListener('click', closeSelectMenu);
document.addEventListener('mousedown', closeSelectMenu);
document.addEventListener('touchstart', closeSelectMenu, { passive: true });

let selectHoldTimer;
let drawHoldTimer;
let moveHoldTimer;
let resizeHoldTimer;
let visibilityHoldTimer;
let panHoldTimer;

// Move Tool Context Menu (Task 295)
const moveContextMenu = document.createElement('div');
moveContextMenu.id = 'move-context-menu';
moveContextMenu.className = 'hidden';
moveContextMenu.style.cssText = 'position: absolute; background: var(--bg-panel); border: 1px solid var(--accent-gold); border-radius: 4px; z-index: 1000; padding: 5px; display: flex; flex-direction: column; gap: 2px; min-width: 160px; box-shadow: 0 5px 20px rgba(0,0,0,0.5);';
document.body.appendChild(moveContextMenu);

function renderMoveContextMenu() {
    moveContextMenu.innerHTML = '';
    const moveOptions = [
        { label: 'Move Up 1 Octave', action: 'move_up_oct', interval: 12 },
        { label: 'Move Down 1 Octave', action: 'move_down_oct', interval: -12 },
        { divider: true },
        { label: 'Annotation Move Mode', mode: 'move_annotations' },
        { divider: true },
        { label: 'Snap to Pitch Class', mode: 'tone' },
        { label: 'Snap to Octave (Stay in Octave)', mode: 'octave' },
        { label: 'Snap to Note (Horizontal Only)', mode: 'note' },
        { label: 'No Vertical Snap', mode: 'none' }
    ];

    moveOptions.forEach(opt => {
        if (opt.divider) {
            const d = document.createElement('div');
            d.style.cssText = 'height: 1px; background: rgba(255,255,255,0.1); margin: 4px 0;';
            moveContextMenu.appendChild(d);
            return;
        }
        const btn = document.createElement('button');
        btn.className = 'secondary-btn';
        btn.style.cssText = 'font-size: 0.8rem; text-align: left; border: 1px solid var(--accent-gold-dim); margin: 2px; font-family: "Lato", sans-serif; padding: 8px 12px; width: calc(100% - 4px);';
        
        const isActiveMode = opt.mode && state.moveSnapMode === opt.mode;
        btn.innerHTML = `${isActiveMode ? '✓ ' : ''}${opt.label}`;
        if (isActiveMode) btn.style.borderColor = 'var(--accent-gold)';

        btn.onclick = () => {
            if (opt.interval !== undefined) {
                if (pianoRoll.selectedNotes.length === 0) {
                    updateAnalysisOverlay("No notes selected to move", true);
                    return;
                }
                const initialStates = pianoRoll.selectedNotes.map(n => ({...n}));
                const editedNotes = pianoRoll.selectedNotes.map(n => {
                    const newN = {...n};
                    newN.pitch = Tone.Frequency(newN.pitch).transpose(opt.interval).toNote();
                    return newN;
                });
                if (pianoRoll.onNotesEdited) pianoRoll.onNotesEdited(editedNotes, initialStates);
                updateAnalysisOverlay(opt.label);
            } else if (opt.mode) {
                updateState(draft => { draft.moveSnapMode = opt.mode; });
                pianoRoll.moveSnapMode = state.moveSnapMode;
                updateAnalysisOverlay(`Move Snap: ${opt.label}`);
            }
            moveContextMenu.classList.add('hidden');
        };
        moveContextMenu.appendChild(btn);
    });
}

// Resize Tool Context Menu (Task 296)
const resizeContextMenu = document.createElement('div');
resizeContextMenu.id = 'resize-context-menu';
resizeContextMenu.className = 'hidden';
resizeContextMenu.style.cssText = 'position: absolute; background: var(--bg-panel); border: 1px solid var(--accent-gold); border-radius: 4px; z-index: 1000; padding: 5px; display: flex; flex-direction: column; gap: 2px; min-width: 200px; box-shadow: 0 5px 20px rgba(0,0,0,0.5); max-height: 80vh; overflow-y: auto;';
document.body.appendChild(resizeContextMenu);

const panContextMenu = document.createElement('div');
panContextMenu.id = 'pan-context-menu';
panContextMenu.className = 'hidden';
panContextMenu.style.cssText = 'position: absolute; background: var(--bg-panel); border: 1px solid var(--accent-gold); border-radius: 4px; z-index: 1000; padding: 5px; display: flex; flex-direction: column; gap: 2px; min-width: 160px; box-shadow: 0 5px 20px rgba(0,0,0,0.5);';
document.body.appendChild(panContextMenu);

function renderPanContextMenu() {
    panContextMenu.innerHTML = '';
    const panOptions = [
        { label: 'Pan Horizontal/Vertical', mode: 'both' },
        { label: 'Pan Horizontal Only', mode: 'horizontal' },
        { label: 'Pan Vertical Only', mode: 'vertical' }
    ];

    panOptions.forEach(opt => {
        const btn = document.createElement('button');
        btn.className = 'secondary-btn';
        btn.style.cssText = 'font-size: 0.8rem; text-align: left; border: 1px solid var(--accent-gold-dim); margin: 2px; font-family: "Lato", sans-serif; padding: 8px 12px; width: calc(100% - 4px);';
        
        const isActive = state.panLockMode === opt.mode;
        btn.innerHTML = `${isActive ? '✓ ' : ''}${opt.label}`;
        if (isActive) btn.style.borderColor = 'var(--accent-gold)';

        btn.onclick = () => {
            updateState(draft => { draft.panLockMode = opt.mode; });
            pianoRoll.panLockMode = state.panLockMode;
            updateAnalysisOverlay(`Pan Constraint: ${opt.label}`);
            panContextMenu.classList.add('hidden');
        };
        panContextMenu.appendChild(btn);
    });
}

const resizeSections = [
    { title: 'Additive Adjustment', options: [
        { label: '+ 1/16th beat', val: 0.25 },
        { label: '- 1/16th beat', val: -0.25 },
        { label: '+ 1/8th beat', val: 0.5 },
        { label: '- 1/8th beat', val: -0.5 },
        { label: '+ 1/4 beat (Step)', val: 1 },
        { label: '- 1/4 beat (Step)', val: -1 },
        { label: '+ 1/2 beat', val: 2 },
        { label: '- 1/2 beat', val: -2 },
        { label: '+ Whole beat', val: 4 },
        { label: '- Whole beat', val: -4 }
    ]},
    { title: 'Multiplicative Scaling', options: [
        { label: 'Scale x0.5', factor: 0.5 },
        { label: 'Scale x2', factor: 2 },
        { label: 'Scale x3', factor: 3 },
        { label: 'Scale x4', factor: 4 }
    ]}
];

resizeSections.forEach(section => {
    const header = document.createElement('div');
    header.style.cssText = 'font-size: 0.6rem; color: var(--accent-gold); padding: 5px 10px; text-transform: uppercase; font-family: Cinzel; border-bottom: 1px solid rgba(255,255,255,0.1); margin-top: 5px;';
    header.innerText = section.title;
    resizeContextMenu.appendChild(header);

    section.options.forEach(opt => {
        const btn = document.createElement('button');
        btn.className = 'secondary-btn';
        btn.style.cssText = 'font-size: 0.75rem; text-align: left; border: 1px solid var(--accent-gold-dim); margin: 2px; font-family: "Lato", sans-serif; padding: 6px 12px; width: calc(100% - 4px);';
        btn.innerText = opt.label;
        btn.onclick = () => {
            if (pianoRoll.selectedNotes.length === 0) {
                updateAnalysisOverlay("No notes selected to resize", true);
                return;
            }
            const initialStates = pianoRoll.selectedNotes.map(n => ({...n}));
            const editedNotes = pianoRoll.selectedNotes.map(n => {
                const newN = {...n};
                if (opt.val !== undefined) newN.duration = Math.max(0.125, newN.duration + opt.val);
                else if (opt.factor !== undefined) newN.duration = Math.max(0.125, newN.duration * opt.factor);
                return newN;
            });
            if (pianoRoll.onNotesEdited) pianoRoll.onNotesEdited(editedNotes, initialStates);
            resizeContextMenu.classList.add('hidden');
            updateAnalysisOverlay(`Resized: ${opt.label}`);
        };
        resizeContextMenu.appendChild(btn);
    });
});

// Visibility Context Menu (Task 299)
const spatialContextMenu = document.createElement('div');
spatialContextMenu.id = 'spatial-context-menu';
spatialContextMenu.className = 'hidden';
spatialContextMenu.style.cssText = 'position: absolute; background: var(--bg-panel); border: 1px solid var(--accent-gold); border-radius: 4px; z-index: 1000; padding: 5px; display: flex; flex-direction: column; gap: 2px; min-width: 160px; box-shadow: 0 5px 20px rgba(0,0,0,0.5);';
document.body.appendChild(spatialContextMenu);

function renderSpatialContextMenu() {
    spatialContextMenu.innerHTML = '';
    const modes = [
        { label: 'Place Node on Note', mode: 'place' },
        { label: 'Link Nodes (Parent -> Child)', mode: 'link' },
        { label: 'Unlink Node', mode: 'unlink' },
        { label: 'Delete Node', mode: 'delete' }
    ];

    modes.forEach(m => {
        const btn = document.createElement('button');
        btn.className = 'secondary-btn';
        btn.style.cssText = 'font-size: 0.8rem; text-align: left; border: 1px solid var(--accent-gold-dim); margin: 2px; font-family: "Lato", sans-serif; padding: 8px 12px; width: calc(100% - 4px);';
        const isActive = state.spatialRouteMode === m.mode;
        btn.innerHTML = `${isActive ? '✓ ' : ''}${m.label}`;
        btn.onclick = () => {
            updateState(draft => { draft.spatialRouteMode = m.mode; }, false);
            if (pianoRoll) pianoRoll.spatialRouteMode = m.mode;
            spatialContextMenu.classList.add('hidden');
            updateAnalysisOverlay(`Binaural Tool: ${m.label}`);
        };
        spatialContextMenu.appendChild(btn);
    });

    const divider = document.createElement('div');
    divider.style.cssText = 'height: 1px; background: rgba(255,255,255,0.1); margin: 4px 0;';
    spatialContextMenu.appendChild(divider);

    // Auto-Link Toggle
    const autoLinkBtn = document.createElement('button');
    autoLinkBtn.className = 'secondary-btn';
    autoLinkBtn.style.cssText = 'font-size: 0.8rem; text-align: left; border: 1px solid var(--accent-gold-dim); margin: 2px; font-family: "Lato", sans-serif; padding: 8px 12px; width: calc(100% - 4px);';
    autoLinkBtn.innerHTML = `${state.spatialAutoChain ? '✓ ' : ''}Auto-Link Consecutive Clicks`;
    autoLinkBtn.onclick = () => {
        updateState(draft => { 
            draft.spatialAutoChain = !draft.spatialAutoChain;
            if (!draft.spatialAutoChain) draft.lastPlacedNodeId = null;
        }, false);
        spatialContextMenu.classList.add('hidden');
        updateAnalysisOverlay(`Auto-Link: ${state.spatialAutoChain ? 'ENABLED' : 'DISABLED'}`);
    };
    spatialContextMenu.appendChild(autoLinkBtn);

    // Make Chain from Selection
    const chainBtn = document.createElement('button');
    chainBtn.className = 'secondary-btn';
    chainBtn.style.cssText = 'font-size: 0.8rem; text-align: left; border: 1px solid var(--accent-gold-dim); margin: 2px; font-family: "Lato", sans-serif; padding: 8px 12px; width: calc(100% - 4px);';
    chainBtn.innerText = 'Make Node Chain from Selection';
    chainBtn.onclick = () => {
        createNodeChainFromSelection();
        spatialContextMenu.classList.add('hidden');
    };
    spatialContextMenu.appendChild(chainBtn);
}

function createNodeChainFromSelection() {
    if (pianoRoll.selectedNotes.length === 0) {
        updateAnalysisOverlay("No notes selected to chain", true);
        return;
    }

    const sorted = [...pianoRoll.selectedNotes].sort((a, b) => a.step - b.step);
    
    updateState(draft => {
        let prevNodeId = null;
        const color = '#' + Math.floor(Math.random()*16777215).toString(16).padStart(6, '0');

        sorted.forEach((note, idx) => {
            const coord = getNoteCoordKey(note);
            let existing = draft.spatialNodes.find(sn => sn.noteCoord === coord);
            
            if (!existing) {
                const newNodeId = 'snode_' + Date.now() + '_' + idx;
                draft.spatialNodes.push({
                    id: newNodeId,
                    noteCoord: coord,
                    parentId: prevNodeId,
                    color: prevNodeId ? null : color // Roots get the new color
                });
                prevNodeId = newNodeId;
            } else {
                // If it exists, we link it to previous if we are building a chain
                if (prevNodeId && !wouldCreateSpatialCycle(draft.spatialNodes, prevNodeId, existing.id)) {
                    existing.parentId = prevNodeId;
                }
                prevNodeId = existing.id;
            }
        });
    }, true, "Create Node Chain");
    
    updateAnalysisOverlay(`Created chain for ${sorted.length} notes`);
}

const visibilityContextMenu = document.createElement('div');
visibilityContextMenu.id = 'visibility-context-menu';
visibilityContextMenu.className = 'hidden';
visibilityContextMenu.style.cssText = 'position: absolute; background: var(--bg-panel); border: 1px solid var(--accent-gold); border-radius: 4px; z-index: 1000; padding: 5px; display: flex; flex-direction: column; gap: 2px; min-width: 200px; box-shadow: 0 5px 20px rgba(0,0,0,0.5); max-height: 80vh; overflow-y: auto;';
document.body.appendChild(visibilityContextMenu);

/**
 * Phase 53: Optimized Visibility History.
 * Captures the current visibility state into the discrete visibility undo stack.
 */
function pushVisibilityHistory(providedDraft = null) {
    const action = (draft) => {
        if (!draft.visHistory) draft.visHistory = [];
        if (draft.visHistoryIndex === undefined) draft.visHistoryIndex = -1;

        // Truncate redo stack if we're branching
        if (draft.visHistoryIndex < draft.visHistory.length - 1) {
            draft.visHistory = draft.visHistory.slice(0, draft.visHistoryIndex + 1);
        }
        
        const currentSet = draft.hiddenTracks;
        if (currentSet instanceof Set) {
            draft.visHistory.push(Array.from(currentSet));
        } else {
            draft.visHistory.push([]);
        }
        
        if (draft.visHistory.length > 30) draft.visHistory.shift();
        draft.visHistoryIndex = draft.visHistory.length - 1;
    };

    if (providedDraft) {
        action(providedDraft);
    } else {
        updateState(action, false);
    }
}

function undoVisibility() {
    if (state.visHistoryIndex > 0) {
        updateState(draft => {
            draft.visHistoryIndex--;
            draft.hiddenTracks = new Set(draft.visHistory[draft.visHistoryIndex]);
        }, false);
        updateMixerUI();
        updateAnalysisOverlay("Undo Visibility Change");
    }
}

function redoVisibility() {
    if (state.visHistoryIndex < state.visHistory.length - 1) {
        updateState(draft => {
            draft.visHistoryIndex++;
            draft.hiddenTracks = new Set(draft.visHistory[draft.visHistoryIndex]);
        }, false);
        updateMixerUI();
        updateAnalysisOverlay("Redo Visibility Change");
    }
}

function updateMixerUI() {
    TrackRegistry.getTrackIds().forEach(track => {
        const isHidden = state.hiddenTracks.has(track);
        document.querySelectorAll(`.btn-vis[data-track="${track}"]`).forEach(btn => {
            btn.classList.toggle('inactive', isHidden);
        });
    });
    if (pianoRoll) {
        pianoRoll.hiddenTracks = state.hiddenTracks;
        pianoRoll.triggerRedraw();
    }
}

function renderVisibilityContextMenu() {
    visibilityContextMenu.innerHTML = '';
    
    const allTracks = TrackRegistry.getTrackIds();

    const commands = [
        { label: 'Show All Notes and Tracks', action: () => {
            updateState(draft => {
                pushVisibilityHistory(draft);
                if (draft.hiddenTracks instanceof Set) draft.hiddenTracks.clear();
                else draft.hiddenTracks = new Set();
            }, false);
            updateMixerUI();
        }},
        { divider: true },
        { label: 'Toggle Tracks...', submenu: allTracks.map(t => ({
            label: t.charAt(0).toUpperCase() + t.slice(1).replace('_', ' '),
            action: () => {
                updateState(draft => {
                    pushVisibilityHistory(draft);
                    if (!draft.hiddenTracks) draft.hiddenTracks = new Set();
                    if (draft.hiddenTracks.has(t)) draft.hiddenTracks.delete(t);
                    else draft.hiddenTracks.add(t);
                }, false);
                updateMixerUI();
            }
        }))},
        { label: 'Show Only Tracks with Notes', action: () => {
            const tracksWithNotes = new Set(state.notes.map(n => n.type));
            updateState(draft => {
                pushVisibilityHistory(draft);
                draft.hiddenTracks = new Set(allTracks.filter(t => !tracksWithNotes.has(t)));
            }, false);
            updateMixerUI();
        }},
        { label: 'Hide Tracks of Selected Notes', action: () => {
            if (pianoRoll.selectedNotes.length === 0) return;
            const selectedTracks = new Set(pianoRoll.selectedNotes.map(n => n.type));
            updateState(draft => {
                pushVisibilityHistory(draft);
                selectedTracks.forEach(t => draft.hiddenTracks.add(t));
            }, false);
            updateMixerUI();
        }},
        { label: 'Show Only Tracks of Selected Notes', action: () => {
            if (pianoRoll.selectedNotes.length === 0) return;
            const selectedTracks = new Set(pianoRoll.selectedNotes.map(n => n.type));
            updateState(draft => {
                pushVisibilityHistory(draft);
                draft.hiddenTracks = new Set(allTracks.filter(t => !selectedTracks.has(t)));
            }, false);
            updateMixerUI();
        }},
        { divider: true },
        { label: 'Show Only Tracks with Notes in Selection Range', action: () => {
            if (pianoRoll.selectedNotes.length === 0) return;
            const minS = Math.min(...pianoRoll.selectedNotes.map(n => n.step));
            const maxS = Math.max(...pianoRoll.selectedNotes.map(n => n.step + n.duration));
            const tracksInRange = new Set(state.notes.filter(n => n.step < maxS && n.step + n.duration > minS).map(n => n.type));
            
            updateState(draft => {
                pushVisibilityHistory(draft);
                draft.hiddenTracks = new Set(allTracks.filter(t => !tracksInRange.has(t)));
            }, false);
            updateMixerUI();
            updateAnalysisOverlay(`Focused range: ${minS.toFixed(1)} - ${maxS.toFixed(1)}`);
        }},
        { divider: true },
        { label: `${state.showSpatialRouting ? 'Hide' : 'Show'} Spatial Routing UI`, action: () => {
            updateState(draft => { draft.showSpatialRouting = !draft.showSpatialRouting; }, false);
            if (pianoRoll) {
                pianoRoll.showSpatialRouting = state.showSpatialRouting;
                pianoRoll.triggerRedraw();
            }
        }},
        { divider: true },
        { label: 'Undo Visibility Change', action: undoVisibility },
        { label: 'Redo Visibility Change', action: redoVisibility }
    ];

    const renderItems = (items, parent) => {
        items.forEach(opt => {
            if (opt.divider) {
                const d = document.createElement('div');
                d.style.cssText = 'height: 1px; background: rgba(255,255,255,0.1); margin: 4px 0;';
                parent.appendChild(d);
                return;
            }
            const btn = document.createElement('button');
            btn.className = 'secondary-btn';
            btn.style.cssText = 'font-size:0.8rem; text-align:left; border:1px solid var(--accent-gold-dim); margin:2px; font-family:"Lato"; padding:8px 12px; width:calc(100% - 4px); white-space: nowrap; display: flex; align-items: center; justify-content: space-between;';
            btn.innerHTML = `<span>${opt.label}</span>${opt.submenu ? '<div class="nav-icon icon-diminuendo" style="width:0.8rem; height:0.8rem; opacity:0.7;"></div>' : ''}`;
            
            if (opt.submenu) {
                btn.onclick = (e) => {
                    e.stopPropagation();
                    const next = btn.nextElementSibling;
                    if (next && next.classList.contains('vis-submenu-container')) {
                        next.remove();
                        return;
                    }
                    const subDiv = document.createElement('div');
                    subDiv.className = 'vis-submenu-container';
                    subDiv.style.paddingLeft = '10px';
                    renderItems(opt.submenu, subDiv);
                    btn.after(subDiv);
                };
            } else {
                btn.onclick = () => {
                    opt.action();
                    visibilityContextMenu.classList.add('hidden');
                };
            }
            parent.appendChild(btn);
        });
    };
    renderItems(commands, visibilityContextMenu);
}

// Toolbar events
document.querySelectorAll('.tool-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
        if (btn.id === 'btn-toggle-view') {
            hideAllMenus();
            return;
        }

        hideAllMenus();
        setPickingMode(false);

        if (btn.dataset.tool === 'visibility-main') {
            // Single click action: Show All with History
            updateState(draft => { 
                pushVisibilityHistory(draft);
                if (draft.hiddenTracks instanceof Set) {
                    draft.hiddenTracks.clear();
                } else {
                    draft.hiddenTracks = new Set();
                }
            }, false);
            updateMixerUI();
            updateAnalysisOverlay("Showing All Tracks");
            return;
        }
        if (btn.id === 'btn-midi-record') {
            midi.toggleRecording(btn);
            return;
        }

        if (btn.id === 'btn-mic-record') {
            return; // Handled internally by MicManager
        }

        const tool = btn.dataset.tool;
        const wasActive = btn.classList.contains('active');
        const wasSelectAll = btn.dataset.tool === 'select' && btn.classList.contains('all-selected');

        // Reset select button active states for all buttons except persistent ones
        document.querySelectorAll('.tool-btn').forEach(b => {
            if (b.id !== 'btn-toggle-view' && b.id !== 'btn-midi-record' && b.id !== 'btn-mic-record') {
                b.classList.remove('active');
            }
            if (b.dataset.tool === 'select') b.classList.remove('all-selected');
        });

        btn.classList.add('active');
        document.getElementById('ghost-context-menu')?.classList.add('hidden');

        if (tool === 'select') clearTimeout(selectHoldTimer);
        if (tool === 'draw') clearTimeout(drawHoldTimer);
        if (tool === 'move') clearTimeout(moveHoldTimer);
        if (tool === 'resize') clearTimeout(resizeHoldTimer);
        if (tool === 'visibility-main') clearTimeout(visibilityHoldTimer);

        if (tool === 'select' && wasActive) {
            if (wasSelectAll) {
                btn.classList.remove('all-selected');
                pianoRoll.selectedNotes = [];
                pianoRoll.setTool('select', { hideInspector: true });
                updateAnalysisOverlay("Selection Cleared");
            } else {
                btn.classList.add('all-selected');
                pianoRoll.selectedNotes = [...pianoRoll.notes];
                pianoRoll.setTool('select', { hideInspector: true });
                updateAnalysisOverlay("All Notes Selected");
            }
            pianoRoll.triggerRedraw();
        } else {
            pianoRoll.setTool(tool);
        }

        // Ensure recording buttons stay active if mode is on
        if (midi.isRecording) document.getElementById('btn-midi-record').classList.add('active');
        if (micManager.isRecording) document.getElementById('btn-mic-record').classList.add('active');
    });

    if (btn.dataset.tool === 'select') {
        const handleDown = (e) => {
            selectHoldTimer = setTimeout(() => {
                selectPopupMenu.classList.remove('hidden');
                const rect = btn.getBoundingClientRect();
                selectPopupMenu.style.top = `${rect.bottom + window.scrollY}px`;
                selectPopupMenu.style.left = `${rect.left + window.scrollX}px`;
                
                requestAnimationFrame(() => {
                    const menuRect = selectPopupMenu.getBoundingClientRect();
                    if (menuRect.bottom > window.innerHeight) {
                        selectPopupMenu.style.top = `${window.innerHeight - menuRect.height - 10}px`;
                    }
                    if (menuRect.right > window.innerWidth) {
                        selectPopupMenu.style.left = `${window.innerWidth - menuRect.width - 10}px`;
                    }
                });
            }, 1000);
        };
        btn.addEventListener('mousedown', handleDown);
        btn.addEventListener('touchstart', handleDown, { passive: true });
        
        const handleUp = () => clearTimeout(selectHoldTimer);
        btn.addEventListener('mouseup', handleUp);
        btn.addEventListener('mouseleave', handleUp);
        btn.addEventListener('touchend', handleUp);
    }
    
    if (btn.dataset.tool === 'draw') {
        const handleDown = (e) => {
            drawHoldTimer = setTimeout(() => {
                drawContextMenu.classList.remove('hidden');
                const rect = btn.getBoundingClientRect();
                drawContextMenu.style.top = `${rect.bottom + window.scrollY}px`;
                drawContextMenu.style.left = `${rect.left + window.scrollX}px`;

                requestAnimationFrame(() => {
                    const menuRect = drawContextMenu.getBoundingClientRect();
                    if (menuRect.bottom > window.innerHeight) {
                        drawContextMenu.style.top = `${window.innerHeight - menuRect.height - 10}px`;
                    }
                    if (menuRect.right > window.innerWidth) {
                        drawContextMenu.style.left = `${window.innerWidth - menuRect.width - 10}px`;
                    }
                });
            }, 1000);
        };
        btn.addEventListener('mousedown', handleDown);
        btn.addEventListener('touchstart', handleDown, { passive: true });
        
        const handleUp = () => clearTimeout(drawHoldTimer);
        btn.addEventListener('mouseup', handleUp);
        btn.addEventListener('mouseleave', handleUp);
        btn.addEventListener('touchend', handleUp);
    }

    if (btn.dataset.tool === 'move') {
        const handleDown = (e) => {
            moveHoldTimer = setTimeout(() => {
                renderMoveContextMenu();
                moveContextMenu.classList.remove('hidden');
                const rect = btn.getBoundingClientRect();
                moveContextMenu.style.top = `${rect.bottom + window.scrollY}px`;
                moveContextMenu.style.left = `${rect.left + window.scrollX}px`;
                requestAnimationFrame(() => {
                    const menuRect = moveContextMenu.getBoundingClientRect();
                    if (menuRect.bottom > window.innerHeight) moveContextMenu.style.top = `${window.innerHeight - menuRect.height - 10}px`;
                });
            }, 1000);
        };
        btn.addEventListener('mousedown', handleDown);
        btn.addEventListener('touchstart', handleDown, { passive: true });
        const handleUp = () => clearTimeout(moveHoldTimer);
        btn.addEventListener('mouseup', handleUp);
        btn.addEventListener('mouseleave', handleUp);
        btn.addEventListener('touchend', handleUp);
    }

    if (btn.dataset.tool === 'resize') {
        const handleDown = (e) => {
            resizeHoldTimer = setTimeout(() => {
                resizeContextMenu.classList.remove('hidden');
                const rect = btn.getBoundingClientRect();
                resizeContextMenu.style.top = `${rect.bottom + window.scrollY}px`;
                resizeContextMenu.style.left = `${rect.left + window.scrollX}px`;
                requestAnimationFrame(() => {
                    const menuRect = resizeContextMenu.getBoundingClientRect();
                    if (menuRect.bottom > window.innerHeight) resizeContextMenu.style.top = `${window.innerHeight - menuRect.height - 10}px`;
                });
            }, 1000);
        };
        btn.addEventListener('mousedown', handleDown);
        btn.addEventListener('touchstart', handleDown, { passive: true });
        const handleUp = () => clearTimeout(resizeHoldTimer);
        btn.addEventListener('mouseup', handleUp);
        btn.addEventListener('mouseleave', handleUp);
        btn.addEventListener('touchend', handleUp);
    }

    if (btn.dataset.tool === 'pan') {
        const handleDown = (e) => {
            panHoldTimer = setTimeout(() => {
                renderPanContextMenu();
                panContextMenu.classList.remove('hidden');
                const rect = btn.getBoundingClientRect();
                panContextMenu.style.top = `${rect.bottom + window.scrollY}px`;
                panContextMenu.style.left = `${rect.left + window.scrollX}px`;
                requestAnimationFrame(() => {
                    const menuRect = panContextMenu.getBoundingClientRect();
                    if (menuRect.bottom > window.innerHeight) panContextMenu.style.top = `${window.innerHeight - menuRect.height - 10}px`;
                });
            }, 1000);
        };
        btn.addEventListener('mousedown', handleDown);
        btn.addEventListener('touchstart', handleDown, { passive: true });
        const handleUp = () => clearTimeout(panHoldTimer);
        btn.addEventListener('mouseup', handleUp);
        btn.addEventListener('mouseleave', handleUp);
        btn.addEventListener('touchend', handleUp);
    }

    if (btn.dataset.tool === 'spatial-route') {
        const handleDown = (e) => {
            moveHoldTimer = setTimeout(() => {
                renderSpatialContextMenu();
                spatialContextMenu.classList.remove('hidden');
                const rect = btn.getBoundingClientRect();
                spatialContextMenu.style.top = `${rect.bottom + window.scrollY}px`;
                spatialContextMenu.style.left = `${rect.left + window.scrollX}px`;
            }, 1000);
        };
        btn.addEventListener('mousedown', handleDown);
        btn.addEventListener('touchstart', handleDown, { passive: true });
        const handleUp = () => clearTimeout(moveHoldTimer);
        btn.addEventListener('mouseup', handleUp);
        btn.addEventListener('touchend', handleUp);
    }

    if (btn.dataset.tool === 'visibility-main') {
        const handleDown = (e) => {
            visibilityHoldTimer = setTimeout(() => {
                renderVisibilityContextMenu();
                visibilityContextMenu.classList.remove('hidden');
                const rect = btn.getBoundingClientRect();
                visibilityContextMenu.style.top = `${rect.bottom + window.scrollY}px`;
                visibilityContextMenu.style.left = `${rect.left + window.scrollX}px`;
            }, 1000);
        };
        btn.addEventListener('mousedown', handleDown);
        btn.addEventListener('touchstart', handleDown, { passive: true });
        const handleUp = () => clearTimeout(visibilityHoldTimer);
        btn.addEventListener('mouseup', handleUp);
        btn.addEventListener('mouseleave', handleUp);
        btn.addEventListener('touchend', handleUp);
    }
});

function updateMinimapLabelPosition(pos) {
    const label = document.getElementById('minimap-label');
    if (!label) return;
    
    if (pos === 'off') {
        label.classList.add('hidden');
        return;
    }
    
    label.classList.remove('hidden');
    label.style.top = 'auto';
    label.style.bottom = 'auto';
    label.style.left = 'auto';
    label.style.right = 'auto';

    const analysisHeight = 25;

    switch (pos) {
        case 'top-left':
            label.style.top = '10px';
            label.style.left = '60px';
            break;
        case 'top-right':
            label.style.top = '10px';
            label.style.right = '10px';
            break;
        case 'bottom-left':
            label.style.bottom = (10 + analysisHeight) + 'px';
            label.style.left = '60px';
            break;
        case 'bottom-right':
        default:
            label.style.bottom = (10 + analysisHeight) + 'px';
            label.style.right = '10px';
            break;
    }
}

document.getElementById('minimap-pos-select').addEventListener('change', (e) => {
    const pos = e.target.value;
    pianoRoll.setMinimapPosition(pos);
    updateMinimapLabelPosition(pos);
});

// Set initial position
updateMinimapLabelPosition('bottom-right');

// 3D Waterfall Spectrogram Implementation
let scene, camera, renderer3d, waterfallPoints = [];
const waterfallWidth = 64, waterfallDepth = 30;

function dispose3dViz() {
    if (!scene) return;
    waterfallPoints.forEach(row => {
        row.forEach(mesh => {
            if (mesh.geometry) mesh.geometry.dispose();
            if (mesh.material) mesh.material.dispose();
            scene.remove(mesh);
        });
    });
    waterfallPoints = [];
    if (renderer3d) {
        renderer3d.dispose();
        const container = document.getElementById('three-container');
        if (container && renderer3d.domElement) {
            container.removeChild(renderer3d.domElement);
        }
        renderer3d = null;
    }
    scene = null;
    camera = null;
}

window.addEventListener('beforeunload', dispose3dViz);

function init3dViz() {
    const container = document.getElementById('three-container');
    if (!container) return;
    
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(45, container.offsetWidth / container.offsetHeight, 0.1, 1000);
    camera.position.set(0, 5, 10);
    camera.lookAt(0, 0, 0);

    try {
        renderer3d = new THREE.WebGLRenderer({ alpha: true, antialias: true });
        renderer3d.setSize(container.offsetWidth, container.offsetHeight);
        container.appendChild(renderer3d.domElement);
    } catch (e) {
        console.warn("WebGL not supported, 3D visualizer disabled.", e);
        return;
    }

    const geometry = new THREE.BoxGeometry(0.1, 0.1, 0.1);
    const materialBase = new THREE.MeshBasicMaterial({ color: 0xc5a059 });

    for (let z = 0; z < waterfallDepth; z++) {
        const row = [];
        for (let x = 0; x < waterfallWidth; x++) {
            const mesh = new THREE.Mesh(geometry, materialBase.clone());
            mesh.position.set((x - waterfallWidth/2) * 0.15, 0, -z * 0.3);
            mesh.visible = false;
            scene.add(mesh);
            row.push(mesh);
        }
        waterfallPoints.push(row);
    }
}

function update3dViz(fftData) {
    if (!renderer3d) return;

    // Shift waterfall
    for (let z = waterfallDepth - 1; z > 0; z--) {
        for (let x = 0; x < waterfallWidth; x++) {
            const current = waterfallPoints[z][x];
            const prev = waterfallPoints[z-1][x];
            current.position.y = prev.position.y;
            current.material.color.copy(prev.material.color);
            current.visible = prev.visible;
        }
    }

    // Update first row
    for (let x = 0; x < waterfallWidth; x++) {
        const val = (fftData[x] + 140) / 140;
        const mesh = waterfallPoints[0][x];
        mesh.position.y = val * 2;
        mesh.visible = val > 0.1;
        mesh.material.color.setHSL(0.1 + val * 0.1, 0.5, 0.5);
    }

    renderer3d.render(scene, camera);
}

init3dViz();

// Visualizer Fullscreen Toggle (Task 57)
const vizContainer = document.getElementById('viz-container');
vizContainer.addEventListener('click', () => {
    const isFullscreen = vizContainer.classList.toggle('viz-fullscreen');
    vizContainer.classList.toggle('viz-minimized', !isFullscreen);
    
    // Update Canvas & Renderer sizes
    const fftCanvas = document.getElementById('fft-canvas');
    if (isFullscreen) {
        fftCanvas.width = window.innerWidth;
        fftCanvas.height = window.innerHeight;
        renderer3d.setSize(window.innerWidth, window.innerHeight);
        camera.aspect = window.innerWidth / window.innerHeight;
    } else {
        fftCanvas.width = 120;
        fftCanvas.height = 50;
        renderer3d.setSize(120, 50);
        camera.aspect = 120 / 50;
    }
    camera.updateProjectionMatrix();
    
    updateAnalysisOverlay(isFullscreen ? "Visualizer: Fullscreen" : "Visualizer: Minimized");
});



async function startPlayback() {
    if (state.isPlaying) return;
    
    try {
        await audioEngine.init();
        // The mixer UI can be restored from a saved project before the audio
        // graph is initialized. Hydrate every track here so playback uses the
        // selected instrument instead of the constructor default.
        await audioEngine.syncSelectedInstruments(state.mixer);
        
        updateState(draft => {
            draft.isPlaying = true;
        });

        audioEngine.fadeIn();
        
        Tone.Transport.stop();
        Tone.Transport.cancel();
        
        playbackParts.forEach(part => part.dispose());
        playbackParts = [];
        
        const maxNoteStep = state.notes.reduce((max, n) => Math.max(max, n.step + n.duration), 0);
        const loopEnd = Math.max(32, Math.ceil(maxNoteStep / 16) * 16);
        const ppq = Tone.Transport.PPQ;
        const loopEndTicks = Math.round(loopEnd * (ppq / 4));
        
        Tone.Transport.loop = true;
        Tone.Transport.loopStart = 0;
        Tone.Transport.loopEnd = loopEndTicks + "i";

        syncPlayback();

        Tone.Transport.scheduleRepeat((time) => {
            const ticks = Tone.Transport.ticks;
            const currentStep = ticks / (ppq / 4);
            
            Tone.Draw.schedule(() => {
                if (pianoRoll) pianoRoll.setPlayhead(currentStep);
                if (arrangement) arrangement.playheadStep = currentStep;
                syncAnalysisScroll();
                
                // Phase 76 Task 416: Apply binaural path interpolation during playback
                if (state.binauralPaths && state.binauralPaths.length > 0) {
                    applyBinauralPathsToPlayback(state, audioEngine, currentStep);
                }
                
                // Task 396: Update Mobile Theory HUD
                const hud = document.getElementById('mobile-theory-hud');
                if (hud && window.innerWidth <= 800) {
                    const stepVal = document.getElementById('hud-step');
                    const pitchVal = document.getElementById('hud-pitch');
                    const chordVal = document.getElementById('hud-chord');
                    if (stepVal) stepVal.innerText = currentStep.toFixed(1);
                    
                    const notesAt = state.notes.filter(n => n.step <= currentStep && (n.step + n.duration) > currentStep && n.type !== 'drums');
                    if (notesAt.length > 0) {
                        const sorted = [...notesAt].sort((a,b) => Note.midi(b.pitch) - Note.midi(a.pitch));
                        if (pitchVal) pitchVal.innerText = sorted[0].pitch;
                        const scaleToUse = state.globalScale !== '12-tone' ? state.globalScale : (state.scale || 'C major');
                        if (chordVal) chordVal.innerText = analyzeHarmonyAtStep(notesAt, scaleToUse) || "---";
                    } else {
                        if (pitchVal) pitchVal.innerText = "---";
                        if (chordVal) chordVal.innerText = "---";
                    }
                }

                const fftData = audioEngine.getFFT();
                const canvas = document.getElementById('fft-canvas');
                if (canvas) {
                    const ctx = canvas.getContext('2d');
                    ctx.clearRect(0, 0, canvas.width, canvas.height);
                    ctx.fillStyle = getComputedStyle(document.body).getPropertyValue('--accent-gold').trim() || '#c5a059';
                    const barWidth = canvas.width / fftData.length;
                    for (let i = 0; i < fftData.length; i++) {
                        const val = (fftData[i] + 140) / 140; 
                        const h = val * canvas.height;
                        if (Number.isFinite(h) && h > 0) {
                            ctx.globalAlpha = 0.3;
                            ctx.fillRect(i * barWidth, canvas.height - h, barWidth - 1, h);
                        }
                    }
                    ctx.globalAlpha = 1.0;
                }
                update3dViz(fftData);
            }, time);
        }, "32n");

        Tone.Transport.start();
        updateAnalysisOverlay("Playback Started");
    } catch (err) {
        console.error("Playback start failed:", err);
        updateAnalysisOverlay("Audio Init Failed", true);
    }
}

function stopPlayback() {
    updateState(draft => {
        draft.isPlaying = false;
    });
    
    // Stop with fade-out anti-aliasing
    audioEngine.stopAll().then(() => {
        Tone.Transport.stop();
        playbackParts.forEach(part => part.dispose());
        playbackParts = [];
        Tone.Transport.cancel(); 
        pianoRoll.setPlayhead(-1);
    });
}

// Keyboard Shortcuts
window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' && !e.target.readOnly) return;

    if (e.key === 'Escape' && pickingMode.active) {
        setPickingMode(false);
        return;
    }
    if (e.target.tagName === 'SELECT') return;
    
    // Check Macro Bindings
    const keyStr = (e.ctrlKey ? 'Ctrl+' : '') + (e.shiftKey ? 'Shift+' : '') + (e.altKey ? 'Alt+' : '') + e.key.toUpperCase();
    if (state.macroSettings) {
        for (const [id, data] of Object.entries(state.macroSettings)) {
            if (data.key === keyStr && keyStr !== '') {
                e.preventDefault();
                applyMacro(id);
                return;
            }
        }
    }

    if (e.code === 'Space') {
        e.preventDefault();
        state.isPlaying ? stopPlayback() : startPlayback();
    }
    if ((e.metaKey || e.ctrlKey) && e.key === 'z') {
        if (e.shiftKey) redo();
        else undo();
    }
    if (e.shiftKey && e.key === 'D') {
        duplicateSelected();
    }
    if (e.key === 'Backspace' || e.key === 'Delete') {
        if (pianoRoll.selectedNotes.length > 0) {
            const notesToDelete = [...pianoRoll.selectedNotes];
            
            // Trigger the centralized deletion logic (Task Refinement)
            if (pianoRoll.onNotesDeleted) {
                pianoRoll.onNotesDeleted(notesToDelete);
            }

            // Task 201: Update minimaps on delete
            const affectedGroups = new Set();
            notesToDelete.forEach(n => {
                if (n.groupId) affectedGroups.add(n.groupId);
                if (n.memberships) n.memberships.forEach(m => affectedGroups.add(m.groupId));
            });
            affectedGroups.forEach(gid => {
                const type = getGroupType(gid);
                if (type) renderLibrary(type);
            });

            pianoRoll.selectedNotes = [];
            if (pianoRoll.onSelectNote) pianoRoll.onSelectNote({ hideInspector: true });
        }
    }
});

function duplicateSelected() {
    if (pianoRoll.selectedNotes.length === 0) return;
    const newNotes = pianoRoll.selectedNotes.map(n => ({
        ...n,
        step: n.step + n.duration 
    }));
    updateState(draft => {
        draft.notes.push(...newNotes);
    });
    pianoRoll.selectedNotes = newNotes; 
    pianoRoll.setNotes(state.notes);
    if (pianoRoll.onSelectNote) pianoRoll.onSelectNote({ hideInspector: true });
    syncPlayback();
}

document.getElementById('btn-duplicate').addEventListener('click', duplicateSelected);

document.getElementById('btn-respell')?.addEventListener('click', () => {
    if (pianoRoll.selectedNotes.length === 0) {
        updateAnalysisOverlay("Please select notes to respell", true);
        return;
    }
    updateState(draft => {
        const ids = pianoRoll.selectedNotes.map(n => `${n.step}-${n.pitch}-${n.type}`);
        const selection = draft.notes.filter(n => ids.includes(`${n.step}-${n.pitch}-${n.type}`));
        selection.forEach(n => {
            const enharmonic = Note.enharmonic(n.pitch);
            if (enharmonic) n.pitch = enharmonic;
        });
    });
    pianoRoll.setNotes(state.notes);
    syncPlayback();
    updateAnalysisOverlay("Respelled selected notes");
});

// Event Listeners


document.getElementById('tempo-input').addEventListener('input', (e) => {
    const val = parseInt(e.target.value);
    if (!isNaN(val) && val > 0) {
        audioEngine.setBpm(val);
        updateState(draft => {
            draft.tempo = val;
        });
    }
});

document.getElementById('btn-clear').addEventListener('click', () => {
    updateState(draft => {
        draft.notes = [];
        draft.annotations = [];
        draft.instances = [];
        draft.spatialNodes = []; // Fix 1: Clear binaural nodes
        // Collections, samples, and wavetables are durable reusable assets.
        // Clearing the composition must never delete them.
    });
    pianoRoll.setNotes([], []);
    document.getElementById('ghost-context-menu')?.classList.add('hidden');
    syncPlayback();
    updateAnalysisOverlay("Project Cleared");
});

document.getElementById('btn-undo').addEventListener('click', undo);
document.getElementById('btn-redo').addEventListener('click', redo);

// Task 381: Undo Tree Context Menu & Long Press
let undoHoldTimer;
const btnUndo = document.getElementById('btn-undo');

const showUndoBranches = (e) => {
    const node = historyTree[currentHistoryId];
    if (!node) return;

    const branches = node.children.map(id => historyTree[id]).filter(Boolean);
    if (branches.length === 0 && !node.parentId) return;

    const menu = document.createElement('div');
    menu.id = 'undo-branch-menu';
    menu.className = 'ghost-context-menu'; // Use same styling
    menu.style.cssText = `position:fixed; left:${e.clientX || e.touches[0].clientX}px; top:${e.clientY || e.touches[0].clientY}px; background:var(--bg-panel); border:1px solid var(--accent-gold); padding:5px; z-index:10000; min-width:150px; display:flex; flex-direction:column; gap:2px; box-shadow:0 10px 30px rgba(0,0,0,0.8); border-radius:4px;`;
    
    const header = document.createElement('div');
    header.style.cssText = "font-size:0.6rem; color:var(--accent-gold); padding:5px; border-bottom:1px solid #444; font-family:Cinzel;";
    header.innerText = "HISTORY BRANCHES";
    menu.appendChild(header);

    const addOption = (label, action, color) => {
        const btn = document.createElement('button');
        btn.className = 'secondary-btn';
        btn.style.cssText = `font-size:0.7rem; text-align:left; padding:8px; border:none; color:${color || 'inherit'};`;
        btn.innerText = label;
        btn.onclick = () => { action(); menu.remove(); };
        menu.appendChild(btn);
    };

    if (node.parentId) {
        addOption("UNDO: " + node.label, undo, "#f55");
    }

    branches.forEach(branch => {
        addOption("REDO: " + branch.label, () => jumpToHistory(branch.id), "#4ade80");
    });

    addOption("OPEN HISTORY BROWSER...", () => {
        document.getElementById('history-browser-modal').classList.remove('hidden');
        renderHistoryBrowser();
    }, "var(--accent-gold)");

    document.body.appendChild(menu);
    const closeMenu = () => menu.remove();
    setTimeout(() => document.addEventListener('click', closeMenu, {once:true}), 10);
};

btnUndo.addEventListener('mousedown', (e) => {
    undoHoldTimer = setTimeout(() => showUndoBranches(e), 800);
});
btnUndo.addEventListener('touchstart', (e) => {
    undoHoldTimer = setTimeout(() => showUndoBranches(e), 800);
}, {passive:true});
btnUndo.addEventListener('mouseup', () => clearTimeout(undoHoldTimer));
btnUndo.addEventListener('touchend', () => clearTimeout(undoHoldTimer));

document.getElementById('btn-close-history-browser')?.addEventListener('click', () => {
    document.getElementById('history-browser-modal').classList.add('hidden');
});

document.getElementById('btn-toggle-view')?.addEventListener('click', (e) => {
    updateState(draft => {
        draft.currentView = draft.currentView === 'piano-roll' ? 'arrangement' : 'piano-roll';
    });
    
    const isArr = state.currentView === 'arrangement';
    document.getElementById('arrangement-view-container').classList.toggle('hidden', !isArr);
    const icon = isArr ? 'pianoroll' : 'arrangement';
    const label = isArr ? 'PIANO ROLL' : 'ARRANGEMENT';
    e.target.innerHTML = `<div class="nav-icon icon-${icon}" style="margin-right:4px;"></div> ${label}`;
    
    // Toggle active visual state briefly to show click, then reset if it's just a view toggle
    e.target.classList.add('active');
    setTimeout(() => {
        e.target.classList.remove('active');
    }, 150);

    if (isArr) {
        arrangement.resize();
        arrangement.updateLanes();
    } else {
        pianoRoll.resize();
    }
});

// Web worker pool for generation (Task 180)
const WORKER_COUNT = navigator.hardwareConcurrency ? Math.min(4, Math.max(2, navigator.hardwareConcurrency)) : 2;
const logicWorkers = [];
let currentWorkerIdx = 0;

try {
    for (let i = 0; i < WORKER_COUNT; i++) {
        const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
        w.onmessage = (e) => {
            const { id, result, error } = e.data;
            if (workerCallbacks.has(id)) {
                if (error) {
                    console.error("Worker Error:", error);
                    workerCallbacks.get(id)(null);
                } else {
                    workerCallbacks.get(id)(result);
                }
                workerCallbacks.delete(id);
            }
        };
        logicWorkers.push(w);
    }
} catch (e) {
    console.warn("Could not create module workers, falling back to synchronous generation.", e);
}

if (typeof SharedArrayBuffer !== 'undefined') {
    sharedNotesBuffer = new SharedArrayBuffer(10000 * 4 * 4); // max 10k notes
}

async function runAsyncGeneration(type, data) {
    if (logicWorkers.length > 0) {
        return new Promise((resolve) => {
            const id = workerMsgId++;
            workerCallbacks.set(id, resolve);
            
            let transferables = [];

            if (sharedNotesBuffer && data.melodyNotes) {
                const view = new Float32Array(sharedNotesBuffer);
                data.melodyNotes.forEach((n, i) => {
                    view[i*4] = n.step;
                    view[i*4+1] = Tone.Frequency(n.pitch).toMidi();
                    view[i*4+2] = n.duration;
                    view[i*4+3] = n.velocity || 1;
                });
                data.noteCount = data.melodyNotes.length;
                data.sharedBuffer = sharedNotesBuffer;
            }

            if (type === 'processDSP' && data.channels) {
                transferables = data.channels.map(c => c.buffer);
            }

            // Load-balance across workers
            const logicWorker = logicWorkers[currentWorkerIdx];
            currentWorkerIdx = (currentWorkerIdx + 1) % logicWorkers.length;
            logicWorker.postMessage({ type, data, id }, transferables);
        });
    } else {
        if (type === 'generateMelody') return generateMelodyLines(data.scaleRoot, data.scaleType, data.steps, data.rhythmNotes);
        if (type === 'generateHarmony') return generateHarmonization(data.melodyNotes, data.scaleRoot, data.scaleType, data.style);
        if (type === 'generateDrums') return generateDrumPattern(data.steps);
    }
}

// Generators
document.getElementById('btn-humanize').addEventListener('click', () => {
    updateState(draft => {
        draft.notes.forEach(n => {
            n.step += (Math.random() - 0.5) * 0.1;
            if (n.step < 0) n.step = 0;
            n.velocity = Math.min(1, Math.max(0.1, (n.velocity || 0.8) + (Math.random() - 0.5) * 0.2));
        });
    });
    pianoRoll.setNotes(state.notes);
    syncPlayback();
});

document.getElementById('btn-gen-melody').addEventListener('click', () => {
    const scale = document.getElementById('scale-select').value;
    const parts = scale.split(' ');
    coordinator.execute('GENERATE_MELODY', { 
        root: parts[0], 
        type: parts.slice(1).join(' '),
        rhythmNotes: state.notes.filter(n => n.type === 'rhythm')
    });
});

document.getElementById('btn-gen-harmony').addEventListener('click', () => {
    const scale = document.getElementById('scale-select').value;
    const parts = scale.split(' ');
    coordinator.execute('GENERATE_HARMONY', { 
        root: parts[0], 
        type: parts.slice(1).join(' '),
        style: document.getElementById('harmony-style').value
    });
});

document.getElementById('btn-auto-compose')?.addEventListener('click', () => {
    const motifMode = document.getElementById('auto-comp-motif').value;
    let motifNotes = [];
    if (motifMode === 'selected') {
        motifNotes = pianoRoll.selectedNotes.map(n => ({...n}));
        if (motifNotes.length > 0) {
            const minS = Math.min(...motifNotes.map(n => n.step));
            motifNotes.forEach(n => n.step -= minS);
        }
    }

    const parts = state.scale.split(' ');
    coordinator.execute('AUTO_COMPOSE', {
        form: document.getElementById('auto-comp-form').value,
        motifNotes,
        root: parts[0],
        type: parts.slice(1).join(' ')
    });
});

let analysisTimeout;
function updateAnalysisOverlay(message = null) {
    const overlay = document.getElementById('analysis-overlay');
    if (!overlay) return;
    
    const style = document.getElementById('harmony-style').value;
    const scale = document.getElementById('scale-select').value;
    
    let text = message || `Style: ${style.toUpperCase()} | Scale: ${scale}`;
    if (!message) {
        if (style === 'strict') text += ` | Profile: ${state.activeOrchestrationProfile.toUpperCase()}`;
        if (style === 'impressionist') text += ` | Diatonic 9ths Species Mapping`;
        if (style === 'russian') text += ` | Chromatic Mediant Root Shifts`;
        if (state.courseMode) text = `[PEDAGOGY] ${text}`;
    }
    
    overlay.innerText = text;
    overlay.classList.add('visible');
    
    if (analysisTimeout) clearTimeout(analysisTimeout);
    analysisTimeout = setTimeout(() => {
        overlay.classList.remove('visible');
    }, 1000);
}



// Import Functions
async function handleMidiImport(file, type) {
    try {
        const buffer = await file.arrayBuffer();
        const midi = new Midi(buffer);
        
        const ppq = midi.header.ppq;
        const ticksPer16th = ppq / 4;
        let notesAdded = 0;
        let importedNotes = [];

        midi.tracks.forEach(track => {
            track.notes.forEach(note => {
                let step = note.ticks / ticksPer16th;
                let duration = note.durationTicks / ticksPer16th;
                
                const quantizeVal = parseFloat(document.getElementById('import-quantize').value);
                if (quantizeVal > 0) {
                    const qSteps = quantizeVal / 0.25; 
                    step = Math.round(step / qSteps) * qSteps;
                    duration = Math.round(duration / qSteps) * qSteps;
                } else {
                    step = Math.round(step);
                    duration = Math.round(duration);
                }
                if (duration < 1) duration = 1;

                if (step < 32) {
                    if (step + duration > 32) duration = 32 - step;
                    
                    importedNotes.push({
                        step,
                        pitch: note.name,
                        duration,
                        type
                    });
                    notesAdded++;
                }
            });
        });

        if (notesAdded === 0) {
            alert("No notes found in the first 2 bars of the imported MIDI.");
        }

        updateState(draft => {
            draft.notes = draft.notes.filter(n => n.type !== type);
            draft.notes.push(...importedNotes);
        });
        
        pianoRoll.setNotes(state.notes);
        syncPlayback();
    } catch (err) {
        console.error("MIDI Import Error", err);
        alert("Could not import MIDI file");
    }
}

ui.events.on('click', 'import-melody', () => {
    document.getElementById('file-import-melody').click();
});

document.getElementById('file-import-melody').addEventListener('change', (e) => {
    if (e.target.files.length > 0) {
        handleMidiImport(e.target.files[0], 'melody');
    }
    e.target.value = null;
});

ui.events.on('click', 'import-harmony', () => {
    document.getElementById('file-import-harmony').click();
});

document.getElementById('file-import-harmony').addEventListener('change', (e) => {
    if (e.target.files.length > 0) {
        handleMidiImport(e.target.files[0], 'harmony');
    }
    e.target.value = null;
});

// Export Helper
function getNotesForExport() {
    const target = document.getElementById('export-target').value;
    let notes = state.notes;
    
    if (target === 'melody') {
        notes = state.notes.filter(n => n.type === 'melody');
    } else if (target === 'selected') {
        notes = pianoRoll.selectedNotes;
    }
    
    // Attach tuning overrides
    notes = notes.map(n => {
        let tuningOverride = undefined;
        if (n.tuningGroup) {
            const group = state.tuningGroups.find(g => g.id === n.tuningGroup);
            if (group && group.tuning) tuningOverride = group.tuning;
        }
        return { ...n, tuningOverride };
    });

    // Timeline Offset Management (Task 95)
    if (notes.length > 0) {
        const minStep = Math.min(...notes.map(n => n.step));
        if (minStep > 0) {
            notes = notes.map(n => ({ ...n, step: n.step - minStep }));
        }
    }
    return notes;
}



// Export Functions with Metadata (Remediation 12.21)
ui.events.on('click', 'export-koechlin', () => project.exportProject(state));
ui.events.on('click', 'export-musicxml', () => project.exportMusicXML(state));
ui.events.on('click', 'export-abc', () => project.exportABC(state));

document.getElementById('btn-export-tuning').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(customTuningData, null, 2)], { type: "application/json" });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = "custom_tuning.json";
    a.click();
});

document.getElementById('btn-import-tuning').addEventListener('click', () => {
    document.getElementById('file-import-tuning').click();
});

document.getElementById('file-import-tuning').addEventListener('change', async (e) => {
    if (e.target.files.length > 0) {
        const text = await e.target.files[0].text();
        const data = JSON.parse(text);
        customTuningData.splice(0, customTuningData.length, ...data);
        renderCustomTuningEditor();
        audioEngine.setTuning(state.tuning, scalaTuningData, customTuningData);
        updateAnalysisOverlay("Tuning Imported");
    }
});

ui.events.on('click', 'import-koechlin', () => {
    document.getElementById('file-import-koechlin').click();
});

document.getElementById('file-import-koechlin').addEventListener('change', async (e) => {
    if (e.target.files.length > 0) {
        const file = e.target.files[0];
        const buffer = await file.arrayBuffer();
        let loaded;
        
        try {
            // Try binary unpack (v3)
            const { unpack } = await import("msgpackr");
            loaded = unpack(new Uint8Array(buffer));
        } catch(err) {
            // Fallback to JSON (v2)
            const text = new TextDecoder().decode(buffer);
            try {
                loaded = JSON.parse(text);
            } catch(jsonErr) {
                updateAnalysisOverlay("Failed to parse project file", true);
                return;
            }
        }

        if (loaded && loaded.payload) {
            updateState(draft => {
                Object.assign(draft, loaded.payload);
                if (loaded.payload.settings) {
                    Object.assign(draft, loaded.payload.settings);
                }
                if (!draft.phrases) draft.phrases = [];
                if (!draft.melodies) draft.melodies = [];
                if (!draft.tuningGroups) draft.tuningGroups = [];
                if (!draft.instances) draft.instances = [];
                if (!draft.annotations) draft.annotations = [];
                
                if (!draft.mixer) draft.mixer = {};
                TrackRegistry.getTrackIds().forEach(id => {
                    if (!draft.mixer[id]) {
                        const track = TrackRegistry.getTrack(id);
                        draft.mixer[id] = { volume: track.defaultVolume, pan: 0, eq: { low: 0, mid: 0, high: 0 }, irMix: 1, instrument: track.defaultInstrument };
                    }
                    if (draft.mixer[id].irMix === undefined) draft.mixer[id].irMix = 1;
                });
                
                const settings = (loaded.payload.settings || loaded.payload);
                draft.mutedTracks = new Set(Array.isArray(settings.mutedTracks) ? settings.mutedTracks : []);
                draft.soloTracks = new Set(Array.isArray(settings.soloTracks) ? settings.soloTracks : []);
                draft.hiddenTracks = new Set(Array.isArray(settings.hiddenTracks) ? settings.hiddenTracks : []);
            });
            pianoRoll.setNotes(state.notes, state.annotations);
            pianoRoll.showChordLabels = state.showChordLabels;
            pianoRoll.useFlats = state.useFlats;
            document.getElementById('check-show-labels').checked = state.showChordLabels;
            document.getElementById('check-use-flats').checked = state.useFlats;
            
            syncGhostGroups();
            renderLibrary('phrases');
            renderLibrary('melodies');
            renderLibrary('tuningGroups');
            renderAnnotationsList();
            
            await audioEngine.syncSelectedInstruments(state.mixer);
            syncPlayback();
            updateAnalysisOverlay("Project Loaded");
        }
    }
});

ui.events.on('click', 'export-midi', () => {
    const exportNotes = getNotesForExport();
    if (exportNotes.length === 0) return;

    const midi = new Midi();
    midi.header.name = state.metadata.title || "Koechlin Composition";
    
    const melodyTrack = midi.addTrack();
    melodyTrack.name = "Melody";
    const harmonyTrack = midi.addTrack();
    harmonyTrack.name = "Harmony";

    const bassTrack = midi.addTrack();
    bassTrack.name = "Bass";
    const padTrack = midi.addTrack();
    padTrack.name = "Pad";

    exportNotes.forEach(n => {
        let track = melodyTrack;
        if (n.type === 'harmony') track = harmonyTrack;
        else if (n.type === 'bass') track = bassTrack;
        else if (n.type === 'pad') track = padTrack;
        
        // Convert to seconds for addNote (easier than ticks manually)
        // 1 step = 16th note = 0.25 beats
        const beatDur = 60 / state.tempo;
        const startTime = n.step * 0.25 * beatDur;
        const duration = n.duration * 0.25 * beatDur;
        
        track.addNote({
            midi: Tone.Frequency(n.pitch).toMidi(),
            time: startTime,
            duration: duration
        });
    });

    const blob = new Blob([midi.toArray()], { type: "audio/midi" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = "koechlin_composition.mid";
    a.click();
    URL.revokeObjectURL(url);
});

async function renderAndDownload(notes, filename, btn) {
    const originalText = btn.innerText;
    btn.innerText = "Rendering...";
    btn.disabled = true;

    try {
        const metadata = {
            title: state.metadata.title || filename.replace('.wav', ''),
            artist: state.metadata.author || "Koechlin Harmony Engine",
            product: `Style: ${state.harmonyStyle}, Scale: ${state.scale}`,
            software: "WebSim Harmony Engine v2.5",
            copyright: state.metadata.copyright || ''
        };
        const wavBlob = await audioEngine.renderOffline(notes, state.tempo, state.tuning, scalaTuningData, customTuningData, metadata);
        const url = URL.createObjectURL(wavBlob);
        const a = document.createElement('a');
        a.style.display = 'none';
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        // Give the browser time to start the download before revoking
        setTimeout(() => {
            URL.revokeObjectURL(url);
            document.body.removeChild(a);
        }, 1000);
    } catch (e) {
        console.error("Render error:", e);
        alert("Export failed: " + e.message);
    }

    btn.innerText = originalText;
    btn.disabled = false;
}

ui.events.on('click', 'export-wav', () => {
    const exportNotes = getNotesForExport();
    if (exportNotes.length === 0) return;
    renderAndDownload(exportNotes, "koechlin_composition.wav", document.getElementById('btn-export-wav'));
});

ui.events.on('click', 'export-stems', async (e, btn) => {
    const tracks = TrackRegistry.getTrackIds();
    
    const target = document.getElementById('export-target').value;
    const baseNotes = target === 'selected' ? pianoRoll.selectedNotes : state.notes;
    
    // Timeline Offset
    let minStep = 0;
    if (baseNotes.length > 0) minStep = Math.min(...baseNotes.map(n => n.step));
    
    for (const track of tracks) {
        let trackNotes = baseNotes.filter(n => n.type === track);
        if (trackNotes.length > 0) {
            trackNotes = trackNotes.map(n => {
                let tuningOverride = undefined;
                if (n.tuningGroup) {
                    const group = state.tuningGroups.find(g => g.id === n.tuningGroup);
                    if (group && group.tuning) tuningOverride = group.tuning;
                }
                return { ...n, step: n.step - minStep, tuningOverride };
            });
            await renderAndDownload(trackNotes, `koechlin_${track}_stem.wav`, btn);
        }
    }
});

// Add render buttons to track strips
document.querySelectorAll('.track-strip').forEach(strip => {
    const h4 = strip.querySelector('h4');
    const track = strip.querySelector('.vol-slider').dataset.track;
    
    const row = document.createElement('div');
    row.style.display = 'flex';
    row.style.gap = '4px';
    row.style.marginTop = '4px';

    const btn = document.createElement('button');
    btn.className = 'secondary-btn';
    btn.style.fontSize = '0.5rem';
    btn.style.padding = '2px 4px';
    btn.style.flex = '1';
    btn.innerText = 'RENDER';
    btn.onclick = () => {
        let trackNotes = state.notes.filter(n => n.type === track);
        if (trackNotes.length === 0) return;
        trackNotes = trackNotes.map(n => {
            let tuningOverride = undefined;
            if (n.tuningGroup) {
                const group = state.tuningGroups.find(g => g.id === n.tuningGroup);
                if (group && group.tuning) tuningOverride = group.tuning;
            }
            return { ...n, tuningOverride };
        });
        renderAndDownload(trackNotes, `track_${track}.wav`, btn);
    };

    const selBtn = document.createElement('button');
    selBtn.className = 'secondary-btn';
    selBtn.style.fontSize = '0.5rem';
    selBtn.style.padding = '2px 4px';
    selBtn.style.flex = '1';
    selBtn.innerText = 'SELECT NOTES';
    selBtn.onclick = () => {
        pianoRoll.selectedNotes = pianoRoll.notes.filter(n => n.type === track);
        document.querySelectorAll('.tool-btn').forEach(b => {
            b.classList.remove('active');
            if (b.dataset.tool === 'select') b.classList.add('active');
        });
        pianoRoll.setTool('select', { hideInspector: true });
        pianoRoll.triggerRedraw();
        updateAnalysisOverlay(`Selected all ${track} notes`);
    };

    row.appendChild(btn);
    row.appendChild(selBtn);
    strip.appendChild(row);
});

ui.events.on('click', 'share-project', async (e, btn) => {
    const originalText = btn.innerText;
    btn.innerText = "Sharing...";
    try {
        const compactState = state.notes.map(n => [n.step.toFixed(2), n.pitch, n.duration.toFixed(2), n.type.charAt(0), (n.velocity||1).toFixed(2)].join('|')).join(',');
        
        const response = await fetch('https://bytebin.lucko.me/post', {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain' },
            body: compactState
        });
        
        const data = await response.json();
        const url = new URL(window.location.href);
        url.hash = `cloud=${data.key}`;
        await navigator.clipboard.writeText(url.toString());
        alert("Shareable cloud link copied to clipboard!");
    } catch(err) {
        console.error("Cloud sync failed", err);
        const compactState = state.notes.map(n => [n.step.toFixed(2), n.pitch, n.duration.toFixed(2), n.type.charAt(0), (n.velocity||1).toFixed(2)].join('|')).join(',');
        const encoded = btoa(compactState);
        const url = new URL(window.location.href);
        url.hash = `load=${encoded}`;
        navigator.clipboard.writeText(url.toString());
        alert("Shareable link (fallback) copied to clipboard!");
    } finally {
        btn.innerText = originalText;
    }
});

// Load from share link
window.addEventListener('DOMContentLoaded', async () => {
    updateAnalysisOverlay();
    const hash = window.location.hash;
    let compactState = null;
    
    if (hash.startsWith('#cloud=')) {
        try {
            const key = hash.split('=')[1];
            const response = await fetch(`https://bytebin.lucko.me/${key}`);
            compactState = await response.text();
            window.location.hash = ''; 
        } catch(err) {
            console.error("Failed to load cloud state", err);
        }
    } else if (hash.startsWith('#load=')) {
        try {
            const encoded = hash.split('=')[1];
            compactState = atob(encoded);
            window.location.hash = ''; 
        } catch(e) {
            console.error("Failed to load from URL");
        }
    }
    
    if (compactState) {
        try {
            const loadedNotes = compactState.split(',').filter(Boolean).map(s => {
                const p = s.split('|');
                const types = { 'm': 'melody', 'h': 'harmony', 'b': 'bass', 'p': 'pad', 'r': 'rhythm', 'd': 'drums' };
                return { step: parseFloat(p[0]), pitch: p[1], duration: parseFloat(p[2]), type: types[p[3]] || 'melody', velocity: parseFloat(p[4] || 1) };
            });
            updateState(draft => { draft.notes = loadedNotes; });
            pianoRoll.setNotes(state.notes);
            syncPlayback();
        } catch(e) {
            console.error("Failed to parse state", e);
        }
    }
});

function renderAnnotationsList() {
    const container = document.getElementById('annotations-list-container');
    if (!container) return;
    
    try {
        container.innerHTML = '';
        const annos = [...(state.annotations || [])];
        
        if (annos.length === 0) {
            container.innerHTML = '<div style="font-size: 0.65rem; color: var(--text-muted); text-align: center; padding: 10px;">No annotations yet.</div>';
            return;
        }

        // Sort by step for consistent listing
        annos.sort((a, b) => {
            const getStep = (anno) => {
                if (anno.type === 'freeform') return anno.step || 0;
                const n = state.notes.find(note => note.annotationId === anno.id);
                return n ? n.step : 9999;
            };
            return getStep(a) - getStep(b);
        });

        annos.forEach((anno) => {
            const div = document.createElement('div');
            div.className = 'library-item';
            div.style.padding = '8px';
            div.style.gap = '10px';
            div.style.borderLeft = `4px solid ${anno.color || 'var(--accent-gold)'}`;
            div.style.cursor = 'pointer';
            div.style.background = 'rgba(255,255,255,0.03)';
            div.style.transition = 'background 0.2s';

            let desc = anno.text || (anno.type === 'freeform' ? 'Canvas Note' : 'Highlight');
            let locText = "";
            let targetStep = anno.step;
            let targetMidi = anno.midi;

            if (anno.type === 'selection') {
                const notes = state.notes.filter(n => n.annotationId === anno.id);
                if (notes.length > 0) {
                    const sortedNotes = notes.sort((a, b) => a.step - b.step);
                    targetStep = sortedNotes[0].step;
                    targetMidi = Note.midi(sortedNotes[0].pitch);
                    locText = `@ Step ${targetStep.toFixed(1)}, ${sortedNotes[0].pitch}${notes.length > 1 ? ` (+${notes.length-1} more)` : ''}`;
                } else {
                    locText = "Notes Missing";
                }
            } else {
                locText = `@ Step ${targetStep.toFixed(1)}, ${Note.fromMidi(targetMidi)}`;
            }

            div.innerHTML = `
                <div class="library-info" style="gap: 2px;">
                    <div class="library-title" style="font-size: 0.75rem; color: ${anno.color || 'var(--accent-gold)'}">${desc.toUpperCase()}</div>
                    <div class="library-meta" style="font-size: 0.6rem; opacity: 0.7;">${locText}</div>
                </div>
                <div style="display: flex; gap: 4px;">
                    <button class="secondary-btn anno-vis-btn" style="font-size: 0.5rem; padding: 4px 6px; ${anno.manuallyVisible ? 'border-color: var(--accent-gold); color: var(--accent-gold);' : ''}" title="Toggle Visibility">${anno.manuallyVisible ? 'VISIBLE' : 'HIDDEN'}</button>
                    <button class="secondary-btn anno-del-btn" style="font-size: 0.5rem; padding: 4px 6px; color: #f55; border-color: #522;">&times;</button>
                </div>
            `;

            div.onclick = (e) => {
                if (e.target.closest('.anno-del-btn') || e.target.closest('.anno-vis-btn')) return;
                if (targetStep != null && targetMidi != null) {
                    pianoRoll.panX = (targetStep * pianoRoll.colWidth) - (pianoRoll.width / 2);
                    const row = pianoRoll.getRowFromMidi(targetMidi);
                    if (row !== -1) pianoRoll.panY = (row * pianoRoll.rowHeight) - (pianoRoll.height / 2);
                    pianoRoll.clampPan();
                    pianoRoll.bgNeedsUpdate = true;
                    pianoRoll.triggerRedraw();
                    updateAnalysisOverlay(`Focus: ${desc}`);
                }
            };

            div.querySelector('.anno-vis-btn').onclick = (e) => {
                e.stopPropagation();
                updateState(draft => {
                    const a = draft.annotations.find(d => d.id === anno.id);
                    if (a) a.manuallyVisible = !a.manuallyVisible;
                }, false);
                renderAnnotationsList();
                pianoRoll.setNotes(state.notes, state.annotations);
            };

            div.querySelector('.anno-del-btn').onclick = (e) => {
                e.stopPropagation();
                if (confirm(`Delete annotation "${desc}"?`)) {
                    updateState(draft => {
                        draft.annotations = draft.annotations.filter(a => a.id !== anno.id);
                        draft.notes.forEach(n => {
                            if (n.annotationId === anno.id) {
                                delete n.annotationId;
                                delete n.highlightColor;
                            }
                        });
                    });
                    renderAnnotationsList();
                    pianoRoll.setNotes(state.notes, state.annotations);
                }
            };

            container.appendChild(div);
        });
    } catch (e) {
        console.error("Annotation list render error:", e);
        container.innerHTML = '<div style="color: #f55; font-size: 0.6rem; padding: 10px;">List Update Error.</div>';
    }
}

function renderLibrary(type) {
    const typeMap = {
        'phrases': 'phrase',
        'melodies': 'melody',
        'tuningGroups': 'tuning',
        'multiCollections': 'multis'
    };
    const listId = `${typeMap[type] || type}-library-list`;
    const container = document.getElementById(listId);
    if (!container) return;
    container.innerHTML = '';
    
    const items = state[type] || [];
    items.forEach((item, idx) => {
        const instances = (state.instances || []).filter(inst => String(inst.groupId) === String(item.id));
        // Even empty groups should be listed now as they might have empty instances (Task 196)
        
        const div = document.createElement('div');
        div.className = 'library-item';
        div.draggable = true;
        div.title = "Drag onto the Piano Roll to use";
        div.style.cursor = 'grab';
        
        div.addEventListener('dragstart', (e) => {
            e.dataTransfer.setData('application/json', JSON.stringify({ type, id: item.id }));
            e.dataTransfer.effectAllowed = 'copy';
            div.style.opacity = '0.5';
        });
        
        div.addEventListener('dragend', () => {
            div.style.opacity = '1';
        });

        // Task 234: Mobile Swipe Gestures
        let swipeStartX = 0;
        div.addEventListener('touchstart', (e) => { swipeStartX = e.touches[0].clientX; }, {passive: true});
        div.addEventListener('touchend', (e) => {
            const diffX = e.changedTouches[0].clientX - swipeStartX;
            if (diffX < -100) { // Swipe Left: Delete
                if (confirm(`Delete "${item.name}"?`)) {
                    updateState(draft => { draft[type].splice(idx, 1); });
                    syncGhostGroups(); renderLibrary(type);
                }
            } else if (diffX > 100) { // Swipe Right: Duplicate
                updateState(draft => {
                    const newItem = { ...item, id: Date.now(), name: item.name + " Copy" };
                    draft[type].push(newItem);
                });
                renderLibrary(type);
                updateAnalysisOverlay("Collection Duplicated via Swipe");
            }
        }, {passive: true});
        
        // Mini minimap
        const canvas = document.createElement('canvas');
        canvas.className = 'library-minimap';
        canvas.width = 80;
        canvas.height = 40;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#111';
        ctx.fillRect(0, 0, 80, 40);
        
        const noteMidis = item.notes.map(n => Note.midi(n.pitch));
        const minMidi = Math.min(...noteMidis);
        const maxMidi = Math.max(...noteMidis);
        const startStep = Math.min(...item.notes.map(n => n.step));
        const endStep = Math.max(...item.notes.map(n => n.step + n.duration));
        const dur = endStep - startStep;
        const range = (maxMidi - minMidi) || 1;
        
        ctx.fillStyle = item.color || '#c5a059';
        item.notes.forEach(n => {
            const rx = ((n.step - startStep) / (dur || 1)) * 70 + 5;
            const ry = 35 - (((Note.midi(n.pitch) - minMidi) / (range || 1)) * 30);
            const rw = Math.max(2, (n.duration / (dur || 1)) * 70);
            ctx.fillRect(rx, ry, rw, 4);
        });

        div.innerHTML = `
            <div class="library-info">
                <div class="library-title" style="cursor:pointer; text-decoration:underline dashed var(--accent-gold-dim);">${item.name || (type.charAt(0).toUpperCase() + type.slice(1, -1) + ' ' + (idx + 1))}</div>
                <div class="library-meta">${item.notes.length} notes${item.notes.length > 0 ? `, ${dur.toFixed(1)} steps` : ''}</div>
                
                <!-- Task 196 & Current: Instance Listing and Highlighting -->
                <div class="instance-list" style="margin-top: 4px; font-size: 0.55rem; color: var(--text-muted);">
                    ${instances.length > 0 ? `<div style="text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 2px;">Instances (${instances.length}):</div>` : ''}
                    ${instances.map(inst => {
                        const bounds = inst.baseBounds;
                        let loc = "";
                        if (bounds) loc = `@ Step ${Math.round(bounds.startStep + (inst.stepOffset||0))}, Pitch ${Note.fromMidi(Math.round(bounds.minMidi + (inst.pitchOffset||0)))}`;
                        
                        // Check if this instance's notes are selected
                        const instNotes = state.notes.filter(n => String(n.instanceId) === String(inst.id) || (n.memberships && n.memberships.some(m => String(m.instanceId) === String(inst.id))));
                        const isSelected = instNotes.length > 0 && instNotes.every(inote => 
                            pianoRoll.selectedNotes.some(sn => stepsEqual(sn.step, inote.step) && sn.pitch === inote.pitch && sn.type === inote.type)
                        );

                        return `<div class="instance-row ${isSelected ? 'selected' : ''}" data-inst-id="${inst.id}" style="padding: 1px 5px; border-left: 1px solid var(--accent-gold-dim); margin-bottom: 1px; display: flex; justify-content: space-between; align-items: center; cursor: pointer; transition: background 0.2s;">
                            <span class="inst-label" style="flex: 1;">ID: ${String(inst.id).slice(-4)} ${loc}</span>
                            <span class="inst-del-btn" data-inst-id="${inst.id}" style="color: #f55; cursor: pointer; padding: 0 4px; font-weight: bold;" title="Delete this instance only">×</span>
                        </div>`;
                    }).join('')}
                </div>

                ${type === 'tuningGroups' ? `
                <select class="lib-tuning-select" style="font-size: 0.6rem; margin-top: 4px; width: 100%; background: var(--bg-dark); color: var(--text-main); border: 1px solid var(--accent-gold-dim); padding: 2px;">
                    <option value="12tet" ${item.tuning === '12tet' ? 'selected' : ''}>12-TET (Standard)</option>
                    <option value="just" ${item.tuning === 'just' ? 'selected' : ''}>Just Intonation (C)</option>
                    <option value="pythagorean" ${item.tuning === 'pythagorean' ? 'selected' : ''}>Pythagorean (C)</option>
                    <option value="pelog" ${item.tuning === 'pelog' ? 'selected' : ''}>Pelog (Approximation)</option>
                    <option value="javanese" ${item.tuning === 'javanese' ? 'selected' : ''}>Javanese Slendro</option>
                    <option value="peruvian" ${item.tuning === 'peruvian' ? 'selected' : ''}>Peruvian Pentatonic</option>
                    <option value="mothra" ${item.tuning === 'mothra' ? 'selected' : ''}>Mothra</option>
                    <option value="dorias" ${item.tuning === 'dorias' ? 'selected' : ''}>Dorias</option>
                    <option value="rast" ${item.tuning === 'rast' ? 'selected' : ''}>Maqam Rast</option>
                    <option value="mohajira" ${item.tuning === 'mohajira' ? 'selected' : ''}>Mohajira</option>
                    <option value="otonal" ${item.tuning === 'otonal' ? 'selected' : ''}>Otonal</option>
                    <option value="31tet" ${item.tuning === '31tet' ? 'selected' : ''}>31-TET (Diatonic Subset)</option>
                    <option value="53tet" ${item.tuning === '53tet' ? 'selected' : ''}>53-TET (Pythagorean Subset)</option>
                </select>
                ` : ''}
            </div>
            <div class="library-controls">
                <input type="color" value="${item.color || '#c5a059'}" class="lib-color-pick" title="Box Color">
                <label style="font-size: 0.6rem; color: #888;"><input type="checkbox" class="lib-ghost-cb" ${item.showGhost ? 'checked' : ''}> Ghost</label>
                <button class="secondary-btn lib-select-btn" style="font-size: 0.5rem; padding: 2px 5px;">SELECT NOTES</button>
                <button class="secondary-btn lib-render-btn" style="font-size: 0.5rem; padding: 2px 5px;">RENDER</button>
                <button class="secondary-btn lib-del-btn" style="font-size: 0.5rem; padding: 2px 5px; color: #f55;">&times;</button>
            </div>
        `;
        div.prepend(canvas);
        
        div.querySelector('.lib-select-btn').onclick = (e) => {
            e.stopPropagation();
            const rect = e.target.getBoundingClientRect();
            // Create a pseudo-ghost object for the menu logic
            const pseudoGhost = {
                id: item.id,
                type: type,
                // We need an instanceId if we want "Select Notes" to work on sequence
                instanceId: (state.instances.find(inst => String(inst.groupId) === String(item.id)) || {}).id
            };
            showGhostContextMenu(pseudoGhost, rect.left + window.scrollX, rect.bottom + window.scrollY);
        };
        div.querySelector('.lib-select-btn').innerText = 'MENU';

        if (type === 'tuningGroups') {
            div.querySelector('.lib-tuning-select').onchange = (e) => {
                updateState(draft => { draft[type][idx].tuning = e.target.value; });
                syncPlayback();
            };
        }
        
        div.querySelector('.lib-color-pick').oninput = (e) => {
            updateState(draft => { draft[type][idx].color = e.target.value; });
            const dbMethod = { phrases: 'savePhrase', melodies: 'saveMelody', tuningGroups: 'saveTuning', multiCollections: 'saveMulti' }[type];
            const current = state[type]?.find(i => String(i.id) === String(item.id));
            if (dbMethod && current) dbService[dbMethod]({ id: String(current.id), ...current }).catch(() => {});
            syncGhostGroups();
            renderLibrary(type);
        };
        div.querySelector('.lib-ghost-cb').onchange = (e) => {
            updateState(draft => { draft[type][idx].showGhost = e.target.checked; });
            const dbMethod = { phrases: 'savePhrase', melodies: 'saveMelody', tuningGroups: 'saveTuning', multiCollections: 'saveMulti' }[type];
            const current = state[type]?.find(i => String(i.id) === String(item.id));
            if (dbMethod && current) dbService[dbMethod]({ id: String(current.id), ...current }).catch(() => {});
            syncGhostGroups();
        };
        div.querySelector('.lib-del-btn').onclick = () => {
            const itemId = item.id;
            if (!confirm(`Delete "${item.name || 'this collection'}" and all of its placed instances?`)) return;
            deleteCollection(itemId, type);
        };
        div.querySelector('.library-title').onclick = (e) => {
            e.stopPropagation();
            const newName = prompt(`Rename ${type.slice(0,-1)}:`, item.name);
            if (newName && newName !== item.name) {
                updateState(draft => {
                    const g = draft[type].find(i => String(i.id) === String(item.id));
                    if (g) g.name = newName;
                });
                const dbMethod = { phrases: 'savePhrase', melodies: 'saveMelody', tuningGroups: 'saveTuning', multiCollections: 'saveMulti' }[type];
                const current = state[type]?.find(i => String(i.id) === String(item.id));
                if (dbMethod && current) dbService[dbMethod]({ id: String(current.id), ...current }).catch(() => {});
                renderLibrary(type);
                syncGhostGroups();
            }
        };

        div.querySelector('.lib-render-btn').onclick = (e) => {
            const name = item.name || `${type}_${idx}`;
            let exportNotes = item.notes;
            if (type === 'tuningGroups' && item.tuning) {
                exportNotes = exportNotes.map(n => ({...n, tuningOverride: item.tuning}));
            }
            renderAndDownload(exportNotes, `render_${name}.wav`, e.target);
        };

        container.appendChild(div);
    });

    // Individual Instance row listeners (Highlight and Select)
    container.querySelectorAll('.instance-row').forEach(row => {
        const instId = row.dataset.instId;
        
        row.onmouseenter = () => {
            pianoRoll.highlightedInstanceId = instId;
            pianoRoll.triggerRedraw();
        };
        
        row.onmouseleave = () => {
            pianoRoll.highlightedInstanceId = null;
            pianoRoll.triggerRedraw();
        };

        row.onclick = (e) => {
            if (e.target.classList.contains('inst-del-btn')) return;
            e.stopPropagation();
            
            // 1. Select notes
            const matchNotes = state.notes.filter(n => 
                String(n.instanceId) === String(instId) || 
                (n.memberships && n.memberships.some(m => String(m.instanceId) === String(instId)))
            );
            pianoRoll.selectedNotes = matchNotes;
            
            // 2. Pan to instance
            if (matchNotes.length > 0) {
                const avgStep = matchNotes.reduce((sum, n) => sum + n.step, 0) / matchNotes.length;
                const minMidi = Math.min(...matchNotes.map(n => Note.midi(n.pitch)));
                const maxMidi = Math.max(...matchNotes.map(n => Note.midi(n.pitch)));
                const avgMidi = (minMidi + maxMidi) / 2;
                
                pianoRoll.panX = (avgStep * pianoRoll.colWidth) - (pianoRoll.width / 2);
                const rowIndex = pianoRoll.getRowFromMidi(Math.round(avgMidi));
                if (rowIndex !== -1) {
                    pianoRoll.panY = (rowIndex * pianoRoll.rowHeight) - (pianoRoll.height / 2);
                }
                pianoRoll.clampPan();
            } else {
                // Pan to ghost box if empty
                const inst = state.instances.find(i => String(i.id) === String(instId));
                if (inst && inst.baseBounds) {
                    const avgStep = (inst.baseBounds.startStep + inst.baseBounds.endStep) / 2 + (inst.stepOffset || 0);
                    const avgMidi = (inst.baseBounds.minMidi + inst.baseBounds.maxMidi) / 2 + (inst.pitchOffset || 0);
                    pianoRoll.panX = (avgStep * pianoRoll.colWidth) - (pianoRoll.width / 2);
                    const rowIndex = pianoRoll.getRowFromMidi(Math.round(avgMidi));
                    if (rowIndex !== -1) {
                        pianoRoll.panY = (rowIndex * pianoRoll.rowHeight) - (pianoRoll.height / 2);
                    }
                    pianoRoll.clampPan();
                }
            }
            
            pianoRoll.bgNeedsUpdate = true;
            pianoRoll.triggerRedraw();
            updateAnalysisOverlay("Instance Selected & Located");
        };
    });

    // Individual Instance deletion listeners
    container.querySelectorAll('.inst-del-btn').forEach(btn => {
        btn.onclick = (e) => {
            e.stopPropagation();
            const instId = e.target.dataset.instId;
            if (confirm("Delete this specific instance?")) {
                deleteInstance(instId);
            }
        };
    });
}

function syncGhostGroups() {
    const ghosts = [];
    if (!state.instances || !Array.isArray(state.instances)) {
        if (pianoRoll) pianoRoll.setGhostGroups([]);
        return;
    }
    
    state.instances.forEach(inst => {
        const groupList = state[inst.type];
        if (!groupList || !Array.isArray(groupList)) return;
        
        const group = groupList.find(g => String(g.id) === String(inst.groupId));
        if (group && (group.showGhost !== false)) {
            let minStep, maxStep, minMidi, maxMidi;
            // Ensure we check both primary instanceId and membership array
            const instNotes = state.notes.filter(n => 
                String(n.instanceId) === String(inst.id) || 
                (n.memberships && n.memberships.some(m => String(m.instanceId) === String(inst.id)))
            );
            
            if (instNotes.length > 0) {
                minStep = Math.min(...instNotes.map(n => n.step));
                maxStep = Math.max(...instNotes.map(n => n.step + n.duration));
                const midis = instNotes.map(n => Note.midi(n.pitch)).filter(m => m !== null);
                if (midis.length === 0) return;
                minMidi = Math.min(...midis);
                maxMidi = Math.max(...midis);
            } else if (inst.baseBounds) {
                minStep = inst.baseBounds.startStep + (inst.stepOffset || 0);
                maxStep = inst.baseBounds.endStep + (inst.stepOffset || 0);
                minMidi = inst.baseBounds.minMidi + (inst.pitchOffset || 0);
                maxMidi = inst.baseBounds.maxMidi + (inst.pitchOffset || 0);
            } else {
                return;
            }
            
            if (isNaN(minStep) || isNaN(maxStep) || isNaN(minMidi) || isNaN(maxMidi)) return;

            ghosts.push({
                id: group.id,
                instanceId: inst.id,
                type: inst.type,
                startStep: minStep,
                endStep: maxStep,
                minMidi,
                maxMidi,
                color: group.color || '#c5a059',
                active: true
            });
        }
    });
    if (pianoRoll) pianoRoll.setGhostGroups(ghosts);
}

function addSelectionToLibrary(type) {
    if (pianoRoll.selectedNotes.length === 0) {
        updateAnalysisOverlay("Select notes first", true);
        return;
    }
    const name = prompt(`Enter ${type.slice(0, -1)} name:`, `${type.charAt(0).toUpperCase() + type.slice(1, -1)} ${state[type].length + 1}`);
    if (!name) return;
    
    coordinator.execute('ADD_TO_LIBRARY', {
        type, name, notes: pianoRoll.selectedNotes.map(n => ({...n})),
        color: type === 'phrases' ? '#c5a059' : (type === 'melodies' ? '#5d7c80' : '#8b5cf6')
    }).then(() => {
        const dbMethod = { phrases: 'savePhrase', melodies: 'saveMelody', tuningGroups: 'saveTuning', multiCollections: 'saveMulti' }[type];
        const saved = [...(state[type] || [])].reverse().find(item => item.name === name);
        if (dbMethod && saved) dbService[dbMethod]({ id: String(saved.id), ...saved }).catch(() => {});
    });
}

document.getElementById('btn-add-phrase').onclick = () => addSelectionToLibrary('phrases');
document.getElementById('btn-add-melody').onclick = () => addSelectionToLibrary('melodies');
document.getElementById('btn-add-tuning-group').onclick = () => addSelectionToLibrary('tuningGroups');
document.getElementById('btn-add-multi').onclick = () => addSelectionToLibrary('multiCollections');

document.getElementById('btn-clear-phrases').onclick = () => {
    if (confirm('Clear ALL phrases? This cannot be undone.')) {
        updateState(draft => { draft.phrases = []; });
        dbService.clearPhrases().catch(() => {});
        renderLibrary('phrases');
        syncGhostGroups();
        updateAnalysisOverlay('All phrases cleared');
    }
};
document.getElementById('btn-clear-melodies').onclick = () => {
    if (confirm('Clear ALL melodies? This cannot be undone.')) {
        updateState(draft => { draft.melodies = []; });
        dbService.clearMelodies().catch(() => {});
        renderLibrary('melodies');
        syncGhostGroups();
        updateAnalysisOverlay('All melodies cleared');
    }
};
document.getElementById('btn-clear-tunings').onclick = () => {
    if (confirm('Clear ALL tunings? This cannot be undone.')) {
        updateState(draft => { draft.tuningGroups = []; });
        dbService.clearTunings().catch(() => {});
        renderLibrary('tuningGroups');
        syncGhostGroups();
        updateAnalysisOverlay('All tunings cleared');
    }
};
document.getElementById('btn-clear-multis').onclick = () => {
    if (confirm('Clear ALL multi-collections? This cannot be undone.')) {
        updateState(draft => { draft.multiCollections = []; });
        dbService.clearMultis().catch(() => {});
        renderLibrary('multiCollections');
        syncGhostGroups();
        updateAnalysisOverlay('All multi-collections cleared');
    }
};
document.getElementById('btn-clear-drums').onclick = () => {
    if (confirm('Clear ALL drum patterns? This cannot be undone.')) {
        updateState(draft => { draft.drumPatterns = []; });
        dbService.clearDrumPatterns().catch(() => {});
        renderDrumLibrary();
        syncGhostGroups();
        updateAnalysisOverlay('All drum patterns cleared');
    }
};

const DRUM_PRESETS = [
    { 
        id: 'p1', 
        name: "Classic 4-on-the-Floor", 
        grid: [
            [true, false, false, false, true, false, false, false, true, false, false, false, true, false, false, false], // Kick
            [false, false, false, false, true, false, false, false, false, false, false, false, true, false, false, false], // Snare
            [true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true], // Closed Hat
            [false, false, false, false, false, false, false, false, false, false, false, false, false, false, false, false], // Open Hat
            [false, false, false, false, false, false, false, false, false, false, false, false, false, false, false, false]  // Perc
        ]
    },
    { 
        id: 'p2', 
        name: "Standard Backbeat", 
        grid: [
            [true, false, false, false, false, false, false, false, true, false, true, false, false, false, false, false], // Kick
            [false, false, false, false, true, false, false, false, false, false, false, false, true, false, false, false], // Snare
            [true, false, true, false, true, false, true, false, true, false, true, false, true, false, true, false], // Closed Hat
            [false, false, false, false, false, false, false, false, false, false, false, false, false, false, false, false], // Open Hat
            [false, false, false, false, false, false, false, false, false, false, false, false, false, false, false, false]  // Perc
        ]
    },
    { 
        id: 'p3', 
        name: "Syncopated Latin", 
        grid: [
            [true, false, false, true, false, false, true, false, false, false, true, false, false, false, false, false], 
            [false, false, false, false, true, false, false, false, false, false, false, false, true, false, false, false], 
            [true, false, true, false, true, false, true, false, true, false, true, false, true, false, true, false],
            [false, false, true, false, false, false, true, false, false, false, true, false, false, false, true, false],
            [true, false, false, false, true, false, false, false, true, false, false, false, true, false, false, false]
        ]
    },
    {
        id: 'p4',
        name: "Breakbeat Funk",
        grid: [
            [true, false, false, false, false, false, true, false, false, true, false, false, false, false, false, false],
            [false, false, false, false, true, false, false, false, false, false, false, true, true, false, false, false],
            [true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true],
            [false, false, false, false, false, false, false, false, false, false, false, false, false, false, true, false],
            [false, true, false, false, false, false, false, false, false, false, false, false, false, false, false, false]
        ]
    },
    {
        id: 'p5',
        name: "Jazz Swing",
        grid: [
            [true, false, false, false, false, false, false, false, true, false, false, false, false, false, false, false],
            [false, false, false, false, true, false, false, false, false, false, false, false, true, false, false, false],
            [true, false, false, true, true, false, false, true, true, false, false, true, true, false, false, true],
            [false, false, false, false, false, false, false, false, false, false, false, false, false, false, false, false],
            [false, false, false, false, false, false, false, false, false, false, false, false, false, false, false, false]
        ]
    },
    {
        id: 'p6',
        name: "Trap Foundation",
        grid: [
            [true, false, false, false, false, false, false, true, false, true, false, false, false, false, false, false],
            [false, false, false, false, true, false, false, false, false, false, false, false, true, false, false, false],
            [true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true],
            [false, false, false, false, false, false, false, false, false, false, false, false, false, false, false, false],
            [false, false, false, false, false, false, false, false, false, false, false, false, false, false, false, false]
        ]
    }
];

const drumSeq = {
    canvas: document.getElementById('drum-sequencer-canvas'),
    ctx: document.getElementById('drum-sequencer-canvas')?.getContext('2d'),
    stepCount: 16,
    parts: ['Kick', 'Snare', 'Closed Hat', 'Open Hat', 'Perc'],
    pitches: [36, 38, 42, 44, 49],
    init() {
        if (!this.canvas) return;
        if (!this._eventsAdded) {
            this.canvas.addEventListener('mousedown', (e) => this.handleClick(e));
            document.getElementById('drum-step-count')?.addEventListener('change', (e) => {
                const newStepCount = parseInt(e.target.value);
                updateState(draft => {
                    let activePattern = draft.drumPatterns.find(p => String(p.id) === String(draft.activeDrumPatternId));
                    if (!activePattern) {
                        const preset = DRUM_PRESETS.find(p => String(p.id) === String(draft.activeDrumPatternId));
                        if (preset) {
                            activePattern = JSON.parse(JSON.stringify(preset));
                            activePattern.id = Date.now();
                            activePattern.name += " (Custom)";
                            draft.drumPatterns.push(activePattern);
                            draft.activeDrumPatternId = activePattern.id;
                        }
                    }

                    if (activePattern) {
                        // Resizing logic: pad or crop grid
                        activePattern.grid.forEach(row => {
                            while (row.length < newStepCount) row.push(false);
                            if (row.length > newStepCount) row.length = newStepCount;
                        });

                        // Re-build pattern notes for collection
                        const patternNotes = [];
                        activePattern.grid.forEach((row, pIdx) => {
                            row.forEach((active, s) => {
                                if (active) patternNotes.push({ 
                                    step: s, 
                                    pitch: Note.fromMidi(this.pitches[pIdx]), 
                                    duration: 1, 
                                    type: 'drums',
                                    velocity: 0.8,
                                    groupNoteId: `dn_${pIdx}_${s}`
                                });
                            });
                        });
                        activePattern.notes = patternNotes;

                        // Update all related instances on main canvas
                        const patternId = activePattern.id;
                        const instances = (draft.instances || []).filter(inst => String(inst.groupId) === String(patternId));
                        draft.notes = draft.notes.filter(n => String(n.groupId) !== String(patternId));
                        instances.forEach(inst => {
                            const offset = (inst.baseBounds ? inst.baseBounds.startStep : 0) + (inst.stepOffset || 0);
                            patternNotes.forEach(pn => {
                                draft.notes.push({
                                    ...pn,
                                    step: pn.step + offset,
                                    groupId: patternId,
                                    instanceId: inst.id
                                });
                            });
                        });
                    }
                });
                this.stepCount = newStepCount;
                this.render();
                renderDrumLibrary();
                pianoRoll.setNotes(state.notes);
                syncPlayback();
            });
            this._eventsAdded = true;
        }
        this.stepCount = parseInt(document.getElementById('drum-step-count')?.value || 16);
        this.resize();
        this.render();
    },
    resize() {
        const parent = document.getElementById('drum-grid-wrapper');
        if (!parent) return;
        this.canvas.width = parent.clientWidth * devicePixelRatio;
        this.canvas.height = 200 * devicePixelRatio;
        this.canvas.style.width = parent.clientWidth + 'px';
        this.canvas.style.height = '200px';
        this.ctx.scale(devicePixelRatio, devicePixelRatio);
    },
    render() {
        const ctx = this.ctx;
        if (!ctx) return;
        const w = this.canvas.width / devicePixelRatio;
        const h = this.canvas.height / devicePixelRatio;
        ctx.clearRect(0, 0, w, h);
        
        const computed = getComputedStyle(document.body);
        const textColor = computed.getPropertyValue('--text-main').trim() || '#c5a059';
        const gridLine = computed.getPropertyValue('--grid-line').trim() || '#333';
        const drumColor = computed.getPropertyValue('--note-drums').trim() || '#4ade80';
        
        let activePattern = state.drumPatterns.find(p => String(p.id) === String(state.activeDrumPatternId));
        if (!activePattern) {
             activePattern = DRUM_PRESETS.find(p => String(p.id) === String(state.activeDrumPatternId));
        }
        
        const currentSteps = activePattern ? activePattern.grid[0].length : 16;
        this.stepCount = currentSteps;
        const grid = activePattern ? activePattern.grid : Array(5).fill(0).map(() => Array(this.stepCount).fill(false));
        
        const rowH = 30;
        const colW = (w - 80) / this.stepCount;
        
        ctx.font = 'bold 9px Lato';
        this.parts.forEach((name, i) => {
            ctx.fillStyle = textColor; 
            ctx.fillText(name.toUpperCase(), 10, i * rowH + 18);
            
            for (let s = 0; s < this.stepCount; s++) {
                const isActive = grid[i][s];
                const isDownbeat = s % 4 === 0;
                const isFirstOfMeasures = s % 16 === 0;
                
                if (isActive) {
                    ctx.fillStyle = drumColor;
                } else {
                    const group = Math.floor(s / 4);
                    ctx.fillStyle = group % 2 === 0 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.1)';
                }
                ctx.fillRect(80 + s * colW + 1, i * rowH + 1, colW - 2, rowH - 2);
                
                if (isDownbeat) {
                    ctx.strokeStyle = isFirstOfMeasures ? textColor : 'rgba(255,255,255,0.2)';
                    ctx.lineWidth = isFirstOfMeasures ? 1 : 0.5;
                    ctx.strokeRect(80 + s * colW, i * rowH, colW, rowH);
                } else {
                    ctx.strokeStyle = gridLine;
                    ctx.lineWidth = 0.3;
                    ctx.strokeRect(80 + s * colW, i * rowH, colW, rowH);
                }
            }
        });
    },
    handleClick(e) {
        const rect = this.canvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        if (x < 80) return;
        
        const rowH = 30;
        const colW = (rect.width - 80) / this.stepCount;
        const step = Math.floor((x - 80) / colW);
        const partIdx = Math.floor(y / rowH);
        
        if (partIdx >= 0 && partIdx < this.parts.length && step >= 0 && step < this.stepCount) {
             updateState(draft => {
                 let activePattern = draft.drumPatterns.find(p => String(p.id) === String(draft.activeDrumPatternId));
                 if (!activePattern) {
                    const preset = DRUM_PRESETS.find(p => String(p.id) === String(draft.activeDrumPatternId));
                    if (preset) {
                        activePattern = JSON.parse(JSON.stringify(preset));
                        activePattern.id = Date.now();
                        activePattern.name += " (Custom)";
                        draft.drumPatterns.push(activePattern);
                        draft.activeDrumPatternId = activePattern.id;
                    } else {
                        const newId = Date.now();
                        activePattern = { 
                            id: newId, 
                            name: 'Pattern ' + (draft.drumPatterns.length + 1), 
                            grid: Array(5).fill(0).map(() => Array(this.stepCount).fill(false)) 
                        };
                        draft.drumPatterns.push(activePattern);
                        draft.activeDrumPatternId = newId;
                    }
                 }

                 activePattern.grid[partIdx][step] = !activePattern.grid[partIdx][step];
                 
                 // Update the canonical notes for this pattern collection
                 const patternNotes = [];
                 activePattern.grid.forEach((row, pIdx) => {
                     row.forEach((active, s) => {
                         if (active) patternNotes.push({ 
                            step: s, 
                            pitch: Note.fromMidi(this.pitches[pIdx]), 
                            duration: 1, 
                            type: 'drums',
                            velocity: 0.8,
                            groupNoteId: `dn_${pIdx}_${s}`
                        });
                     });
                 });
                 activePattern.notes = patternNotes;

                 // Update all related instances already on the canvas
                 const patternId = activePattern.id;
                 const instances = (draft.instances || []).filter(inst => String(inst.groupId) === String(patternId));
                 
                 // Only remove notes that belong to an instance of the pattern currently being edited
                 draft.notes = draft.notes.filter(n => String(n.groupId) !== String(patternId));

                 // Re-add notes for every instance based on new pattern definition
                 instances.forEach(inst => {
                    const offset = (inst.baseBounds ? inst.baseBounds.startStep : 0) + (inst.stepOffset || 0);
                    patternNotes.forEach(pn => {
                        draft.notes.push({
                            ...pn,
                            step: pn.step + offset,
                            groupId: patternId,
                            instanceId: inst.id
                        });
                    });
                 });
             });
             this.render();
             renderDrumLibrary();
             pianoRoll.setNotes(state.notes);
             syncPlayback();
        }
    }
};



function renderDrumLibrary() {
    const container = document.getElementById('drum-pattern-library-list');
    const projectContainer = document.getElementById('drum-project-instances-list');
    if (!container || !projectContainer) return;
    
    container.innerHTML = '';
    projectContainer.innerHTML = '';

    // Render "In Project" section first
    const drumInstances = (state.instances || []).filter(inst => inst.type === 'drumPatterns');
    if (drumInstances.length > 0) {
        const header = document.createElement('div');
        header.style.cssText = "font-size:0.6rem; color:var(--accent-gold); margin: 0 0 5px 0; border-bottom: 1px solid var(--accent-gold-dim); padding-bottom:2px; font-family:Cinzel;";
        header.innerText = "DRUMS IN PROJECT";
        projectContainer.appendChild(header);

        drumInstances.forEach(inst => {
            const group = state.drumPatterns.find(dp => String(dp.id) === String(inst.groupId));
            if (!group) return;

            const div = document.createElement('div');
            div.className = 'library-item';
            div.style.padding = '6px';
            div.style.fontSize = '0.7rem';
            div.style.borderLeft = '4px solid #4ade80';
            div.style.marginBottom = '4px';

            const startStep = inst.baseBounds ? inst.baseBounds.startStep : (inst.stepOffset || 0);

            div.innerHTML = `
                <div class="library-info">
                    <div style="font-weight:bold; color:#4ade80;">${group.name.toUpperCase()} (ID: ${String(inst.id).slice(-4)})</div>
                    <div style="font-size:0.55rem; color:var(--text-muted);">Step ${Math.round(startStep)}</div>
                </div>
                <div class="library-controls">
                    <button class="secondary-btn focus-btn" style="font-size:0.45rem; padding:2px 4px;">FOCUS</button>
                    <button class="secondary-btn inst-del-btn" style="font-size:0.45rem; padding:2px 4px; color:#f55; border-color:#522;">&times;</button>
                </div>
            `;

            div.querySelector('.focus-btn').onclick = () => {
                const step = (inst.baseBounds?.startStep || 0) + (inst.stepOffset || 0);
                pianoRoll.panX = (step * pianoRoll.colWidth) - (pianoRoll.width / 2);
                pianoRoll.clampPan();
                pianoRoll.triggerRedraw();
                updateAnalysisOverlay(`Focused Drum Instance ${String(inst.id).slice(-4)}`);
            };

            div.querySelector('.inst-del-btn').onclick = (e) => {
                e.stopPropagation();
                if (confirm("Delete this drum instance?")) {
                    deleteInstance(inst.id);
                    renderDrumLibrary();
                }
            };

            projectContainer.appendChild(div);
        });
    }

    const createSection = (title, items, isPreset = false) => {
        const header = document.createElement('div');
        header.style.cssText = "font-size:0.6rem; color:var(--accent-gold); margin: 10px 0 5px 0; border-bottom: 1px solid var(--accent-gold-dim); padding-bottom:2px; font-family:Cinzel;";
        header.innerText = title.toUpperCase();
        container.appendChild(header);

        items.forEach((p, idx) => {
            const div = document.createElement('div');
            div.className = 'library-item';
            div.draggable = true;
            div.style.cursor = 'grab';
            div.style.padding = '8px';
            div.style.gap = '10px';

            div.addEventListener('dragstart', (e) => {
                e.dataTransfer.setData('application/json', JSON.stringify({ type: 'drumPatterns', id: p.id }));
                e.dataTransfer.effectAllowed = 'copy';
                div.style.opacity = '0.5';
            });
            div.addEventListener('dragend', () => div.style.opacity = '1');

            // Pattern Minimap
            const canvas = document.createElement('canvas');
            canvas.className = 'library-minimap';
            canvas.width = 60;
            canvas.height = 30;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#111';
            ctx.fillRect(0, 0, 60, 30);
            
            let patternSteps = 16;
            if (p.grid && p.grid[0]) {
                patternSteps = p.grid[0].length;
                const cw = 60 / patternSteps;
                const rh = 30 / 5;
                ctx.fillStyle = '#4ade80';
                p.grid.forEach((row, rIdx) => {
                    row.forEach((active, s) => {
                        if (active) ctx.fillRect(s * cw, rIdx * rh, cw - 1, rh - 1);
                    });
                });
            } else if (p.notes && p.notes.length > 0) {
                // Fallback rendering for note-based drum patterns
                const startStep = Math.min(...p.notes.map(n => n.step));
                const endStep = Math.max(...p.notes.map(n => n.step + n.duration));
                const dur = Math.max(1, endStep - startStep);
                patternSteps = Math.max(16, Math.ceil(dur));
                const cw = 60 / patternSteps;
                ctx.fillStyle = '#4ade80';
                p.notes.forEach(n => {
                    const pitch = Note.midi(n.pitch);
                    const rowIdx = drumSeq.pitches.indexOf(pitch);
                    if (rowIdx !== -1) {
                        ctx.fillRect((n.step - startStep) * cw, rowIdx * (30/5), cw * n.duration, (30/5)-1);
                    }
                });
            }

            div.innerHTML = `
                <div class="library-info">
                    <div class="library-title" style="font-size: 0.75rem;">${p.name.toUpperCase()}</div>
                    <div class="library-meta" style="font-size: 0.55rem;">${patternSteps} Steps • Drag to Canvas</div>
                </div>
                <div class="library-controls" style="flex-wrap: wrap; justify-content: flex-end;">
                    <button class="secondary-btn drum-edit-btn" style="padding: 4px 6px;" title="Edit Pattern"><div class="nav-icon icon-edit" style="width:0.8rem; height:0.8rem;"></div></button>
                    <button class="secondary-btn drum-populate-btn" style="padding: 4px 6px; border-color: var(--accent-gold);" title="Tile across composition"><div class="nav-icon icon-add-box" style="width:0.8rem; height:0.8rem;"></div></button>
                    ${!isPreset ? `<button class="secondary-btn drum-del-btn" style="font-size: 0.45rem; padding: 2px 4px; color: #f55; border-color: #522;">&times;</button>` : ''}
                </div>
            `;
            div.prepend(canvas);

            div.querySelector('.drum-edit-btn').onclick = (e) => {
                e.stopPropagation();
                updateState(draft => { draft.activeDrumPatternId = p.id; });
                const container = document.getElementById('drum-sequencer-container');
                container.classList.remove('hidden');
                document.getElementById('editor-area').classList.add('split-view');
                drumSeq.init();
                drumSeq.render();
                pianoRoll.resize();
            };

            div.querySelector('.drum-populate-btn').onclick = (e) => {
                e.stopPropagation();
                if (confirm(`Populate drum track with tiled pattern "${p.name}"?`)) {
                    populateDrumTrackWithPattern(p);
                }
            };

            if (!isPreset) {
                div.querySelector('.drum-del-btn').onclick = (e) => {
                    e.stopPropagation();
                    if (confirm(`Delete custom pattern "${p.name}"?`)) {
                        const patternId = p.id;
                        updateState(draft => {
                            draft.drumPatterns = draft.drumPatterns.filter(dp => dp.id !== patternId);
                            if (draft.activeDrumPatternId === patternId) draft.activeDrumPatternId = null;
                        });
                        dbService.deleteDrumPattern(String(patternId)).catch(() => {});
                        renderDrumLibrary();
                        drumSeq.render();
                    }
                };
            }
            container.appendChild(div);
        });
    };

    createSection("Factory Presets", DRUM_PRESETS, true);
    if (state.drumPatterns.length > 0) {
        createSection("My Patterns", state.drumPatterns, false);
    }
}

function populateDrumTrackWithPattern(p) {
    if (!p || !p.grid || !p.grid[0]) return;
    coordinator.execute('POPULATE_DRUMS', { pattern: p });
}

document.getElementById('btn-add-drum-pattern')?.addEventListener('click', () => {
    const name = prompt("Enter pattern name:", "Pattern " + (state.drumPatterns.length + 1));
    if (name) {
        updateState(draft => {
            const id = Date.now();
            draft.drumPatterns.push({ id, name, grid: Array(5).fill(0).map(() => Array(16).fill(false)) });
            draft.activeDrumPatternId = id;
        });
        renderDrumLibrary();
        const seqCont = document.getElementById('drum-sequencer-container');
        if (seqCont.classList.contains('hidden')) {
             seqCont.classList.remove('hidden');
             document.getElementById('editor-area').classList.add('split-view');
        }
        drumSeq.init();
        drumSeq.render();
    }
});

document.getElementById('btn-save-current-drum-pattern')?.addEventListener('click', () => {
    let activePattern = state.drumPatterns.find(p => String(p.id) === String(state.activeDrumPatternId));
    if (!activePattern) {
        activePattern = DRUM_PRESETS.find(p => String(p.id) === String(state.activeDrumPatternId));
    }
    
    if (!activePattern) {
        updateAnalysisOverlay("No pattern active in Drum Sequencer", true);
        return;
    }

    const name = prompt("Save current drum pattern as:", activePattern.name + " Copy");
    if (name) {
        updateState(draft => {
            const id = Date.now();
            const newPattern = JSON.parse(JSON.stringify(activePattern));
            newPattern.id = id;
            newPattern.name = name;
            draft.drumPatterns.push(newPattern);
            draft.activeDrumPatternId = id;
        });
        renderDrumLibrary();
        updateAnalysisOverlay(`Saved current pattern: ${name}`);
    }
});

const drumBtn = document.createElement('button');
drumBtn.id = 'btn-toggle-drum-seq';
drumBtn.className = 'tool-btn';
drumBtn.innerHTML = '<div class="nav-icon icon-drums"></div>';
drumBtn.title = "Drums Sequencer";
drumBtn.style.color = 'var(--note-drums)';
drumBtn.onclick = () => {
    const container = document.getElementById('drum-sequencer-container');
    const editor = document.getElementById('editor-area');
    const isHidden = container.classList.toggle('hidden');
    editor.classList.toggle('split-view', !isHidden);
    if (!isHidden) {
        drumSeq.init();
        requestAnimationFrame(() => {
            drumSeq.resize();
            drumSeq.render();
            pianoRoll.resize();
        });
    } else {
        pianoRoll.resize();
    }
};
document.querySelector('.toolbar-row:nth-child(2)').prepend(drumBtn);

document.getElementById('btn-add-freeform-anno')?.addEventListener('click', () => {
    updateAnalysisOverlay("Click on canvas to place annotation");
    pianoRoll.setTool('annotate-freeform');
});

function showAnnotationInputModal(options) {
    const modal = document.getElementById('annotation-input-modal');
    const title = document.getElementById('anno-modal-title');
    const textInput = document.getElementById('anno-input-text');
    const colorInput = document.getElementById('anno-input-color');
    const hexInput = document.getElementById('anno-input-color-hex');
    const btnSave = document.getElementById('btn-anno-modal-save');
    const btnCancel = document.getElementById('btn-anno-modal-cancel');

    title.innerText = options.title || "Edit Annotation";
    textInput.value = options.text || "";
    const startColor = options.color || "#c5a059";
    colorInput.value = startColor;
    hexInput.value = startColor;

    const handleHex = (e) => {
        const val = e.target.value;
        if (/^#[0-9A-F]{6}$/i.test(val)) {
            colorInput.value = val;
        }
    };
    const handleColor = (e) => {
        hexInput.value = e.target.value;
    };

    hexInput.oninput = handleHex;
    colorInput.oninput = handleColor;

    const cleanup = () => {
        modal.classList.add('hidden');
        btnSave.onclick = null;
        btnCancel.onclick = null;
    };

    btnCancel.onclick = cleanup;
    btnSave.onclick = () => {
        options.onSave({
            text: textInput.value,
            color: colorInput.value
        });
        cleanup();
    };

    modal.classList.remove('hidden');
    textInput.focus();
}

document.getElementById('btn-highlight-selection')?.addEventListener('click', () => {
    if (pianoRoll.selectedNotes.length === 0) {
        updateAnalysisOverlay("Select notes to highlight", true);
        return;
    }

    showAnnotationInputModal({
        title: "Highlight Selection",
        text: "",
        color: "#ffd700",
        onSave: (data) => {
            const id = 'anno_' + Date.now();
            updateState(draft => {
                const selectedIds = pianoRoll.selectedNotes.map(sn => getNoteCoordKey(sn));
                
                draft.annotations.push({
                    id,
                    type: 'selection',
                    text: data.text || "Note Highlight",
                    color: data.color,
                    targets: selectedIds,
                    manuallyVisible: true // Make visible by default on creation
                });

                draft.notes.forEach(n => {
                    const coord = getNoteCoordKey(n);
                    if (selectedIds.includes(coord)) {
                        n.annotationId = id;
                        n.highlightColor = data.color;
                    }
                });
            });
            updateAnalysisOverlay("Selection Highlighted");
        }
    });
});

const ghostContextMenu = document.createElement('div');
ghostContextMenu.id = 'ghost-context-menu';
ghostContextMenu.className = 'hidden';
ghostContextMenu.style.cssText = 'position: absolute; background: var(--bg-panel); border: 1px solid var(--accent-gold); border-radius: 4px; z-index: 10000; padding: 5px; display: flex; flex-direction: column; gap: 2px; min-width: 180px; box-shadow: 0 5px 20px rgba(0,0,0,0.5); max-height: 80vh; overflow-y: auto; overscroll-behavior: contain;';
document.body.appendChild(ghostContextMenu);

function hideAllMenus() {
    const menus = [
        'draw-context-menu', 'move-context-menu', 'pan-context-menu', 
        'resize-context-menu', 'visibility-context-menu', 'select-popup-menu',
        'ghost-context-menu', 'ctx-submenu-container', 'spatial-context-menu'
    ];
    menus.forEach(id => {
        document.getElementById(id)?.classList.add('hidden');
    });
}

function showGhostContextMenu(ghost, x, y, isLibraryItem = false) {
    const collect = (label, items) => ({ label, submenu: items });
    const actions = [
        collect('Edit', [
            { label: 'Rename Collection', action: () => {
                const groupType = ghost.type || getGroupType(ghost.id);
                if (!groupType) return;
                const group = state[groupType].find(g => String(g.id) === String(ghost.id));
                const newName = prompt(`Rename collection:`, group ? group.name : "");
                if (newName && group && newName !== group.name) {
                    updateState(draft => {
                        const g = draft[groupType].find(i => String(i.id) === String(ghost.id));
                        if (g) g.name = newName;
                    });
                    renderLibrary(groupType);
                    syncGhostGroups();
                    updateAnalysisOverlay(`Renamed to: ${newName}`);
                }
            }},
            { label: 'Pick Note to Add to Group', action: () => setPickingMode(true, ghost, 'add') },
            { label: 'Pick Note to Remove from Group', action: () => setPickingMode(true, ghost, 'remove') },
            { label: 'Select Notes', action: () => {
                const matchNotes = pianoRoll.notes.filter(n => 
                    String(n.instanceId) === String(ghost.instanceId) || 
                    (n.memberships && n.memberships.some(m => String(m.instanceId) === String(ghost.instanceId)))
                );
                pianoRoll.selectedNotes = matchNotes;
                pianoRoll.triggerRedraw();
            }},
            { label: 'Add Selected Notes to Group', action: () => {
                if (pianoRoll.selectedNotes.length === 0) return;
                pianoRoll.selectedNotes.forEach(sn => {
                    const dn = state.notes.find(n => Math.abs(n.step - sn.step) < 0.001 && n.pitch === sn.pitch && n.type === sn.type);
                    if (pianoRoll.onNoteAdded && dn) pianoRoll.onNoteAdded({ ...dn, groupId: ghost.id, instanceId: ghost.instanceId });
                });
                pianoRoll.setNotes(state.notes);
                recalculateGhostBounds(ghost.instanceId);
                renderLibrary(ghost.type);
                updateAnalysisOverlay("Added selection to collection");
            }},
            { label: 'Snap to Source Pitches', action: () => {
                updateState(draft => {
                    const group = draft[ghost.type].find(g => String(g.id) === String(ghost.id));
                    if (group && group.notes.length > 0) {
                        const canonicalBaseMidi = Note.midi(group.notes[0].pitch);
                        const instNotes = draft.notes.filter(n => String(n.instanceId) === String(ghost.instanceId) || (n.memberships && n.memberships.some(m => String(m.instanceId) === String(ghost.instanceId))));
                        if (instNotes.length > 0) {
                            const currentBaseMidi = Note.midi(instNotes[0].pitch);
                            const diff = canonicalBaseMidi - currentBaseMidi;
                            instNotes.forEach(n => { const m = Note.midi(n.pitch); if (m !== null) n.pitch = Note.fromMidi(m + diff); });
                        }
                    }
                });
                recalculateGhostBounds(ghost.instanceId);
                pianoRoll.setNotes(state.notes);
                updateAnalysisOverlay("Snapped to original pitches");
            }},
            { label: 'Highlight All in Group', action: () => {
                const color = prompt("Enter highlight color:", "#38bdf8");
                if (!color) return;
                const annoId = 'anno_' + Date.now();
                updateState(draft => {
                    const groupNotes = draft.notes.filter(n => String(n.instanceId) === String(ghost.instanceId) || (n.memberships && n.memberships.some(m => String(m.instanceId) === String(ghost.instanceId))));
                    const groupItem = draft[ghost.type].find(g => String(g.id) === String(ghost.id));
                    draft.annotations.push({ id: annoId, type: 'selection', text: groupItem ? `Group: ${groupItem.name}` : "Group Highlight", color: color, manuallyVisible: true });
                    groupNotes.forEach(n => { n.highlightColor = color; n.annotationId = annoId; });
                });
                updateAnalysisOverlay("Group Highlighted");
            }},
            {
                label: 'Replace with Collection...',
                submenu: ['phrases', 'melodies', 'tuningGroups'].flatMap(type => {
                    return (state[type] || []).map(coll => ({
                        label: coll.name,
                        action: () => replaceInstanceCollection(ghost, coll.id, type)
                    }));
                })
            }
        ]),
        collect('Save to Collection', [
            { label: 'Add to Phrases', action: () => cloneToCollection(ghost, 'phrases') },
            { label: 'Add to Melodies', action: () => cloneToCollection(ghost, 'melodies') },
            { label: 'Add to Tunings', action: () => cloneToCollection(ghost, 'tuningGroups') },
            { divider: true },
            { label: 'Convert to Phrase', action: () => convertCollection(ghost, 'phrases') },
            { label: 'Convert to Melody', action: () => convertCollection(ghost, 'melodies') },
            { label: 'Convert to Tuning', action: () => convertCollection(ghost, 'tuningGroups') }
        ]),
        collect('Transform', [
            { label: 'Retrograde', action: () => mutateCollection(ghost, 'retrograde') },
            { label: 'Inversion', action: () => mutateCollection(ghost, 'inversion') },
            { label: 'Augmentation (x2)', action: () => mutateCollection(ghost, 'augmentation') },
            { label: 'Diminution (/2)', action: () => mutateCollection(ghost, 'diminution') }
        ]),
        collect('Track Assignment', [
            { label: 'Change to Melody Track', action: () => changeCollectionTrack(ghost, 'melody') },
            { label: 'Change to Harmony Track', action: () => changeCollectionTrack(ghost, 'harmony') },
            { label: 'Change to Bass Track', action: () => changeCollectionTrack(ghost, 'bass') },
            { label: 'Change to Pad Track', action: () => changeCollectionTrack(ghost, 'pad') },
            { label: 'Change to Rhythm Track', action: () => changeCollectionTrack(ghost, 'rhythm') },
            { label: 'Change to Drum Track', action: () => changeCollectionTrack(ghost, 'drums') }
        ]),
        collect('Export', [
            { label: 'Render Collection WAV', action: () => {
                const notes = state.notes.filter(n =>
                    String(n.instanceId) === String(ghost.instanceId) ||
                    (n.memberships && n.memberships.some(m => String(m.instanceId) === String(ghost.instanceId)))
                );
                if (notes.length) renderAndDownload(notes, `render_${ghost.id}.wav`, { innerText: 'Render', disabled: false });
            }},
            { label: 'Export Collection ABC', action: () => {
                const notes = state.notes.filter(n =>
                    String(n.instanceId) === String(ghost.instanceId) ||
                    (n.memberships && n.memberships.some(m => String(m.instanceId) === String(ghost.instanceId)))
                );
                if (notes.length) project.exportABC({ ...state, notes });
            }},
            { label: 'Copy Collection JSON', action: async () => {
                const notes = state.notes.filter(n =>
                    String(n.instanceId) === String(ghost.instanceId) ||
                    (n.memberships && n.memberships.some(m => String(m.instanceId) === String(ghost.instanceId)))
                );
                try {
                    await navigator.clipboard.writeText(JSON.stringify(notes, null, 2));
                    updateAnalysisOverlay('Collection JSON copied');
                } catch (e) {
                    updateAnalysisOverlay('Clipboard access unavailable', true);
                }
            }}
        ]),
        { divider: true },
        collect('Delete', [
            { label: 'Delete This Instance', action: () => { if (confirm("Delete this specific instance?")) deleteInstance(ghost.instanceId); } },
            { label: 'Delete Collection (All Instances)', action: () => { if (confirm(`Delete the entire collection and ALL its instances?`)) deleteCollection(ghost.id, ghost.type); } }
        ])
    ];

    // Submenu container outside the scrollable parent to prevent clipping
    let subMenuContainer = document.getElementById('ctx-submenu-container');
    if (!subMenuContainer) {
        subMenuContainer = document.createElement('div');
        subMenuContainer.id = 'ctx-submenu-container';
        subMenuContainer.className = 'hidden';
        subMenuContainer.style.cssText = 'position: fixed; background: var(--bg-panel); border: 1px solid var(--accent-gold); border-radius: 4px; z-index: 10001; padding: 5px; display: flex; flex-direction: column; gap: 2px; min-width: 160px; box-shadow: 10px 0 30px rgba(0,0,0,0.8); pointer-events: auto;';
        document.body.appendChild(subMenuContainer);
    }

    const hideSub = () => { subMenuContainer.classList.add('hidden'); };
    subMenuContainer.onmouseenter = () => { clearTimeout(subMenuContainer._timer); };
    subMenuContainer.onmouseleave = () => { subMenuContainer._timer = setTimeout(hideSub, 300); };

    const renderItems = (items, parent, isSub = false) => {
        items.forEach(opt => {
            if (opt.divider) {
                const d = document.createElement('div');
                d.style.cssText = 'height: 1px; background: rgba(255,255,255,0.1); margin: 4px 0;';
                parent.appendChild(d);
                return;
            }
            const btn = document.createElement('button');
            btn.className = 'secondary-btn';
            btn.style.cssText = 'font-size:0.8rem; text-align:left; border:1px solid var(--accent-gold-dim); margin:2px; font-family:"Lato"; padding:8px 12px; width:calc(100% - 4px); white-space: nowrap; transition: none; display: flex; align-items: center; justify-content: space-between;';
            btn.innerHTML = `<span>${opt.label}</span>${opt.submenu ? '<div class="nav-icon icon-diminuendo" style="width:0.8rem; height:0.8rem; opacity:0.7;"></div>' : ''}`;
            
            if (opt.submenu) {
                const toggleSub = (e) => {
                    if (e) e.stopPropagation();
                    const wasVisible = !subMenuContainer.classList.contains('hidden');
                    const wasThisMenu = subMenuContainer._activeLabel === opt.label;

                    if (wasVisible && wasThisMenu) {
                        hideSub();
                        return;
                    }

                    clearTimeout(subMenuContainer._timer);
                    subMenuContainer.innerHTML = '';
                    subMenuContainer._activeLabel = opt.label;
                    renderItems(opt.submenu, subMenuContainer, true);
                    subMenuContainer.classList.remove('hidden');
                    const rect = btn.getBoundingClientRect();
                    let sx = rect.right;
                    let sy = rect.top;
                    if (sx + 160 > window.innerWidth) sx = rect.left - 160;
                    subMenuContainer.style.left = `${sx}px`;
                    subMenuContainer.style.top = `${sy}px`;
                };

                // 200ms hover delay before opening a sub-menu (Phase 80.4)
                btn._hoverTimer = null;
                btn.onmouseenter = () => {
                    clearTimeout(btn._hoverTimer);
                    btn._hoverTimer = setTimeout(() => toggleSub(), 200);
                };
                btn.onclick = (e) => { clearTimeout(btn._hoverTimer); toggleSub(e); };
                btn.onmouseleave = () => { clearTimeout(btn._hoverTimer); subMenuContainer._timer = setTimeout(hideSub, 300); };
            } else {
                btn.onmouseenter = () => { if (!isSub) hideSub(); };
                btn.onclick = (e) => {
                    e.stopPropagation();
                    if (opt.label !== 'Pick Note to Add to Group' && opt.label !== 'Pick Note to Remove from Group') setPickingMode(false);
                    opt.action();
                    ghostContextMenu.classList.add('hidden');
                    hideSub();
                };
            }
            parent.appendChild(btn);
        });
    };

    ghostContextMenu.innerHTML = '';
    // RE-ENABLE VERTICAL SCROLLING BY ENSURING PROPER OVERFLOW
    ghostContextMenu.style.overflowY = 'auto';
    ghostContextMenu.style.overflowX = 'hidden';
    ghostContextMenu.style.left = `${x}px`;
    ghostContextMenu.style.top = `${y}px`;
    ghostContextMenu.classList.remove('hidden');
    
    renderItems(actions, ghostContextMenu);

    // Phase 80.4: Keyboard navigation (arrows cycle items, Enter activates,
    // ArrowRight opens the focused sub-menu, ArrowLeft closes it, Escape closes).
    if (ghostContextMenu._keyHandler) document.removeEventListener('keydown', ghostContextMenu._keyHandler);
    const keyHandler = (e) => {
        if (ghostContextMenu.classList.contains('hidden')) {
            document.removeEventListener('keydown', keyHandler);
            return;
        }
        const openMenu = !subMenuContainer.classList.contains('hidden') ? subMenuContainer : ghostContextMenu;
        const items = Array.from(openMenu.querySelectorAll('button.secondary-btn'));
        if (!items.length) return;
        const idx = items.indexOf(document.activeElement);
        const focusAt = (i) => items[((i % items.length) + items.length) % items.length].focus();
        if (e.key === 'ArrowDown') { e.preventDefault(); focusAt(idx < 0 ? 0 : idx + 1); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); focusAt(idx < 0 ? 0 : idx - 1); }
        else if (e.key === 'ArrowRight' && idx >= 0) { e.preventDefault(); items[idx].click(); }
        else if (e.key === 'ArrowLeft' && !subMenuContainer.classList.contains('hidden')) {
            e.preventDefault(); hideSub(); ghostContextMenu.querySelector('button')?.focus();
        } else if (e.key === 'Enter' && idx >= 0) { e.preventDefault(); items[idx].click(); }
        else if (e.key === 'Escape') { ghostContextMenu.classList.add('hidden'); hideSub(); }
    };
    ghostContextMenu._keyHandler = keyHandler;
    document.addEventListener('keydown', keyHandler);
    (ghostContextMenu.querySelector('button') || ghostContextMenu)?.focus?.();

    requestAnimationFrame(() => {
        const rect = ghostContextMenu.getBoundingClientRect();
        if (rect.right > window.innerWidth) ghostContextMenu.style.left = `${window.innerWidth - rect.width - 10}px`;
        if (rect.bottom > window.innerHeight) ghostContextMenu.style.top = `${Math.max(10, window.innerHeight - rect.height - 10)}px`;
    });
}

function replaceInstanceCollection(ghost, newGroupId, targetType) {
    updateState(draft => {
        const inst = draft.instances.find(i => String(i.id) === String(ghost.instanceId));
        const newGroup = draft[targetType].find(g => String(g.id) === String(newGroupId));
        if (!inst || !newGroup) return;

        // Wipe existing notes for this instance
        draft.notes = draft.notes.filter(n => {
            const isPrimary = String(n.instanceId) === String(ghost.instanceId);
            if (isPrimary) return false;
            if (n.memberships) {
                n.memberships = n.memberships.filter(m => String(m.instanceId) !== String(ghost.instanceId));
            }
            return true;
        });

        // Update instance metadata
        inst.groupId = newGroupId;
        inst.type = targetType;
        
        // Clone new group notes into instance location
        const offset = (inst.baseBounds?.startStep || 0) + (inst.stepOffset || 0);
        newGroup.notes.forEach(gn => {
            draft.notes.push({
                ...gn,
                step: gn.step + offset,
                groupId: newGroupId,
                instanceId: inst.id
            });
        });
    });
    
    recalculateGhostBounds();
    pianoRoll.setNotes(state.notes);
    syncGhostGroups();
    updateAnalysisOverlay(`Replaced instance with: ${targetType}`);
}

function convertCollection(ghost, targetType) {
    if (ghost.type === targetType) return;
    updateState(draft => {
        const group = draft[ghost.type].find(g => String(g.id) === String(ghost.id));
        if (!group) return;
        // Remove from current list
        draft[ghost.type] = draft[ghost.type].filter(g => String(g.id) !== String(ghost.id));
        // Add to target list
        draft[targetType].push(group);
        // Update instances
        if (draft.instances) {
            draft.instances.forEach(inst => {
                if (String(inst.groupId) === String(ghost.id)) inst.type = targetType;
            });
        }
    });
    renderLibrary(ghost.type);
    renderLibrary(targetType);
    syncGhostGroups();
}

function cloneToCollection(ghost, targetType) {
    const group = state[ghost.type].find(g => String(g.id) === String(ghost.id));
    if (!group) return;
    const newName = prompt(`Name for new ${targetType.slice(0, -1)}:`, group.name + " Copy");
    if (!newName) return;

    updateState(draft => {
        const newId = Date.now();
        draft[targetType].push({
            ...group,
            id: newId,
            name: newName,
            notes: group.notes.map(n => ({...n, groupNoteId: 'n_'+Math.random().toString(36).substr(2,9)}))
        });
    });
    renderLibrary(targetType);
    updateAnalysisOverlay(`Created clone in ${targetType}`);
}

function mutateCollection(ghost, type) {
    coordinator.execute('MUTATE_COLLECTION', { ghost, type });
}

function changeCollectionTrack(ghost, trackType) {
    updateState(draft => {
        // Change track for ALL notes belonging to this instance
        draft.notes.forEach(n => {
            const match = String(n.instanceId) === String(ghost.instanceId) || 
                         (n.memberships && n.memberships.some(m => String(m.instanceId) === String(ghost.instanceId)));
            if (match) {
                n.type = trackType;
            }
        });
        
        // Also update the canonical notes in the group so future instances use this track
        const group = draft[ghost.type].find(g => String(g.id) === String(ghost.id));
        if (group && group.notes) {
            group.notes.forEach(n => n.type = trackType);
        }
    });
    pianoRoll.setNotes(state.notes);
    updateAnalysisOverlay(`Collection track set to ${trackType}`);
}

document.addEventListener('click', (e) => {
    if (!e.target.closest('#ghost-context-menu')) {
        ghostContextMenu.classList.add('hidden');
    }
});

const WAM_REGISTRY = [
    { name: "Modu Modeled Acoustic Guitar", author: "RaymondDukes706", url: "https://websim.com/@RaymondDukes706/modu-modeled-acoustic-guitar/index.js", tags: ["Plucked", "Acoustic"] },
    { name: "Binaural Spatializer", author: "RaymondDukes706", url: "https://websim.com/@RaymondDukes706/wam-binaural-spatializer/position-processor.js", tags: ["FX", "Spatial"] },
    { name: "Fat Monosynth", author: "Koechlin Community", url: "https://esm.sh/experimental-wam-synth", tags: ["Synth", "Bass"] }
];

function showWamRegistry() {
    const modal = document.getElementById('plugin-registry-modal');
    const list = document.getElementById('plugin-list');
    list.innerHTML = '';

    WAM_REGISTRY.forEach(wam => {
        const div = document.createElement('div');
        div.className = 'library-item';
        div.style.flexDirection = 'column';
        div.style.alignItems = 'flex-start';
        div.innerHTML = `
            <div style="font-weight:bold; color:var(--accent-gold); font-family:Cinzel;">${wam.name}</div>
            <div style="font-size:0.6rem; color:var(--text-muted);">By ${wam.author}</div>
            <div style="display:flex; gap:5px; margin-top:5px;">
                ${wam.tags.map(t => `<span style="font-size:0.5rem; background:rgba(255,255,255,0.1); padding:2px 4px; border-radius:2px;">${t}</span>`).join('')}
            </div>
            <div style="margin-top:10px; display:flex; gap:5px; width:100%;">
                <select class="wam-target-select" style="font-size:0.65rem; flex:1;">
                    <option value="melody">To Melody</option>
                    <option value="harmony">To Harmony</option>
                    <option value="bass">To Bass</option>
                    <option value="pad">To Pad</option>
                </select>
                <button class="secondary-btn wam-load-btn" style="font-size:0.6rem; padding:4px 8px;">LOAD</button>
            </div>
        `;

        div.querySelector('.wam-load-btn').onclick = async () => {
            const track = div.querySelector('.wam-target-select').value;
            updateAnalysisOverlay(`Loading WAM: ${wam.name}...`);
            try {
                await audioEngine.setInstrument(track, wam.url);
                updateState(draft => { draft.mixer[track].instrument = wam.url; });
                updateAnalysisOverlay(`WAM Plugin Loaded: ${wam.name}`);
            } catch(e) {
                updateAnalysisOverlay("WAM Load Failed", true);
            }
        };
        list.appendChild(div);
    });

    modal.classList.remove('hidden');
}

document.getElementById('btn-wam-registry')?.addEventListener('click', showWamRegistry);


document.getElementById('btn-load-custom-wam')?.addEventListener('click', async () => {
    const url = document.getElementById('custom-wam-url').value;
    if (!url) return;
    const track = document.getElementById('track-select')?.value || 'melody';
    try {
        await audioEngine.setInstrument(track, url);
        updateState(draft => { draft.mixer[track].instrument = url; });
        renderWamParamsForTrack(track);
        updateAnalysisOverlay("Custom WAM Loaded to " + track);
    } catch(e) {
        updateAnalysisOverlay("Custom WAM Failed", true);
    }
});

/**
 * Task 403: Dynamic WAM Parameter UI
 * Generates sliders for each exposed AudioParam on a loaded WAM plugin.
 */
function renderWamParamsForTrack(track) {
    const params = audioEngine.mixer[track]?.wamParams;
    
    // Find the track strip for this track
    const strips = document.querySelectorAll('.track-strip');
    let targetStrip = null;
    strips.forEach(strip => {
        const volSlider = strip.querySelector(`.vol-slider[data-track="${track}"]`);
        if (volSlider) targetStrip = strip;
    });
    if (!targetStrip) return;
    
    // Remove existing WAM param panel if present
    const existing = targetStrip.querySelector('.wam-params-panel');
    if (existing) existing.remove();
    
    if (!params || params.length === 0) return;
    
    const panel = document.createElement('div');
    panel.className = 'wam-params-panel';
    panel.style.cssText = 'margin-top: 8px; padding-top: 8px; border-top: 1px dashed var(--accent-gold-dim);';
    
    const header = document.createElement('div');
    header.style.cssText = 'font-size: 0.55rem; color: var(--accent-gold); text-transform: uppercase; letter-spacing: 1px; margin-bottom: 6px; font-family: Cinzel;';
    header.innerText = `Plugin Parameters (${params.length})`;
    panel.appendChild(header);
    
    params.forEach((p, i) => {
        const row = document.createElement('div');
        row.className = 'mixer-control';
        row.style.marginBottom = '6px';
        
        const labelRow = document.createElement('label');
        labelRow.style.cssText = 'font-size: 0.55rem; display: flex; justify-content: space-between;';
        const valSpan = document.createElement('span');
        valSpan.id = `wam-param-val-${track}-${i}`;
        valSpan.innerText = (p.defaultValue || 0).toFixed(2);
        labelRow.innerHTML = `<span>${p.name}</span>`;
        labelRow.appendChild(valSpan);
        
        const sliderRow = document.createElement('div');
        sliderRow.className = 'slider-val-row';
        
        const slider = document.createElement('input');
        slider.type = 'range';
        slider.min = p.minValue || 0;
        slider.max = p.maxValue || 1;
        slider.step = Math.abs((p.maxValue || 1) - (p.minValue || 0)) / 100;
        slider.value = p.defaultValue || 0;
        slider.style.flex = '1';
        
        const num = document.createElement('input');
        num.type = 'number';
        num.className = 'num-input';
        num.min = p.minValue || 0;
        num.max = p.maxValue || 1;
        num.step = slider.step;
        num.value = (p.defaultValue || 0).toFixed(2);
        num.style.width = '45px';
        
        const updateParam = (val) => {
            val = Math.max(parseFloat(slider.min), Math.min(parseFloat(slider.max), parseFloat(val)));
            if (isNaN(val)) val = p.defaultValue || 0;
            slider.value = val;
            num.value = val.toFixed(2);
            if (valSpan) valSpan.innerText = val.toFixed(2);
            
            // Apply to the AudioWorkletNode
            const synth = audioEngine.instruments[track];
            if (synth && synth.worklet) {
                const ap = synth.worklet.parameters.get(p.name);
                if (ap) ap.setValueAtTime(val, 0);
            }
        };
        
        slider.oninput = () => updateParam(slider.value);
        num.onchange = () => updateParam(num.value);
        
        sliderRow.appendChild(slider);
        sliderRow.appendChild(num);
        row.appendChild(labelRow);
        row.appendChild(sliderRow);
        panel.appendChild(row);
    });
    
    // Reset button
    const resetBtn = document.createElement('button');
    resetBtn.className = 'secondary-btn';
    resetBtn.style.cssText = 'font-size: 0.5rem; padding: 2px 6px; margin-top: 4px; width: 100%;';
    resetBtn.innerText = 'RESET WAM PARAMS';
    resetBtn.onclick = () => {
        params.forEach(p => {
            const synth = audioEngine.instruments[track];
            if (synth && synth.worklet) {
                const ap = synth.worklet.parameters.get(p.name);
                if (ap) ap.setValueAtTime(p.defaultValue || 0, 0);
            }
        });
        // Re-render to reset UI
        renderWamParamsForTrack(track);
    };
    panel.appendChild(resetBtn);
    
    targetStrip.appendChild(panel);
}

/**
 * Task 245: Harmony Explosion Utility
 * Splits unified 'harmony' notes into discrete SATB tracks.
 */
function explodeHarmony() {
    const harmonyNotes = state.notes.filter(n => n.type === 'harmony');
    if (harmonyNotes.length === 0) {
        updateAnalysisOverlay("No 'Harmony' notes to explode", true);
        return;
    }

    updateState(draft => {
        // Group by step to identify vertical stacks
        const groups = {};
        draft.notes.forEach(n => {
            if (n.type === 'harmony') {
                if (!groups[n.step]) groups[n.step] = [];
                groups[n.step].push(n);
            }
        });

        // Task 293: Polyphonic Part Filtering (Staggered Overlap Support)
        const harmonyNotes = draft.notes.filter(n => n.type === 'harmony').sort((a,b) => a.step - b.step);
        
        harmonyNotes.forEach(note => {
            // For every harmony note, find what other harmony notes coexist with it at its start time
            const activeAtStep = harmonyNotes.filter(other => 
                other.step <= note.step && (other.step + other.duration) > note.step
            );
            
            // Sort active stack by pitch (high to low)
            activeAtStep.sort((a, b) => Note.midi(b.pitch) - Note.midi(a.pitch));
            
            // Find our rank in this specific overlapping group
            const rank = activeAtStep.findIndex(n => n === note);
            
            const targetNote = draft.notes.find(dn => dn === note);
            if (targetNote) {
                if (rank === 0) targetNote.type = 'soprano';
                else if (rank === 1) targetNote.type = 'alto';
                else if (rank === 2) targetNote.type = 'tenor';
                else targetNote.type = 'harmony_bass';
            }
        });
    });

    pianoRoll.setNotes(state.notes);
    syncPlayback();
    updateAnalysisOverlay("Harmony Exploded into SATB tracks");
}

// Task 228: Smart Orchestration Tool
function applySmartOrchestration() {
    if (state.notes.length === 0) {
        updateAnalysisOverlay("No notes to analyze for orchestration", true);
        return;
    }

    updateState(draft => {
        const tracks = ['melody', 'harmony', 'bass', 'pad'];
        tracks.forEach(t => {
            const tNotes = draft.notes.filter(n => n.type === t);
            if (tNotes.length === 0) return;

            const midis = tNotes.map(n => Note.midi(n.pitch));
            const avgMidi = midis.reduce((a,b) => a+b, 0) / midis.length;
            
            let suggestedInst = 'pluck';
            if (t === 'melody') {
                if (avgMidi > 76) suggestedInst = 'fm'; // High register bell
                else suggestedInst = 'pluck';
            } else if (t === 'harmony') {
                if (avgMidi > 64) suggestedInst = 'am'; // Warm mid
                else suggestedInst = 'sine'; // Pure sine low-mid
            } else if (t === 'bass') {
                if (avgMidi < 45) suggestedInst = 'sub'; // Deep sub
                else suggestedInst = 'saw';
            } else if (t === 'pad') {
                suggestedInst = 'pad';
            }

            draft.mixer[t].instrument = suggestedInst;
            audioEngine.setInstrument(t, suggestedInst);
            
            // Adjust volume based on register (Task 228 guidelines: lighter bass, prominent melody)
            if (t === 'bass') draft.mixer[t].volume = 0.8; // Avoid muddy bass
            if (t === 'melody') draft.mixer[t].volume = 1.1; // Project melody
        });
    });
    
    syncMixerSliders();
    updateAnalysisOverlay("Smart Orchestration Applied");
}

document.getElementById('btn-smart-orchestrate')?.addEventListener('click', applySmartOrchestration);

// Initialize Session & MIDI Controllers
try {
    session = new SessionController(() => state, {
        updateState,
        pianoRoll,
        syncPlayback,
        audioEngine
    });

    midi = new MidiManager(() => state, {
        updateState,
        audioEngine,
        pianoRoll,
        syncPlayback,
        updateAnalysisOverlay
    });

    // Default MIDI IN to toggled on
    midi.isRecording = true;
    document.getElementById('btn-midi-record')?.classList.add('active');
    document.getElementById('btn-kb-midi-rec')?.classList.add('active');

    micManager = new MicManager(() => state, {
        updateState,
        audioEngine,
        pianoRoll,
        syncPlayback,
        updateAnalysisOverlay
    });

    wavetableEditor = new WavetableEditor(() => state, {
        updateState,
        updateAnalysisOverlay
    });

    sampleProcessor = new SampleProcessor(runAsyncGeneration);
    
    binauralPathEditor = new BinauralPathEditor(() => state, {
        updateState,
        updateAnalysisOverlay
    });
    window._binauralPathEditorInstance = binauralPathEditor;
    coordinator = new ProjectCoordinator(
        () => state,
        updateState,
        { 
            pianoRoll, arrangement, midi, session, micManager, 
            runAsyncGeneration, syncPlayback, updateHarmonicAnalysis, recalculateGhostBounds 
        }
    );
} catch (err) {
    showErrorModal("Controller Init Error: " + err.message);
}

// Tab Switching
document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.onclick = () => {
        document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
        btn.classList.add('active');
        const tab = btn.dataset.tab;
        const target = document.getElementById(`tab-content-${tab}`);
        if (target) target.classList.add('active');
        
        if (tab === 'clips') {
            const activeSub = document.querySelector('.tab-pane.active .sub-tab-btn.active')?.dataset.subTab || 'phrases';
            if (activeSub === 'library') {
                renderFactoryLibrary();
                renderGlobalLibrary();
            } else {
                renderLibrary(activeSub === 'tunings' ? 'tuningGroups' : (activeSub === 'multis' ? 'multiCollections' : activeSub));
            }
        }
        requestAnimationFrame(() => pianoRoll.resize());
    };
});

// Sub-Tab Switching
document.querySelectorAll('.sub-tab-btn').forEach(btn => {
    btn.onclick = () => {
        const parent = btn.closest('.tab-pane');
        if (!parent) return; // FIX: Prevent error if not in a tab-pane (e.g. Wavetable Editor sub-tabs)
        parent.querySelectorAll('.sub-tab-btn').forEach(b => b.classList.remove('active'));
        parent.querySelectorAll('.sub-tab-pane').forEach(p => p.classList.remove('active'));
        btn.classList.add('active');
        const subTab = btn.dataset.subTab;
        const targetPane = document.getElementById(`sub-tab-${subTab}`);
        if (targetPane) targetPane.classList.add('active');
        
        if (['phrases', 'melodies', 'multis', 'tunings', 'library', 'drums', 'user-samples', 'user-wavetables'].includes(subTab)) {
            if (subTab === 'drums') renderDrumLibrary();
            else if (subTab === 'user-samples') renderSampleList();
            else if (subTab === 'user-wavetables') renderWavetableList();
            else if (subTab === 'library') {
                renderFactoryLibrary();
                renderGlobalLibrary();
            } else {
                renderLibrary(subTab === 'tunings' ? 'tuningGroups' : (subTab === 'multis' ? 'multiCollections' : subTab));
            }
        }
        requestAnimationFrame(() => pianoRoll.resize());
    };
});

document.getElementById('btn-save-preset')?.addEventListener('click', () => session?.handlePresetSave());
document.getElementById('btn-load-preset')?.addEventListener('click', () => session?.handlePresetLoad());
document.getElementById('btn-add-marker')?.addEventListener('click', () => session?.addMarker());

// Snapshots
document.getElementById('btn-save-snapshot')?.addEventListener('click', () => {
    const name = prompt("Enter snapshot name:", `Snapshot ${state.snapshots ? state.snapshots.length + 1 : 1}`);
    if (name) {
        updateState(draft => {
            if (!draft.snapshots) draft.snapshots = [];
            draft.snapshots.push({
                id: Date.now(),
                name,
                notes: draft.notes.map(n => ({...n}))
            });
        });
        updateSnapshotUI();
        updateAnalysisOverlay("Snapshot Saved");
    }
});

document.getElementById('btn-load-snapshot')?.addEventListener('click', () => {
    const select = document.getElementById('snapshot-select');
    if (!select || !select.value) return;
    const snapId = select.value;
    const snap = state.snapshots.find(s => String(s.id) === snapId);
    if (snap) {
        updateState(draft => {
            draft.notes = snap.notes.map(n => ({...n}));
        });
        pianoRoll.setNotes(state.notes);
        syncPlayback();
        updateAnalysisOverlay(`Loaded Snapshot: ${snap.name}`);
    }
});

function updateSnapshotUI() {
    const select = document.getElementById('snapshot-select');
    if (!select) return;
    select.innerHTML = '<option value="">-- No Snapshot --</option>';
    (state.snapshots || []).forEach(snap => {
        const opt = document.createElement('option');
        opt.value = snap.id;
        opt.innerText = snap.name;
        select.appendChild(opt);
    });
}
// Disambiguation Modal Implementation (Phase 62)
function showGhostDisambiguationModal(ghosts, x, y, forMenu = false) {
    const modal = document.getElementById('disambiguation-modal');
    const list = document.getElementById('disambiguation-list');
    const title = modal.querySelector('h4');
    if (!modal || !list) return;

    if (title) {
        title.innerText = forMenu ? "Context Menu: Select Collection" : "Note Select: Select Collection";
    }

    list.innerHTML = '';
    ghosts.forEach(g => {
        const group = state[g.type].find(item => String(item.id) === String(g.id));
        if (!group) return;

        const btn = document.createElement('button');
        btn.className = 'secondary-btn';
        btn.style.cssText = `text-align: left; border-left: 4px solid ${g.color}; font-size: 0.75rem; padding: 10px; margin: 2px 0;`;
        btn.innerHTML = `
            <div style="font-weight: bold; color: ${g.color};">${forMenu ? 'SHOW MENU: ' : ''}${group.name.toUpperCase()}</div>
            <div style="font-size: 0.55rem; opacity: 0.7;">Instance ID: ${String(g.instanceId).slice(-4)}</div>
        `;
        
        btn.onclick = (e) => {
            e.stopPropagation(); // Prevent document-level click listeners from catching this
            modal.classList.add('hidden');
            if (forMenu) {
                // Task Fix: tiny delay ensures the click doesn't trigger the global "hide menu" logic immediately
                setTimeout(() => showGhostContextMenu(g, x, y), 50);
            } else {
                // Perform select
                const matchNotes = state.notes.filter(n => 
                    String(n.instanceId) === String(g.instanceId) || 
                    (n.memberships && n.memberships.some(m => String(m.instanceId) === String(g.instanceId)))
                );
                pianoRoll.selectedNotes = matchNotes;
                pianoRoll.triggerRedraw();
                updateAnalysisOverlay(`Selected: ${group.name}`);
            }
        };
        list.appendChild(btn);
    });

    modal.style.left = `${Math.min(x, window.innerWidth - 300)}px`;
    modal.style.top = `${Math.min(y, window.innerHeight - 400)}px`;
    modal.classList.remove('hidden');
}

document.getElementById('btn-close-disambiguation')?.addEventListener('click', () => {
    document.getElementById('disambiguation-modal').classList.add('hidden');
});

function focusCollectionInTab(groupId, type) {
    // 1. Switch to Clips tab
    const tabBtn = document.querySelector('.tab-btn[data-tab="clips"]');
    if (tabBtn) tabBtn.click();

    // 2. Switch to sub-tab
    const typeToSub = { 'phrases': 'phrases', 'melodies': 'melodies', 'tuningGroups': 'tunings', 'drumPatterns': 'drums', 'multiCollections': 'multis' };
    const subTabBtn = document.querySelector(`.sub-tab-btn[data-sub-tab="${typeToSub[type]}"]`);
    if (subTabBtn) subTabBtn.click();

    // 3. Find and highlight element
    setTimeout(() => {
        const items = document.querySelectorAll('.library-item');
        for (const item of items) {
            const title = item.querySelector('.library-title');
            const group = state[type].find(g => String(g.id) === String(groupId));
            if (title && group && title.innerText === group.name.toUpperCase()) {
                item.scrollIntoView({ behavior: 'smooth', block: 'center' });
                item.style.borderColor = '#fff';
                item.style.background = 'rgba(255,255,255,0.1)';
                setTimeout(() => {
                    item.style.borderColor = '';
                    item.style.background = '';
                }, 2000);
                break;
            }
        }
    }, 100);
}

// Initialize snapshot UI
setTimeout(updateSnapshotUI, 100);

// Metadata Input Listeners
['meta-title', 'meta-author', 'meta-copyright', 'meta-description'].forEach(id => {
    document.getElementById(id)?.addEventListener('input', (e) => {
        const field = id.replace('meta-', '');
        updateState(draft => {
            if (!draft.metadata) draft.metadata = {};
            draft.metadata[field] = e.target.value;
        }, false); // UI-only field input, don't flood history
    });
    // Record history only on change (blur)
    document.getElementById(id)?.addEventListener('change', (e) => {
        const field = id.replace('meta-', '');
        updateState(draft => {
            if (!draft.metadata) draft.metadata = {};
            draft.metadata[field] = e.target.value;
        }, true);
    });
});

// Mute & Solo Logic
function updateMuteSolo() {
    const isAnySolo = state.soloTracks.size > 0;
    TrackRegistry.getTrackIds().forEach(track => {
        const isMuted = state.mutedTracks.has(track);
        const isSoloed = state.soloTracks.has(track);
        
        if (!state.mixer[track]) return;
        
        let targetGain = state.mixer[track].volume;
        if (isMuted) targetGain = 0;
        if (isAnySolo && !isSoloed) targetGain = 0;
        
        if (audioEngine.mixer[track]) {
            audioEngine.mixer[track].gain.gain.rampTo(targetGain, 0.05);
        }
        
        // Update UI
        document.querySelectorAll(`.btn-mute[data-track="${track}"]`).forEach(b => {
            b.classList.toggle('active', isMuted);
            const icon = b.querySelector('.nav-icon');
            if (icon) {
                icon.classList.toggle('icon-mute', isMuted);
                icon.classList.toggle('icon-audible', !isMuted);
            }
        });
        document.querySelectorAll(`.btn-solo[data-track="${track}"]`).forEach(b => b.classList.toggle('active', isSoloed));
    });
}

document.querySelectorAll('.btn-vis').forEach(btn => {
    btn.onclick = () => {
        const track = btn.dataset.track;
        pushVisibilityHistory();
        updateState(draft => {
            if (draft.hiddenTracks.has(track)) draft.hiddenTracks.delete(track);
            else draft.hiddenTracks.add(track);
        }, false);
        updateMixerUI();
    };
});

document.querySelectorAll('.btn-mute').forEach(btn => {
    btn.onclick = () => {
        const track = btn.dataset.track;
        updateState(draft => {
            if (draft.mutedTracks.has(track)) draft.mutedTracks.delete(track);
            else draft.mutedTracks.add(track);
        }, false);
        updateMuteSolo();
    };
});

document.querySelectorAll('.btn-solo').forEach(btn => {
    btn.onclick = () => {
        const track = btn.dataset.track;
        updateState(draft => {
            if (draft.soloTracks.has(track)) draft.soloTracks.delete(track);
            else draft.soloTracks.add(track);
        }, false);
        updateMuteSolo();
    };
});

const DEFAULT_IR_MIX = 1;

function normalizeIRMix(value) {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? Math.min(1, Math.max(0, numeric)) : DEFAULT_IR_MIX;
}

function syncIRControl(track) {
    const select = document.querySelector(`.inst-select[data-track="${track}"]`);
    const strip = select?.closest('.track-strip');
    if (!select || !strip) return;

    const definition = MODELED_INSTRUMENTS[select.value];
    let control = strip.querySelector('.ir-control');
    if (!definition?.irUrl) {
        control?.remove();
        return;
    }

    if (!control) {
        control = document.createElement('div');
        control.className = 'mixer-control ir-control';
        control.innerHTML = `
            <label>IR Dry / Wet <span class="ir-mix-value">100% WET</span></label>
            <div class="ir-slider-labels"><span>DRY</span><span>WET</span></div>
            <div class="slider-val-row">
                <input type="range" class="ir-mix-slider" data-track="${track}" min="0" max="1" step="0.01" aria-label="IR dry wet mix">
                <input type="number" class="ir-mix-number num-input" data-track="${track}" min="0" max="1" step="0.01" aria-label="IR dry wet mix value">
            </div>
        `;
        select.insertAdjacentElement('afterend', control);

        const apply = (rawValue) => {
            const value = normalizeIRMix(rawValue);
            control.querySelector('.ir-mix-slider').value = value;
            control.querySelector('.ir-mix-number').value = value.toFixed(2);
            control.querySelector('.ir-mix-value').textContent = `${Math.round(value * 100)}% WET`;
            updateState(draft => {
                if (draft.mixer?.[track]) draft.mixer[track].irMix = value;
            }, false);
            audioEngine.setInstrumentIRMix(track, value);
        };

        control.querySelector('.ir-mix-slider').addEventListener('input', (event) => {
            apply(event.target.value);
        });
        control.querySelector('.ir-mix-number').addEventListener('change', (event) => {
            apply(event.target.value);
        });
    }

    const value = normalizeIRMix(state.mixer?.[track]?.irMix);
    control.querySelector('.ir-mix-slider').value = value;
    control.querySelector('.ir-mix-number').value = value.toFixed(2);
    control.querySelector('.ir-mix-value').textContent = `${Math.round(value * 100)}% WET`;
    audioEngine.setInstrumentIRMix(track, value);
}

function syncIRControls() {
    TrackRegistry.getTrackIds().forEach(track => syncIRControl(track));
}

// Instrument Selectors
document.querySelectorAll('.inst-select').forEach(select => {
    const track = select.dataset.track;
    select.addEventListener('change', (e) => {
        const val = e.target.value;
        audioEngine.setInstrument(track, val).then(() => {
            updateState(draft => { 
                draft.mixer[track].instrument = val; 
            });
            // Task 403: Refresh WAM param UI after instrument change
            renderWamParamsForTrack(track);
            syncIRControl(track);
            updateAnalysisOverlay(`Track ${track.toUpperCase()}: ${val}`);
        }).catch(err => {
            console.error(err);
            updateAnalysisOverlay(`Instrument load failed`, true);
        });
    });
});

['vol-slider', 'pan-slider', 'eq-low', 'eq-mid', 'eq-high'].forEach(cls => {
    document.querySelectorAll(`.${cls}`).forEach(el => {
        el.addEventListener('input', (e) => {
            const track = e.target.dataset.track;
            let val = parseFloat(e.target.value);
            if (isNaN(val)) val = 0;
            
            document.querySelectorAll(`.${cls}[data-track="${track}"]`).forEach(peer => {
                if (peer !== el) peer.value = val;
            });

            // Task 65: Throttled State Update for History
            throttledUpdateState(draft => {
                if (!draft.mixer[track]) return;
                if (cls === 'vol-slider') draft.mixer[track].volume = val;
                if (cls === 'pan-slider') draft.mixer[track].pan = val;
                if (cls === 'eq-low') draft.mixer[track].eq.low = val;
                if (cls === 'eq-mid') draft.mixer[track].eq.mid = val;
                if (cls === 'eq-high') draft.mixer[track].eq.high = val;
            });
            
            // Immediate Audio Update (unthrottled for feel)
            // Mixer state is Immer-frozen after each update. Clone the nested
            // EQ object too; a shallow spread would leave mockTrackState.eq
            // readonly and make number/slider edits throw on assignment.
            const mockTrackState = {
                ...state.mixer[track],
                eq: { ...(state.mixer[track]?.eq || {}) }
            };
            if (cls === 'vol-slider') mockTrackState.volume = val;
            if (cls === 'pan-slider') mockTrackState.pan = val;
            if (cls === 'eq-low') mockTrackState.eq.low = val;
            if (cls === 'eq-mid') mockTrackState.eq.mid = val;
            if (cls === 'eq-high') mockTrackState.eq.high = val;
            audioEngine.updateMixer(track, mockTrackState);
        });
    });
});

// Helper to initialize mixer sliders
function syncMixerSliders() {
    TrackRegistry.getTrackIds().forEach(track => {
        const trackState = state.mixer[track];
        if (!trackState) return;
        
        document.querySelectorAll(`.vol-slider[data-track="${track}"]`).forEach(el => el.value = trackState.volume);
        document.querySelectorAll(`.pan-slider[data-track="${track}"]`).forEach(el => el.value = trackState.pan);
        document.querySelectorAll(`.eq-low[data-track="${track}"]`).forEach(el => el.value = trackState.eq.low);
        document.querySelectorAll(`.eq-mid[data-track="${track}"]`).forEach(el => el.value = trackState.eq.mid);
        document.querySelectorAll(`.eq-high[data-track="${track}"]`).forEach(el => el.value = trackState.eq.high);
        
        audioEngine.updateMixer(track, trackState);
    });
    updateMuteSolo();
}
syncMixerSliders();

document.getElementById('btn-toggle-mixer')?.addEventListener('click', (e) => {
    const panel = document.getElementById('mixer-collapsible');
    const isHidden = panel.classList.toggle('hidden');
    e.target.innerText = isHidden ? 'SHOW' : 'HIDE';
    requestAnimationFrame(() => pianoRoll.resize());
});





// Tuning Editor (Task 47)
function renderCustomTuningEditor() {
    const container = document.getElementById('custom-tuning-editor');
    if (!container) return;
    container.innerHTML = '';
    customTuningData.forEach((tone, i) => {
        const div = document.createElement('div');
        div.className = 'mixer-control';
        div.style.flexDirection = 'row';
        div.style.alignItems = 'center';
        div.style.gap = '10px';
        div.innerHTML = `
            <label style="font-size:0.7rem; color:var(--accent-gold); width: 40px;">${tone.pitch}</label>
            <input type="number" class="num-input" min="-100" max="100" value="${tone.cents}" step="1" data-idx="${i}" style="width: 80px;">
            <span style="font-size:0.7rem; color:var(--text-muted);">cents</span>
        `;
        div.querySelector('input').addEventListener('input', (e) => {
            const idx = parseInt(e.target.dataset.idx);
            let val = parseInt(e.target.value);
            if (isNaN(val)) val = 0;
            customTuningData[idx].cents = val;
            audioEngine.setTuning(state.tuning, scalaTuningData, customTuningData);
            if (state.isPlaying) { syncPlayback(); }
        });
        container.appendChild(div);
    });
}



// Environment UI
document.getElementById('global-scale-select').addEventListener('change', (e) => {
    const val = e.target.value;
    if (val === 'custom-scale') {
        document.getElementById('custom-scale-modal').classList.remove('hidden');
        renderCustomScaleEditor();
        return;
    }
    updateState(draft => { draft.globalScale = val; });
    pianoRoll.setGlobalScale(val);
    ui.updateMelodyModeDropdown(val, state.scale);
    updateAnalysisOverlay(`Global Scale: ${val}`);
});

document.getElementById('btn-close-custom-scale').addEventListener('click', () => {
    document.getElementById('custom-scale-modal').classList.add('hidden');
    const select = document.getElementById('global-scale-select');
    if (select.value === 'custom-scale') select.value = state.globalScale;
});

let customScaleDefinition = {
    name: "My Custom Scale",
    tones: 12,
    activeDegrees: [0, 2, 4, 5, 7, 9, 11]
};

function renderCustomScaleEditor() {
    document.getElementById('custom-scale-name').value = customScaleDefinition.name;
    document.getElementById('custom-scale-tones').value = customScaleDefinition.tones;
    
    const container = document.getElementById('custom-scale-degrees');
    container.innerHTML = '';
    const noteNames = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
    for (let i = 0; i < customScaleDefinition.tones; i++) {
        const btn = document.createElement('button');
        btn.textContent = customScaleDefinition.tones === 12 ? noteNames[i] : i;
        btn.style.padding = "5px";
        btn.style.background = customScaleDefinition.activeDegrees.includes(i) ? "var(--accent-gold)" : "var(--bg-dark)";
        btn.style.color = customScaleDefinition.activeDegrees.includes(i) ? "#000" : "#fff";
        btn.style.border = "1px solid var(--accent-gold)";
        btn.style.cursor = "pointer";
        btn.onclick = () => {
            if (customScaleDefinition.activeDegrees.includes(i)) {
                customScaleDefinition.activeDegrees = customScaleDefinition.activeDegrees.filter(d => d !== i);
            } else {
                customScaleDefinition.activeDegrees.push(i);
                customScaleDefinition.activeDegrees.sort((a,b) => a-b);
            }
            renderCustomScaleEditor();
        };
        container.appendChild(btn);
    }
}

document.getElementById('custom-scale-tones').addEventListener('change', (e) => {
    let tones = parseInt(e.target.value);
    if (isNaN(tones) || tones < 1) tones = 12;
    customScaleDefinition.tones = tones;
    customScaleDefinition.activeDegrees = customScaleDefinition.activeDegrees.filter(d => d < tones);
    renderCustomScaleEditor();
});

document.getElementById('custom-scale-name').addEventListener('input', (e) => {
    customScaleDefinition.name = e.target.value || "Custom Scale";
});

document.getElementById('btn-apply-custom-scale').addEventListener('click', () => {
    const scaleSelect = document.getElementById('global-scale-select');
    let optGroup = scaleSelect.querySelector('optgroup[label="Custom"]');
    
    const scaleId = 'custom-' + Date.now();
    
    // Create new option
    const opt = document.createElement('option');
    opt.value = scaleId;
    opt.textContent = customScaleDefinition.name;
    optGroup.appendChild(opt);
    
    // Store in global custom scales dictionary
    window.customScales = window.customScales || {};
    window.customScales[scaleId] = { ...customScaleDefinition };
    
    scaleSelect.value = scaleId;
    
    document.getElementById('custom-scale-modal').classList.add('hidden');
    scaleSelect.dispatchEvent(new Event('change'));
});

ui.events.on('click', 'export-scale', () => {
    const blob = new Blob([JSON.stringify(customScaleDefinition, null, 2)], { type: "application/json" });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = "custom_scale.json";
    a.click();
});

ui.events.on('click', 'import-scale', () => {
    document.getElementById('file-import-scale').click();
});

document.getElementById('file-import-scale').addEventListener('change', async (e) => {
    if (e.target.files.length > 0) {
        const text = await e.target.files[0].text();
        try {
            const data = JSON.parse(text);
            if (data.name && data.tones && data.activeDegrees) {
                customScaleDefinition = data;
                renderCustomScaleEditor();
                updateAnalysisOverlay("Custom Scale Imported");
            }
        } catch (err) {
            updateAnalysisOverlay("Failed to import scale", true);
        }
    }
});

document.getElementById('theme-select').addEventListener('change', (e) => {
    document.body.className = '';
    if (e.target.value !== 'dark') {
        document.body.classList.add(`theme-${e.target.value}`);
    }
    pianoRoll.bgNeedsUpdate = true;
    pianoRoll.triggerRedraw();
});

document.getElementById('reverb-select').addEventListener('change', (e) => {
    audioEngine.setReverb(e.target.value);
});

// Modals
document.getElementById('btn-tuning').addEventListener('click', () => {
    document.getElementById('tuning-modal').classList.remove('hidden');
    if (state.tuning === 'custom') {
        document.getElementById('custom-tuning-editor')?.classList.remove('hidden');
        renderCustomTuningEditor();
    }
});


/**
 * Scala (SCL) file parser — full-spec lens (Phase 83 / Missing Code Registry).
 * Supports: `!` comment lines anywhere, an arbitrary description header,
 * decimal cents values, integer/fraction ratios (n/d and bare n), optional
 * trailing `c` cents suffix, negative cents, and validates that the declared
 * note count matches the actual entries. Returns null (with a reason) on any
 * structural or numeric failure so invalid files never poison tuning.
 */
function parseScala(text) {
    if (typeof text !== 'string' || !text.trim()) return { error: 'Empty input' };

    const dataLines = text.split(/\r?\n/)
        .map(l => l.split('!')[0].trim())   // strip inline + full-line comments
        .filter(l => l.length > 0);

    // .scl layout: [optional description header] / <number-of-notes> / <each pitch>
    if (dataLines.length < 2) return { error: 'Need a description header and a note count' };
    const title = dataLines[0];
    const numNotes = parseInt(dataLines[1], 10);
    if (!Number.isFinite(numNotes) || numNotes < 1) {
        return { error: `Invalid degree count on line 2: "${dataLines[1]}"` };
    }

    const toCents = (value) => {
        const clean = value.trim();
        if (!clean) return NaN;
        if (clean.includes('/')) {
            const parts = clean.split('/');
            const num = parseFloat(parts[0]);
            const den = parseFloat(parts[1]);
            if (!Number.isFinite(num) || !Number.isFinite(den) || den <= 0 || num <= 0) return NaN;
            return 1200 * Math.log2(num / den);
        }
        // Optional trailing 'c' marks an explicit cents value
        const isCents = clean.includes('.') || /c$/i.test(clean);
        const body = parseFloat(clean.replace(/c$/i, ''));
        if (!Number.isFinite(body) || body <= 0) return NaN;
        return isCents ? body : 1200 * Math.log2(body); // bare integer = ratio n/1
    };

    const scaleDegrees = [0]; // unison is always implicit
    let parsed = 0;
    for (let i = 2; i < dataLines.length && parsed < numNotes; i++) {
        const cents = toCents(dataLines[i]);
        if (!Number.isFinite(cents) || cents < 0) {
            return { error: `Invalid degree on line ${i + 1}: "${dataLines[i]}"` };
        }
        scaleDegrees.push(Math.round(cents * 1000) / 1000);
        parsed++;
    }

    if (parsed < numNotes) {
        return { error: `Declared ${numNotes} degrees but only ${parsed} found` };
    }

    return {
        name: title,
        count: parsed,
        degrees: scaleDegrees,
        octaveCents: scaleDegrees[scaleDegrees.length - 1] || 1200,
        raw: text
    };
}

document.getElementById('scala-input').addEventListener('input', (e) => {
    // Task 38: SCL Validation UI
    const input = e.target.value;
    const parsed = parseScala(input);
    if (input && parsed && parsed.error) {
        e.target.style.borderColor = '#f55';
        updateAnalysisOverlay(`Invalid Scala SCL: ${parsed.error}`, true);
        return;
    }
    if (input && !parsed) {
        e.target.style.borderColor = '#f55';
        updateAnalysisOverlay("Invalid Scala SCL format", true);
    } else if (parsed && !parsed.error) {
        e.target.style.borderColor = 'var(--accent-gold)';
        scalaTuningData = parsed;
        window.scalaTuningData = parsed; // Expose to canvas.js
        audioEngine.setTuning(state.tuning, scalaTuningData, customTuningData);
        
        // Inject Scale Option (Task 82)
        const scaleSelect = document.getElementById('global-scale-select');
        const scaleName = "Custom Scala";
        let exists = false;
        Array.from(scaleSelect.options).forEach(opt => {
            if (opt.value === 'scala-custom') exists = true;
        });

        if (!exists) {
            const optGroup = scaleSelect.querySelector('optgroup[label="Tuning-Based Scales"]');
            const opt = document.createElement('option');
            opt.value = 'scala-custom';
            opt.textContent = scaleName;
            optGroup.appendChild(opt);
        }
        
        scaleSelect.value = 'scala-custom';
        updateState(draft => { draft.globalScale = 'scala-custom'; });
        pianoRoll.setGlobalScale('scala-custom');
        ui.updateMelodyModeDropdown('scala-custom', state.scale);

        if (state.isPlaying) {
            stopPlayback();
            startPlayback();
        }
    }
});

document.getElementById('tuning-preset').addEventListener('change', (e) => {
    const val = e.target.value;
    updateState(draft => { draft.tuning = val; });
    
    // Sync Tuning to Scale (Task 83 & 129)
    const tuningToScaleMap = {
        '31tet': '31-tet',
        '53tet': '53-tet',
        'just': 'just-intonation',
        'pythagorean': 'pythagorean',
        'pelog': 'pelog',
        'javanese': 'javanese-slendro',
        'peruvian': 'peruvian-pentatonic',
        'mothra': 'mothra',
        'dorias': 'dorias',
        'rast': 'rast',
        'mohajira': 'mohajira',
        'otonal': 'otonal',
        'scala': 'scala-custom'
    };

    if (tuningToScaleMap[val]) {
        let targetScale = tuningToScaleMap[val];
        
        // Ensure scale is present if scala
        if (val === 'scala' && !document.querySelector('#global-scale-select option[value="scala-custom"]')) {
             targetScale = '12-tone';
        }

        updateState(draft => { draft.globalScale = targetScale; });
        const scaleSelect = document.getElementById('global-scale-select');
        if (scaleSelect) scaleSelect.value = targetScale;
        pianoRoll.setGlobalScale(targetScale);
        ui.updateMelodyModeDropdown(targetScale, state.scale);
    }
    
    pianoRoll.activeTuning = val;
    pianoRoll.bgNeedsUpdate = true;

    audioEngine.setTuning(val, scalaTuningData, customTuningData);
    
    const scalaContainer = document.getElementById('scala-container');
    if (val === 'scala') {
        scalaContainer.classList.remove('hidden');
    } else {
        scalaContainer.classList.add('hidden');
    }
    if (state.isPlaying) {
        stopPlayback();
        startPlayback(); 
    }
});

document.getElementById('btn-notation').addEventListener('click', () => {
    document.getElementById('notation-modal').classList.remove('hidden');
    // Task 41: Clear previous render
    if (notationEngine.dispose) notationEngine.dispose();
    notationEngine.render(state.notes, state.scale);
});


if (document.getElementById('check-voice-crossing')) {
    document.getElementById('check-voice-crossing').checked = state.checkVoiceCrossing;
}
if (document.getElementById('check-use-flats')) {
    document.getElementById('check-use-flats').checked = state.useFlats;
}
if (document.getElementById('check-show-labels')) {
    document.getElementById('check-show-labels').checked = state.showChordLabels;
}
if (document.getElementById('chord-label-mode')) {
    document.getElementById('chord-label-mode').value = state.chordLabelMode || 'vertical';
}
if (document.getElementById('check-merge-labels')) {
    document.getElementById('check-merge-labels').checked = state.mergeLabels || false;
}
if (document.getElementById('check-ghost-labels')) {
    document.getElementById('check-ghost-labels').checked = state.showGhostLabels || false;
}

pianoRoll.onAnnotationsMoved = (ids, dStep, dRow) => {
    updateState(draft => {
        ids.forEach(id => {
            const anno = draft.annotations.find(a => a.id === id);
            if (anno && anno.type === 'freeform') {
                anno.step = Math.max(0, (anno.startStep || anno.step) + dStep);
                const startMidi = (anno.startMidi || anno.midi);
                const currentMidi = pianoRoll.getMidiFromRow(pianoRoll.getRowFromMidi(startMidi) + dRow);
                if (currentMidi) anno.midi = currentMidi;
            }
        });
    }, false);
};

pianoRoll.onUpOriginal = pianoRoll.onUp.bind(pianoRoll);
pianoRoll.onUp = (e) => {
    if (pianoRoll.dragAction === 'move_annotations') {
        updateState(draft => {
            state.annotations.forEach(a => {
                const da = draft.annotations.find(da => da.id === a.id);
                if (da) {
                    da.startStep = da.step;
                    da.startMidi = da.midi;
                }
            });
        });
        renderAnnotationsList();
    }
    pianoRoll.onUpOriginal(e);
};

pianoRoll.onDownOriginal = pianoRoll.onDown.bind(pianoRoll);
pianoRoll.onDown = (e) => {
    if (pianoRoll.moveSnapMode === 'move_annotations') {
        const {x, y} = pianoRoll.getCoords(e);
        const hit = pianoRoll.labelHitBoxes.find(h => x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h);
        if (hit) {
            pianoRoll.dragAction = 'move_annotations';
            pianoRoll.selectedAnnotations = new Set([hit.annoId]);
            pianoRoll.isDragging = true;
            pianoRoll.startX = x;
            pianoRoll.startY = y;
            
            // Set anchors
            updateState(draft => {
                draft.annotations.forEach(a => {
                    a.startStep = a.step;
                    a.startMidi = a.midi;
                });
            }, false);
            return;
        }
    }
    pianoRoll.onDownOriginal(e);
};

pianoRoll.useFlats = state.useFlats;
pianoRoll.mergeLabels = state.mergeLabels || false;
pianoRoll.showChordLabels = state.showChordLabels;
pianoRoll.showGhostLabels = state.showGhostLabels || false;
pianoRoll.moveSnapMode = state.moveSnapMode || 'none';
pianoRoll.panLockMode = state.panLockMode || 'both';
pianoRoll.disambiguateOverlaps = state.disambiguateOverlaps || false;
// Ensure showAnnotationsAlways is correctly handled without direct mutation of frozen state
pianoRoll.showAnnotationsAlways = state.showAnnotationsAlways !== undefined ? state.showAnnotationsAlways : true;
pianoRoll.chordLabelMode = state.chordLabelMode || 'vertical';
pianoRoll.activeTuning = state.tuning;



document.getElementById('btn-export-annotations-md')?.addEventListener('click', () => {
    let md = `# Annotations: ${state.metadata.title || 'Untitled Project'}\n\n`;
    md += `**Composer:** ${state.metadata.author || 'Anonymous'}\n`;
    md += `**Date:** ${new Date().toLocaleDateString()}\n\n---\n\n`;
    
    if (state.annotations.length === 0) {
        md += "_No annotations found in this project._";
    } else {
        state.annotations.forEach((anno, i) => {
            const type = anno.type === 'freeform' ? 'Canvas Note' : 'Note Highlight';
            let loc = "";
            if (anno.type === 'freeform') {
                loc = `Step ${anno.step.toFixed(2)}, Pitch ${Note.fromMidi(anno.midi)}`;
            } else {
                const n = state.notes.find(note => note.annotationId === anno.id);
                loc = n ? `Step ${n.step.toFixed(2)}, Pitch ${n.pitch}` : "Unknown Location";
            }
            md += `### ${i + 1}. ${anno.text || '(No Label)'}\n`;
            md += `- **Type:** ${type}\n`;
            md += `- **Location:** ${loc}\n`;
            md += `- **Color:** ${anno.color}\n\n`;
        });
    }

    const blob = new Blob([md], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(state.metadata.title || 'project').replace(/\s+/g, '_')}_annotations.md`;
    a.click();
    URL.revokeObjectURL(url);
    updateAnalysisOverlay("Exported Annotations to MD");
});

// Render pinned macros on load
if (typeof renderPinnedMacros === 'function') renderPinnedMacros();

/**
 * Phase 54: Seed Factory Content (Refined for Library Tab)
 */
function seedFactoryLibrary() {
    // Factory content is now handled by the constant and specific render block
    renderFactoryLibrary();
}

// Initial Setup
function finalizeInitialization() {
    const appLoadingIndicator = document.getElementById('app-loading-indicator');
    if (appLoadingIndicator) {
        appLoadingIndicator.style.transition = 'opacity 0.5s ease-out';
        appLoadingIndicator.style.opacity = '0';
        setTimeout(() => {
            appLoadingIndicator.style.display = 'none';
        }, 500);
    }
}

let globalLocalLibrary = [];

let librarySections = {
    private: { collapsed: false },
    factory: { collapsed: false }
};

// Local library initialization
globalLocalLibrary = project.loadGlobalLocalLibrary();
renderGlobalLibrary();
renderSampleList();
renderWavetableList();

function renderFactoryLibrary() {
    const container = document.getElementById('factory-library-list');
    if (!container) return;
    container.innerHTML = '';

    if (!librarySections.factory) librarySections.factory = { collapsed: false };
    const header = document.createElement('div');
    header.className = `library-section-header ${librarySections.factory.collapsed ? 'collapsed' : ''}`;
    header.innerHTML = `<span>Factory Motifs (${FACTORY_PHRASES.length})</span><span class="arrow">▼</span>`;
    header.onclick = () => {
        librarySections.factory.collapsed = !librarySections.factory.collapsed;
        renderFactoryLibrary();
    };
    container.appendChild(header);

    const contentDiv = document.createElement('div');
    contentDiv.className = `library-section-content ${librarySections.factory.collapsed ? 'hidden' : ''}`;
    contentDiv.style.display = 'flex';
    contentDiv.style.flexDirection = 'column';
    contentDiv.style.gap = '8px';

    FACTORY_PHRASES.forEach((item) => {
        const div = document.createElement('div');
        div.className = 'library-item';
        div.draggable = true;
        div.style.cursor = 'grab';
        div.style.borderLeft = '4px solid var(--accent-gold-dim)';
        
        div.addEventListener('dragstart', (e) => {
            e.dataTransfer.setData('application/json', JSON.stringify({ type: 'factoryPhrases', id: item.id }));
            e.dataTransfer.effectAllowed = 'copy';
            div.style.opacity = '0.5';
        });
        div.addEventListener('dragend', () => div.style.opacity = '1');

        const canvas = document.createElement('canvas');
        canvas.className = 'library-minimap';
        canvas.width = 60; canvas.height = 30;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#111'; ctx.fillRect(0, 0, 60, 30);
        
        const noteMidis = item.notes.map(n => Note.midi(n.pitch));
        const minMidi = Math.min(...noteMidis); const maxMidi = Math.max(...noteMidis);
        const startStep = Math.min(...item.notes.map(n => n.step));
        const endStep = Math.max(...item.notes.map(n => n.step + n.duration));
        const dur = endStep - startStep; const range = (maxMidi - minMidi) || 1;
        
        ctx.fillStyle = item.color || '#c5a059';
        item.notes.forEach(n => {
            const rx = ((n.step - startStep) / (dur || 1)) * 50 + 5;
            const ry = 25 - (((Note.midi(n.pitch) - minMidi) / (range || 1)) * 20);
            ctx.fillRect(rx, ry, Math.max(2, (n.duration / (dur || 1)) * 50), 3);
        });

        div.innerHTML = `
            <div class="library-info">
                <div class="library-title" style="font-size:0.7rem;">${item.name.toUpperCase()}</div>
                <div class="library-meta" style="font-size:0.55rem;">Factory Preset • Drag to Canvas</div>
            </div>
        `;
        div.prepend(canvas);
        contentDiv.appendChild(div);
    });
    container.appendChild(contentDiv);
}

function renderGlobalLibrary() {
    const container = document.getElementById('global-library-list');
    if (!container) return;
    container.innerHTML = '';

    const items = globalLocalLibrary || [];

    if (items.length === 0) {
        container.innerHTML = '<div style="font-size: 0.65rem; color: var(--text-muted); text-align: center; padding: 15px;">No library items saved yet. Select notes and use "Add Selection to Library" above.</div>';
        return;
    }

    items.forEach((item) => {
        if (!item) return;
        
        const div = document.createElement('div');
        div.className = 'library-item';
        div.draggable = true;
        div.title = "Drag onto the Piano Roll to use";
        div.style.cursor = 'grab';
        
        div.addEventListener('dragstart', (e) => {
            e.dataTransfer.setData('application/json', JSON.stringify({ type: 'globalLibrary', id: item.id }));
            e.dataTransfer.effectAllowed = 'copy';
            div.style.opacity = '0.5';
        });
        
        div.addEventListener('dragend', () => {
            div.style.opacity = '1';
        });
        
        const canvas = document.createElement('canvas');
        canvas.className = 'library-minimap';
        canvas.width = 80;
        canvas.height = 40;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#111';
        ctx.fillRect(0, 0, 80, 40);
        
        const notes = item.notes || [];
        if (notes.length > 0) {
            const noteMidis = notes.map(n => Note.midi(n.pitch)).filter(m => m !== null);
            if (noteMidis.length > 0) {
                const minMidi = Math.min(...noteMidis);
                const maxMidi = Math.max(...noteMidis);
                const startStep = Math.min(...notes.map(n => n.step));
                const endStep = Math.max(...notes.map(n => n.step + n.duration));
                const dur = endStep - startStep || 1;
                const range = (maxMidi - minMidi) || 1;

                ctx.fillStyle = item.color || '#c5a059';
                notes.forEach(n => {
                    const rx = ((n.step - startStep) / dur) * 70 + 5;
                    const ry = 35 - (((Note.midi(n.pitch) - minMidi) / range) * 30);
                    const rw = Math.max(2, (n.duration / dur) * 70);
                    ctx.fillRect(rx, ry, rw, 4);
                });
            }
        }

        div.innerHTML = `
            <div class="library-info">
                <div class="library-title">${item.name || 'Local Library Item'}</div>
                <div class="library-meta">${notes.length} notes</div>
            </div>
            <div class="library-controls">
                <button class="secondary-btn lib-import-btn" style="font-size: 0.5rem; padding: 2px 5px;">IMPORT</button>
                <button class="secondary-btn lib-del-btn" style="font-size: 0.5rem; padding: 2px 5px; color: #f55;">DELETE</button>
            </div>
        `;
        div.prepend(canvas);
        
        div.querySelector('.lib-import-btn').onclick = () => {
            const targetType = prompt("Import to which collection? (phrases, melodies, tuningGroups)", "phrases");
            if (!targetType || !state[targetType]) {
                updateAnalysisOverlay("Import cancelled or invalid type", true);
                return;
            }
            
            updateState(draft => {
                const newId = Date.now();
                draft[targetType].push({
                    id: newId,
                    name: item.name + " (Library Import)",
                    notes: (item.notes || []).map(n => ({...n, groupNoteId: 'n_'+Math.random().toString(36).substr(2,9)})),
                    color: item.color || '#c5a059',
                    showGhost: true
                });
            });
            renderLibrary(targetType);
            updateAnalysisOverlay(`Motif "${item.name}" imported to ${targetType}`);
        };

        div.querySelector('.lib-del-btn').onclick = () => {
            if (confirm(`Delete "${item.name || 'this item'}" from the local library?`)) {
                const itemId = item.id;
                globalLocalLibrary = globalLocalLibrary.filter(i => i.id !== itemId);
                project.saveGlobalLocalLibrary(globalLocalLibrary);
                dbService.deleteLibraryItem(String(itemId)).catch(() => {});
                renderGlobalLibrary();
                updateAnalysisOverlay("Library Item Deleted");
            }
        };
        
        container.appendChild(div);
    });
}

document.getElementById('btn-add-global-lib')?.addEventListener('click', async () => {
    if (pianoRoll.selectedNotes.length === 0) {
        updateAnalysisOverlay("Select notes first", true);
        return;
    }
    
    const name = prompt("Enter library item name:", "My Motif");
    if (!name) return;
    
    globalLocalLibrary.push({
        id: 'local_' + Date.now(),
        name,
        notes: pianoRoll.selectedNotes.map(n => ({ ...n })),
        color: '#c5a059',
        metadata: state.metadata,
        updated_at: Date.now()
    });
    project.saveGlobalLocalLibrary(globalLocalLibrary);
    renderGlobalLibrary();
    updateAnalysisOverlay("Saved to Local Library (Shared across projects)");
});

document.getElementById('btn-lib-export')?.addEventListener('click', () => {
    const exportData = globalLocalLibrary.map(r => ({ name: r.name, notes: r.notes, color: r.color }));
    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: "application/json" });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = "koechlin_library.json";
    a.click();
});

document.getElementById('btn-lib-import')?.addEventListener('click', () => {
    document.getElementById('file-lib-import').click();
});

document.getElementById('file-lib-import')?.addEventListener('change', async (e) => {
    if (e.target.files.length > 0) {
        const text = await e.target.files[0].text();
        try {
            const data = JSON.parse(text);
            for (let item of data) {
                if (item.name && item.notes) {
                    globalLocalLibrary.push({
                        id: 'local_import_' + Date.now(),
                        name: item.name,
                        notes: item.notes,
                        color: item.color || '#c5a059',
                        updated_at: Date.now()
                    });
                }
            }
            project.saveGlobalLocalLibrary(globalLocalLibrary);
            renderGlobalLibrary();
            updateAnalysisOverlay("Imported to Local Library");
        } catch (err) {
            updateAnalysisOverlay("Failed to import library", true);
        }
    }
});

document.getElementById('btn-lib-import-midi')?.addEventListener('click', () => {
    document.getElementById('file-lib-import-midi').click();
});

document.getElementById('file-lib-import-midi')?.addEventListener('change', async (e) => {
    if (e.target.files.length > 0) {
        const file = e.target.files[0];
        try {
            const buffer = await file.arrayBuffer();
            const midi = new Midi(buffer);
            
            const ppq = midi.header.ppq;
            const ticksPer16th = ppq / 4;
            let importedNotes = [];

            midi.tracks.forEach(track => {
                track.notes.forEach(note => {
                    let step = note.ticks / ticksPer16th;
                    let duration = note.durationTicks / ticksPer16th;
                    step = Math.round(step);
                    duration = Math.round(duration);
                    if (duration < 1) duration = 1;

                    importedNotes.push({
                        step,
                        pitch: note.name,
                        duration,
                        type: 'melody'
                    });
                });
            });
            
            if (importedNotes.length > 0) {
                const name = prompt("Enter name for imported MIDI snippet:", file.name.replace('.mid', '').replace('.midi', ''));
                if (name) {
                    globalLocalLibrary.push({
                        id: 'local_midi_' + Date.now(),
                        name: name,
                        notes: importedNotes,
                        color: '#c5a059',
                        updated_at: Date.now()
                    });
                    project.saveGlobalLocalLibrary(globalLocalLibrary);
                    renderGlobalLibrary();
                    updateAnalysisOverlay("MIDI imported to Library");
                }
            } else {
                updateAnalysisOverlay("No notes found in MIDI", true);
            }
        } catch (err) {
            console.error(err);
            updateAnalysisOverlay("Failed to import MIDI", true);
        }
    }
    e.target.value = null;
});

document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        const tab = btn.dataset.tab;
        if (tab === 'library') {
            renderFactoryLibrary();
            renderGlobalLibrary();
        }
        if (tab === 'metadata') {
            renderAnnotationsList();
        }
        if (tab === 'samples') {
            const activeSub = document.querySelector('.tab-pane.active .sub-tab-btn.active')?.dataset.subTab || 'user-samples';
            if (activeSub === 'user-samples') {
                renderSampleList();
                renderSampleBankList();
            }
            else renderWavetableList();
        }
        if (tab === 'spatial') {
            initSpatialMixer();
            renderSpatialNodesRegistry();
        }
    });
});

let editingSampleId = null;
let currentEditingAudioBuffer = null;
let sampleEditorZoom = 1;
let sampleEditorViewStart = 0;
let samplePlaybackAnimation = null;

async function renderSampleList() {
    const container = document.getElementById('sample-list-container');
    if (!container) return;
    container.innerHTML = '';
    
    const allDisplaySamples = state.samples.map(s => ({ ...s, isLocal: true }));

    if (allDisplaySamples.length === 0) {
        container.innerHTML = '<div style="font-size: 0.65rem; color: var(--text-muted); text-align: center; padding: 10px;">No custom samples yet.</div>';
        return;
    }

    allDisplaySamples.forEach((s, idx) => {
        const div = document.createElement('div');
        div.className = 'library-item';
        
        // Task 389: Generate thumbnail canvas
        const thumb = document.createElement('canvas');
        thumb.className = 'library-minimap';
        const dpr = window.devicePixelRatio || 1;
        thumb.width = 80 * dpr;
        thumb.height = 40 * dpr;
        thumb.style.width = '80px';
        thumb.style.height = '40px';
        const tCtx = thumb.getContext('2d');
        tCtx.scale(dpr, dpr);
        
        // Attempt lazy thumbnail render using persistent cache
        const cached = sampleBufferCache.get(s.id);
        if (cached) {
            drawMiniWaveform(tCtx, cached, 80, 40);
        } else {
            // Draw loading placeholder
            tCtx.strokeStyle = 'rgba(197, 160, 89, 0.3)';
            tCtx.setLineDash([2, 2]);
            tCtx.beginPath(); tCtx.moveTo(0,20); tCtx.lineTo(80,20); tCtx.stroke();
            tCtx.setLineDash([]);
            
            // Fetch in background and re-render list once ready
            if (!samplesLoading.has(s.id)) {
                samplesLoading.add(s.id);
                fetch(s.url)
                    .then(r => {
                        if (!r.ok) throw new Error("Fetch failed");
                        return r.arrayBuffer();
                    })
                    .then(ab => Tone.context.decodeAudioData(ab))
                    .then(buf => {
                        sampleBufferCache.set(s.id, buf);
                        samplesLoading.delete(s.id);
                        const currentTab = document.querySelector('.tab-btn.active')?.dataset.tab;
                        if (currentTab === 'samples') {
                            requestAnimationFrame(() => renderSampleList());
                        }
                    }).catch(err => {
                        console.warn("Thumb load fail", s.name, err);
                        samplesLoading.delete(s.id);
                    });
            }
        }

        div.innerHTML = `
            <div class="library-info">
                <div class="library-title" style="font-size: 0.75rem;">${s.name.toUpperCase()}</div>
                <div class="library-meta">Root: ${s.root || 'C4'} • ${(s.size / 1024).toFixed(1)} KB</div>
            </div>
            <div class="library-controls">
                <button class="secondary-btn sample-edit-btn" style="padding: 4px 6px;" title="Edit"><div class="nav-icon icon-edit" style="width:0.8rem; height:0.8rem;"></div></button>
                <button class="secondary-btn sample-play-btn" style="padding: 4px 6px;" title="Preview"><div class="nav-icon icon-play-circle" style="width:0.8rem; height:0.8rem;"></div></button>
                <select class="sample-assign-select" style="font-size: 0.5rem; padding: 2px;">
                    <option value="">Assign to...</option>
                    <option value="melody">Melody</option>
                    <option value="harmony">Harmony</option>
                    <option value="bass">Bass</option>
                    <option value="pad">Pad</option>
                </select>
                <button class="secondary-btn sample-del-btn" style="font-size: 0.5rem; padding: 4px 6px; color: #f55;">&times;</button>
            </div>
        `;
        div.prepend(thumb);

        div.querySelector('.sample-edit-btn').onclick = () => {
            openSampleEditor(s.id);
        };

        div.querySelector('.sample-play-btn').onclick = () => {
            audioEngine.ensureSelectedInstrument('melody')
                .then(() => audioEngine.playNote(s.root || "C4", "1n", Tone.now(), "melody"))
                .catch(error => console.warn('[audio] Sample preview instrument restore failed:', error));
        };

        div.querySelector('.sample-assign-select').onchange = async (e) => {
            const track = e.target.value;
            if (!track) return;
            const type = `sample-${s.id}`;
            try {
                await audioEngine.setInstrument(track, type);
                updateState(draft => { draft.mixer[track].instrument = type; });
                ui.updateSettingsUI(state);
                syncIRControl(track);
                updateAnalysisOverlay(`Assigned ${s.name} to ${track.toUpperCase()}`);
            } catch (err) {
                showErrorModal(`Failed to assign sample: ${err.message}`);
            }
        };

        

        div.querySelector('.sample-del-btn').onclick = () => {
            if (confirm(`Delete sample "${s.name}"?`)) {
                const sampleId = s.id;
                updateState(draft => { 
                    draft.samples = draft.samples.filter(ls => ls.id !== sampleId);
                });
                dbService.deleteSample(String(sampleId)).catch(() => {});
                renderSampleList();
            }
        };

        container.appendChild(div);
    });
}

function renderSampleBankList() {
    const container = document.getElementById('sample-list-container');
    // We append to sample-list-container under a header
    const header = document.createElement('h4');
    header.style.cssText = "font-family: Cinzel; font-size: 0.7rem; color: #38bdf8; margin: 15px 0 5px 0; border-bottom: 1px solid #1d3557;";
    header.innerText = "MULTI-SAMPLE BANKS";
    container.appendChild(header);

    if (state.sampleBanks.length === 0) {
        const empty = document.createElement('div');
        empty.style.cssText = 'font-size: 0.6rem; color: var(--text-muted); text-align: center; padding: 5px;';
        empty.innerText = 'No banks created yet.';
        container.appendChild(empty);
        return;
    }

    state.sampleBanks.forEach((bank, idx) => {
        const div = document.createElement('div');
        div.className = 'library-item';
        div.style.borderLeft = '4px solid #38bdf8';
        div.innerHTML = `
            <div class="library-info">
                <div class="library-title" style="color: #38bdf8;">${bank.name.toUpperCase()}</div>
                <div class="library-meta">${bank.layers.length} Velocity/Pitch Layers</div>
            </div>
            <div class="library-controls">
                <select class="bank-assign-select" style="font-size: 0.5rem; padding: 2px;">
                    <option value="">Assign...</option>
                    <option value="melody">Melody</option>
                    <option value="harmony">Harmony</option>
                    <option value="bass">Bass</option>
                    <option value="pad">Pad</option>
                </select>
                <button class="secondary-btn bank-del-btn" style="font-size: 0.5rem; padding: 4px 6px; color: #f55;">&times;</button>
            </div>
        `;
        div.querySelector('.bank-assign-select').onchange = async (e) => {
            const track = e.target.value;
            if (!track) return;
            const type = `bank-${bank.id}`;
            await audioEngine.setInstrument(track, type);
            updateState(draft => { draft.mixer[track].instrument = type; });
            updateAnalysisOverlay(`Bank "${bank.name}" assigned to ${track.toUpperCase()}`);
        };
        div.querySelector('.bank-del-btn').onclick = () => {
            if (confirm(`Delete bank "${bank.name}"?`)) {
                updateState(draft => { draft.sampleBanks.splice(idx, 1); });
                renderSampleList();
                renderSampleBankList();
            }
        };
        container.appendChild(div);
    });
}

document.getElementById('btn-create-sample-bank')?.addEventListener('click', () => {
    if (state.samples.length === 0) {
        alert("Upload some samples first to create a bank!");
        return;
    }
    const modal = document.getElementById('sample-bank-modal');
    modal.classList.remove('hidden');
    document.getElementById('bank-layers-list').innerHTML = '';
    document.getElementById('bank-name-input').value = 'New Sample Bank';
});

document.getElementById('btn-bank-add-layer')?.addEventListener('click', () => {
    const list = document.getElementById('bank-layers-list');
    const div = document.createElement('div');
    div.style.cssText = 'display: grid; grid-template-columns: 1fr 60px 50px 50px 30px; gap: 5px; align-items: center; background: rgba(255,255,255,0.05); padding: 5px; border-radius: 4px;';
    
    const sampleOpts = state.samples.map(s => `<option value="${s.id}">${s.name}</option>`).join('');
    div.innerHTML = `
        <select class="bank-layer-sample" style="font-size: 0.6rem;">${sampleOpts}</select>
        <input type="number" class="bank-layer-vel" placeholder="V+" step="0.1" min="0" max="1" value="0" style="font-size:0.6rem;" title="Min Velocity">
        <input type="text" class="bank-layer-note-min" placeholder="Low" style="font-size:0.6rem;" value="C0" title="Low Key Zone">
        <input type="text" class="bank-layer-note-max" placeholder="High" style="font-size:0.6rem;" value="C8" title="High Key Zone">
        <button class="secondary-btn" style="color:#f55; border:none; padding:0; font-size:1rem;">&times;</button>
    `;
    div.querySelector('button').onclick = () => div.remove();
    list.appendChild(div);
});

document.getElementById('btn-bank-modal-save')?.addEventListener('click', () => {
    const name = document.getElementById('bank-name-input').value;
    const layers = [];
    document.querySelectorAll('#bank-layers-list > div').forEach(row => {
        layers.push({
            sampleId: row.querySelector('.bank-layer-sample').value,
            minVel: parseFloat(row.querySelector('.bank-layer-vel').value),
            minNote: row.querySelector('.bank-layer-note-min').value || "C0",
            maxNote: row.querySelector('.bank-layer-note-max').value || "C8"
        });
    });

    if (layers.length === 0) {
        alert("Add at least one sample layer!");
        return;
    }

    updateState(draft => {
        draft.sampleBanks.push({ id: 'bank_' + Date.now(), name, layers });
    });
    document.getElementById('sample-bank-modal').classList.add('hidden');
    renderSampleList();
    renderSampleBankList();
    updateAnalysisOverlay(`Bank "${name}" Created`);
});

document.getElementById('btn-bank-modal-cancel')?.addEventListener('click', () => {
    document.getElementById('sample-bank-modal').classList.add('hidden');
});

// Profile Sync
['auto-comp-profile', 'harmony-profile'].forEach(id => {
    document.getElementById(id)?.addEventListener('change', (e) => {
        const val = e.target.value;
        updateState(draft => { draft.activeOrchestrationProfile = val; });
        // Sync other select
        const otherId = id === 'auto-comp-profile' ? 'harmony-profile' : 'auto-comp-profile';
        document.getElementById(otherId).value = val;
        updateAnalysisOverlay(`Profile set to ${val.toUpperCase()}`);
    });
});

/**
 * Task 241 & Phase 59: Sample Editing & DSP Processing
 */
function drawMiniWaveform(ctx, buffer, w, h) {
    if (!buffer) return;
    const dpr = window.devicePixelRatio || 1;
    const data = buffer.getChannelData(0);
    const step = Math.ceil(data.length / w);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#000'; ctx.fillRect(0,0,w,h);
    ctx.strokeStyle = '#c5a059'; 
    ctx.lineWidth = 1; // Logic units, will be sharp due to dpr scaling and 0.5 offset if applied globally
    ctx.beginPath();
    for (let i = 0; i < w; i++) {
        let min = 1.0, max = -1.0;
        for (let j = 0; j < step; j++) {
            const datum = data[i * step + j] || 0;
            if (datum < min) min = datum;
            if (datum > max) max = datum;
        }
        // Use crisp integer coordinates for pixel perfection
        const x = Math.floor(i);
        const y1 = Math.floor((1 + min) * (h/2));
        const y2 = Math.floor((1 + max) * (h/2));
        ctx.moveTo(x + 0.5, y1);
        ctx.lineTo(x + 0.5, y2);
    }
    ctx.stroke();
}

async function openSampleEditor(id) {
    editingSampleId = id;
    const sample = state.samples.find(s => s.id === id);
    if (!sample) return;

    const container = document.getElementById('sample-editor-modal');
    container.classList.remove('hidden');
    const label = document.getElementById('editing-sample-name-label');
    if (label) label.innerText = sample.name.toUpperCase();
    document.getElementById('edit-sample-root').value = sample.root || "C4";

    const btnDetect = document.getElementById('btn-sample-detect-pitch');
    if (btnDetect) {
        btnDetect.onclick = async () => {
            if (!currentEditingAudioBuffer) return;
            updateAnalysisOverlay("Analyzing fundamental frequency...");
            try {
                const pitch = detectBufferPitch(currentEditingAudioBuffer);
                if (pitch) {
                    document.getElementById('edit-sample-root').value = pitch;
                    updateState(draft => {
                        const s = draft.samples.find(sm => sm.id === id);
                        if (s) s.root = pitch;
                    });
                    updateAnalysisOverlay(`Detected Pitch: ${pitch}`);
                } else {
                    updateAnalysisOverlay("Detection inconclusive", true);
                }
            } catch(e) {
                updateAnalysisOverlay("Detection Error", true);
            }
        };
    }

    try {
        const response = await fetch(sample.url);
        const arrayBuffer = await response.arrayBuffer();
        const audioCtx = Tone.getContext().rawContext;
        currentEditingAudioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
        sampleEditorZoom = 1;
        sampleEditorViewStart = 0;
        
        // Add dynamic resizing for the modal waveform
        if (!container._resizeObserver) {
            container._resizeObserver = new ResizeObserver(() => {
                if (currentEditingAudioBuffer && !container.classList.contains('hidden')) {
                    requestAnimationFrame(() => {
                        drawWaveformToCanvas(currentEditingAudioBuffer);
                        updateSampleEditorHandlesUI();
                    });
                }
            });
            container._resizeObserver.observe(container);
        }

        if (!container._zoomHandlersBound) {
            const viewport = document.getElementById('waveform-viewport');
            let pinchDistance = 0;
            let pinchCenter = 0.5;
            const distance = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
            viewport?.addEventListener('touchstart', (e) => {
                if (e.touches.length === 2) {
                    pinchDistance = distance(e.touches[0], e.touches[1]);
                    pinchCenter = ((e.touches[0].clientX + e.touches[1].clientX) / 2 - viewport.getBoundingClientRect().left) / viewport.clientWidth;
                }
            }, { passive: true });
            viewport?.addEventListener('touchmove', (e) => {
                if (e.touches.length !== 2 || !pinchDistance || !currentEditingAudioBuffer) return;
                e.preventDefault();
                const nextDistance = distance(e.touches[0], e.touches[1]);
                const factor = nextDistance / pinchDistance;
                const previousZoom = sampleEditorZoom;
                sampleEditorZoom = Math.max(1, Math.min(16, sampleEditorZoom * factor));
                const visible = 1 / sampleEditorZoom;
                sampleEditorViewStart = Math.max(0, Math.min(1 - visible, sampleEditorViewStart + pinchCenter * (1 / previousZoom - visible)));
                pinchDistance = nextDistance;
                drawWaveformToCanvas(currentEditingAudioBuffer);
            }, { passive: false });
            viewport?.addEventListener('touchend', () => { pinchDistance = 0; });
            viewport?.addEventListener('wheel', (e) => {
                if (!currentEditingAudioBuffer) return;
                e.preventDefault();
                const rect = viewport.getBoundingClientRect();
                const center = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                const previousZoom = sampleEditorZoom;
                sampleEditorZoom = Math.max(1, Math.min(16, sampleEditorZoom * (e.deltaY < 0 ? 1.15 : 0.87)));
                const visibleBefore = 1 / previousZoom;
                const visibleAfter = 1 / sampleEditorZoom;
                sampleEditorViewStart = Math.max(0, Math.min(1 - visibleAfter, sampleEditorViewStart + center * (visibleBefore - visibleAfter)));
                drawWaveformToCanvas(currentEditingAudioBuffer);
            }, { passive: false });
            container._zoomHandlersBound = true;
        }
        
        // Delay initial render slightly to ensure modal layout is stable
        requestAnimationFrame(() => {
            drawWaveformToCanvas(currentEditingAudioBuffer);
            updateSampleEditorHandlesUI();
            initSampleEditorHandles();
            initDspControls();
        });
    } catch (err) {
        console.error("Sample editor load failed", err);
        updateAnalysisOverlay("Failed to load sample buffer", true);
    }
}

function drawWaveformToCanvas(buffer) {
    const canvas = document.getElementById('waveform-canvas');
    const viewport = document.getElementById('waveform-viewport');
    if (!canvas || !viewport) return;
    
    const w = viewport.clientWidth;
    const h = viewport.clientHeight;
    if (w <= 0 || h <= 0) return;

    const ctx = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const data = buffer.getChannelData(0);
    const visibleFraction = 1 / sampleEditorZoom;
    const visibleStart = Math.max(0, Math.min(1 - visibleFraction, sampleEditorViewStart));
    const firstSample = Math.floor(visibleStart * data.length);
    const visibleSamples = Math.max(1, Math.floor(visibleFraction * data.length));
    const samplesPerPixel = visibleSamples / w;
    const centerY = h / 2;

    ctx.fillStyle = '#050505';
    ctx.fillRect(0, 0, w, h);
    
    ctx.strokeStyle = 'rgba(197, 160, 89, 0.15)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, centerY);
    ctx.lineTo(w, centerY);
    ctx.stroke();

    const gradient = ctx.createLinearGradient(0, 0, 0, h);
    gradient.addColorStop(0, '#ffe8bc');
    gradient.addColorStop(0.5, '#c5a059');
    gradient.addColorStop(1, '#ffe8bc');

    ctx.fillStyle = gradient;
    const drawAmp = h * 0.45;

    for (let i = 0; i < w; i++) {
        let min = 1.0;
        let max = -1.0;
        const start = firstSample + Math.floor(i * samplesPerPixel);
        const end = Math.min(data.length, firstSample + Math.max(start - firstSample + 1, Math.floor((i + 1) * samplesPerPixel)));
        
        if (start === end) {
            const val = data[start] || 0;
            min = max = val;
        } else {
            for (let j = start; j < end; j++) {
                const datum = data[j] || 0;
                if (datum < min) min = datum;
                if (datum > max) max = datum;
            }
        }
        
        const y1 = centerY + (min * drawAmp);
        const y2 = centerY + (max * drawAmp);
        const barHeight = Math.max(1, y2 - y1);
        ctx.fillRect(i, y1, 1, barHeight);
    }

    updateSampleEditorHandlesUI();
}

function drawSampleOverview(buffer, viewStart = sampleEditorViewStart, viewFraction = 1 / sampleEditorZoom) {
    const canvas = document.getElementById('waveform-overview-canvas');
    if (!canvas || !buffer) return;
    const width = Math.max(1, canvas.clientWidth || 300);
    const height = Math.max(1, canvas.clientHeight || 32);
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#050505';
    ctx.fillRect(0, 0, width, height);
    const data = buffer.getChannelData(0);
    const spp = data.length / width;
    ctx.strokeStyle = 'rgba(197,160,89,0.8)';
    ctx.beginPath();
    for (let x = 0; x < width; x++) {
        const start = Math.floor(x * spp);
        const end = Math.min(data.length, Math.max(start + 1, Math.floor((x + 1) * spp)));
        let min = 1, max = -1;
        for (let i = start; i < end; i++) {
            min = Math.min(min, data[i]);
            max = Math.max(max, data[i]);
        }
        ctx.moveTo(x, height / 2 + min * height * 0.42);
        ctx.lineTo(x, height / 2 + max * height * 0.42);
    }
    ctx.stroke();
    ctx.fillStyle = 'rgba(197,160,89,0.16)';
    ctx.fillRect(viewStart * width, 0, viewFraction * width, height);
    ctx.strokeStyle = 'rgba(255,232,188,0.75)';
    ctx.strokeRect(viewStart * width + 0.5, 0.5, Math.max(1, viewFraction * width - 1), height - 1);
}

/**
 * Autocorrelation based pitch detection for buffer (Task Refinement)
 */
function detectBufferPitch(buffer) {
    const data = buffer.getChannelData(0);
    const sampleRate = buffer.sampleRate;
    const size = Math.min(data.length, 2048);
    const slice = data.slice(0, size);
    
    // Find fundamental using basic autocorrelation
    let bestR = -1;
    let bestT = -1;
    for (let t = Math.floor(sampleRate/2000); t < Math.floor(sampleRate/50); t++) {
        let r = 0;
        for (let i = 0; i < size - t; i++) {
            r += slice[i] * slice[i+t];
        }
        if (r > bestR) {
            bestR = r;
            bestT = t;
        }
    }
    
    if (bestT > 0) {
        const freq = sampleRate / bestT;
        return Note.fromMidi(Math.round(69 + 12 * Math.log2(freq / 440)));
    }
    return null;
}

function updateSampleEditorHandlesUI() {
    const id = editingSampleId;
    const startH = document.getElementById('trim-start-handle');
    const endH = document.getElementById('trim-end-handle');
    const leftO = document.getElementById('trim-overlay-left');
    const rightO = document.getElementById('trim-overlay-right');
    const selectionO = document.getElementById('trim-selection-overlay');
    const s = state.samples.find(sm => sm.id === id);
    if (!s || !startH || !endH) return;

    const ts = s.trimStart || 0;
    const te = (s.trimEnd !== undefined) ? s.trimEnd : 1;
    const startPct = ts * 100;
    const endPct = te * 100;
    
    startH.style.left = `${startPct}%`;
    endH.style.left = `${endPct}%`;
    leftO.style.width = `${startPct}%`;
    rightO.style.left = `${endPct}%`;
    rightO.style.width = `${100 - endPct}%`;
    if (selectionO) {
        selectionO.style.left = `${startPct}%`;
        selectionO.style.width = `${Math.max(0, endPct - startPct)}%`;
    }
    if (currentEditingAudioBuffer) drawSampleOverview(currentEditingAudioBuffer, sampleEditorViewStart, 1 / sampleEditorZoom);
}

function initSampleEditorHandles() {
    const id = editingSampleId;
    const startH = document.getElementById('trim-start-handle');
    const endH = document.getElementById('trim-end-handle');
    const viewport = document.getElementById('waveform-viewport');

    const handleDrag = (e, type) => {
        e.preventDefault();
        e.stopPropagation();
        
        const rect = viewport.getBoundingClientRect();
        
        const onMoveDrag = (moveE) => {
            const clientX = (moveE.touches && moveE.touches.length > 0) ? moveE.touches[0].clientX : moveE.clientX;
            let val = (clientX - rect.left) / rect.width;

            updateState(draft => {
                const s = draft.samples.find(sm => sm.id === id);
                if (s) {
                    const currentStart = s.trimStart || 0;
                    const currentEnd = (s.trimEnd !== undefined) ? s.trimEnd : 1;
                    if (type === 'start') {
                        s.trimStart = Math.max(0, Math.min(val, currentEnd - 0.01));
                    } else {
                        s.trimEnd = Math.max(currentStart + 0.01, Math.min(1, val));
                    }
                }
            }, false);
            updateSampleEditorHandlesUI();
        };

        const onUpDrag = () => {
            window.removeEventListener('mousemove', onMoveDrag);
            window.removeEventListener('mouseup', onUpDrag);
            window.removeEventListener('touchmove', onMoveDrag);
            window.removeEventListener('touchend', onUpDrag);
            
            // Update audio engine with new trim points
            const tracks = TrackRegistry.getTrackIds();
            tracks.forEach(t => {
                if (state.mixer[t] && state.mixer[t].instrument === `sample-${id}`) {
                    audioEngine.setInstrument(t, `sample-${id}`);
                }
            });
            updateState(draft => {}, true); // Commit to history
        };

        window.addEventListener('mousemove', onMoveDrag);
        window.addEventListener('mouseup', onUpDrag);
        window.addEventListener('touchmove', onMoveDrag, {passive: false});
        window.addEventListener('touchend', onUpDrag);
    };

    startH.onmousedown = (e) => handleDrag(e, 'start');
    startH.ontouchstart = (e) => handleDrag(e, 'start');
    endH.onmousedown = (e) => handleDrag(e, 'end');
    endH.ontouchstart = (e) => handleDrag(e, 'end');
}

function initDspControls() {
    // Collapsible Headers logic
    const bindToggle = (headId, contentId) => {
        const head = document.getElementById(headId);
        const content = document.getElementById(contentId);
        if (head && content) {
            head.onclick = () => {
                const isExpanded = head.classList.toggle('expanded');
                content.classList.toggle('hidden', !isExpanded);
            };
        }
    };
    bindToggle('head-dsp-tools', 'dsp-tools-content');
    bindToggle('head-eq-tools', 'eq-tools-content');

    if (!document.body._sampleDspShortcutsBound) {
        document.addEventListener('keydown', (e) => {
            const modal = document.getElementById('sample-editor-modal');
            if (!modal || modal.classList.contains('hidden') || e.target.matches('input, textarea, select')) return;
            if (!e.shiftKey) return;
            const action = {
                F: '[data-dsp="fade"][data-val="in"]',
                O: '[data-dsp="fade"][data-val="out"]',
                R: '[data-dsp="reverse"]',
                T: '#btn-sample-trim-crop'
            }[e.key.toUpperCase()];
            if (!action) return;
            e.preventDefault();
            modal.querySelector(action)?.click();
        });
        document.body._sampleDspShortcutsBound = true;
    }

    // Generate 12-Band EQ Sliders
    const eqCont = document.getElementById('dsp-eq-container');
    const updateCurve = () => {
        const sliders = document.querySelectorAll('.dsp-eq-slider');
        const path = document.getElementById('dsp-eq-curve-path');
        if (!path) return;
        
        let d = "M 0 20 ";
        sliders.forEach((s, i) => {
            const val = parseFloat(s.value);
            const x = (i / (sliders.length - 1)) * 100;
            const y = 20 - (val / 12) * 18; // Map -12..12 to 2..38 (inverse Y)
            if (i === 0) d = `M ${x} ${y} `;
            else d += `L ${x} ${y} `;
        });
        path.setAttribute('d', d);
    };

    if (eqCont && eqCont.children.length === 0) {
        const freqs = ['20Hz', '31Hz', '62Hz', '125Hz', '250Hz', '500Hz', '1k', '2k', '4k', '8k', '16k', '20k'];
        freqs.forEach((f, i) => {
            const wrap = document.createElement('div');
            wrap.className = 'dsp-eq-slider-wrap';
            wrap.innerHTML = `
                <input type="range" class="dsp-eq-slider" min="-12" max="12" step="0.5" value="0" data-idx="${i}">
                <span>${f}</span>
            `;
            wrap.querySelector('input').addEventListener('input', updateCurve);
            eqCont.appendChild(wrap);
        });
        updateCurve();
    }

    // Generic DSP Button Click
    ui.events.on('click', 'dsp-op', async (e, btn) => {
        if (!currentEditingAudioBuffer) return;
        const op = btn.dataset.dsp;
        const val = btn.dataset.val;
        
        const sample = state.samples.find(s => s.id === editingSampleId);
        const options = {
            targetDb: parseFloat(val),
            type: val,
            start: sample.trimStart || 0,
            end: sample.trimEnd || 1
        };

        const progressBar = document.getElementById('dsp-progress-bar');
        const progressCont = document.getElementById('dsp-progress-container');
        const progressText = document.getElementById('dsp-progress-text');
        
        progressCont.classList.remove('hidden');
        
        try {
            currentEditingAudioBuffer = await sampleProcessor.process(currentEditingAudioBuffer, op, options, (p) => {
                const pct = Math.round(p * 100);
                if (progressBar) progressBar.style.width = pct + '%';
                if (progressText) progressText.innerText = pct + '%';
            });
            
            // Task: Stylistic SFX feedback
            const sfx = (op === 'noiseReduction' || op === 'declick') ? 'sample_denoise.mp3' : 'sample_process.mp3';
            const player = new Tone.Player(sfx).toDestination();
            player.autostart = true;
            
            drawWaveformToCanvas(currentEditingAudioBuffer);
            updateAnalysisOverlay(`DSP applied: ${op.toUpperCase()}`);
        } catch (err) {
            showErrorModal(`DSP Error: ${err.message}`);
        } finally {
            progressCont.classList.add('hidden');
        }
    });

    document.getElementById('dsp-apply-eq').onclick = async () => {
        const gains = Array.from(document.querySelectorAll('.dsp-eq-slider')).map(s => parseFloat(s.value));
        const progressCont = document.getElementById('dsp-progress-container');
        progressCont.classList.remove('hidden');
        try {
            currentEditingAudioBuffer = await sampleProcessor.process(currentEditingAudioBuffer, 'eq', { gains });
            drawWaveformToCanvas(currentEditingAudioBuffer);
            updateAnalysisOverlay("EQ Processing Complete");
        } finally {
            progressCont.classList.add('hidden');
        }
    };

    document.getElementById('dsp-reset-eq').onclick = () => {
        document.querySelectorAll('.dsp-eq-slider').forEach(s => s.value = 0);
        updateCurve();
    };

    // Task 349: Gain Tool UI
    const gainSlider = document.getElementById('sample-gain-slider');
    const gainVal = document.getElementById('val-sample-gain');
    if (gainSlider) {
        gainSlider.oninput = (e) => {
            const v = parseFloat(e.target.value);
            gainVal.innerText = (v > 0 ? '+' : '') + v.toFixed(1) + ' dB';
        };
    }

    document.getElementById('btn-sample-apply-gain').onclick = async (e) => {
        if (!currentEditingAudioBuffer) return;
        const val = parseFloat(gainSlider.value);
        const progressCont = document.getElementById('dsp-progress-container');
        progressCont.classList.remove('hidden');
        try {
            currentEditingAudioBuffer = await sampleProcessor.process(currentEditingAudioBuffer, 'gain', { val });
            drawWaveformToCanvas(currentEditingAudioBuffer);
            updateAnalysisOverlay(`Gain Adjusted: ${val}dB`);
            audioEngine.ensureSelectedInstrument('melody')
                .then(() => audioEngine.playNote("C5", "16n", Tone.now(), 'melody', 0.5))
                .catch(error => console.warn('[audio] DSP preview instrument restore failed:', error));
        } finally {
            progressCont.classList.add('hidden');
        }
    };

    document.getElementById('btn-sample-undo').onclick = () => {
        const undone = sampleProcessor.undo(currentEditingAudioBuffer);
        if (undone) {
            currentEditingAudioBuffer = undone;
            drawWaveformToCanvas(currentEditingAudioBuffer);
            updateAnalysisOverlay("DSP Undo Successful");
        }
    };

    // Task 391: Redo implementation
    const btnRedo = document.getElementById('btn-sample-redo');
    if (btnRedo) {
        btnRedo.onclick = () => {
            const redone = sampleProcessor.redo(currentEditingAudioBuffer);
            if (redone) {
                currentEditingAudioBuffer = redone;
                drawWaveformToCanvas(currentEditingAudioBuffer);
                updateAnalysisOverlay("DSP Redo Successful");
            }
        };
    }

    document.getElementById('btn-sample-trim-crop').onclick = () => {
        // Track history for Task 391
        sampleProcessor.undoStack.push(sampleProcessor.cloneBuffer(currentEditingAudioBuffer));
        sampleProcessor.redoStack = [];

        if (!currentEditingAudioBuffer) return;
        const sample = state.samples.find(s => s.id === editingSampleId);
        const start = Math.floor((sample.trimStart || 0) * currentEditingAudioBuffer.length);
        const end = Math.ceil((sample.trimEnd || 1) * currentEditingAudioBuffer.length);
        
        const newBuf = Tone.context.createBuffer(
            currentEditingAudioBuffer.numberOfChannels,
            end - start,
            currentEditingAudioBuffer.sampleRate
        );
        for(let i=0; i<currentEditingAudioBuffer.numberOfChannels; i++) {
            newBuf.copyToChannel(currentEditingAudioBuffer.getChannelData(i).subarray(start, end), i);
        }
        currentEditingAudioBuffer = newBuf;
        updateState(draft => {
            const s = draft.samples.find(sm => sm.id === editingSampleId);
            s.trimStart = 0; s.trimEnd = 1;
        });
        initSampleEditorHandles();
        updateSampleEditorHandlesUI();
        drawWaveformToCanvas(currentEditingAudioBuffer);
        updateAnalysisOverlay("Sample Cropped to Trim Area");
    };

    document.getElementById('btn-sample-save-new').onclick = async () => {
        const websim = getWebsimSafe();
        if (!currentEditingAudioBuffer || !websim?.upload) return;
        const name = prompt("Enter name for processed sample:", state.samples.find(s => s.id === editingSampleId).name + " (Proc)");
        if (!name) return;

        updateAnalysisOverlay("Exporting and Uploading...");
        const blob = await bufferToWavBlob(currentEditingAudioBuffer);
        const file = new File([blob], name + ".wav", { type: 'audio/wav' });
        const url = await websim.upload(file);

        updateState(draft => {
            draft.samples.push({
                id: 'smp_' + Date.now(),
                name,
                url,
                root: draft.samples.find(s => s.id === editingSampleId).root || "C4",
                size: blob.size
            });
        });
        renderSampleList();
        updateAnalysisOverlay("Processed sample saved to cloud!");
    };
}

/**
 * Utility to convert AudioBuffer to WAV blob for saving/uploading
 */
async function bufferToWavBlob(buffer) {
    const workerCode = `
        self.onmessage = function(e) {
            const buffer = e.data;
            const numChannels = buffer.numberOfChannels;
            const sampleRate = buffer.sampleRate;
            const length = buffer.length * numChannels * 2 + 44;
            const out = new ArrayBuffer(length);
            const view = new DataView(out);

            function writeString(offset, string) {
                for (let i = 0; i < string.length; i++) view.setUint8(offset + i, string.charCodeAt(i));
            }

            writeString(0, 'RIFF');
            view.setUint32(4, length - 8, true);
            writeString(8, 'WAVE');
            writeString(12, 'fmt ');
            view.setUint32(16, 16, true);
            view.setUint16(20, 1, true);
            view.setUint16(22, numChannels, true);
            view.setUint32(24, sampleRate, true);
            view.setUint32(28, sampleRate * numChannels * 2, true);
            view.setUint16(32, numChannels * 2, true);
            view.setUint16(34, 16, true);
            writeString(36, 'data');
            view.setUint32(40, length - 44, true);

            let offset = 44;
            for (let i = 0; i < buffer.length; i++) {
                for (let channel = 0; channel < numChannels; channel++) {
                    let s = buffer.channels[channel][i];
                    s = Math.max(-1, Math.min(1, s));
                    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
                    offset += 2;
                }
            }
            self.postMessage(out, [out]);
        };
    `;
    const blob = new Blob([workerCode], {type: 'application/javascript'});
    const worker = new Worker(URL.createObjectURL(blob));
    
    return new Promise(resolve => {
        worker.onmessage = (e) => resolve(new Blob([e.data], {type: 'audio/wav'}));
        const channels = [];
        for(let i=0; i<buffer.numberOfChannels; i++) channels.push(buffer.getChannelData(i));
        worker.postMessage({ numberOfChannels: buffer.numberOfChannels, sampleRate: buffer.sampleRate, length: buffer.length, channels });
    });
}



document.getElementById('edit-sample-root')?.addEventListener('change', (e) => {
    if (!editingSampleId) return;
    const val = e.target.value;
    updateState(draft => {
        const s = draft.samples.find(sm => sm.id === editingSampleId);
        if (s) s.root = val;
    });
    renderSampleList();
});

document.getElementById('btn-sample-audit')?.addEventListener('click', () => {
    if (!editingSampleId) return;
    const sample = state.samples.find(s => s.id === editingSampleId);
    const loop = document.getElementById('sample-editor-loop')?.checked;
    
    if (sample && currentEditingAudioBuffer) {
        if (window._activeAuditPlayer) window._activeAuditPlayer.stop();
        if (samplePlaybackAnimation) cancelAnimationFrame(samplePlaybackAnimation);
        // Direct buffer audit for editor precision
        const player = new Tone.Player(currentEditingAudioBuffer).toDestination();
        player.loop = !!loop;
        const startedAt = Tone.now();
        const duration = currentEditingAudioBuffer.duration;
        const trimStart = sample.trimStart || 0;
        const trimEnd = sample.trimEnd ?? 1;
        const trimDuration = Math.max(0.001, trimEnd - trimStart);
        player.start(startedAt, trimStart * duration, trimDuration * duration);
        const cursor = document.getElementById('sample-playback-cursor');
        const animateCursor = () => {
            const elapsed = Tone.now() - startedAt;
            const sourceDuration = Math.max(0.001, trimDuration * duration);
            const progress = loop ? (elapsed % sourceDuration) / sourceDuration : Math.min(1, elapsed / sourceDuration);
            if (cursor) {
                cursor.style.opacity = '1';
                cursor.style.left = `${(trimStart + progress * trimDuration) * 100}%`;
            }
            if (loop || elapsed < sourceDuration) samplePlaybackAnimation = requestAnimationFrame(animateCursor);
            else if (cursor) cursor.style.opacity = '0';
        };
        samplePlaybackAnimation = requestAnimationFrame(animateCursor);
        
        // Stop after 2 seconds if not looping
        if (!loop) setTimeout(() => {
            player.stop();
            if (samplePlaybackAnimation) cancelAnimationFrame(samplePlaybackAnimation);
            if (cursor) cursor.style.opacity = '0';
        }, Math.min(2000, duration * 1000));
        else {
            // Store reference to stop later
            window._activeAuditPlayer = player;
        }
    }
});

document.getElementById('btn-close-sample-editor')?.addEventListener('click', () => {
    if (window._activeAuditPlayer) window._activeAuditPlayer.stop();
    if (samplePlaybackAnimation) cancelAnimationFrame(samplePlaybackAnimation);
    const cursor = document.getElementById('sample-playback-cursor');
    if (cursor) cursor.style.opacity = '0';
    document.getElementById('sample-editor-modal').classList.add('hidden');
    document.getElementById('wave-samples-modal').classList.add('hidden');
    editingSampleId = null;
    sampleProcessor.undoStack = [];
    sampleProcessor.redoStack = [];
});

document.getElementById('sample-editor-title-strip')?.addEventListener('click', () => {
    renderWaveSamplesModal();
    document.getElementById('wave-samples-modal').classList.remove('hidden');
});

document.getElementById('btn-close-wave-samples')?.addEventListener('click', () => {
    document.getElementById('wave-samples-modal').classList.add('hidden');
});

function renderWaveSamplesModal() {
    const container = document.getElementById('wave-samples-list');
    if (!container) return;
    container.innerHTML = '';

    const allSamples = state.samples || [];
    if (allSamples.length === 0) {
        container.innerHTML = '<div style="text-align:center; color:var(--text-muted); padding:20px;">No samples found.</div>';
        return;
    }

    allSamples.forEach(s => {
        const div = document.createElement('div');
        div.className = 'library-item';
        div.style.cursor = 'pointer';
        div.style.padding = '6px 10px';
        
        const thumb = document.createElement('canvas');
        const tw = 45; const th = 22;
        const dpr = window.devicePixelRatio || 1;
        thumb.width = tw * dpr;
        thumb.height = th * dpr;
        thumb.style.width = tw + 'px';
        thumb.style.height = th + 'px';
        thumb.className = 'library-minimap';
        const tCtx = thumb.getContext('2d');
        tCtx.scale(dpr, dpr);
        
        const cached = sampleBufferCache.get(s.id);
        if (cached) {
            drawMiniWaveform(tCtx, cached, tw, th);
        } else {
            tCtx.fillStyle = '#000'; tCtx.fillRect(0,0,tw,th);
            tCtx.strokeStyle = 'rgba(197, 160, 89, 0.3)'; 
            tCtx.lineWidth = 1/dpr;
            tCtx.beginPath(); tCtx.moveTo(0, th/2); tCtx.lineTo(tw, th/2); tCtx.stroke();
        }

        div.innerHTML = `
            <div class="library-info" style="pointer-events:none;">
                <div class="library-title" style="font-size:0.75rem;">${s.name.toUpperCase()}</div>
                <div class="library-meta">${s.root} • ${(s.size/1024).toFixed(1)}KB</div>
            </div>
        `;
        div.prepend(thumb);

        div.onclick = () => {
            openSampleEditor(s.id);
            document.getElementById('wave-samples-modal').classList.add('hidden');
        };

        container.appendChild(div);
    });
}

document.getElementById('btn-upload-sample')?.addEventListener('click', () => {
    document.getElementById('file-sample-upload').click();
});

document.getElementById('file-sample-upload')?.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    
    const websim = getWebsimSafe();
    updateAnalysisOverlay(websim?.upload ? "Uploading sample to cloud..." : "Processing local sample...");
    try {
        let url;
        if (websim?.upload) {
            url = await websim.upload(file);
        } else {
            url = URL.createObjectURL(file);
            updateAnalysisOverlay("Local session sample created (No cloud)");
        }
        
        const root = prompt(`Enter root pitch for "${file.name}":`, "C4") || "C4";
        
        updateState(draft => {
            draft.samples.push({
                id: 'smp_' + Date.now(),
                name: file.name,
                url: url,
                root: root,
                size: file.size
            });
        });
        
        renderSampleList();
        updateAnalysisOverlay("Sample uploaded and ready!");
    } catch (err) {
        console.error(err);
        updateAnalysisOverlay("Upload failed", true);
    }
    e.target.value = null;
});

let mediaRecorder;
let recordedChunks = [];

function renderWavetableList() {
    const container = document.getElementById('wavetable-list-container');
    if (!container) return;
    container.innerHTML = '';
    
    const allDisplayWavetables = state.wavetables.map(w => ({ ...w, isLocal: true }));

    if (allDisplayWavetables.length === 0) {
        container.innerHTML = '<div style="font-size: 0.65rem; color: var(--text-muted); text-align: center; padding: 10px;">No custom wavetables created.</div>';
        return;
    }

    allDisplayWavetables.forEach((wt, idx) => {
        const div = document.createElement('div');
        div.className = 'library-item';
        
        // Canvas for thumbnail
        const canvas = document.createElement('canvas');
        canvas.width = 60; canvas.height = 30;
        canvas.className = 'library-minimap';
        const ctx = canvas.getContext('2d');
        
        // Task 339.1: Fix Thumbnail Rendering
        const accentColor = '#c5a059'; // Use explicit hex for robustness in 2D context
        ctx.fillStyle = '#000'; ctx.fillRect(0,0,60,30);
        ctx.strokeStyle = accentColor; ctx.lineWidth = 1.5;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        const frame = wt.frames[0];
        if (frame) {
            for(let i=0; i<frame.length; i++) {
                const px = (i / frame.length) * 60;
                const val = frame[i];
                const py = 15 - (val * 12);
                if(i===0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
            }
        }
        ctx.stroke();

        div.innerHTML = `
            <div class="library-info">
                <div class="library-title" style="font-size: 0.75rem;">${wt.name.toUpperCase()}</div>
                <div class="library-meta">${wt.frames.length} frames • ${wt.morphMode}</div>
            </div>
            <div class="library-controls">
                <button class="secondary-btn wt-preview-btn" style="padding: 4px 6px; color: #4ade80; border-color: #4ade80;" title="Play"><div class="nav-icon icon-play-circle" style="width:0.8rem; height:0.8rem;"></div></button>
                <button class="secondary-btn wt-edit-btn" style="padding: 4px 6px;" title="Edit"><div class="nav-icon icon-edit" style="width:0.8rem; height:0.8rem;"></div></button>
                <select class="wt-assign-select" style="font-size: 0.5rem; padding: 2px; max-width: 80px;">
                    <option value="">Assign...</option>
                    <option value="melody">Melody</option>
                    <option value="harmony">Harmony</option>
                    <option value="bass">Bass</option>
                    <option value="pad">Pad</option>
                </select>
                <button class="secondary-btn wt-del-btn" style="font-size: 0.5rem; padding: 4px 6px; color: #f55;">&times;</button>
            </div>
        `;
        div.prepend(canvas);
        
        div.querySelector('.wt-preview-btn').onclick = async () => {
            let activeWt = wt;
            if (!wt.isLocal && wt.url) {
                updateAnalysisOverlay("Downloading Wavetable Preview...");
                const response = await fetch(wt.url);
                const buffer = await response.arrayBuffer();
                const { unpack } = await import("msgpackr");
                const loaded = unpack(new Uint8Array(buffer));
                activeWt = loaded.payload;
            }
            const oldWt = wavetableEditor.currentWavetable;
            wavetableEditor.currentWavetable = { 
                ...activeWt, 
                frames: activeWt.frames.map(f => new Float32Array(f)) 
            };
            wavetableEditor.preview();
            wavetableEditor.currentWavetable = oldWt;
        };

        div.querySelector('.wt-edit-btn').onclick = async () => {
             if (!wt.isLocal && wt.url) {
                updateAnalysisOverlay("Downloading for Edit...");
                const response = await fetch(wt.url);
                const buffer = await response.arrayBuffer();
                const { unpack } = await import("msgpackr");
                const loaded = unpack(new Uint8Array(buffer));
                wavetableEditor.open(loaded.payload);
             } else {
                wavetableEditor.open(wt);
             }
        };

        div.querySelector('.wt-del-btn').onclick = () => {
            if(confirm(`Delete wavetable "${wt.name}"?`)) {
                const wtId = wt.id;
                updateState(draft => { draft.wavetables = draft.wavetables.filter(lw => lw.id !== wtId); });
                dbService.deleteWavetable(String(wtId)).catch(() => {});
                window.renderWavetableList();
            }
        };

        div.querySelector('.wt-assign-select').onchange = async (e) => {
            const track = e.target.value;
            if (!track) return;
            const type = `wavetable-${wt.id}`;
            try {
                await audioEngine.setInstrument(track, type);
                updateState(draft => { draft.mixer[track].instrument = type; });
                ui.updateSettingsUI(state);
                syncIRControl(track);
                updateAnalysisOverlay(`Assigned ${wt.name} to ${track.toUpperCase()}`);
            } catch (err) {
                showErrorModal(`Failed to assign wavetable: ${err.message}`);
            }
        };

        

        container.appendChild(div);
    });
}
window.renderWavetableList = renderWavetableList;

document.getElementById('btn-create-wavetable')?.addEventListener('click', () => {
    wavetableEditor.open();
});

document.getElementById('btn-create-wavetable-direct')?.addEventListener('click', () => {
    wavetableEditor.open();
});

document.getElementById('btn-sample-editor-direct')?.addEventListener('click', () => {
    if (state.samples && state.samples.length > 0) {
        // Find if there's an active track using a sample
        const activeTrack = document.getElementById('track-select')?.value || 'melody';
        const currentInst = state.mixer[activeTrack]?.instrument;
        
        if (currentInst && currentInst.startsWith('sample-')) {
            openSampleEditor(currentInst.replace('sample-', ''));
        } else {
            // Default to the first sample
            openSampleEditor(state.samples[0].id);
        }
    } else {
        // Open the samples tab if no samples exist
        const tabBtn = document.querySelector('.tab-btn[data-tab="samples"]');
        if (tabBtn) tabBtn.click();
        updateAnalysisOverlay("Upload or record a sample first!", true);
    }
});

document.getElementById('btn-prune-wavetables')?.addEventListener('click', () => {
    const usedIds = new Set();
    state.notes.forEach(n => {
        if (n.type === 'wavetable' || (state.mixer[n.type]?.instrument?.startsWith('wavetable-'))) {
            const id = state.mixer[n.type].instrument.replace('wavetable-', '');
            usedIds.add(id);
        }
    });
    // Check all track instruments
    TrackRegistry.getTrackIds().forEach(tid => {
        const inst = state.mixer[tid].instrument;
        if (inst && inst.startsWith('wavetable-')) usedIds.add(inst.replace('wavetable-', ''));
    });

    const countBefore = state.wavetables.length;
    updateState(draft => {
        draft.wavetables = draft.wavetables.filter(wt => usedIds.has(String(wt.id)));
    });
    const countAfter = state.wavetables.length;
    renderWavetableList();
    updateAnalysisOverlay(`Pruned ${countBefore - countAfter} unused wavetables`);
});

document.getElementById('btn-import-wavetable')?.addEventListener('click', () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.wtbl';
    input.onchange = async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const buffer = await file.arrayBuffer();
        try {
            const { unpack } = await import("msgpackr");
            const loaded = unpack(new Uint8Array(buffer));
            if (loaded && loaded.payload) {
                updateState(draft => {
                    if (!draft.wavetables) draft.wavetables = [];
                    const wt = loaded.payload;
                    wt.id = 'wt_' + Date.now(); // Ensure unique ID even if re-imported
                    draft.wavetables.push(wt);
                });
                renderWavetableList();
                updateAnalysisOverlay(`Imported Wavetable: ${loaded.payload.name}`);
            }
        } catch(err) {
            updateAnalysisOverlay("Failed to import wavetable", true);
        }
    };
    input.click();
});

document.getElementById('btn-record-sample')?.addEventListener('click', async (e) => {
    if (mediaRecorder && mediaRecorder.state === "recording") {
        mediaRecorder.stop();
        e.target.innerText = "● Record Mic";
        e.target.style.background = "transparent";
        e.target.classList.remove('recording');
        return;
    }

    try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaRecorder = new MediaRecorder(stream);
        recordedChunks = [];
        
        mediaRecorder.ondataavailable = (event) => {
            if (event.data.size > 0) recordedChunks.push(event.data);
        };
        
        mediaRecorder.onstop = async () => {
            try {
                const blob = new Blob(recordedChunks, { type: 'audio/wav' });
                const file = new File([blob], "recorded_sample.wav", { type: 'audio/wav' });
                
                const websim = getWebsimSafe();
                updateAnalysisOverlay(websim?.upload ? "Saving recording to cloud..." : "Processing recording...");
                
                let url;
                if (websim?.upload) {
                    url = await websim.upload(file);
                } else {
                    url = URL.createObjectURL(file);
                    updateAnalysisOverlay("Recording saved locally (Session only)");
                }
                
                const root = prompt("Enter root pitch for recording:", "C4") || "C4";
                
                updateState(draft => {
                    draft.samples.push({
                        id: 'smp_' + Date.now(),
                        name: "Recording " + (draft.samples.length + 1),
                        url: url,
                        root: root,
                        size: blob.size
                    });
                });
                renderSampleList();
                updateAnalysisOverlay("Recording saved to sampler!");
            } catch (err) {
                console.error("Recording process failed", err);
                updateAnalysisOverlay("Failed to process recording", true);
            } finally {
                if (stream) stream.getTracks().forEach(t => t.stop());
            }
        };

        mediaRecorder.start();
        e.target.innerText = "■ Recording...";
        e.target.classList.add('recording'); // Task 390
        updateAnalysisOverlay("Recording... speak or play now!");
    } catch (err) {
        updateAnalysisOverlay("Mic access denied", true);
    }
});

// Task 288/Revised: Global 3D Spatial Mixer Implementation
let spatialMixer = {
    topCanvas: document.getElementById('spatial-mixer-top-canvas'),
    frontCanvas: document.getElementById('spatial-mixer-front-canvas'),
    draggingTrack: null,
    draggingView: null, // 'top' or 'front'
    inited: false,
    init() {
        if (!this.topCanvas || !this.frontCanvas || this.inited) return;
        
        [this.topCanvas, this.frontCanvas].forEach(c => {
            c.addEventListener('mousedown', (e) => this.handleDown(e, c === this.topCanvas ? 'top' : 'front'));
            c.addEventListener('mousemove', (e) => this.handleMove(e));
            c.addEventListener('touchstart', (e) => this.handleDown(e, c === this.topCanvas ? 'top' : 'front'), {passive:false});
            c.addEventListener('touchmove', (e) => this.handleMove(e), {passive:false});
        });
        
        window.addEventListener('mouseup', () => this.handleUp());
        window.addEventListener('touchend', () => this.handleUp());
        
        window.addEventListener('resize', () => {
            if (this.inited) {
                this.resize();
                this.render();
            }
        });

        this.resize();
        this.inited = true;
        this.render();
    },
    resize() {
        [this.topCanvas, this.frontCanvas].forEach(canvas => {
            const rect = canvas.parentElement.getBoundingClientRect();
            canvas.width = Math.floor(rect.width * devicePixelRatio);
            canvas.height = Math.floor(rect.height * devicePixelRatio);
            const ctx = canvas.getContext('2d');
            ctx.resetTransform();
            ctx.scale(devicePixelRatio, devicePixelRatio);
        });
    },
    getCoords(e, canvas) {
        const rect = canvas.getBoundingClientRect();
        const clientX = e.touches ? e.touches[0].clientX : e.clientX;
        const clientY = e.touches ? e.touches[0].clientY : e.clientY;
        return {
            x: clientX - rect.left,
            y: clientY - rect.top
        };
    },
    handleDown(e, view) {
        if (e.cancelable) e.preventDefault();
        const canvas = view === 'top' ? this.topCanvas : this.frontCanvas;
        const { x, y } = this.getCoords(e, canvas);
        const w = canvas.width / devicePixelRatio;
        const h = canvas.height / devicePixelRatio;

        TrackRegistry.getTrackIds().forEach(tid => {
            const m = state.mixer[tid];
            if (!m) return;
            let nx, ny;
            if (view === 'top') {
                nx = (m.pan + 1) / 2 * (w - 40) + 20;
                ny = (m.dist + 1) / 2 * (h - 40) + 20; // Z mapped to Y in top view
            } else {
                nx = (m.pan + 1) / 2 * (w - 40) + 20;
                ny = (1 - (m.height || 0)) / 2 * (h - 40) + 20; // Normalized -1..1 Y mapped to Y in front view
            }
            
            const dist = Math.sqrt((x-nx)**2 + (y-ny)**2);
            if (dist < 15) {
                this.draggingTrack = tid;
                this.draggingView = view;
            }
        });
    },
    handleMove(e) {
        if (!this.draggingTrack) return;
        if (e.cancelable) e.preventDefault();
        
        const canvas = this.draggingView === 'top' ? this.topCanvas : this.frontCanvas;
        const { x, y } = this.getCoords(e, canvas);
        const w = canvas.width / devicePixelRatio;
        const h = canvas.height / devicePixelRatio;

        const valX = Math.max(-1, Math.min(1, (x - 20) / (w - 40) * 2 - 1));
        const valY = Math.max(-1, Math.min(1, (y - 20) / (h - 40) * 2 - 1));

        updateState(draft => {
            if (draft.mixer[this.draggingTrack]) {
                draft.mixer[this.draggingTrack].pan = valX;
                if (this.draggingView === 'top') {
                    draft.mixer[this.draggingTrack].dist = valY; // Map vertical drag to Z (Depth)
                } else {
                    draft.mixer[this.draggingTrack].height = -valY; // Map vertical drag to Y (Height)
                }
            }
        }, false);

        // Sync Fine-Tuning UI
        const tid = this.draggingTrack;
        const m = state.mixer[tid];
        const axes = this.draggingView === 'top' ? ['pan', 'dist'] : ['pan', 'height'];
        axes.forEach(axis => {
            const val = m[axis];
            const slider = document.querySelector(`.spatial-fine-slider[data-track="${tid}"][data-axis="${axis}"]`);
            const num = document.querySelector(`.spatial-fine-num[data-track="${tid}"][data-axis="${axis}"]`);
            const display = document.getElementById(`val-${axis === 'pan' ? 'x' : axis === 'height' ? 'y' : 'z'}-${tid}`);
            if (slider) slider.value = val;
            if (num) num.value = val.toFixed(2);
            if (display) display.innerText = val.toFixed(2);
        });
        
        // Immediate audio update
        const mixerChan = audioEngine.mixer[this.draggingTrack];
        if (mixerChan && m) {
            mixerChan.panner.positionX.rampTo(m.pan * 5, 0.05); // Scale for audible spatialization
            mixerChan.panner.positionZ.rampTo(m.dist * 5, 0.05);
            mixerChan.panner.positionY.rampTo((m.height || 0) * 5, 0.05);
        }
        this.render();
    },
    handleUp() {
        if (this.draggingTrack) {
            const tid = this.draggingTrack;
            const mixerState = { ...state.mixer[tid] };
            updateState(draft => {
                draft.mixer[tid].pan = mixerState.pan;
                draft.mixer[tid].dist = mixerState.dist;
                draft.mixer[tid].height = mixerState.height;
            });
            this.draggingTrack = null;
            this.draggingView = null;
        }
    },
    render() {
        if (!this.topCanvas || !this.frontCanvas) return;
        
        const views = [
            { canvas: this.topCanvas, ctx: this.topCanvas.getContext('2d'), type: 'top' },
            { canvas: this.frontCanvas, ctx: this.frontCanvas.getContext('2d'), type: 'front' }
        ];

        views.forEach(v => {
            const ctx = v.ctx;
            const w = v.canvas.width / devicePixelRatio;
            const h = v.canvas.height / devicePixelRatio;
            ctx.clearRect(0, 0, w, h);

            // Draw Orientation Grid
            ctx.strokeStyle = 'rgba(197, 160, 89, 0.15)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(w/2, 0); ctx.lineTo(w/2, h); // Mid vertical
            ctx.moveTo(0, h/2); ctx.lineTo(w, h/2); // Mid horizontal
            ctx.stroke();

            // Draw Range indicators
            ctx.strokeStyle = 'rgba(197, 160, 89, 0.1)';
            ctx.setLineDash([5, 5]);
            ctx.beginPath();
            if (v.type === 'top') {
                for(let r=1; r<=3; r++) ctx.arc(w/2, h/2, (h/6)*r, 0, Math.PI*2);
            } else {
                for(let r=1; r<=3; r++) ctx.strokeRect(w/2 - (w/6)*r, h/2 - (h/6)*r, (w/3)*r, (h/3)*r);
            }
            ctx.stroke();
            ctx.setLineDash([]);

            // Listener Reference
            ctx.fillStyle = '#fff';
            ctx.beginPath();
            ctx.arc(w/2, h/2, 5, 0, Math.PI*2); // Center listener for both views
            ctx.fill();

            // Labels
            ctx.font = '7px Lato'; ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(255,255,255,0.5)';
            if (v.type === 'top') {
                ctx.fillText("FRONT", w/2, 15);
                ctx.fillText("BACK", w/2, h - 10);
            } else {
                ctx.fillText("UP", w/2, 15);
                ctx.fillText("DOWN", w/2, h - 10);
            }

            // Tracks
            TrackRegistry.getTrackIds().forEach(tid => {
                const m = state.mixer[tid];
                if (!m) return;
                let nx, ny;
                if (v.type === 'top') {
                    nx = (m.pan + 1) / 2 * (w - 40) + 20;
                    ny = (m.dist + 1) / 2 * (h - 40) + 20;
                } else {
                    nx = (m.pan + 1) / 2 * (w - 40) + 20;
                    ny = (1 - (m.height || 0)) / 2 * (h - 40) + 20;
                }
                const color = TrackRegistry.getColor(tid);
                
                ctx.fillStyle = color;
                ctx.shadowBlur = 10; ctx.shadowColor = color;
                ctx.beginPath(); ctx.arc(nx, ny, 8, 0, Math.PI*2); ctx.fill();
                ctx.shadowBlur = 0;
                
                ctx.fillStyle = '#fff'; ctx.font = 'bold 8px Lato';
                ctx.fillText(TrackRegistry.getAbbr(tid), nx, ny + 18);
            });
        });
    }
};

/**
 * Resolves recursive binaural color inheritance for UI display.
 */
function getEffectiveNodeColor(node, allNodes = state.spatialNodes) {
    let current = node;
    let visited = new Set();
    while (current && current.parentId && !visited.has(current.id)) {
        visited.add(current.id);
        const parent = allNodes.find(p => p.id === current.parentId);
        if (!parent) break;
        current = parent;
    }
    return current.color || '#38bdf8';
}

function renderSpatialNodesRegistry() {
    const container = document.getElementById('spatial-nodes-list');
    if (!container) return;
    container.innerHTML = '';

    // Binaural Path Tool button
    const pathToolBtn = document.createElement('button');
    pathToolBtn.className = 'secondary-btn u-full-width';
    pathToolBtn.style.cssText = 'margin-bottom: 6px; border-color: #38bdf8; color: #38bdf8;';
    pathToolBtn.innerText = '+ CREATE BINAURAL PATH';
    pathToolBtn.onclick = () => binauralPathEditor?.open();
    container.appendChild(pathToolBtn);

    const globalVisBtn = document.createElement('button');
    globalVisBtn.className = 'secondary-btn u-full-width';
    globalVisBtn.style.marginBottom = '10px';
    globalVisBtn.innerText = `${state.showSpatialRouting ? 'HIDE' : 'SHOW'} ALL ROUTING ON CANVAS`;
    globalVisBtn.onclick = () => {
        updateState(draft => { draft.showSpatialRouting = !draft.showSpatialRouting; }, false);
        if (pianoRoll) { pianoRoll.showSpatialRouting = state.showSpatialRouting; pianoRoll.triggerRedraw(); }
        renderSpatialNodesRegistry();
    };
    container.appendChild(globalVisBtn);

    if (state.spatialNodes.length === 0) {
        const empty = document.createElement('div');
        empty.style.cssText = 'font-size: 0.65rem; color: var(--text-muted); text-align: center; padding: 10px;';
        empty.innerText = 'No spatial nodes placed on canvas.';
        container.appendChild(empty);
        return;
    }

    // Task 415: Hierarchical Node List Order (Tree Flattening)
    const roots = state.spatialNodes.filter(n => !n.parentId);
    const flattened = [];
    const visited = new Set();

    const walk = (nodeId) => {
        if (visited.has(nodeId)) return;
        const node = state.spatialNodes.find(n => n.id === nodeId);
        if (!node) return;
        
        visited.add(nodeId);
        flattened.push(node);
        
        const children = state.spatialNodes.filter(n => n.parentId === nodeId);
        children.forEach(child => walk(child.id));
    };

    roots.forEach(r => walk(r.id));
    
    // Catch any detached nodes (shouldn't happen with walk logic but for safety)
    state.spatialNodes.forEach(n => {
        if (!visited.has(n.id)) flattened.push(n);
    });

    flattened.forEach(node => {
        let parentInfo = "";
        const p = node.parentId ? state.spatialNodes.find(sn => sn.id === node.parentId) : null;
        
        if (p) {
            parentInfo = ` <span style="color:#fff; opacity:0.6;">↳ CHILD OF: ${p.id.split('_')[1].slice(-4)}</span>`;
        } else {
            parentInfo = ` <span style="color:var(--accent-gold); opacity:0.8;">[ROOT]</span>`;
        }

        const effectiveColor = getEffectiveNodeColor(node);

        // Locate the root note data for this node to expose binaural overrides
        const rootNoteKey = node.noteCoord;
        const rootNote = state.notes.find(n => getNoteCoordKey(n) === rootNoteKey);

        const div = document.createElement('div');
        div.className = 'library-item';
        div.style.borderLeft = `4px solid ${effectiveColor}`;
        div.style.marginLeft = node.parentId ? '20px' : '0';

        // Build info block with editable controls for roots
        const infoWrap = document.createElement('div');
        infoWrap.className = 'library-info';
        infoWrap.style.flex = '1';

        const title = document.createElement('div');
        title.className = 'library-title';
        title.style.cssText = `font-size: 0.75rem; color: ${effectiveColor};`;
        // Task Fix: Use innerHTML to render parentInfo tags and truncate long IDs
        title.innerHTML = `NODE: ${node.id.split('_')[1].slice(-4)}${parentInfo}`;
        infoWrap.appendChild(title);

        const meta = document.createElement('div');
        meta.className = 'library-meta';
        meta.style.cssText = 'font-size: 0.55rem; opacity:0.6;';
        meta.innerText = `Linked to: ${node.noteCoord}`;
        infoWrap.appendChild(meta);

        // If root note exists, expose editable binaural override controls
        if (rootNote) {
            const s = rootNote.spatial || { enabled: false, x: 0, y: 0, z: 1 };
            const controlBlock = document.createElement('div');
            controlBlock.style.cssText = 'margin-top:6px; display:flex; flex-direction:column; gap:6px;';

            // Enabled checkbox
            const enableRow = document.createElement('div');
            enableRow.style.display = 'flex';
            enableRow.style.alignItems = 'center';
            enableRow.style.gap = '8px';
            const enableCheckbox = document.createElement('input');
            enableCheckbox.type = 'checkbox';
            enableCheckbox.checked = !!s.enabled;
            enableCheckbox.title = 'Enable per-note spatial override';
            const enableLabel = document.createElement('span');
            enableLabel.style.fontSize = '0.65rem';
            enableLabel.style.color = 'var(--text-muted)';
            enableLabel.innerText = 'Binaural Override';
            enableRow.appendChild(enableCheckbox);
            enableRow.appendChild(enableLabel);
            controlBlock.appendChild(enableRow);

            // XYZ sliders + numeric inputs
            const axes = [
                { id: 'x', min: -1, max: 1, step: 0.01, label: 'X' },
                { id: 'y', min: -1, max: 1, step: 0.01, label: 'Y' },
                { id: 'z', min: 0, max: 2, step: 0.01, label: 'Z' }
            ];

            axes.forEach(ax => {
                const row = document.createElement('div');
                row.style.display = 'flex';
                row.style.alignItems = 'center';
                row.style.gap = '8px';

                const lbl = document.createElement('label');
                lbl.style.width = '18px';
                lbl.style.fontSize = '0.65rem';
                lbl.style.color = 'var(--text-muted)';
                lbl.innerText = ax.label + ':';
                row.appendChild(lbl);

                const slider = document.createElement('input');
                slider.type = 'range';
                slider.min = ax.min;
                slider.max = ax.max;
                slider.step = ax.step;
                slider.value = s[ax.id] ?? 0;
                slider.style.flex = '1';
                slider.disabled = !s.enabled;
                slider.className = 'spatial-node-slider';

                const num = document.createElement('input');
                num.type = 'number';
                num.step = ax.step;
                num.min = ax.min;
                num.max = ax.max;
                num.value = (s[ax.id] ?? 0).toFixed(2);
                num.style.width = '60px';
                num.className = 'spatial-node-num';
                num.disabled = !s.enabled;

                // Sync handlers
                slider.addEventListener('input', () => {
                    num.value = parseFloat(slider.value).toFixed(2);
                    // Update state immediate (non-history) for fluid UI
                    updateState(draft => {
                        // update node color/metadata and root note spatial
                        const sn = draft.spatialNodes.find(n => n.id === node.id);
                        if (sn) { if (!sn.meta) sn.meta = {}; sn.meta.lastEdited = Date.now(); }
                        const rn = draft.notes.find(n => getNoteCoordKey(n) === rootNoteKey);
                        if (!rn.spatial) rn.spatial = {};
                        rn.spatial[ax.id] = parseFloat(slider.value);
                        rn.spatial.enabled = enableCheckbox.checked;
                    }, false);
                    pianoRoll.setNotes(state.notes);
                });

                num.addEventListener('change', () => {
                    let v = parseFloat(num.value);
                    if (isNaN(v)) v = 0;
                    v = Math.max(ax.min, Math.min(ax.max, v));
                    slider.value = v;
                    updateState(draft => {
                        const sn = draft.spatialNodes.find(n => n.id === node.id);
                        if (sn) { if (!sn.meta) sn.meta = {}; sn.meta.lastEdited = Date.now(); }
                        const rn = draft.notes.find(n => getNoteCoordKey(n) === rootNoteKey);
                        if (!rn.spatial) rn.spatial = {};
                        rn.spatial[ax.id] = v;
                        rn.spatial.enabled = enableCheckbox.checked;
                    }, true);
                    pianoRoll.setNotes(state.notes);
                });

                row.appendChild(slider);
                row.appendChild(num);
                controlBlock.appendChild(row);
            });

            // Enable toggle handler
            enableCheckbox.addEventListener('change', () => {
                const enabled = enableCheckbox.checked;
                controlBlock.querySelectorAll('.spatial-node-slider, .spatial-node-num').forEach(el => el.disabled = !enabled);
                updateState(draft => {
                    const sn = draft.spatialNodes.find(n => n.id === node.id);
                    if (sn) { if (!sn.meta) sn.meta = {}; sn.meta.enabled = enabled; }
                    const rn = draft.notes.find(n => getNoteCoordKey(n) === rootNoteKey);
                    if (rn) {
                        if (!rn.spatial) rn.spatial = {};
                        rn.spatial.enabled = enabled;
                    }
                }, true);
                pianoRoll.setNotes(state.notes);
            });

            infoWrap.appendChild(controlBlock);
        } else {
            const noteInfo = document.createElement('div');
            noteInfo.style.cssText = 'font-size:0.6rem; color:var(--text-muted); margin-top:6px;';
            noteInfo.innerHTML = `<em style="color:${effectiveColor};">No explicit overrides on root note</em>`;
            infoWrap.appendChild(noteInfo);
        }

        // Controls column
        const ctrlCol = document.createElement('div');
        ctrlCol.className = 'library-controls';
        ctrlCol.style.display = 'flex';
        ctrlCol.style.gap = '8px';
        ctrlCol.style.alignItems = 'center';

        if (!node.parentId) {
            const colorPick = document.createElement('input');
            colorPick.type = 'color';
            colorPick.className = 'node-color-pick';
            colorPick.value = node.color || '#38bdf8';
            colorPick.title = 'Root Node Color';
            colorPick.oninput = (e) => {
                const val = e.target.value;
                updateState(draft => {
                    const n = draft.spatialNodes.find(sn => sn.id === node.id);
                    if (n) n.color = val;
                }, false);
            };
            colorPick.onchange = () => updateState(draft => {}, true);
            ctrlCol.appendChild(colorPick);
        }

        const focusBtn = document.createElement('button');
        focusBtn.className = 'secondary-btn node-focus-btn';
        focusBtn.style.cssText = 'font-size: 0.5rem; padding: 4px 6px;';
        focusBtn.innerText = 'FOCUS';
        focusBtn.onclick = () => {
            const parts = node.noteCoord.split('-');
            const step = parseFloat(parts[0]);
            const pitch = parts[1];
            pianoRoll.panX = (step * pianoRoll.colWidth) - (pianoRoll.width / 2);
            const row = pianoRoll.getRowFromMidi(Note.midi(pitch));
            if (row !== -1) pianoRoll.panY = (row * pianoRoll.rowHeight) - (pianoRoll.height / 2);
            pianoRoll.clampPan();
            pianoRoll.triggerRedraw();
        };
        ctrlCol.appendChild(focusBtn);

        const delBtn = document.createElement('button');
        delBtn.className = 'secondary-btn node-del-btn';
        delBtn.style.cssText = 'font-size: 0.5rem; padding: 4px 6px; color: #f55;';
        delBtn.innerText = '⌫';
        delBtn.onclick = () => {
            if (confirm("Delete this spatial node?")) {
                pianoRoll.onNodeDelete(node.id);
            }
        };
        ctrlCol.appendChild(delBtn);

        div.appendChild(infoWrap);
        div.appendChild(ctrlCol);

        container.appendChild(div);
    });
}

function renderSpatialFineTuning() {
    const container = document.getElementById('spatial-controls-grid');
    if (!container) return;
    container.innerHTML = '';

    TrackRegistry.getTrackIds().forEach(tid => {
        const m = state.mixer[tid];
        if (!m) return;
        const color = TrackRegistry.getColor(tid);
        const name = TrackRegistry.getTrack(tid).name;

        const card = document.createElement('div');
        card.className = 'track-strip';
        card.style.padding = '8px';
        card.style.gap = '6px';
        card.style.borderLeft = `3px solid ${color}`;
        
        card.innerHTML = `
            <div style="font-size: 0.65rem; font-weight: bold; color: ${color}; margin-bottom: 4px;">${name.toUpperCase()}</div>
            
            <div class="mixer-control">
                <label style="font-size: 0.5rem; display: flex; justify-content: space-between;">
                    <span>X (Width)</span>
                    <span class="val-display" id="val-x-${tid}">${m.pan.toFixed(2)}</span>
                </label>
                <div class="slider-val-row">
                    <input type="range" class="spatial-fine-slider" data-track="${tid}" data-axis="pan" min="-1" max="1" step="0.01" value="${m.pan}">
                    <input type="number" class="num-input spatial-fine-num" data-track="${tid}" data-axis="pan" min="-1" max="1" step="0.1" value="${m.pan.toFixed(2)}">
                </div>
            </div>

            <div class="mixer-control">
                <label style="font-size: 0.5rem; display: flex; justify-content: space-between;">
                    <span>Y (Height)</span>
                    <span class="val-display" id="val-y-${tid}">${(m.height || 0).toFixed(2)}</span>
                </label>
                <div class="slider-val-row">
                    <input type="range" class="spatial-fine-slider" data-track="${tid}" data-axis="height" min="-1" max="1" step="0.01" value="${m.height || 0}">
                    <input type="number" class="num-input spatial-fine-num" data-track="${tid}" data-axis="height" min="-1" max="1" step="0.1" value="${(m.height || 0).toFixed(2)}">
                </div>
            </div>

            <div class="mixer-control">
                <label style="font-size: 0.5rem; display: flex; justify-content: space-between;">
                    <span>Z (Depth)</span>
                    <span class="val-display" id="val-z-${tid}">${m.dist.toFixed(2)}</span>
                </label>
                <div class="slider-val-row">
                    <input type="range" class="spatial-fine-slider" data-track="${tid}" data-axis="dist" min="-1" max="1" step="0.01" value="${m.dist}">
                    <input type="number" class="num-input spatial-fine-num" data-track="${tid}" data-axis="dist" min="-1" max="1" step="0.1" value="${m.dist.toFixed(2)}">
                </div>
            </div>
        `;

        const updateVal = (axis, val) => {
            val = Math.max(-1, Math.min(1, parseFloat(val)));
            if (isNaN(val)) val = 0;

            updateState(draft => {
                if (draft.mixer[tid]) draft.mixer[tid][axis] = val;
            }, false);

            // Update UI peers within the card
            card.querySelector(`.spatial-fine-slider[data-axis="${axis}"]`).value = val;
            card.querySelector(`.spatial-fine-num[data-axis="${axis}"]`).value = val.toFixed(2);
            card.querySelector(`#val-${axis === 'pan' ? 'x' : axis === 'height' ? 'y' : 'z'}-${tid}`).innerText = val.toFixed(2);

            // Audio update
            const mixerChan = audioEngine.mixer[tid];
            if (mixerChan) {
                const scale = 5;
                if (axis === 'pan') mixerChan.panner.positionX.rampTo(val * scale, 0.05);
                if (axis === 'dist') mixerChan.panner.positionZ.rampTo(val * scale, 0.05);
                if (axis === 'height') mixerChan.panner.positionY.rampTo(val * scale, 0.05);
            }
            
            spatialMixer.render();
        };

        card.querySelectorAll('.spatial-fine-slider').forEach(s => {
            s.addEventListener('input', (e) => updateVal(e.target.dataset.axis, e.target.value));
            s.addEventListener('change', () => updateState(draft => {}, true)); // Commit to history
        });

        card.querySelectorAll('.spatial-fine-num').forEach(n => {
            n.addEventListener('input', (e) => updateVal(e.target.dataset.axis, e.target.value));
            n.addEventListener('change', () => updateState(draft => {}, true)); // Commit to history
        });

        container.appendChild(card);
    });
}

function initSpatialMixer() {
    spatialMixer.init();
    spatialMixer.resize();
    spatialMixer.render();
    renderSpatialFineTuning();
}

/**
 * Phase 63: Environment Presets Logic
 */
function getEnvironmentPackage() {
    return {
        theme: state.theme,
        reverb: state.reverb,
        minimapPosition: state.minimapPosition,
        courseMode: state.courseMode,
        checkVoiceCrossing: state.checkVoiceCrossing,
        useFlats: state.useFlats,
        showChordLabels: state.showChordLabels,
        chordLabelMode: state.chordLabelMode,
        chordRespell: state.chordRespell,
        mergeLabels: state.mergeLabels,
        showGhostLabels: state.showGhostLabels,
        disambiguateOverlaps: state.disambiguateOverlaps
    };
}

function applyEnvironmentPackage(pkg) {
    if (!pkg) return;
    updateState(draft => {
        Object.assign(draft, pkg);
    });
    // Side effects
    if (pkg.theme) document.getElementById('theme-select').dispatchEvent(new Event('change'));
    if (pkg.reverb) document.getElementById('reverb-select').dispatchEvent(new Event('change'));
    if (pkg.minimapPosition) document.getElementById('minimap-pos-select').dispatchEvent(new Event('change'));
    
    ui.updateSettingsUI(state);
    pianoRoll.bgNeedsUpdate = true;
    pianoRoll.triggerRedraw();
    updateAnalysisOverlay("Environment Preset Applied");
}

function renderEnvPresetsDropdown() {
    const select = document.getElementById('env-preset-select');
    if (!select) return;
    const currentVal = select.value;
    select.innerHTML = '<option value="">Environment Presets...</option>';
    
    const localPresets = JSON.parse(localStorage.getItem('koechlin_env_presets') || '[]');
    if (localPresets.length > 0) {
        const localGroup = document.createElement('optgroup');
        localGroup.label = "Local Presets";
        localPresets.forEach(p => {
            const opt = document.createElement('option');
            opt.value = `local|${p.id}`;
            opt.textContent = p.name;
            localGroup.appendChild(opt);
        });
        select.appendChild(localGroup);
    }
    
    if (currentVal && Array.from(select.options).some(o => o.value === currentVal)) {
        select.value = currentVal;
    }
}

document.getElementById('env-preset-select')?.addEventListener('change', (e) => {
    const val = e.target.value;
    if (!val) return;
    const [source, id] = val.split('|');
    if (source === 'local') {
        const localPresets = JSON.parse(localStorage.getItem('koechlin_env_presets') || '[]');
        const p = localPresets.find(item => item.id === id);
        if (p) applyEnvironmentPackage(p.config);
    }
});

document.getElementById('btn-env-preset-save')?.addEventListener('click', async () => {
    const name = prompt("Enter environment preset name:");
    if (!name) return;
    
    const localPresets = JSON.parse(localStorage.getItem('koechlin_env_presets') || '[]');
    const preset = {
        id: 'preset_' + Date.now(),
        name,
        config: getEnvironmentPackage(),
        updated_at: Date.now()
    };
    localPresets.push(preset);
    localStorage.setItem('koechlin_env_presets', JSON.stringify(localPresets));
    dbService.saveEnvPreset({ id: preset.id, ...preset }).catch(() => {});
    renderEnvPresetsDropdown();
    updateAnalysisOverlay("Environment Preset Saved Locally");
});

document.getElementById('btn-env-preset-del')?.addEventListener('click', () => {
    const select = document.getElementById('env-preset-select');
    const val = select.value;
    if (!val || !val.startsWith('local|')) return;
    const id = val.split('|')[1];
    
    if (confirm("Delete this environment preset?")) {
        let localPresets = JSON.parse(localStorage.getItem('koechlin_env_presets') || '[]');
        localPresets = localPresets.filter(p => p.id !== id);
        localStorage.setItem('koechlin_env_presets', JSON.stringify(localPresets));
        dbService.deleteEnvPreset(id).catch(() => {});
        renderEnvPresetsDropdown();
        updateAnalysisOverlay("Preset Deleted");
    }
});

document.getElementById('btn-env-preset-export')?.addEventListener('click', () => {
    const pkg = getEnvironmentPackage();
    const blob = new Blob([JSON.stringify(pkg, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = "koechlin_env_preset.json";
    a.click();
    updateAnalysisOverlay("Preset Exported");
});

document.getElementById('btn-env-preset-import')?.addEventListener('click', () => {
    document.getElementById('file-env-preset-import').click();
});

// Storage mode is now permanently local
renderGlobalLibrary();

// Phase 78: Load collections from IndexedDB and merge into state
(async () => {
    try {
        const indexedDBData = await project.loadFromIndexedDB();
        if (!indexedDBData) return;

        // IndexedDB is the durable autosave source. Only hydrate it when the
        // synchronous compatibility copy is absent, so a stale browser cache
        // cannot unexpectedly overwrite a newer local project.
        if (!saved && indexedDBData.autosave) {
            state = produce(state, draft => {
                Object.assign(draft, indexedDBData.autosave);
                draft.mutedTracks = new Set(indexedDBData.autosave.mutedTracks || []);
                draft.soloTracks = new Set(indexedDBData.autosave.soloTracks || []);
                draft.hiddenTracks = new Set(indexedDBData.autosave.hiddenTracks || []);
            });
            window.koechlinState = state;
            pianoRoll.setNotes(state.notes || [], state.annotations || []);
            pianoRoll.setSpatialNodes(state.spatialNodes || []);
            ui.updateSettingsUI(state);
            syncIRControls();
            syncPlayback();
            updateAnalysisOverlay('Restored IndexedDB autosave');
            renderLibrary('phrases');
            renderLibrary('melodies');
            renderLibrary('tuningGroups');
            renderDrumLibrary();
        }

        const merge = (key, items) => {
            if (!items || items.length === 0) return;
            const stateKey = key === 'tunings' ? 'tuningGroups' : (key === 'multis' ? 'multiCollections' : key);
            const existingIds = new Set((state[stateKey] || []).map(i => String(i.id)));
            const toAdd = items.filter(i => !existingIds.has(String(i.id)));
            if (toAdd.length > 0) {
                updateState(draft => {
                    if (!draft[stateKey]) draft[stateKey] = [];
                    draft[stateKey].push(...toAdd);
                }, false);
            }
        };

        merge('phrases', indexedDBData.phrases);
        merge('melodies', indexedDBData.melodies);
        merge('drumPatterns', indexedDBData.drumPatterns);
        merge('tunings', indexedDBData.tunings);
        merge('multis', indexedDBData.multis);
        merge('samples', indexedDBData.samples);
        merge('wavetables', indexedDBData.wavetables);

        // Load env presets from IndexedDB if not in localStorage
        const localEnvPresets = JSON.parse(localStorage.getItem('koechlin_env_presets') || '[]');
        const localEnvIds = new Set(localEnvPresets.map(p => p.id));
        const envPresetsFromDB = await dbService.listEnvPresets().catch(() => []);
        for (const p of envPresetsFromDB) {
            if (!localEnvIds.has(p.id)) {
                localEnvPresets.push({ id: p.id, name: p.name, config: p.config });
            }
        }
        if (localEnvPresets.length > JSON.parse(localStorage.getItem('koechlin_env_presets') || '[]').length) {
            localStorage.setItem('koechlin_env_presets', JSON.stringify(localEnvPresets));
            renderEnvPresetsDropdown();
        }

        if (indexedDBData.libraryItems && indexedDBData.libraryItems.length > 0) {
            const localLib = project.loadGlobalLocalLibrary();
            const localIds = new Set(localLib.map(i => String(i.id)));
            const toAdd = indexedDBData.libraryItems.filter(i => !localIds.has(String(i.id)));
            if (toAdd.length > 0) {
                localLib.push(...toAdd);
                project.saveGlobalLocalLibrary(localLib);
                globalLocalLibrary = localLib;
                renderGlobalLibrary();
            }
        }

        // Re-render libraries with merged data
        ['phrases', 'melodies', 'tuningGroups', 'multiCollections'].forEach(t => renderLibrary(t));
        renderDrumLibrary();
        renderSampleList();
        renderWavetableList();
        syncGhostGroups();
    } catch (e) {
        console.warn('IndexedDB collection loading deferred (non-critical):', e);
    }
})();

document.getElementById('file-env-preset-import')?.addEventListener('change', async (e) => {
    if (e.target.files.length > 0) {
        try {
            const text = await e.target.files[0].text();
            const pkg = JSON.parse(text);
            applyEnvironmentPackage(pkg);
            updateAnalysisOverlay("Preset Imported from File");
        } catch(err) {
            updateAnalysisOverlay("Import failed: Invalid JSON", true);
        }
    }
    e.target.value = null;
});

// --- Startup Sequence ---
// Moved to bottom to ensure all variables (including Websim components) are initialized

pianoRoll.setGlobalScale(state.globalScale);
pianoRoll.setSpatialNodes(state.spatialNodes || []);
pianoRoll.showSpatialRouting = state.showSpatialRouting !== undefined ? state.showSpatialRouting : true;
pianoRoll.spatialRouteMode = state.spatialRouteMode || 'place';

renderAnnotationsList();

// Restore session side-effects that require initialized components
if (state.minimapPosition) {
    pianoRoll.setMinimapPosition(state.minimapPosition);
    updateMinimapLabelPosition(state.minimapPosition);
}

pianoRoll.resize();
ui.updateSettingsUI(state);
syncIRControls();

// Controller UI Sync
if (session) {
    session.updatePresetSelect();
    session.updateMarkersUI();
}

if (state.notes.length > 0) {
    pianoRoll.setNotes(state.notes, state.annotations);
    updateHarmonicAnalysis();
}

// Final sync for ghost groups and libraries after everything is loaded and references established
if (state.notes.length > 0 || (state.instances && state.instances.length > 0)) {
    syncGhostGroups();
}

if (state.spatialNodes && state.spatialNodes.length > 0) {
    renderSpatialNodesRegistry();
}

// --- Project Save/Load ---
document.getElementById('btn-save-project')?.addEventListener('click', async () => {
    const name = prompt("Enter project name:", state.metadata?.title || "My Project");
    if (!name) return;
    try {
        await dbService.saveProject({ id: 'proj_' + Date.now(), name, state: JSON.parse(JSON.stringify(state)), metadata: state.metadata });
        updateAnalysisOverlay(`Project "${name}" saved to IndexedDB`);
    } catch (e) {
        showErrorModal("Failed to save project: " + e.message);
    }
});

document.getElementById('btn-load-project')?.addEventListener('click', async () => {
    try {
        const projects = await dbService.listProjects();
        if (projects.length === 0) {
            updateAnalysisOverlay("No saved projects found", true);
            return;
        }
        const modal = document.getElementById('project-list-modal') || buildProjectListModal();
        const list = document.getElementById('project-list');
        list.innerHTML = '';
        projects.sort((a, b) => (b.updated_at || 0) - (a.updated_at || 0));
        projects.forEach(p => {
            const div = document.createElement('div');
            div.className = 'library-item';
            div.style.cursor = 'pointer';
            div.innerHTML = `
                <div class="library-info">
                    <div class="library-title">${p.name || 'Untitled'}</div>
                    <div class="library-meta">${p.metadata?.author || 'Anonymous'} • ${p.state?.notes?.length || 0} notes • ${new Date(p.updated_at).toLocaleDateString()}</div>
                </div>
                <div class="library-controls">
                    <button class="secondary-btn proj-load-btn" style="font-size:0.6rem; border-color:#4ade80; color:#4ade80;">LOAD</button>
                    <button class="secondary-btn proj-del-btn" style="font-size:0.6rem; color:#f55;">DELETE</button>
                </div>
            `;
            div.querySelector('.proj-load-btn').onclick = async () => {
                if (confirm(`Load "${p.name}"? Current work will be replaced.`)) {
                    const loaded = p.state;
                    state = produce(state, draft => { Object.assign(draft, loaded); });
                    window.koechlinState = state;
                    pianoRoll.setNotes(state.notes, state.annotations);
                    syncGhostGroups();
                    syncPlayback();
                    renderLibrary('phrases');
                    renderLibrary('melodies');
                    renderLibrary('tuningGroups');
                    renderDrumLibrary();
                    ui.updateSettingsUI(state);
                    syncIRControls();
                    await audioEngine.syncSelectedInstruments(state.mixer);
                    updateAnalysisOverlay(`Loaded project: ${p.name}`);
                    modal.classList.add('hidden');
                }
            };
            div.querySelector('.proj-del-btn').onclick = async () => {
                if (confirm(`Delete project "${p.name}"?`)) {
                    await dbService.deleteProject(p.id);
                    div.remove();
                    updateAnalysisOverlay("Project deleted");
                }
            };
            list.appendChild(div);
        });
        modal.classList.remove('hidden');
    } catch (e) {
        showErrorModal("Failed to load projects: " + e.message);
    }
});

function buildProjectListModal() {
    const modal = document.createElement('div');
    modal.id = 'project-list-modal';
    modal.className = 'modal-overlay hidden';
    modal.style.cssText = 'position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.7); z-index:10000; display:flex; align-items:center; justify-content:center;';
    modal.innerHTML = `
        <div style="background:var(--bg-panel); border:1px solid var(--accent-gold); border-radius:8px; max-width:500px; width:90%; max-height:80vh; overflow-y:auto; padding:20px;">
            <h3 style="font-family:Cinzel; margin-bottom:15px;">Saved Projects</h3>
            <div id="project-list" style="display:flex; flex-direction:column; gap:8px;"></div>
            <button id="btn-close-project-list" class="secondary-btn u-full-width" style="margin-top:15px;">CLOSE</button>
        </div>
    `;
    document.body.appendChild(modal);
    document.getElementById('btn-close-project-list').onclick = () => modal.classList.add('hidden');
    modal.onclick = (e) => { if (e.target === modal) modal.classList.add('hidden'); };
    return modal;
}

document.getElementById('btn-new-project')?.addEventListener('click', () => {
    if (confirm('Start a new project? Reusable libraries and audio assets will be kept.')) {
        document.getElementById('btn-clear')?.click();
        updateAnalysisOverlay('New project started');
    }
});

document.getElementById('btn-clear-projects')?.addEventListener('click', async () => {
    if (!confirm('Delete all saved projects, including the IndexedDB autosave?')) return;
    try {
        await dbService.clearProjects();
        localStorage.removeItem(project.autosaveKey);
        localStorage.removeItem(project.legacyKey);
        updateAnalysisOverlay('All saved projects cleared');
    } catch (e) {
        showErrorModal(`Failed to clear projects: ${e.message}`);
    }
});

document.getElementById('btn-clear-all-data')?.addEventListener('click', async () => {
    if (!confirm('This permanently deletes projects, collections, samples, and wavetables. Continue?')) return;
    if (prompt('Type DELETE to confirm clearing all local data:') !== 'DELETE') {
        updateAnalysisOverlay('Clear all data cancelled', true);
        return;
    }
    try {
        await dbService.clearAll();
        [
            project.autosaveKey,
            project.legacyKey,
            'koechlin_global_local_library',
            'koechlin_env_presets'
        ].forEach(key => localStorage.removeItem(key));
        updateState(draft => {
            draft.notes = [];
            draft.annotations = [];
            draft.instances = [];
            draft.phrases = [];
            draft.melodies = [];
            draft.tuningGroups = [];
            draft.multiCollections = [];
            draft.drumPatterns = [];
            draft.samples = [];
            draft.sampleBanks = [];
            draft.wavetables = [];
            draft.spatialNodes = [];
        });
        pianoRoll.setNotes([], []);
        syncGhostGroups();
        renderGlobalLibrary();
        ['phrases', 'melodies', 'tuningGroups', 'multiCollections'].forEach(renderLibrary);
        renderDrumLibrary();
        renderSampleList();
        renderWavetableList();
        updateAnalysisOverlay('All local data cleared');
    } catch (e) {
        showErrorModal(`Failed to clear all local data: ${e.message}`);
    }
});

// --- Clear All Global Library ---
document.getElementById('btn-clear-global-library')?.addEventListener('click', async () => {
    if (confirm('Clear ALL global library items? This cannot be undone.')) {
        globalLocalLibrary = [];
        await project.saveGlobalLocalLibrary(globalLocalLibrary);
        await dbService.clearLibrary().catch(() => {});
        renderGlobalLibrary();
        updateAnalysisOverlay('Global library cleared');
    }
});

// --- Clear All Samples ---
document.getElementById('btn-clear-samples')?.addEventListener('click', () => {
    if (confirm('Clear ALL samples? This cannot be undone.')) {
        updateState(draft => { draft.samples = []; });
        dbService.clearSamples().catch(() => {});
        renderSampleList();
        updateAnalysisOverlay('All samples cleared');
    }
});

// --- Clear All Wavetables ---
document.getElementById('btn-clear-wavetables')?.addEventListener('click', () => {
    if (confirm('Clear ALL wavetables? This cannot be undone.')) {
        updateState(draft => { draft.wavetables = []; });
        dbService.clearWavetables().catch(() => {});
        window.renderWavetableList();
        updateAnalysisOverlay('All wavetables cleared');
    }
});

seedFactoryLibrary();
renderLibrary('phrases');
renderLibrary('melodies');
renderLibrary('tuningGroups');
renderDrumLibrary();
renderAnnotationsList();

// Remove indicator as the main logic has finished parsing and initializing
finalizeInitialization();

// Default mixer to shown on smaller windows
if (window.innerWidth <= 800) {
    const mixerPanel = document.getElementById('mixer-collapsible');
    if (mixerPanel) {
        mixerPanel.classList.remove('hidden');
    }
    const mixerBtn = document.getElementById('btn-toggle-mixer');
    if (mixerBtn) {
        mixerBtn.innerText = 'HIDE';
    }
}

/**
 * Phase 68: Task 385 - Harmonic Palette UI Logic
 */
function updateHarmonicPalette() {
    const palette = document.getElementById('theory-palette-sidebar');
    if (!palette || palette.classList.contains('hidden')) return;

    // Determine current step context (playhead or selection)
    const step = state.isPlaying ? pianoRoll.playheadStep : (pianoRoll.selectedNotes[0]?.step || 0);
    const notesAtStep = state.notes.filter(n => n.step <= step && (n.step + n.duration) > step && n.type !== 'drums');

    const chordName = notesAtStep.length > 0 ? analyzeHarmonyAtStep(notesAtStep, state.globalScale) : "---";
    const rnName = notesAtStep.length > 0 ? analyzeHarmonyAtStep(notesAtStep, state.globalScale) : "---";

    const chordEl = document.getElementById('palette-chord-display');
    const rnEl = document.getElementById('palette-rn-display');
    if (chordEl) chordEl.innerText = chordName;
    if (rnEl) rnEl.innerText = rnName;

    // Fetch Suggestions from Logic
    const suggestions = getHarmonicSuggestions(chordName, state.globalScale, state.harmonyStyle);
    const list = document.getElementById('palette-suggestions-list');
    if (list) {
        list.innerHTML = '';
        if (suggestions.length === 0) {
            list.innerHTML = '<div style="font-size:0.6rem; color:var(--text-muted); padding: 10px;">No suggestions for current context. Try selecting a chord.</div>';
        }

        suggestions.forEach(s => {
            const div = document.createElement('div');
            div.className = 'suggestion-item';
            div.innerHTML = `
                <span class="suggestion-name">${s.name}</span>
                <span class="suggestion-desc">${s.desc}</span>
            `;
            div.onclick = () => {
                updateAnalysisOverlay(`Palette Suggestion: ${s.name}`);
                // Application logic for suggested chords can be expanded in Phase 69
            };
            list.appendChild(div);
        });
    }

    // Modes List - Only render if empty to preserve performance
    const modesList = document.getElementById('palette-modes-list');
    if (modesList && modesList.innerHTML === '') {
        ['Ionian', 'Dorian', 'Phrygian', 'Lydian', 'Mixolydian', 'Aeolian', 'Locrian'].forEach(m => {
            const span = document.createElement('span');
            span.className = 'mode-tag';
            span.innerText = m;
            span.onclick = () => {
                const root = state.globalScale.split(' ')[0] || 'C';
                const newScale = `${root} ${m.toLowerCase()}`;
                const select = document.getElementById('global-scale-select');
                if (select) {
                    select.value = newScale;
                    select.dispatchEvent(new Event('change'));
                }
            };
            modesList.appendChild(span);
        });
    }
}

document.getElementById('btn-theory-palette')?.addEventListener('click', () => {
    const palette = document.getElementById('theory-palette-sidebar');
    const isHidden = palette.classList.toggle('hidden');
    document.getElementById('btn-theory-palette').classList.toggle('active', !isHidden);
    if (!isHidden) updateHarmonicPalette();
});

document.getElementById('btn-close-palette')?.addEventListener('click', () => {
    document.getElementById('theory-palette-sidebar').classList.add('hidden');
    document.getElementById('btn-theory-palette').classList.remove('active');
});

// Periodic update of palette if open
setInterval(() => {
    const palette = document.getElementById('theory-palette-sidebar');
    if (palette && !palette.classList.contains('hidden')) {
        updateHarmonicPalette();
    }
}, 500);
