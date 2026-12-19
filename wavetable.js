import * as Tone from 'tone';
import { Note } from "tonal";
import { pack, unpack } from "msgpackr";

/**
 * WavetableEditor handles the creation and manipulation of multi-frame wavetables.
 * Phase 58 Implementation.
 */
export class WavetableEditor {
    constructor(getState, callbacks) {
        this.getState = getState;
        this.callbacks = callbacks; // { updateState, updateAnalysisOverlay }
        
        this.modal = document.getElementById('wavetable-editor-modal');
        this.canvas = document.getElementById('wt-main-canvas');
        this.ctx = this.canvas.getContext('2d');
        
        this.currentWavetable = {
            id: null,
            name: "New Waveform",
            frames: [new Float32Array(256).fill(0)], // Standard single frame start
            activeFrameIdx: 0,
            morphMode: 'linear'
        };

        this.history = [];
        this.historyIndex = -1;
        
        this.isDrawing = false;
        this.init();
    }

    init() {
        this.setupEventListeners();
        this.renderPartials();
        this.resize();
    }

    setupEventListeners() {
        const btnAdditive = document.getElementById('btn-wt-tab-additive');
        const btnPresets = document.getElementById('btn-wt-tab-presets');
        
        const btnExportWav = document.getElementById('btn-wt-export-wav');
        const btnImportWav = document.getElementById('btn-wt-import-wav');

        if (btnExportWav) btnExportWav.onclick = () => this.exportWav();
        if (btnImportWav) {
            btnImportWav.onclick = () => {
                const input = document.createElement('input');
                input.type = 'file';
                input.accept = 'audio/wav,audio/x-wav,audio/*';
                input.onchange = (e) => {
                    if (e.target.files.length > 0) this.importWav(e.target.files[0]);
                };
                input.click();
            };
        }

        const panelAdditive = document.getElementById('wt-panel-additive');
        const panelPresets = document.getElementById('wt-panel-presets');
        const btnCollapse = document.getElementById('btn-wt-collapse-tools');
        const toolsPanel = document.getElementById('wt-tools-panel');

        if (btnCollapse && toolsPanel) {
            btnCollapse.onclick = () => {
                const isCollapsed = toolsPanel.classList.toggle('collapsed');
                btnCollapse.innerText = isCollapsed ? '«' : '»';
                if (isCollapsed) {
                    toolsPanel.style.width = '40px';
                    toolsPanel.style.minWidth = '40px';
                    toolsPanel.style.overflow = 'hidden';
                } else {
                    toolsPanel.style.width = '';
                    toolsPanel.style.minWidth = '';
                    toolsPanel.style.overflow = '';
                }
                this.resize();
            };
        }

        if (btnAdditive && btnPresets) {
            btnAdditive.onclick = () => {
                btnAdditive.classList.add('active');
                btnPresets.classList.remove('active');
                panelAdditive.classList.remove('hidden');
                panelPresets.classList.add('hidden');
            };
            btnPresets.onclick = () => {
                btnPresets.classList.add('active');
                btnAdditive.classList.remove('active');
                panelPresets.classList.remove('hidden');
                panelAdditive.classList.add('hidden');
            };
        }

        document.getElementById('btn-wt-add-frame').onclick = () => this.addFrame();
        document.getElementById('btn-wt-normalize').onclick = () => this.normalizeCurrentFrame();
        document.getElementById('btn-wt-interpolate').onclick = () => this.interpolateFrames();
        document.getElementById('btn-wt-extract-sample').onclick = () => this.extractFromSample();
        document.getElementById('btn-wt-preview').onclick = () => this.preview();
        document.getElementById('btn-wt-save').onclick = () => this.saveToState();
        document.getElementById('btn-wt-export').onclick = () => this.export();
        document.getElementById('btn-wt-scan-mic').onclick = () => this.scanMic();
        document.getElementById('btn-wt-help').onclick = () => this.toggleHelp(true);
        document.getElementById('btn-wt-help-close').onclick = () => this.toggleHelp(false);
        document.getElementById('btn-close-wt-editor').onclick = () => this.close();
        document.getElementById('wt-morph-mode').onchange = (e) => {
            this.currentWavetable.morphMode = e.target.value;
        };
        document.getElementById('wt-name-input').oninput = (e) => {
            this.currentWavetable.name = e.target.value;
        };

        this.canvas.addEventListener('mousedown', (e) => this.onDown(e));
        window.addEventListener('mousemove', (e) => this.onMove(e));
        window.addEventListener('mouseup', () => this.onUp());
        
        this.canvas.addEventListener('touchstart', (e) => this.onDown(e), { passive: false });
        window.addEventListener('touchmove', (e) => this.onMove(e), { passive: false });
        window.addEventListener('touchend', () => this.onUp());

        // Preset buttons
        document.querySelectorAll('.wt-preset').forEach(btn => {
            btn.onclick = () => this.applyPreset(btn.dataset.type);
        });

        document.getElementById('btn-wt-clear-partials').onclick = () => {
            document.querySelectorAll('.wt-partial-slider').forEach(s => s.value = 0);
            this.updateFromPartials();
        };

        window.addEventListener('resize', () => this.resize());
    }

    resize() {
        const rect = this.canvas.parentElement.getBoundingClientRect();
        if (rect.width <= 0) return;
        this.canvas.width = rect.width * devicePixelRatio;
        this.canvas.height = rect.height * devicePixelRatio;
        this.ctx.scale(devicePixelRatio, devicePixelRatio);
        this.render();
    }

    open(wavetable = null) {
        if (wavetable) {
            // Clone to avoid direct mutation
            this.currentWavetable = JSON.parse(JSON.stringify(wavetable));
            // Restore Float32Arrays if they were serialized
            this.currentWavetable.frames = this.currentWavetable.frames.map(f => new Float32Array(f));
        } else {
            this.currentWavetable = {
                id: 'wt_' + Date.now(),
                name: "New Waveform",
                frames: [new Float32Array(256).fill(0)],
                activeFrameIdx: 0,
                morphMode: 'linear'
            };
        }
        
        document.getElementById('wt-name-input').value = this.currentWavetable.name;
        document.getElementById('wt-morph-mode').value = this.currentWavetable.morphMode;
        this.modal.classList.remove('hidden');
        this.resize();
        this.updateTimeline();
        this.render();
    }

    close() {
        this.modal.classList.add('hidden');
        this.toggleHelp(false);
    }

    toggleHelp(visible) {
        const overlay = document.getElementById('wt-help-overlay');
        if (overlay) overlay.classList.toggle('hidden', !visible);
    }

    /**
     * Task 346: Spectral Scanning (Live Mic Input to Wavetable)
     * Captures a precise window of audio and maps it to the active frame.
     */
    async scanMic() {
        try {
            this.callbacks.updateAnalysisOverlay("Mic Scan: Listening for input...");
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
            const source = audioCtx.createMediaStreamSource(stream);
            const analyser = audioCtx.createAnalyser();
            analyser.fftSize = 2048; // Large enough for zero-crossing detection
            source.connect(analyser);

            // Brief stabilization period
            await new Promise(r => setTimeout(r, 200));

            const inputData = new Float32Array(analyser.fftSize);
            analyser.getFloatTimeDomainData(inputData);

            const frame = this.currentWavetable.frames[this.currentWavetable.activeFrameIdx];
            
            // Find a clean zero crossing to align phase (Standard cycle start)
            let startOffset = 0;
            for(let i=1; i < inputData.length / 2; i++) {
                if (inputData[i-1] < 0 && inputData[i] >= 0) {
                    startOffset = i;
                    break;
                }
            }

            // Resample 1024 samples (typical cycle at low-mid freq) to frame size
            const captureLen = 1024;
            for (let i = 0; i < frame.length; i++) {
                const pos = startOffset + (i / frame.length) * captureLen;
                const idx = Math.floor(pos) % inputData.length;
                frame[i] = inputData[idx];
            }
            
            // Finalize capture
            stream.getTracks().forEach(t => t.stop());
            audioCtx.close();
            
            this.validateWavetable();
            this.normalizeCurrentFrame();
            this.render();
            this.updateTimeline();
            this.updatePartialsFromWaveform();
            this.callbacks.updateAnalysisOverlay("Mic Spectral Scan Successful");
        } catch (err) {
            console.error("Mic scan error:", err);
            this.callbacks.updateAnalysisOverlay("Mic Scan Failed", true);
        }
    }

    /**
     * Task 346.2: Automated harmonic extraction.
     * Allows user to select a sample from their library and extracts spectral content.
     */
    async extractFromSample() {
        const state = this.getState();
        if (!state.samples || state.samples.length === 0) {
            this.callbacks.updateAnalysisOverlay("No samples in library to extract from", true);
            return;
        }

        const sampleNames = state.samples.map((s, i) => `${i + 1}: ${s.name}`).join('\n');
        const choice = prompt(`Select sample index to extract from:\n${sampleNames}`, "1");
        if (!choice) return;

        const idx = parseInt(choice) - 1;
        const sample = state.samples[idx];
        if (!sample) return;

        try {
            this.callbacks.updateAnalysisOverlay(`Extracting from ${sample.name}...`);
            const response = await fetch(sample.url);
            const arrayBuffer = await response.arrayBuffer();
            const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
            const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
            const data = audioBuffer.getChannelData(0);

            // Find a periodic-looking window or just take the start after silence
            let start = 0;
            for(let i=0; i<data.length; i++) {
                if (Math.abs(data[i]) > 0.05) { start = i; break; }
            }

            const frameSize = this.currentWavetable.frames[0].length;
            const windowSize = Math.min(2048, data.length - start);
            const windowData = data.slice(start, start + windowSize);

            // Resample window to frameSize for immediate visual use
            const frame = this.currentWavetable.frames[this.currentWavetable.activeFrameIdx];
            for (let i = 0; i < frameSize; i++) {
                const pos = (i / frameSize) * windowSize;
                const idx = Math.floor(pos);
                frame[i] = windowData[idx];
            }

            this.validateWavetable();
            this.normalizeCurrentFrame();
            this.updatePartialsFromWaveform();
            this.render();
            this.updateTimeline();
            
            this.callbacks.updateAnalysisOverlay(`Spectral extraction successful!`);
            audioCtx.close();
        } catch (err) {
            console.error(err);
            this.callbacks.updateAnalysisOverlay("Extraction failed", true);
        }
    }

    /**
     * Task 343: Testing & QA - Data Integrity Check
     * Prunes invalid samples before saving.
     */
    validateWavetable() {
        this.currentWavetable.frames.forEach(frame => {
            for (let i = 0; i < frame.length; i++) {
                if (isNaN(frame[i]) || !isFinite(frame[i])) frame[i] = 0;
            }
        });
    }

    addFrame() {
        const lastFrame = this.currentWavetable.frames[this.currentWavetable.frames.length - 1];
        this.currentWavetable.frames.push(new Float32Array(lastFrame));
        this.currentWavetable.activeFrameIdx = this.currentWavetable.frames.length - 1;
        this.updateTimeline();
        this.render();
    }

    normalizeCurrentFrame() {
        const frame = this.currentWavetable.frames[this.currentWavetable.activeFrameIdx];
        let max = 0;
        for(let i=0; i<frame.length; i++) {
            const abs = Math.abs(frame[i]);
            if (abs > max) max = abs;
        }
        if (max > 0) {
            for(let i=0; i<frame.length; i++) frame[i] /= max;
        }
        this.render();
        this.updateTimeline();
    }

    /**
     * Task 335: Smooth Morph Interpolation
     * Generates a smooth 64-frame wavetable by interpolating between existing keyframes.
     */
    interpolateFrames() {
        if (this.currentWavetable.frames.length < 2) {
            this.callbacks.updateAnalysisOverlay("Need at least 2 frames to interpolate", true);
            return;
        }

        const targetCount = 64; 
        const oldFrames = this.currentWavetable.frames;
        const newFrames = [];
        const frameSize = oldFrames[0].length;
        
        for (let i = 0; i < targetCount; i++) {
            const progress = i / (targetCount - 1);
            const mFull = progress * (oldFrames.length - 1);
            const mIdx = Math.floor(mFull);
            const mNextIdx = Math.min(mIdx + 1, oldFrames.length - 1);
            const mAlpha = mFull - mIdx;

            const f1 = oldFrames[mIdx];
            const f2 = oldFrames[mNextIdx];
            const newF = new Float32Array(frameSize);

            for (let j = 0; j < frameSize; j++) {
                // Linear morphing between frame samples
                newF[j] = f1[j] + (f2[j] - f1[j]) * mAlpha;
            }
            newFrames.push(newF);
        }

        this.currentWavetable.frames = newFrames;
        this.currentWavetable.activeFrameIdx = 0;
        this.updateTimeline();
        this.render();
        this.callbacks.updateAnalysisOverlay(`Interpolated to ${targetCount} frames`);
    }

    applyPreset(type) {
        const frame = this.currentWavetable.frames[this.currentWavetable.activeFrameIdx];
        const len = frame.length;
        for (let i = 0; i < len; i++) {
            const phase = (i / len) * Math.PI * 2;
            if (type === 'sine') frame[i] = Math.sin(phase);
            else if (type === 'saw') frame[i] = 1 - (2 * (i / len));
            else if (type === 'square') frame[i] = Math.sin(phase) >= 0 ? 1 : -1;
            else if (type === 'noise') frame[i] = Math.random() * 2 - 1;
        }
        this.render();
        this.updateTimeline();
        this.updatePartialsFromWaveform();
    }

    renderPartials() {
        const container = document.getElementById('wt-partials-container');
        container.innerHTML = '';
        // Increased to 32 partials for better representation of drawn waves
        for (let i = 1; i <= 32; i++) {
            const div = document.createElement('div');
            div.style.display = 'flex';
            div.style.alignItems = 'center';
            div.style.gap = '8px';
            div.innerHTML = `
                <span style="font-size: 0.5rem; color: var(--accent-gold); width: 18px; opacity: 0.7;">${i}</span>
                <input type="range" class="wt-partial-slider" data-h="${i}" min="0" max="1" step="0.01" value="0" style="flex: 1; height: 12px;">
            `;
            div.querySelector('input').addEventListener('input', () => this.updateFromPartials());
            container.appendChild(div);
        }
    }

    updateFromPartials() {
        const sliders = document.querySelectorAll('.wt-partial-slider');
        const frame = this.currentWavetable.frames[this.currentWavetable.activeFrameIdx];
        const len = frame.length;
        
        frame.fill(0);
        sliders.forEach(s => {
            const h = parseInt(s.dataset.h);
            const amt = parseFloat(s.value);
            if (amt === 0) return;
            for (let i = 0; i < len; i++) {
                frame[i] += Math.sin((i / len) * Math.PI * 2 * h) * amt;
            }
        });
        
        this.normalizeCurrentFrame();
        this.render();
        this.updateTimeline();
    }

    updatePartialsFromWaveform() {
        const frame = this.currentWavetable.frames[this.currentWavetable.activeFrameIdx];
        const sliders = document.querySelectorAll('.wt-partial-slider');
        const N = frame.length;
        
        sliders.forEach(s => {
            const h = parseInt(s.dataset.h);
            let real = 0;
            let imag = 0;
            
            // Basic DFT to extract sine (imaginary) component magnitudes
            // Since our generator uses pure Sines for partials
            for (let n = 0; n < N; n++) {
                const angle = (2 * Math.PI * h * n) / N;
                imag += frame[n] * Math.sin(angle);
                real += frame[n] * Math.cos(angle);
            }
            
            // Magnitude of the sine component
            const magnitude = (2 / N) * Math.sqrt(real * real + imag * imag);
            s.value = Math.min(1, magnitude).toFixed(2);
        });
    }

    onDown(e) {
        this.isDrawing = true;
        this.handleDraw(e);
    }

    onMove(e) {
        if (this.isDrawing) this.handleDraw(e);
    }

    onUp() {
        this.isDrawing = false;
    }

    handleDraw(e) {
        if (e.cancelable) e.preventDefault();
        const rect = this.canvas.getBoundingClientRect();
        const clientX = e.touches ? e.touches[0].clientX : e.clientX;
        const clientY = e.touches ? e.touches[0].clientY : e.clientY;
        
        const x = (clientX - rect.left) / rect.width;
        const y = 1 - ((clientY - rect.top) / rect.height) * 2;
        
        const frame = this.currentWavetable.frames[this.currentWavetable.activeFrameIdx];
        const idx = Math.floor(x * frame.length);
        if (idx >= 0 && idx < frame.length) {
            frame[idx] = Math.max(-1, Math.min(1, y));
            this.render();
            this.updateTimeline();
            this.updatePartialsFromWaveform();
        }
    }

    updateTimeline() {
        const container = document.getElementById('wt-timeline');
        container.innerHTML = '';
        this.currentWavetable.frames.forEach((f, idx) => {
            const div = document.createElement('div');
            div.style.cssText = `min-width: 80px; height: 80px; background: #000; border: 2px solid ${idx === this.currentWavetable.activeFrameIdx ? 'var(--accent-gold)' : '#333'}; border-radius: 4px; cursor: pointer; position: relative;`;
            
            const canvas = document.createElement('canvas');
            canvas.width = 80; canvas.height = 80;
            const ctx = canvas.getContext('2d');
            ctx.strokeStyle = 'var(--accent-gold)';
            ctx.beginPath();
            for(let i=0; i<f.length; i++) {
                const px = (i / f.length) * 80;
                const py = 40 - (f[i] * 35);
                if(i===0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
            }
            ctx.stroke();
            
            div.appendChild(canvas);
            div.onclick = () => {
                this.currentWavetable.activeFrameIdx = idx;
                this.updateTimeline();
                this.render();
            };
            
            const del = document.createElement('div');
            del.innerHTML = '&times;';
            del.style.cssText = "position:absolute; top:2px; right:4px; color:#f55; font-weight:bold; font-size:12px;";
            del.onclick = (e) => {
                e.stopPropagation();
                if(this.currentWavetable.frames.length > 1) {
                    this.currentWavetable.frames.splice(idx, 1);
                    this.currentWavetable.activeFrameIdx = Math.max(0, this.currentWavetable.activeFrameIdx - 1);
                    this.updateTimeline();
                    this.render();
                }
            };
            div.appendChild(del);
            
            container.appendChild(div);
        });
    }

    render() {
        const ctx = this.ctx;
        const w = this.canvas.width / devicePixelRatio;
        const h = this.canvas.height / devicePixelRatio;
        ctx.clearRect(0, 0, w, h);
        
        // Grid
        ctx.strokeStyle = 'rgba(255,255,255,0.1)';
        ctx.beginPath();
        ctx.moveTo(0, h/2); ctx.lineTo(w, h/2);
        ctx.moveTo(w/2, 0); ctx.lineTo(w/2, h);
        ctx.stroke();
        
        const frame = this.currentWavetable.frames[this.currentWavetable.activeFrameIdx];
        if (!frame) return;
        
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let i = 0; i < frame.length; i++) {
            const x = (i / frame.length) * w;
            const y = (h / 2) - (frame[i] * (h / 2 * 0.9));
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        }
        ctx.stroke();
        
        // FFT Preview
        this.renderFFT();
    }

    renderFFT() {
        const canvas = document.getElementById('wt-fft-canvas');
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#000';
        ctx.fillRect(0,0,260,100);
        
        const frame = this.currentWavetable.frames[this.currentWavetable.activeFrameIdx];
        // Visual-only representation of partials
        ctx.fillStyle = 'var(--accent-gold)';
        for(let i=0; i<16; i++) {
            const h = Math.random() * 80; // Placeholder
            ctx.fillRect(10 + i*15, 100-h, 10, h);
        }
    }

    preview() {
        const frame = this.currentWavetable.frames[this.currentWavetable.activeFrameIdx];
        if (!frame) return;
        
        const audioCtx = Tone.getContext().rawContext;
        const buffer = audioCtx.createBuffer(1, frame.length, audioCtx.sampleRate);
        buffer.copyToChannel(frame, 0);
        
        const source = audioCtx.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        
        const gain = audioCtx.createGain();
        gain.gain.setValueAtTime(0, audioCtx.currentTime);
        gain.gain.linearRampToValueAtTime(0.2, audioCtx.currentTime + 0.05);
        gain.gain.linearRampToValueAtTime(0, audioCtx.currentTime + 0.4);
        
        source.connect(gain);
        gain.connect(audioCtx.destination);
        
        // Play at C4 (~261Hz)
        const freq = 261.63;
        source.playbackRate.value = (freq * frame.length) / audioCtx.sampleRate;
        
        source.start();
        source.stop(audioCtx.currentTime + 0.4);
    }

    saveToState() {
        this.validateWavetable();
        this.callbacks.updateState(draft => {
            if (!draft.wavetables) draft.wavetables = [];
            const idx = draft.wavetables.findIndex(wt => wt.id === this.currentWavetable.id);
            
            // Task 345: Backwards Compatibility & Serialization Fix
            // Ensure Float32Arrays are converted to simple arrays for msgpackr/JSON robustness
            const serializable = {
                ...this.currentWavetable,
                frames: this.currentWavetable.frames.map(f => Array.from(f))
            };
            delete serializable.activeFrameIdx; // Metadata only
            
            if (idx > -1) draft.wavetables[idx] = serializable;
            else draft.wavetables.push(serializable);
        });
        this.callbacks.updateAnalysisOverlay(`Wavetable "${this.currentWavetable.name}" Saved`);
        if (typeof window.renderWavetableList === 'function') window.renderWavetableList();
    }

    export() {
        const serializable = {
            metadata: {
                app: "Koechlin Wavetable Master",
                version: "1.0.0",
                timestamp: new Date().toISOString()
            },
            payload: {
                ...this.currentWavetable,
                frames: this.currentWavetable.frames.map(f => Array.from(f))
            }
        };
        const buffer = pack(serializable);
        const blob = new Blob([buffer], { type: "application/octet-stream" });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = (this.currentWavetable.name.replace(/\s+/g, '_') || "wave") + ".wtbl";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }

    /**
     * Task 341: Interop - Export active frame as single-cycle WAV
     */
    async exportWav() {
        const frame = this.currentWavetable.frames[this.currentWavetable.activeFrameIdx];
        if (!frame) return;

        const audioCtx = Tone.getContext().rawContext;
        const buffer = audioCtx.createBuffer(1, frame.length, 44100);
        buffer.copyToChannel(frame, 0);

        // Basic WAV encoder for single cycle
        const encodeWAV = (audioBuffer) => {
            const length = audioBuffer.length * 2 + 44;
            const buffer = new ArrayBuffer(length);
            const view = new DataView(buffer);
            const writeString = (offset, string) => {
                for (let i = 0; i < string.length; i++) view.setUint8(offset + i, string.charCodeAt(i));
            };
            writeString(0, 'RIFF');
            view.setUint32(4, length - 8, true);
            writeString(8, 'WAVE');
            writeString(12, 'fmt ');
            view.setUint32(16, 16, true);
            view.setUint16(20, 1, true);
            view.setUint16(22, 1, true);
            view.setUint32(24, 44100, true);
            view.setUint32(28, 44100 * 2, true);
            view.setUint16(32, 2, true);
            view.setUint16(34, 16, true);
            writeString(36, 'data');
            view.setUint32(40, length - 44, true);

            const data = audioBuffer.getChannelData(0);
            let offset = 44;
            for (let i = 0; i < data.length; i++, offset += 2) {
                let s = Math.max(-1, Math.min(1, data[i]));
                view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
            }
            return new Blob([view], { type: 'audio/wav' });
        };

        const wavBlob = encodeWAV(buffer);
        const url = URL.createObjectURL(wavBlob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${this.currentWavetable.name.replace(/\s+/g, '_')}_cycle.wav`;
        a.click();
    }

    /**
     * Task 341: Interop - Import WAV as frames
     * Supports single-cycle (one frame) or Batch Import (slicing long recordings).
     */
    async importWav(file) {
        try {
            const arrayBuffer = await file.arrayBuffer();
            const audioCtx = Tone.getContext().rawContext;
            const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
            const data = audioBuffer.getChannelData(0);

            const targetSize = this.currentWavetable.frames[0].length || 256;
            
            // Task 341: Batch import logic
            if (data.length > targetSize * 4) {
                const numFrames = Math.min(64, Math.floor(data.length / targetSize));
                if (confirm(`File is long (${(data.length/audioBuffer.sampleRate).toFixed(2)}s). Slice into ${numFrames} wavetable frames?`)) {
                    const newFrames = [];
                    for (let f = 0; f < numFrames; f++) {
                        const start = f * targetSize;
                        newFrames.push(new Float32Array(data.subarray(start, start + targetSize)));
                    }
                    this.currentWavetable.frames = newFrames;
                    this.currentWavetable.activeFrameIdx = 0;
                    this.updateTimeline();
                    this.render();
                    this.callbacks.updateAnalysisOverlay(`Batch imported ${numFrames} frames`);
                    return;
                }
            }

            // Single cycle fallback/default
            const newFrame = new Float32Array(targetSize);
            if (data.length === targetSize) {
                newFrame.set(data);
            } else {
                for(let i=0; i<targetSize; i++) {
                    const pos = (i / targetSize) * Math.min(data.length, targetSize);
                    const idx = Math.floor(pos);
                    const alpha = pos - idx;
                    const nextIdx = Math.min(data.length - 1, idx + 1);
                    newFrame[i] = data[idx] + (data[nextIdx] - data[idx]) * alpha;
                }
            }

            this.currentWavetable.frames.push(newFrame);
            this.currentWavetable.activeFrameIdx = this.currentWavetable.frames.length - 1;
            this.normalizeCurrentFrame();
            this.updateTimeline();
            this.render();
            this.updatePartialsFromWaveform();
            this.callbacks.updateAnalysisOverlay(`Imported WAV cycle as Frame ${this.currentWavetable.activeFrameIdx}`);
        } catch(err) {
            console.error(err);
            this.callbacks.updateAnalysisOverlay("WAV Import Failed", true);
        }
    }
}