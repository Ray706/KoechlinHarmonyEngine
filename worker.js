import { generateMelodyLines, generateHarmonization, generateDrumPattern, validateNote, generateFullComposition } from './logic.js';
import { Note } from "https://esm.sh/@tonaljs/tonal@4.10.0";

// Task 377: Offline Buffer Processing Helpers
const DSP = {
    normalize(channels, targetAmp) {
        let maxPeak = 0;
        channels.forEach(data => {
            for (let j = 0; j < data.length; j++) {
                const abs = Math.abs(data[j]);
                if (abs > maxPeak) maxPeak = abs;
            }
        });
        if (maxPeak > 0) {
            const factor = targetAmp / maxPeak;
            channels.forEach(data => {
                for (let j = 0; j < data.length; j++) data[j] *= factor;
            });
        }
    },
    rmsNormalize(channels, targetRmsDb = -18) {
        const targetRms = Math.pow(10, targetRmsDb / 20);
        let squareSum = 0;
        let totalSamples = 0;
        
        for (let i = 0; i < channels.length; i++) {
            const data = channels[i];
            for (let j = 0; j < data.length; j++) {
                squareSum += data[j] * data[j];
                totalSamples++;
            }
        }
        
        if (totalSamples === 0) return;
        
        const currentRms = Math.sqrt(squareSum / totalSamples);
        if (currentRms > 0) {
            const factor = targetRms / currentRms;
            for (let i = 0; i < channels.length; i++) {
                const data = channels[i];
                for (let j = 0; j < data.length; j++) {
                    data[j] *= factor;
                }
            }
        }
    },
    reverse(channels) {
        channels.forEach(data => data.reverse());
    },
    dcOffset(channels) {
        channels.forEach(data => {
            let sum = 0;
            for (let j = 0; j < data.length; j++) sum += data[j];
            const offset = sum / data.length;
            for (let j = 0; j < data.length; j++) data[j] -= offset;
        });
    },
    declick(channels) {
        // Advanced detection: check for sudden acceleration in waveform slope
        const threshold = 0.3;
        channels.forEach(data => {
            for (let j = 2; j < data.length - 2; j++) {
                const prevSlope = data[j - 1] - data[j - 2];
                const currSlope = data[j] - data[j - 1];
                const nextSlope = data[j + 1] - data[j];
                
                // If current sample creates a massive change in slope direction/velocity compared to neighbors
                if (Math.abs(currSlope - prevSlope) > threshold && Math.abs(currSlope - nextSlope) > threshold) {
                    // Interpolate using neighbors to smooth out the transient spike
                    data[j] = (data[j - 1] + data[j + 1]) / 2;
                    // Run a second pass check for the neighbor to prevent ringing
                    data[j-1] = (data[j-2] + data[j]) / 2;
                }
            }
        });
    },
    fade(channels, startPct, endPct, isFadeIn) {
        const start = Math.floor(startPct * channels[0].length);
        const end = Math.floor(endPct * channels[0].length);
        const len = Math.max(1, end - start);
        channels.forEach(data => {
            for (let j = 0; j < len; j++) {
                const multiplier = isFadeIn ? (j / len) : (1 - (j / len));
                data[start + j] *= multiplier;
            }
        });
    },
    denoise(channels, threshold, releaseSamples) {
        channels.forEach(data => {
            let env = 0;
            const attack = 1 - Math.exp(-1 / (0.001 * 44100)); // fast attack
            const release = 1 - Math.exp(-1 / (releaseSamples));
            for (let j = 0; j < data.length; j++) {
                const abs = Math.abs(data[j]);
                if (abs > env) env += attack * (abs - env);
                else env += release * (abs - env);
                
                if (env < threshold) {
                    const reduction = Math.pow(env / threshold, 2); // steeper curve
                    data[j] *= Math.max(0.01, reduction);
                }
            }
        });
    },
    gain(channels, db) {
        const factor = Math.pow(10, db / 20);
        channels.forEach(data => {
            for (let j = 0; j < data.length; j++) data[j] *= factor;
        });
    },
    filter(channels, sampleRate, type, freq = 1000) {
        const Q = 0.707;
        const omega = (2 * Math.PI * freq) / sampleRate;
        const sn = Math.sin(omega);
        const cs = Math.cos(omega);
        const alpha = sn / (2 * Q);

        let b0, b1, b2, a0, a1, a2;
        if (type === 'lowpass') {
            b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = (1 - cs) / 2;
            a0 = 1 + alpha; a1 = -2 * cs; a2 = 1 - alpha;
        } else if (type === 'highpass') {
            b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = (1 + cs) / 2;
            a0 = 1 + alpha; a1 = -2 * cs; a2 = 1 - alpha;
        } else { // bandpass
            b0 = alpha; b1 = 0; b2 = -alpha;
            a0 = 1 + alpha; a1 = -2 * cs; a2 = 1 - alpha;
        }

        const nb0 = b0 / a0, nb1 = b1 / a0, nb2 = b2 / a0;
        const na1 = a1 / a0, na2 = a2 / a0;

        channels.forEach(data => {
            let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
            for (let i = 0; i < data.length; i++) {
                const x0 = data[i];
                const y0 = nb0 * x0 + nb1 * x1 + nb2 * x2 - na1 * y1 - na2 * y2;
                x2 = x1; x1 = x0;
                y2 = y1; y1 = y0;
                data[i] = y0;
            }
        });
    },
    eq(channels, sampleRate, gains) {
        // Task 350/377: Worker-based Biquad Filter Bank
        // ISO frequencies for 12-band EQ
        const freqs = [20, 31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000, 20000];
        const Q = 1.414; // Standard bandwidth

        channels.forEach(data => {
            freqs.forEach((f0, bandIdx) => {
                const gainDb = gains[bandIdx] || 0;
                if (Math.abs(gainDb) < 0.1) return;

                const A = Math.pow(10, gainDb / 40);
                const omega = (2 * Math.PI * f0) / sampleRate;
                const sn = Math.sin(omega);
                const cs = Math.cos(omega);
                const alpha = sn / (2 * Q);

                const b0 = 1 + alpha * A;
                const b1 = -2 * cs;
                const b2 = 1 - alpha * A;
                const a0 = 1 + alpha / A;
                const a1 = -2 * cs;
                const a2 = 1 - alpha / A;

                // Normalized coefficients
                const nb0 = b0 / a0, nb1 = b1 / a0, nb2 = b2 / a0;
                const na1 = a1 / a0, na2 = a2 / a0;

                let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
                for (let i = 0; i < data.length; i++) {
                    const x0 = data[i];
                    const y0 = nb0 * x0 + nb1 * x1 + nb2 * x2 - na1 * y1 - na2 * y2;
                    x2 = x1; x1 = x0;
                    y2 = y1; y1 = y0;
                    data[i] = y0;
                }
            });
        });
    }
};

self.onmessage = function(e) {
    try {
        const { type, data, id } = e.data;
    if (data.sharedBuffer && data.noteCount > 0) {
        const view = new Float32Array(data.sharedBuffer);
        const notesFromBuffer = [];
        for(let i=0; i<data.noteCount; i++) {
            notesFromBuffer.push({
                step: view[i*4],
                pitch: Note.fromMidi(Math.round(view[i*4+1])),
                duration: view[i*4+2],
                velocity: view[i*4+3],
                type: 'melody'
            });
        }
        data.melodyNotes = notesFromBuffer;
        
        if (view.length > data.noteCount * 4) {
             let hasViolations = 0;
             for (let n of notesFromBuffer) {
                 if (validateNote(n, { notes: notesFromBuffer, checkVoiceCrossing: true }).length > 0) {
                     hasViolations = 1;
                     break;
                 }
             }
             view[view.length - 1] = hasViolations;
        }
    }

    if (type === 'generateMelody') {
        const result = generateMelodyLines(data.scaleRoot, data.scaleType, data.steps, data.rhythmNotes);
        self.postMessage({ id, result });
    } else if (type === 'generateHarmony') {
        const result = generateHarmonization(data.melodyNotes, data.scaleRoot, data.scaleType, data.style);
        self.postMessage({ id, result });
    } else if (type === 'generateDrums') {
        const result = generateDrumPattern(data.steps);
        self.postMessage({ id, result });
    } else if (type === 'generateAutoComp') {
        const result = generateFullComposition(data);
        self.postMessage({ id, result });
    } else if (type === 'processDSP') {
        const { operation, channels, options } = data;
        
        if (operation === 'normalize') {
            const targetAmp = Math.pow(10, (options.targetDb || -12) / 20);
            DSP.normalize(channels, targetAmp);
        } else if (operation === 'rmsNormalize') {
            DSP.rmsNormalize(channels, -18);
        } else if (operation === 'reverse') {
            DSP.reverse(channels);
        } else if (operation === 'dcOffset') {
            DSP.dcOffset(channels);
        } else if (operation === 'declick') {
            DSP.declick(channels);
        } else if (operation === 'fade') {
            DSP.fade(channels, options.start, options.end, options.isFadeIn);
        } else if (operation === 'denoise') {
            DSP.denoise(channels, 0.008, Math.floor(0.05 * options.sampleRate));
        } else if (operation === 'gain') {
            DSP.gain(channels, options.val);
        } else if (operation === 'eq') {
            DSP.eq(channels, options.sampleRate, options.gains);
        } else if (operation === 'filter') {
            DSP.filter(channels, options.sampleRate, options.type);
        } else if (operation === 'gate') {
            DSP.denoise(channels, 0.05, Math.floor(0.1 * options.sampleRate));
        }
        
        self.postMessage({ id, result: { channels } }, channels.map(c => c.buffer));
    }
    } catch (err) {
        self.postMessage({ id: e.data.id, error: err.message });
    }
}