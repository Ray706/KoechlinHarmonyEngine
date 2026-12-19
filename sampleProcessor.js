import * as Tone from 'tone';

/**
 * Task 377: Worker-Proxied DSP Processing Engine.
 * Offloads heavy buffer manipulation to the Web Worker pool to ensure UI stability.
 */
export class SampleProcessor {
    constructor(workerCall) {
        this.workerCall = workerCall; // (type, data) => Promise
        this.undoStack = [];
        this.redoStack = []; // Task 391
    }

    async process(buffer, operation, options = {}, onProgress) {
        // Track history for Task 391
        this.undoStack.push(this.cloneBuffer(buffer));
        if (this.undoStack.length > 20) this.undoStack.shift();
        this.redoStack = []; // Clear redo stack on new operation

        if (onProgress) onProgress(0.1);

        // Task 377: All heavy DSP offloaded to worker
        if (operation === 'silence') {
            const res = this.silence(buffer, options.start, options.end);
            if (onProgress) onProgress(1.0);
            return res;
        }

        // Offload to worker
        const channels = [];
        for(let i=0; i<buffer.numberOfChannels; i++) {
            channels.push(new Float32Array(buffer.getChannelData(i)));
        }

        const data = {
            operation: operation === 'noiseReduction' ? 'denoise' : operation,
            channels,
            options: { ...options, sampleRate: buffer.sampleRate, isFadeIn: options.type === 'in' }
        };

        const result = await this.workerCall('processDSP', data);
        if (!result || !result.channels) {
            throw new Error("DSP Worker returned invalid result.");
        }
        
        const newBuffer = Tone.context.createBuffer(
            buffer.numberOfChannels,
            buffer.length,
            buffer.sampleRate
        );
        result.channels.forEach((chanData, i) => {
            if (chanData) newBuffer.copyToChannel(chanData, i);
        });

        if (onProgress) onProgress(1.0);
        return newBuffer;
    }

    // Task 391: Non-destructive history management
    undo(currentBuffer) {
        if (this.undoStack.length === 0) return null;
        this.redoStack.push(this.cloneBuffer(currentBuffer));
        return this.undoStack.pop();
    }

    redo(currentBuffer) {
        if (this.redoStack.length === 0) return null;
        this.undoStack.push(this.cloneBuffer(currentBuffer));
        return this.redoStack.pop();
    }

    cloneBuffer(buffer) {
        const newBuffer = Tone.context.createBuffer(
            buffer.numberOfChannels,
            buffer.length,
            buffer.sampleRate
        );
        for (let i = 0; i < buffer.numberOfChannels; i++) {
            newBuffer.copyToChannel(buffer.getChannelData(i), i);
        }
        return newBuffer;
    }

    silence(buffer, startPct, endPct) {
        const start = Math.floor(startPct * buffer.length);
        const end = Math.floor(endPct * buffer.length);
        for (let i = 0; i < buffer.numberOfChannels; i++) {
            const data = buffer.getChannelData(i);
            for (let j = start; j < end; j++) data[j] = 0;
        }
        return buffer;
    }
}