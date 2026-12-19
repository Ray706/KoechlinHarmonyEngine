/**
 * AudioWorkletProcessors for high-performance, thread-safe synthesis.
 * Handles FM Synthesis and Karplus-Strong Physical Modeling.
 * Migrated as part of Task 223.
 */

class FMProcessor extends AudioWorkletProcessor {
    static get parameterDescriptors() {
        return [
            { name: 'frequency', defaultValue: 440, automationRate: 'a-rate' },
            { name: 'harmonicity', defaultValue: 2.0, automationRate: 'k-rate' },
            { name: 'modulationIndex', defaultValue: 10, automationRate: 'a-rate' },
            { name: 'amplitude', defaultValue: 0, automationRate: 'a-rate' }
        ];
    }

    constructor() {
        super();
        this.phase = 0;
        this.modPhase = 0;
    }

    process(inputs, outputs, parameters) {
        const output = outputs[0];
        const freq = parameters.frequency;
        const harm = parameters.harmonicity;
        const modIdx = parameters.modulationIndex;
        const amp = parameters.amplitude;

        // Optimized processing loop for single output channel
        const outputChannel = output[0];
        for (let i = 0; i < outputChannel.length; i++) {
            const f = Math.max(1, freq.length > 1 ? freq[i] : freq[0]);
            const h = harm.length > 1 ? harm[i] : harm[0];
            const m = modIdx.length > 1 ? modIdx[i] : modIdx[0];
            const a = amp.length > 1 ? amp[i] : amp[0];

            const modFreq = f * h;
            this.modPhase += (2 * Math.PI * modFreq) / sampleRate;
            const modulation = Math.sin(this.modPhase) * m * modFreq;

            this.phase += (2 * Math.PI * f + modulation) / sampleRate;
            const sample = Math.sin(this.phase) * a;

            // Write to all channels
            for (let channel = 0; channel < output.length; channel++) {
                output[channel][i] = sample;
            }
        }

        this.phase %= 2 * Math.PI;
        this.modPhase %= 2 * Math.PI;
        return true;
    }
}

class KSProcessor extends AudioWorkletProcessor {
    static get parameterDescriptors() {
        return [
            { name: 'frequency', defaultValue: 440, automationRate: 'k-rate' },
            { name: 'amplitude', defaultValue: 0, automationRate: 'a-rate' },
            { name: 'damping', defaultValue: 0.994, minValue: 0.8, maxValue: 0.9999, automationRate: 'k-rate' }
        ];
    }

    constructor() {
        super();
        // Delay line sized for minimum 20Hz
        this.delayLine = new Float32Array(Math.floor(sampleRate / 20));
        this.ptr = 0;
        this.excitationCount = 0;

        this.port.onmessage = (event) => {
            if (event.data.type === 'pluck') {
                // Number of samples for white noise excitation is based on the period
                this.excitationCount = Math.floor(sampleRate / event.data.frequency);
            }
        };
    }

    process(inputs, outputs, parameters) {
        const output = outputs[0];
        const freq = Math.max(20, parameters.frequency[0] || 440);
        const amp = parameters.amplitude;
        const damping = Math.min(0.9999, Math.max(0.8, parameters.damping[0] || 0.994));

        const period = Math.floor(sampleRate / freq);
        const outputChannel = output[0];

        for (let i = 0; i < outputChannel.length; i++) {
            const a = amp.length > 1 ? amp[i] : amp[0];
            
            let noise = 0;
            if (this.excitationCount > 0) {
                noise = (Math.random() * 2 - 1);
                this.excitationCount--;
            }

            // Standard Karplus-Strong: average current sample with previous for low-pass feedback
            const prevIdx = (this.ptr + period - 1) % period;
            const val = (noise + (this.delayLine[this.ptr] + this.delayLine[prevIdx]) * 0.5) * damping;
            
            this.delayLine[this.ptr] = val;
            
            const finalSample = val * a;
            for (let channel = 0; channel < output.length; channel++) {
                output[channel][i] = finalSample;
            }

            this.ptr = (this.ptr + 1) % period;
        }

        return true;
    }
}

class WavetableProcessor extends AudioWorkletProcessor {
    static get parameterDescriptors() {
        return [
            { name: 'frequency', defaultValue: 440, automationRate: 'a-rate' },
            { name: 'morph', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'a-rate' },
            { name: 'amplitude', defaultValue: 0, automationRate: 'a-rate' }
        ];
    }

    constructor() {
        super();
        this.phase = 0;
        this.frames = []; 
        this.port.onmessage = (e) => {
            if (e.data.type === 'setFrames') {
                this.frames = e.data.frames.map(f => new Float32Array(f));
            }
        };
    }

    process(inputs, outputs, parameters) {
        const output = outputs[0];
        const freq = parameters.frequency;
        const morph = parameters.morph;
        const amp = parameters.amplitude;

        if (this.frames.length === 0) return true;

        const numFrames = this.frames.length;
        const frameSize = this.frames[0].length;
        const outputChannel = output[0];

        for (let i = 0; i < outputChannel.length; i++) {
            const f = Math.max(1, freq.length > 1 ? freq[i] : freq[0]);
            const m = morph.length > 1 ? morph[i] : morph[0];
            const a = amp.length > 1 ? amp[i] : amp[0];

            // Phase increment based on frame size and frequency
            this.phase += (f * frameSize) / sampleRate;
            this.phase %= frameSize;

            const idx = Math.floor(this.phase);
            const nextIdx = (idx + 1) % frameSize;
            const alpha = this.phase - idx;

            // Morph interpolation (multi-frame support)
            const mFull = m * (numFrames - 1);
            const mIdx = Math.floor(mFull);
            const mNextIdx = Math.min(mIdx + 1, numFrames - 1);
            const mAlpha = mFull - mIdx;

            const f1 = this.frames[mIdx];
            const f2 = this.frames[mNextIdx];

            // Linear interpolation between frame samples
            const s1 = f1[idx] + (f1[nextIdx] - f1[idx]) * alpha;
            const s2 = f2[idx] + (f2[nextIdx] - f2[idx]) * alpha;

            // Interpolate between the two active frames (Morph)
            const sample = (s1 + (s2 - s1) * mAlpha) * a;

            for (let channel = 0; channel < output.length; channel++) {
                output[channel][i] = sample;
            }
        }
        return true;
    }
}

registerProcessor('fm-processor', FMProcessor);
registerProcessor('ks-processor', KSProcessor);
registerProcessor('wavetable-processor', WavetableProcessor);
