import * as Tone from 'tone';

/**
 * MicManager handles microphone input, pitch detection,
 * and recording into the piano roll.
 */
export class MicManager {
    constructor(getState, callbacks) {
        this.getState = getState;
        this.callbacks = callbacks; // { updateState, audioEngine, pianoRoll, syncPlayback, updateAnalysisOverlay }
        this.isRecording = false;
        this.stream = null;
        this.analyser = null;
        this.microphone = null;
        this.animationFrame = null;
        this.detectedNotes = [];
        this.recordingStartTime = 0;
        this.recordingStartStep = 0;
        this.sensitivity = 150;
        this.init();
    }

    init() {
        const btn = document.getElementById('btn-mic-record');
        if (btn) {
            btn.addEventListener('click', () => this.toggleRecording());
        }
    }

    async toggleRecording() {
        if (this.isRecording) {
            this.stopRecording();
        } else {
            await this.startRecording();
        }
        
        const btn = document.getElementById('btn-mic-record');
        if (btn) {
            btn.classList.toggle('active', this.isRecording);
            // Task 390 handled by CSS but toggled here
        }
    }

    async startRecording() {
        try {
            await Tone.start();
            this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            
            // Access the underlying context for raw analyser use
            const audioCtx = Tone.getContext().rawContext;
            this.analyser = audioCtx.createAnalyser();
            this.analyser.fftSize = 2048;
            
            this.microphone = audioCtx.createMediaStreamSource(this.stream);
            this.microphone.connect(this.analyser);
            
            this.isRecording = true;
            this.detectedNotes = [];
            this.recordingStartTime = Tone.now();
            
            // Correctly anchor the recording start point based on playback or view
            const state = this.getState();
            this.recordingStartStep = state.isPlaying ? 
                this.callbacks.pianoRoll.playheadStep : 
                Math.floor(this.callbacks.pianoRoll.getStepAt(this.callbacks.pianoRoll.width / 2 + this.callbacks.pianoRoll.panX));
            
            // Snap the start step if snap is enabled
            if (this.callbacks.pianoRoll.snap > 0) {
                this.recordingStartStep = Math.round(this.recordingStartStep / this.callbacks.pianoRoll.snap) * this.callbacks.pianoRoll.snap;
            }

            // Task 376: Auto-Spatial Routing Resolve
            this.activeRecordingNodeId = null;
            if (state.spatialNodes && state.spatialNodes.length > 0) {
                const confirmSpatial = confirm("Auto-Spatial Routing: Route recorded notes to the nearest active Binaural Node?");
                if (confirmSpatial) {
                    this.autoSpatialEnabled = true;
                }
            }

            this.callbacks.updateAnalysisOverlay("Mic Recording Started");
            this.visualize();
        } catch (err) {
            console.error('Mic recording error:', err);
            this.callbacks.updateAnalysisOverlay("Mic Error: " + err.message, true);
            this.isRecording = false;
        }
    }

    stopRecording() {
        if (!this.isRecording) return;
        
        this.isRecording = false;
        if (this.animationFrame) cancelAnimationFrame(this.animationFrame);
        
        if (this.stream) {
            this.stream.getTracks().forEach(t => t.stop());
            this.stream = null;
        }
        
        if (this.microphone) {
            this.microphone.disconnect();
            this.microphone = null;
        }

        this.processDetectedNotes();
        this.callbacks.updateAnalysisOverlay("Mic Recording Finished");
    }

    visualize() {
        if (!this.isRecording || !this.analyser) return;
        
        const bufferLength = this.analyser.frequencyBinCount;
        const freqData = new Uint8Array(bufferLength);
        this.analyser.getByteFrequencyData(freqData);
        
        let maxVal = 0, maxIdx = -1;
        // Pitch detection range roughly 60Hz to 2000Hz
        for (let i = 10; i < bufferLength / 2; i++) {
            if (freqData[i] > maxVal) {
                maxVal = freqData[i];
                maxIdx = i;
            }
        }
        
        // Simple peak detection (as used in the Melody Scribe logic)
        if (maxVal > this.sensitivity) {
            const sampleRate = Tone.getContext().sampleRate;
            const freq = maxIdx * sampleRate / this.analyser.fftSize;
            
            if (freq > 60 && freq < 2000) {
                const midi = Math.round(69 + 12 * Math.log2(freq / 440));
                const name = Tone.Frequency(midi, "midi").toNote();
                const now = Tone.now();
                
                // Only add if it's a new pitch or if some time has passed to avoid clutter
                if (this.detectedNotes.length === 0 || 
                   (this.detectedNotes[this.detectedNotes.length - 1].pitch !== name && (now - this.detectedNotes[this.detectedNotes.length - 1].time) > 0.05)) {
                    this.detectedNotes.push({ 
                        pitch: name, 
                        midi: midi, 
                        time: now,
                        velocity: maxVal / 255
                    });
                }
            }
        }
        
        this.animationFrame = requestAnimationFrame(() => this.visualize());
    }

    processDetectedNotes() {
        if (this.detectedNotes.length === 0) return;
        
        const state = this.getState();
        const track = document.getElementById('track-select')?.value || 'melody';
        const beatDur = 60 / state.tempo;
        const snap = this.callbacks.pianoRoll.snap;
        
        const convertedNotes = [];
        for (let i = 0; i < this.detectedNotes.length; i++) {
            const noteData = this.detectedNotes[i];
            const nextNoteData = this.detectedNotes[i + 1];
            
            const startRelTime = noteData.time - this.recordingStartTime;
            let startStepOffset = startRelTime / (beatDur / 4);
            
            if (snap > 0) startStepOffset = Math.round(startStepOffset / snap) * snap;
            
            const startStep = this.recordingStartStep + startStepOffset;
            
            const endRelTime = nextNoteData ? (nextNoteData.time - this.recordingStartTime) : (Tone.now() - this.recordingStartTime);
            let durationSteps = (endRelTime - startRelTime) / (beatDur / 4);
            
            if (snap > 0) {
                durationSteps = Math.round(durationSteps / snap) * snap;
                if (durationSteps < snap) durationSteps = snap;
            } else {
                if (durationSteps < 0.25) durationSteps = 0.25;
            }

            const noteObj = {
                step: startStep,
                pitch: noteData.pitch,
                duration: durationSteps,
                type: track,
                velocity: noteData.velocity
            };

            // Task 376: Nearest Node Inheritance
            if (this.autoSpatialEnabled && state.spatialNodes && state.spatialNodes.length > 0) {
                const midi = noteData.midi;
                let bestNode = null;
                let minDist = Infinity;
                state.spatialNodes.forEach(node => {
                    const nodeMidi = Note.midi(node.noteCoord.split('-')[1]);
                    if (nodeMidi !== null) {
                        const dist = Math.abs(midi - nodeMidi);
                        if (dist < minDist) {
                            minDist = dist;
                            bestNode = node;
                        }
                    }
                });
                if (bestNode) {
                    // We can't link to a sequence note that doesn't exist yet, 
                    // but we can inherit spatial values directly.
                    const rootNote = state.notes.find(n => getNoteCoordKey(n) === bestNode.noteCoord);
                    if (rootNote && rootNote.spatial) {
                        noteObj.spatial = { ...rootNote.spatial, enabled: true };
                    }
                }
            }

            convertedNotes.push(noteObj);
        }
        
        if (convertedNotes.length > 0) {
            const selGhostId = this.callbacks.pianoRoll.selectedGhostId;
            const selGhostInstId = this.callbacks.pianoRoll.selectedGhostInstId;
            if (selGhostId && selGhostInstId) {
                convertedNotes.forEach(n => {
                    n.groupId = selGhostId;
                    n.instanceId = selGhostInstId;
                });
            }

            const newState = this.callbacks.updateState(draft => {
                draft.notes.push(...convertedNotes);
            });
            this.callbacks.pianoRoll.setNotes(newState.notes);
            
            if (selGhostId && selGhostInstId) {
                convertedNotes.forEach(n => {
                    if (this.callbacks.pianoRoll.onNoteAdded) {
                        this.callbacks.pianoRoll.onNoteAdded(n);
                    }
                });
            }
            
            this.callbacks.syncPlayback();
        }
    }
}