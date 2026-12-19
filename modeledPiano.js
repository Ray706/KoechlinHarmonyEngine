import * as Tone from 'tone';

const ROOT_MIDI = 60; // The bundled source sample is a middle-C piano.
const MAX_POLYPHONY = 48;
const MAX_RESONATORS = 24;

function timeToSeconds(time) {
    return Tone.Time(time === undefined ? Tone.now() : time).toSeconds();
}

function pitchToMidi(pitch) {
    const value = typeof pitch === 'number'
        ? pitch
        : Tone.Frequency(String(pitch)).toFrequency();

    if (!Number.isFinite(value) || value <= 0) return NaN;

    // MIDI input paths in Koechlin can provide a MIDI number directly,
    // while the normal audio path supplies a numeric frequency in Hz.
    if (Number.isInteger(value) && value >= 0 && value <= 127) return value;
    return 69 + 12 * Math.log2(value / 440);
}

function nativeTarget(destination) {
    let target = destination;
    while (target && target.input && !(target instanceof window.AudioNode)) {
        target = target.input;
    }
    return target || destination;
}

/**
 * A Tone-compatible wrapper around the modeled piano from the attached project.
 *
 * The source project uses one carefully shaped middle-C sample across the
 * keyboard. Koechlin already owns the global mixer/effects chain, so this
 * class keeps the instrument's piano-specific behavior (velocity filtering,
 * envelope, resonance, and polyphony) and sends its output into the selected
 * part channel.
 */
export class ModeledPiano {
    constructor({ context = Tone.context.rawContext, sampleUrl = './piano.mp3', buffer = null } = {}) {
        this.context = context;
        this.sampleUrl = sampleUrl;
        this.buffer = buffer;
        this.ready = this.buffer ? Promise.resolve(this.buffer) : this.load();

        this.output = this.context.createGain();
        this.output.gain.value = 0.72;
        this.resonanceBus = this.context.createGain();
        this.resonanceBus.gain.value = 0.3;

        this.activeVoices = new Map();
        this.resonators = new Map();
        this.voiceOrder = 0;
        this.maxPolyphony = MAX_POLYPHONY;
        this.sympatheticResonanceEnabled = true;
        this.envelope = {
            attack: 0.02,
            decay: 0.15,
            sustain: 0.8,
            release: 0.4
        };
        this.isModeledPiano = true;
    }

    async load() {
        const response = await fetch(this.sampleUrl);
        if (!response.ok) {
            throw new Error(`Unable to load modeled piano sample (${response.status})`);
        }
        this.buffer = await this.context.decodeAudioData(await response.arrayBuffer());
        return this.buffer;
    }

    connect(destination) {
        this.output.connect(nativeTarget(destination));
        return this;
    }

    disconnect() {
        try {
            this.output.disconnect();
        } catch (error) {
            // Disconnecting an already-disconnected native node is harmless.
        }
        return this;
    }

    setEnvelope(envelope = {}) {
        this.envelope = {
            ...this.envelope,
            ...envelope
        };
    }

    setSympatheticResonance(enabled) {
        this.sympatheticResonanceEnabled = Boolean(enabled);
        const now = this.context.currentTime;
        this.resonanceBus.gain.setTargetAtTime(enabled ? 0.3 : 0, now, 0.05);
        if (!enabled) {
            this.resonators.forEach((resonator, midi) => this.dampenResonator(midi, resonator, 0.05));
        }
    }

    _activeVoiceCount() {
        let count = 0;
        this.activeVoices.forEach(voices => {
            count += voices.filter(voice => !voice.released).length;
        });
        return count;
    }

    _removeVoice(voice) {
        const voices = this.activeVoices.get(voice.midi);
        if (!voices) return;
        const remaining = voices.filter(candidate => candidate !== voice);
        if (remaining.length) this.activeVoices.set(voice.midi, remaining);
        else this.activeVoices.delete(voice.midi);
    }

    _releaseOldestVoice() {
        let oldest = null;
        this.activeVoices.forEach(voices => {
            voices.forEach(voice => {
                if (!voice.released && (!oldest || voice.order < oldest.order)) {
                    oldest = voice;
                }
            });
        });
        if (oldest) this._releaseVoice(oldest, 0.03, this.context.currentTime);
    }

    _createResonator(midi) {
        if (!this.sympatheticResonanceEnabled || this.resonators.has(midi)) return;
        if (this.resonators.size >= MAX_RESONATORS) {
            const oldest = this.resonators.keys().next().value;
            this.disposeResonator(oldest, this.resonators.get(oldest));
        }

        const frequency = 440 * Math.pow(2, (midi - 69) / 12);
        const inputGain = this.context.createGain();
        const delay = this.context.createDelay();
        const feedback = this.context.createGain();
        const damping = this.context.createBiquadFilter();
        const output = this.context.createGain();

        inputGain.gain.value = 0.35;
        delay.delayTime.value = Math.max(1 / this.context.sampleRate, 1 / frequency);
        feedback.gain.value = Math.min(0.72, Math.max(0.5, 0.68 - (midi - 21) * 0.001));
        damping.type = 'lowpass';
        damping.frequency.value = Math.min(20000, frequency * 4);
        output.gain.value = 0.045;

        this.resonanceBus.connect(inputGain);
        inputGain.connect(delay);
        delay.connect(damping);
        damping.connect(feedback);
        feedback.connect(delay);
        delay.connect(output);
        output.connect(this.output);

        const resonator = {
            inputGain,
            delay,
            feedback,
            damping,
            output,
            cleanupTimer: null
        };
        this.resonators.set(midi, resonator);
    }

    dampenResonator(midi, resonator, release = this.envelope.release) {
        if (!resonator) return;
        const now = this.context.currentTime;
        const safeRelease = Math.min(0.8, Math.max(0.02, Number(release) || 0.2));
        if (resonator.cleanupTimer) clearTimeout(resonator.cleanupTimer);

        resonator.feedback.gain.cancelScheduledValues(now);
        resonator.feedback.gain.setTargetAtTime(0, now, Math.max(0.01, safeRelease * 0.2));
        resonator.output.gain.cancelScheduledValues(now);
        resonator.output.gain.setTargetAtTime(0, now, Math.max(0.01, safeRelease * 0.15));
        resonator.cleanupTimer = setTimeout(() => this.disposeResonator(midi, resonator), safeRelease * 1000 + 250);
    }

    disposeResonator(midi, resonator) {
        if (!resonator) return;
        if (resonator.cleanupTimer) clearTimeout(resonator.cleanupTimer);
        [
            resonator.inputGain,
            resonator.delay,
            resonator.feedback,
            resonator.damping,
            resonator.output
        ].forEach(node => {
            try {
                node.disconnect();
            } catch (error) {}
        });
        if (this.resonators.get(midi) === resonator) this.resonators.delete(midi);
    }

    triggerAttack(pitch, time, velocity = 1) {
        if (!this.buffer) return null;

        const midi = pitchToMidi(pitch);
        if (!Number.isFinite(midi)) return null;

        while (this._activeVoiceCount() >= this.maxPolyphony) {
            this._releaseOldestVoice();
        }

        const start = Math.max(this.context.currentTime + 0.001, timeToSeconds(time));
        const normalizedVelocity = Math.min(1, Math.max(0.01, Number(velocity) || 1));
        const playbackRate = Math.pow(2, (midi - ROOT_MIDI) / 12);
        const source = this.context.createBufferSource();
        const filter = this.context.createBiquadFilter();
        const voiceGain = this.context.createGain();
        const resonanceSend = this.context.createGain();

        source.buffer = this.buffer;
        source.playbackRate.setValueAtTime(playbackRate, start);

        // Harder strikes open the piano's body/hammer brightness, matching
        // the source project's velocity-dependent low-pass model.
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(600 + normalizedVelocity * 4000, start);
        filter.Q.value = 0.55;

        const targetGain = Math.max(0.001, normalizedVelocity * normalizedVelocity);
        const attack = Math.max(0.005, this.envelope.attack);
        const decay = Math.max(0.005, this.envelope.decay);
        const sustain = Math.max(0.001, Math.min(1, this.envelope.sustain));
        voiceGain.gain.setValueAtTime(0.001, start);
        voiceGain.gain.linearRampToValueAtTime(targetGain, start + attack);
        voiceGain.gain.exponentialRampToValueAtTime(targetGain * sustain, start + attack + decay);

        resonanceSend.gain.setValueAtTime(0.08, start);
        source.connect(filter);
        filter.connect(voiceGain);
        voiceGain.connect(this.output);
        voiceGain.connect(resonanceSend);
        resonanceSend.connect(this.resonanceBus);

        this._createResonator(Math.round(midi));
        source.start(start);

        const voice = {
            midi: Math.round(midi),
            source,
            filter,
            voiceGain,
            resonanceSend,
            targetGain,
            order: this.voiceOrder++,
            released: false
        };
        if (!this.activeVoices.has(voice.midi)) this.activeVoices.set(voice.midi, []);
        this.activeVoices.get(voice.midi).push(voice);
        source.addEventListener('ended', () => this._removeVoice(voice));
        return voice;
    }

    _releaseVoice(voice, release = this.envelope.release, at = this.context.currentTime) {
        if (!voice || voice.released) return;
        voice.released = true;

        const now = this.context.currentTime;
        const when = Math.max(now + 0.001, Number.isFinite(at) ? at : now);
        const safeRelease = Math.min(1.2, Math.max(0.01, Number(release) || 0.2));
        const end = when + safeRelease;

        voice.voiceGain.gain.cancelScheduledValues(when);
        voice.voiceGain.gain.setValueAtTime(Math.max(0.001, voice.targetGain * 0.7), when);
        voice.voiceGain.gain.exponentialRampToValueAtTime(0.001, end);
        voice.resonanceSend.gain.cancelScheduledValues(when);
        voice.resonanceSend.gain.setValueAtTime(0.08, when);
        voice.resonanceSend.gain.linearRampToValueAtTime(0, end);
        try {
            voice.source.stop(end + 0.05);
        } catch (error) {}

        this.dampenResonator(voice.midi, this.resonators.get(voice.midi), safeRelease);
    }

    triggerRelease(pitch, time) {
        const midi = pitchToMidi(pitch);
        if (!Number.isFinite(midi)) return;
        const voices = this.activeVoices.get(Math.round(midi)) || [];
        const releaseAt = timeToSeconds(time);
        voices.slice().forEach(voice => this._releaseVoice(voice, this.envelope.release, releaseAt));
    }

    triggerAttackRelease(pitch, duration, time, velocity = 1) {
        const voice = this.triggerAttack(pitch, time, velocity);
        if (!voice) return;
        const start = Math.max(this.context.currentTime + 0.001, timeToSeconds(time));
        const durationSeconds = Math.max(0.02, Tone.Time(duration).toSeconds());
        this._releaseVoice(voice, this.envelope.release, start + durationSeconds);
    }

    releaseAll() {
        const now = this.context.currentTime;
        this.activeVoices.forEach(voices => {
            voices.slice().forEach(voice => this._releaseVoice(voice, 0.05, now));
        });
    }

    dispose() {
        this.releaseAll();
        this.resonators.forEach((resonator, midi) => this.disposeResonator(midi, resonator));
        this.disconnect();
        return this;
    }
}
