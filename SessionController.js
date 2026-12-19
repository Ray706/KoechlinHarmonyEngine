/**
 * SessionController handles high-level project concerns:
 * Presets, Markers, Tuning state, and UI Modal management.
 */
import { Note } from "tonal";

export class SessionController {
    constructor(getState, callbacks) {
        this.getState = getState;
        this.callbacks = callbacks; // { updateState, pianoRoll, syncPlayback, audioEngine }
        this.presets = this.loadPresets();
        this.scalaTuningData = null;
        this.customTuningData = [];
        this.initTuningUI();
    }

    loadPresets() {
        const DEFAULT_PRESETS = {
            "Empty Project": { notes: [], tempo: 100 },
            "Koechlin Strict Demo": { 
                tempo: 80, 
                scale: "C major", 
                harmonyStyle: "strict",
                notes: [
                    {step: 0, pitch: "C4", duration: 4, type: "melody"},
                    {step: 4, pitch: "D4", duration: 4, type: "melody"},
                    {step: 8, pitch: "E4", duration: 4, type: "melody"},
                    {step: 12, pitch: "F4", duration: 4, type: "melody"},
                    {step: 16, pitch: "G4", duration: 8, type: "melody"}
                ]
            }
        };
        const saved = localStorage.getItem('koechlin_presets_v2');
        return saved ? JSON.parse(saved) : DEFAULT_PRESETS;
    }

    savePresets() {
        localStorage.setItem('koechlin_presets_v2', JSON.stringify(this.presets));
    }

    updatePresetSelect() {
        const select = document.getElementById('preset-select');
        if (!select) return;
        select.innerHTML = '<option value="">Select Preset...</option>';
        Object.keys(this.presets).forEach(name => {
            const opt = document.createElement('option');
            opt.value = name;
            opt.textContent = name;
            select.appendChild(opt);
        });
    }

    handlePresetSave() {
        const name = prompt("Enter preset name:");
        const state = this.getState();
        if (name) {
            this.presets[name] = { 
                notes: state.notes, 
                tempo: state.tempo,
                scale: state.scale,
                harmonyStyle: state.harmonyStyle
            };
            this.savePresets();
            this.updatePresetSelect();
            document.getElementById('preset-select').value = name;
        }
    }

    handlePresetLoad() {
        const name = document.getElementById('preset-select').value;
        if (name && this.presets[name]) {
            const p = this.presets[name];
            const newState = this.callbacks.updateState(draft => {
                draft.notes = p.notes;
                draft.tempo = p.tempo || draft.tempo;
                draft.scale = p.scale || draft.scale;
                draft.harmonyStyle = p.harmonyStyle || draft.harmonyStyle;
            });
            this.callbacks.pianoRoll.setNotes(newState.notes);
            this.callbacks.syncPlayback();
        }
    }

    addMarker() {
        const selNotes = this.callbacks.pianoRoll.selectedNotes;
        let step;
        
        if (selNotes && selNotes.length > 0) {
            // Place marker at the start of the earliest selected note
            step = Math.min(...selNotes.map(n => n.step));
        } else {
            // Fallback to center of viewport
            step = Math.floor(this.callbacks.pianoRoll.getStepAt(this.callbacks.pianoRoll.width / 2));
        }

        const state = this.getState();
        const label = prompt("Marker Label:", "Section " + (state.markers.length + 1));
        if (label) {
            this.callbacks.updateState(draft => { draft.markers.push({ step, label }); });
            this.updateMarkersUI();
        }
    }

    updateMarkersUI() {
        const state = this.getState();
        this.callbacks.pianoRoll.setMarkers(state.markers);
        const container = document.getElementById('markers-container');
        if (!container) return;
        container.innerHTML = '';
        [...state.markers].sort((a, b) => a.step - b.step).forEach((m, idx) => {
            const div = document.createElement('div');
            div.style.cssText = "background: var(--bg-dark); border: 1px solid var(--accent-gold-dim); padding: 2px 6px; border-radius: 3px; display: flex; align-items: center; gap: 5px; cursor: pointer; font-size: 0.6rem;";
            div.innerHTML = `<span>${m.label} (@${m.step})</span><span style="color: #f55" data-idx="${idx}">&times;</span>`;
            div.onclick = (e) => {
                if (e.target.dataset.idx !== undefined) {
                    this.callbacks.updateState(draft => { draft.markers.splice(idx, 1); });
                    this.updateMarkersUI();
                } else {
                    // Pan to marker
                    this.callbacks.pianoRoll.panX = m.step * this.callbacks.pianoRoll.colWidth - 100;

                    // Select notes in section
                    const sortedMarkers = [...state.markers].sort((a, b) => a.step - b.step);
                    const nextMarker = sortedMarkers.find(nm => nm.step > m.step);
                    const nextStep = nextMarker ? nextMarker.step : Infinity;

                    const notesToSelect = this.getState().notes.filter(n =>
                        n.step >= m.step && n.step < nextStep
                    );

                    this.callbacks.pianoRoll.selectedNotes = notesToSelect;
                    this.callbacks.pianoRoll.setTool('select');
                    this.callbacks.pianoRoll.triggerRedraw();
                }
            };
            container.appendChild(div);
        });
    }

    initTuningUI() {
        this.customTuningData = new Array(12).fill(0).map((_, i) => ({
            pitch: Note.fromMidi(60 + i),
            cents: 0
        }));

        document.getElementById('tuning-preset')?.addEventListener('change', (e) => {
            const val = e.target.value;
            const state = this.callbacks.updateState(draft => { draft.tuning = val; });
            this.callbacks.audioEngine.setTuning(val, this.scalaTuningData, this.customTuningData);
            
            const editor = document.getElementById('custom-tuning-editor');
            const scalaCont = document.getElementById('scala-container');
            
            if (val === 'custom') {
                editor?.classList.remove('hidden');
                this.renderCustomTuningEditor();
            } else {
                editor?.classList.add('hidden');
            }
            
            if (val === 'scala') scalaCont?.classList.remove('hidden');
            else scalaCont?.classList.add('hidden');

            this.callbacks.pianoRoll.activeTuning = val;
            this.callbacks.pianoRoll.bgNeedsUpdate = true;
            this.callbacks.syncPlayback();
        });

        document.getElementById('scala-input')?.addEventListener('input', (e) => {
            const input = e.target.value;
            const parsed = this.parseScala(input);
            if (input && !parsed) {
                e.target.style.borderColor = '#f55';
            } else {
                e.target.style.borderColor = 'var(--accent-gold)';
                this.scalaTuningData = parsed;
                this.callbacks.audioEngine.setTuning(this.getState().tuning, this.scalaTuningData, this.customTuningData);
                this.callbacks.syncPlayback();
            }
        });
    }

    renderCustomTuningEditor() {
        const container = document.getElementById('custom-tuning-editor');
        if (!container) return;
        container.innerHTML = '';
        this.customTuningData.forEach((tone, i) => {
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
                this.customTuningData[idx].cents = val;
                this.callbacks.audioEngine.setTuning(this.getState().tuning, this.scalaTuningData, this.customTuningData);
                this.callbacks.syncPlayback();
            });
            container.appendChild(div);
        });
    }

    parseScala(text) {
        const lines = text.split('\n').map(l => l.trim()).filter(l => l.length > 0 && !l.startsWith('!'));
        if (lines.length < 2) return null;
        const numNotes = parseInt(lines[1], 10);
        const scaleDegrees = [0];
        for (let i = 2; i < 2 + numNotes && i < lines.length; i++) {
            const line = lines[i];
            if (line.includes('.')) scaleDegrees.push(parseFloat(line));
            else if (line.includes('/')) {
                const p = line.split('/');
                scaleDegrees.push(1200 * Math.log2(parseFloat(p[0]) / parseFloat(p[1])));
            } else scaleDegrees.push(1200 * Math.log2(parseFloat(line)));
        }
        return { count: numNotes, degrees: scaleDegrees, octaveCents: scaleDegrees[scaleDegrees.length - 1] || 1200 };
    }
}