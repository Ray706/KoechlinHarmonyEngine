/**
 * MidiManager handles hardware communication,
 * message mapping, and recording logic.
 */
import * as Tone from 'tone';
import { Note } from 'tonal';

export class MidiManager {
    constructor(getState, callbacks) {
        this.getState = getState;
        this.callbacks = callbacks; // { updateState, audioEngine, pianoRoll, syncPlayback, updateAnalysisOverlay }
        this.midiAccess = null;
        this.isRecording = false;
        this.midiNoteOns = new Map();
        this.initMIDI();
    }

    async initMIDI() {
        if (!navigator.requestMIDIAccess) return;
        try {
            this.midiAccess = await navigator.requestMIDIAccess();
            this.updateInputList();
            this.setupInputs();
            this.midiAccess.onstatechange = () => {
                this.updateInputList();
                this.setupInputs();
            };
        } catch (e) {
            console.error("MIDI Init Failed", e);
        }
    }

    updateInputList() {
        const select = document.getElementById('midi-input-select');
        if (!select || !this.midiAccess) return;
        const currentVal = select.value;
        select.innerHTML = '<option value="all">All Devices</option>';
        for (let input of this.midiAccess.inputs.values()) {
            const opt = document.createElement('option');
            opt.value = input.id;
            opt.textContent = input.name;
            select.appendChild(opt);
        }
        if (Array.from(select.options).some(o => o.value === currentVal)) select.value = currentVal;
    }

    setupInputs() {
        for (let input of this.midiAccess.inputs.values()) {
            input.onmidimessage = (msg) => this.handleMidiMessage(msg);
        }
    }

    handleMidiMessage(msg) {
        if (Tone.context.state !== 'running') {
            Tone.start();
        }
        const selectedId = document.getElementById('midi-input-select')?.value || 'all';
        if (selectedId !== 'all' && msg.target.id !== selectedId) return;

        const [status, data1, data2] = msg.data;
        const cmd = status >> 4;
        const channel = status & 0xf;

        const state = this.getState();
        const pitch = Note.fromMidi(data1);

        if (cmd === 9 && data2 > 0) { // Note On
            const track = document.getElementById('track-select')?.value || 'melody';
            const velocity = data2 / 127;

            // Trigger audio
            if (this.callbacks.audioEngine.triggerAttack) {
                this.callbacks.audioEngine.triggerAttack(pitch, Tone.now(), track, velocity);
            } else {
                this.callbacks.audioEngine.playNote(pitch, "8n", Tone.now(), track, velocity);
            }

            // Always track note on state for proper release
            const nowStep = state.isPlaying ? this.callbacks.pianoRoll.playheadStep : Math.floor(this.callbacks.pianoRoll.getStepAt(this.callbacks.pianoRoll.width / 2 + this.callbacks.pianoRoll.panX));
            const snappedStep = this.callbacks.pianoRoll.snap > 0 ? Math.round(nowStep / this.callbacks.pianoRoll.snap) * this.callbacks.pianoRoll.snap : nowStep;
            
            this.midiNoteOns.set(data1, { 
                step: snappedStep, 
                pitch, 
                track, 
                velocity, 
                startTime: Tone.now(),
                wasRecording: this.isRecording
            });

        } else if (cmd === 8 || (cmd === 9 && data2 === 0)) { // Note Off
            if (this.midiNoteOns.has(data1)) {
                const noteData = this.midiNoteOns.get(data1);
                
                // Release audio using the track it was started on
                if (this.callbacks.audioEngine.triggerRelease) {
                    this.callbacks.audioEngine.triggerRelease(noteData.pitch, Tone.now(), noteData.track);
                }

                // If it was recording when pressed, save the note
                if (noteData.wasRecording) {
                    const durationSteps = (Tone.now() - noteData.startTime) / ((60 / state.tempo) / 4);
                    let finalDur = this.callbacks.pianoRoll.snap > 0 ? Math.max(this.callbacks.pianoRoll.snap, Math.round(durationSteps / this.callbacks.pianoRoll.snap) * this.callbacks.pianoRoll.snap) : Math.max(0.25, durationSteps);
                    
                    const selGhostId = this.callbacks.pianoRoll.selectedGhostId;
                    const selGhostInstId = this.callbacks.pianoRoll.selectedGhostInstId;

                    const newNote = { 
                        step: noteData.step, 
                        pitch: noteData.pitch, 
                        duration: finalDur, 
                        type: noteData.track, 
                        velocity: noteData.velocity 
                    };

                    if (selGhostId && selGhostInstId) {
                        newNote.groupId = selGhostId;
                        newNote.instanceId = selGhostInstId;
                    }

                    const newState = this.callbacks.updateState(draft => {
                        draft.notes.push(newNote);
                    });
                    this.callbacks.pianoRoll.setNotes(newState.notes);
                    
                    if (selGhostId && selGhostInstId && this.callbacks.pianoRoll.onNoteAdded) {
                        this.callbacks.pianoRoll.onNoteAdded(newNote);
                    }
                    this.callbacks.syncPlayback();
                }
                
                this.midiNoteOns.delete(data1);
            }
        } else if (cmd === 11) { // CC
            // Handle Modulation / Volume via CC
            if (data1 === 7) {
                const vol = data2 / 127;
                const track = document.getElementById('track-select')?.value || 'melody';
                const newState = this.callbacks.updateState(draft => { 
                    if(draft.mixer[track]) draft.mixer[track].volume = vol * 1.5; 
                });
                this.callbacks.audioEngine.updateMixer(track, newState.mixer[track]);
            }
        }
    }

    async toggleRecording(btnElement) {
        if (this.isRecording) {
            this.isRecording = false;
            this.callbacks.updateAnalysisOverlay("MIDI Input Recording Disabled");
            if (btnElement) btnElement.classList.remove('active');
            return false;
        }

        // Prepare to record
        if (btnElement) btnElement.classList.add('active');
        this.callbacks.updateAnalysisOverlay("Pre-roll... get ready!");
        await this.callbacks.audioEngine.playPreRoll(4);
        
        this.isRecording = true;
        this.callbacks.updateAnalysisOverlay("MIDI Input Recording Enabled");
        return true;
    }
}