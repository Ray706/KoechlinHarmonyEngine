/**
 * UI Controller for Koechlin Harmony Engine
 * Handles DOM synchronization and reactive updates.
 */
import { Scale } from "tonal";
import { MODELED_INSTRUMENTS } from "./modeledInstruments.js";

export class EventManager {
    constructor() {
        this.handlers = {
            click: new Map(),
            change: new Map(),
            input: new Map()
        };
        
        ['click', 'change', 'input'].forEach(eventType => {
            document.body.addEventListener(eventType, (e) => {
                let target = e.target;
                while (target && target !== document.body) {
                    if (target.dataset && target.dataset.action) {
                        const handler = this.handlers[eventType].get(target.dataset.action);
                        if (handler) {
                            handler(e, target);
                        }
                    }
                    target = target.parentElement;
                }
            });
        });
    }
    
    on(eventType, action, callback) {
        this.handlers[eventType].set(action, callback);
    }
}

export class UIController {
    constructor(getState, callbacks) {
        this.getState = getState;
        this.callbacks = callbacks;
        this.events = new EventManager();
        this.initEventListeners();
        this.updateDashboard();
    }

    initModalListeners() {
        const bindClose = (btnId, modalId) => {
            document.getElementById(btnId)?.addEventListener('click', () => {
                const modal = document.getElementById(modalId);
                if (modal) {
                    if (modalId === 'drum-sequencer-container') {
                        modal.classList.add('hidden');
                        document.getElementById('editor-area')?.classList.remove('split-view');
                        window.dispatchEvent(new Event('resize'));
                    } else {
                        modal.classList.add('hidden');
                        if (modalId === 'error-modal') {
                            const errText = document.getElementById('error-message-text');
                            if (errText) errText.textContent = '';
                        }
                    }
                }
            });
        };
        const bindOpen = (btnId, modalId) => {
            document.getElementById(btnId)?.addEventListener('click', () => {
                document.getElementById(modalId)?.classList.remove('hidden');
            });
        };

        bindClose('btn-close-error', 'error-modal');
        bindClose('btn-close-macro-bindings', 'macro-bindings-modal');
        bindOpen('btn-shortcuts-help', 'shortcuts-modal');
        bindClose('btn-close-shortcuts', 'shortcuts-modal');
        bindClose('btn-close-custom-scale', 'custom-scale-modal');
        bindClose('btn-close-plugins', 'plugin-registry-modal');
        bindClose('btn-close-tuning', 'tuning-modal');
        bindClose('btn-close-notation', 'notation-modal');
        bindClose('btn-close-drum-seq', 'drum-sequencer-container');
    }

    initEventListeners() {
        this.initModalListeners();
        // Transport
        document.getElementById('btn-play').addEventListener('click', () => this.callbacks.startPlayback());
        document.getElementById('btn-stop').addEventListener('click', () => this.callbacks.stopPlayback());
        
        // Settings Sync
        const addSetting = (id, key, event = 'change') => {
            document.getElementById(id).addEventListener(event, (e) => {
                const val = e.target.type === 'number' ? parseFloat(e.target.value) : e.target.value;
                this.callbacks.updateSettings({ [key]: val });
            });
        };

        addSetting('harmony-style', 'harmonyStyle');
        
        document.getElementById('scale-select').addEventListener('change', (e) => {
            this.callbacks.updateSettings({ scale: e.target.value });
        });

        addSetting('tempo-input', 'tempo', 'input');
        addSetting('reverb-select', 'reverb');
        addSetting('theme-select', 'theme');
        addSetting('tuning-preset', 'tuning');

        // Controls Toggle
        const btn = document.getElementById('controls-toggle');
        const panel = document.getElementById('controls-panel');
        btn.addEventListener('click', () => {
            panel.classList.toggle('expanded');
            btn.innerText = panel.classList.contains('expanded') ? 'Controls ▲' : 'Controls ▼';
            requestAnimationFrame(() => this.callbacks.onResize());
        });
    }

    updateMelodyModeDropdown(globalScale, currentScale) {
        const select = document.getElementById('scale-select');
        if (!select) return;
        
        select.innerHTML = '';
        
        if (globalScale === '12-tone' || globalScale === '31-tet' || globalScale === '53-tet') {
            const options = [
                { val: 'C major', text: 'C Major (Ionian)' },
                { val: 'A minor', text: 'A Minor (Aeolian)' },
                { val: 'D dorian', text: 'D Dorian' },
                { val: 'F lydian', text: 'F Lydian' },
                { val: 'G mixolydian', text: 'G Mixolydian' },
                { val: 'C whole tone', text: 'Whole Tone' }
            ];
            options.forEach(opt => {
                const el = document.createElement('option');
                el.value = opt.val;
                el.textContent = opt.text;
                select.appendChild(el);
            });
        } else if (globalScale.startsWith('custom-')) {
            const customScale = window.customScales && window.customScales[globalScale];
            if (customScale) {
                customScale.activeDegrees.forEach((deg, i) => {
                    const el = document.createElement('option');
                    el.value = `${globalScale}_mode_${i}`;
                    el.textContent = `Mode ${i + 1} (Start on degree ${deg})`;
                    select.appendChild(el);
                });
            }
        } else {
            const parts = globalScale.split(' ');
            const root = parts[0];
            const type = parts.slice(1).join(' ');
            
            if (type === 'major') {
                const modes = ['ionian', 'dorian', 'phrygian', 'lydian', 'mixolydian', 'aeolian', 'locrian'];
                const scaleDegrees = ['I', 'ii', 'iii', 'IV', 'V', 'vi', 'vii°'];
                const scaleNotes = Scale.get(globalScale).notes;
                
                modes.forEach((mode, i) => {
                    const el = document.createElement('option');
                    const modeRoot = scaleNotes[i] || root;
                    el.value = `${modeRoot} ${mode}`;
                    el.textContent = `Mode ${i+1} (${scaleDegrees[i]}): ${modeRoot} ${mode.charAt(0).toUpperCase() + mode.slice(1)}`;
                    select.appendChild(el);
                });
            } else if (type === 'minor') {
                const el = document.createElement('option');
                el.value = globalScale;
                el.textContent = `${root} Natural Minor`;
                select.appendChild(el);
            } else {
                const el = document.createElement('option');
                el.value = globalScale;
                el.textContent = `Base: ${globalScale}`;
                select.appendChild(el);
                
                // Expose more modes if tonal
                try {
                    const scaleNotes = Scale.get(globalScale).notes;
                    if (scaleNotes.length > 0) {
                        scaleNotes.forEach((modeRoot, i) => {
                            if (i > 0) {
                                const modeEl = document.createElement('option');
                                modeEl.value = `${modeRoot} ${type}`; // Simplification
                                modeEl.textContent = `Mode ${i+1} (${modeRoot})`;
                                select.appendChild(modeEl);
                            }
                        });
                    }
                } catch(e) {}
            }
        }
        
        if (currentScale && Array.from(select.options).some(o => o.value === currentScale)) {
            select.value = currentScale;
        } else {
            if (select.options.length > 0) {
                select.value = select.options[0].value;
                this.callbacks.updateSettings({ scale: select.value });
            }
        }
    }

    updateSettingsUI(state) {
        const setVal = (id, val) => {
            const el = document.getElementById(id);
            if (el && val !== undefined) el.value = val;
        };
        const setCheck = (id, val) => {
            const el = document.getElementById(id);
            if (el && val !== undefined) el.checked = val;
        };

        // Task 339: Sync custom instruments to all mixer dropdowns
        this.refreshInstrumentSelects(state);

        setVal('harmony-style', state.harmonyStyle);
        setVal('global-scale-select', state.globalScale);
        this.updateMelodyModeDropdown(state.globalScale || '12-tone', state.scale);

        setVal('tempo-input', state.tempo);
        setVal('tuning-preset', state.tuning);
        
        // Environment tab sync
        setVal('theme-select', state.theme || 'dark');
        setVal('reverb-select', state.reverb || 'default');
        setVal('minimap-pos-select', state.minimapPosition || 'bottom-right');
        setVal('chord-label-mode', state.chordLabelMode || 'vertical');
        setVal('chord-respell-select', state.chordRespell || 'auto');

        setCheck('check-voice-crossing', state.checkVoiceCrossing);
        setCheck('check-use-flats', state.useFlats);
        setCheck('check-ghost-labels', state.showGhostLabels);
        setCheck('check-show-labels', state.showChordLabels);
        setCheck('check-merge-labels', state.mergeLabels);
        setCheck('check-disambiguate', state.disambiguateOverlaps);

        // Metadata tab sync
        setVal('meta-title', state.metadata?.title || '');
        setVal('meta-author', state.metadata?.author || '');
        setVal('meta-copyright', state.metadata?.copyright || '');
        setVal('meta-description', state.metadata?.description || '');

        const courseBtn = document.getElementById('btn-toggle-course');
        if (courseBtn) {
            courseBtn.innerText = `Course: ${state.courseMode ? 'ON' : 'OFF'}`;
            courseBtn.style.borderColor = state.courseMode ? 'var(--accent-gold)' : '#555';
        }

        document.querySelectorAll('.inst-select').forEach(sel => {
            const track = sel.dataset.track;
            if (state.mixer && state.mixer[track] && state.mixer[track].instrument) {
                // Don't overwrite if it's an HTTP URL and not yet loaded in options
                if (!state.mixer[track].instrument.startsWith('http')) {
                    sel.value = state.mixer[track].instrument;
                }
            }
        });
        
        this.updateDashboard();
    }

    updateDashboard() {
        const dashboard = document.getElementById('env-dashboard');
        if (!dashboard) return;
        
        const workerStatus = window.Worker ? 'Active' : 'Offline';
        const sabStatus = typeof SharedArrayBuffer !== 'undefined' ? 'Enabled' : 'Disabled';
        
        dashboard.innerHTML = `
            <div class="dash-item">Worker: <span class="status-on">${workerStatus}</span></div>
            <div class="dash-item">SAB: <span class="${sabStatus === 'Enabled' ? 'status-on' : 'status-off'}">${sabStatus}</span></div>
        `;
    }

    refreshInstrumentSelects(state) {
        const selects = document.querySelectorAll('.inst-select');
        selects.forEach(sel => {
            const currentVal = sel.value;
            // Clean up previous custom options/groups
            const existingGroups = sel.querySelectorAll('optgroup.custom-inst-group');
            existingGroups.forEach(g => g.remove());

            // Bundled instruments from the attached projects. These are kept
            // in a separate group so they remain available even when the
            // user's custom sample library is empty.
            const modeledGroup = document.createElement('optgroup');
            modeledGroup.label = "Modeled Instruments";
            modeledGroup.className = "custom-inst-group";
            Object.entries(MODELED_INSTRUMENTS).forEach(([id, instrument]) => {
                const opt = document.createElement('option');
                opt.value = id;
                opt.textContent = instrument.label;
                modeledGroup.appendChild(opt);
            });
            sel.appendChild(modeledGroup);

            // Add Custom Samples group
            if (state.samples && state.samples.length > 0) {
                const group = document.createElement('optgroup');
                group.label = "Custom Samples";
                group.className = "custom-inst-group";
                state.samples.forEach(s => {
                    const opt = document.createElement('option');
                    opt.value = `sample-${s.id}`;
                    opt.textContent = `Sample: ${s.name}`;
                    group.appendChild(opt);
                });
                sel.appendChild(group);
            }

            // Add Custom Wavetables group
            if (state.wavetables && state.wavetables.length > 0) {
                const group = document.createElement('optgroup');
                group.label = "Custom Wavetables";
                group.className = "custom-inst-group";
                state.wavetables.forEach(w => {
                    const opt = document.createElement('option');
                    opt.value = `wavetable-${w.id}`;
                    opt.textContent = `Wavetable: ${w.name}`;
                    group.appendChild(opt);
                });
                sel.appendChild(group);
            }
            
            // Restore value if it exists in the newly populated list
            if (Array.from(sel.options).some(o => o.value === currentVal)) {
                sel.value = currentVal;
            }
        });
    }

    updateAnalysisOverlay(message, isWarning = false) {
        const overlay = document.getElementById('analysis-overlay');
        if (!overlay) return;
        
        overlay.innerText = message;
        overlay.className = isWarning ? 'visible warning' : 'visible';
        
        if (this.analysisTimeout) clearTimeout(this.analysisTimeout);
        this.analysisTimeout = setTimeout(() => {
            overlay.classList.remove('visible');
        }, 2500);
    }

    updateViolationsPanel(errors) {
        const panel = document.getElementById('violations-panel');
        const list = document.getElementById('violations-list');
        if (!panel || !list) return;

        if (!errors || errors.length === 0) {
            panel.style.display = 'none';
            return;
        }

        panel.style.display = 'block';
        list.innerHTML = '';
        
        // Remove duplicates
        const uniqueErrors = [...new Set(errors)];
        uniqueErrors.forEach(err => {
            const li = document.createElement('li');
            li.textContent = err;
            list.appendChild(li);
        });
    }
}
