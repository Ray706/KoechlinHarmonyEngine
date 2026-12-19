import * as Tone from 'tone';
import { Note } from 'tonal';
import { TrackRegistry, PPQ, TICKS_PER_STEP } from './utils.js';
import { ModeledPiano } from './modeledPiano.js';
import { MODELED_INSTRUMENTS, ModeledInstrument } from './modeledInstruments.js';

// Configs
const REVERB_OPTS = { decay: 4, preDelay: 0.1, wet: 0.3 };
const COMPRESSOR_OPTS = { threshold: -20, ratio: 3 };

const DYNAMIC_POLYPHONY = navigator.hardwareConcurrency ? Math.min(32, Math.max(16, navigator.hardwareConcurrency * 2)) : 16;

const MELODY_OPTS = {
    oscillator: { type: "fmtriangle", modulationType: "sine", modulationIndex: 2, harmonicity: 2 },
    envelope: { attack: 0.01, decay: 0.3, sustain: 0.1, release: 0.5 },
    volume: -2
};

const HARMONY_OPTS = {
    harmonicity: 3,
    detune: 0,
    oscillator: { type: "sine" },
    envelope: { attack: 0.1, decay: 0.5, sustain: 0.6, release: 1 },
    modulation: { type: "square" },
    modulationEnvelope: { attack: 0.5, decay: 0, sustain: 1, release: 0.5 },
    volume: -8
};

const BASS_OPTS = {
    oscillator: { type: "sawtooth" },
    envelope: { attack: 0.01, decay: 0.2, sustain: 0.2, release: 0.5 },
    volume: -4
};

const PAD_OPTS = {
    oscillator: { type: "sine" },
    envelope: { attack: 1.0, decay: 1.0, sustain: 0.8, release: 2.0 },
    volume: -10
};

const DRUM_OPTS = {
    kick: {
        pitchDecay: 0.05,
        octaves: 10,
        oscillator: { type: "sine" },
        envelope: { attack: 0.001, decay: 0.4, sustain: 0.01, release: 1.4 },
        volume: 0
    },
    snare: {
        noise: { type: "white" },
        envelope: { attack: 0.001, decay: 0.1, sustain: 0, release: 0.1 },
        volume: -6
    },
    hihat: {
        envelope: { attack: 0.001, decay: 0.05, sustain: 0, release: 0.05 },
        volume: -12
    }
};

// Additive Synthesis Voice — bell/percussion partial models
// Derived from academic research on Tibetan bowls, bells, wine glasses
const ADDITIVE_VOICES = {
    tibetan_bowl: {
        name: "Tibetan Bowl",
        base_frequency: 220,
        partials: [
            { ratio: 1.00, amplitude: 1.00, decay: 10.0 },
            { ratio: 2.78, amplitude: 0.60, decay:  8.0 },
            { ratio: 5.15, amplitude: 0.40, decay:  6.0 },
            { ratio: 8.40, amplitude: 0.20, decay:  4.0 },
            { ratio: 12.3, amplitude: 0.10, decay:  3.0 }
        ]
    },
    sigismund_bell: {
        name: "Sigismund Bell",
        base_frequency: 330,
        partials: [
            { ratio: 0.5, amplitude: 0.40, decay:  6.0 },
            { ratio: 1.0, amplitude: 1.00, decay:  5.0 },
            { ratio: 1.2, amplitude: 0.80, decay:  4.0 },
            { ratio: 1.5, amplitude: 0.60, decay:  3.5 },
            { ratio: 2.0, amplitude: 0.50, decay:  2.0 },
            { ratio: 2.5, amplitude: 0.20, decay:  1.5 },
            { ratio: 3.0, amplitude: 0.20, decay:  1.0 }
        ]
    },
    tubular_bell: {
        name: "Tubular Bell",
        base_frequency: 261.6,
        partials: [
            { ratio: 1.00, amplitude: 0.30, decay: 5.0 },
            { ratio: 2.76, amplitude: 1.00, decay: 4.0 },
            { ratio: 5.40, amplitude: 0.70, decay: 3.0 },
            { ratio: 8.93, amplitude: 0.50, decay: 2.0 },
            { ratio:13.3,  amplitude: 0.30, decay: 1.0 }
        ]
    },
    wine_glass: {
        name: "Wine Glass",
        base_frequency: 880,
        partials: [
            { ratio: 1.00, amplitude: 1.00, decay: 8.0 },
            { ratio: 2.30, amplitude: 0.05, decay: 2.0 },
            { ratio: 4.10, amplitude: 0.01, decay: 1.0 }
        ]
    },
    church_bell: {
        name: "Church Bell",
        base_frequency: 261.6,
        partials: [
            { ratio: 0.5, amplitude: 0.80, decay: 12.0 },
            { ratio: 1.0, amplitude: 1.00, decay: 10.0 },
            { ratio: 1.2, amplitude: 0.70, decay:  8.0 },
            { ratio: 1.5, amplitude: 0.60, decay:  7.0 },
            { ratio: 2.0, amplitude: 0.90, decay:  5.0 },
            { ratio: 3.0, amplitude: 0.40, decay:  3.0 },
            { ratio: 4.0, amplitude: 0.30, decay:  2.0 },
            { ratio: 5.3, amplitude: 0.15, decay:  1.5 },
            { ratio: 6.6, amplitude: 0.10, decay:  1.0 }
        ]
    }
};

// Physical percussion models (Phase 84.4): struck-drum head+body and inharmonic
// cymbal plate. Reused by the launched-partial voice manager for realistic
// strikes and prompt note-stops.
const PHYSICAL_MODELS = {
    // Struck drum: pitched head (pitch-droop on attack) + shell body + beater transient
    drum_model: {
        name: 'Physical Drum',
        partials: [
            { ratio: 1.00, amplitude: 1.00, decay: 0.30, droop: 0.28, attack: 0.001 },
            { ratio: 1.42, amplitude: 0.42, decay: 0.18, droop: 0.15, attack: 0.001 },
            { ratio: 2.00, amplitude: 0.20, decay: 0.10, droop: 0.10, attack: 0.001 },
            { ratio: 0.50, amplitude: 0.25, decay: 0.45, droop: 0.20, attack: 0.001 }
        ],
        noise: { decay: 0.10, amplitude: 0.55, color: 'white' }
    },
    // Cymbal: dense inharmonic partial stack + airy plate fade, velocity-brightened
    cymbal: {
        name: 'Physical Cymbal',
        partials: [
            { ratio: 1.000, amplitude: 0.45, decay: 0.90, attack: 0.001 },
            { ratio: 2.760, amplitude: 0.40, decay: 0.80, attack: 0.001 },
            { ratio: 5.404, amplitude: 0.30, decay: 0.65, attack: 0.001 },
            { ratio: 8.933, amplitude: 0.24, decay: 0.55, attack: 0.001 },
            { ratio: 13.34, amplitude: 0.18, decay: 0.45, attack: 0.001 },
            { ratio: 2.310, amplitude: 0.22, decay: 0.70, attack: 0.001 },
            { ratio: 4.120, amplitude: 0.16, decay: 0.60, attack: 0.001 },
            { ratio: 0.618, amplitude: 0.12, decay: 0.85, attack: 0.001 }
        ],
        noise: { decay: 0.40, amplitude: 0.35, color: 'white' }
    }
};

// Register additive synthesis voice types
const ADDITIVE_INSTRUMENT_KEYS = Object.keys(ADDITIVE_VOICES);

/**
 * Coerce a pitch (note name or numeric Hz) into a finite numeric Hz value.
 * Returns NaN (never a string) so callers can guard before scheduling.
 */
function numericHz(pitch) {
    if (typeof pitch === 'number' && isFinite(pitch)) return pitch;
    try {
        const v = Tone.Frequency(String(pitch)).toFrequency();
        return (typeof v === 'number' && isFinite(v)) ? v : NaN;
    } catch (e) {
        return NaN;
    }
}

/**
 * Guard: refuse NaN / non-finite / non-numeric values at the oscillator boundary.
 * Logs a clear identification of the instrument and pitch. Returns the numeric
 * frequency when valid, otherwise 0 (caller treats 0 as "skip").
 */
function safeFreq(freq, instrument, pitch) {
    const v = numericHz(freq);
    if (!(typeof v === 'number' && isFinite(v) && v > 0)) {
        console.warn(`[audio] ${instrument} received non-finite frequency from pitch ${pitch}`, freq);
        return 0;
    }
    return v;
}

// Tone.Context does not provide a `toSeconds` method in Tone 14.7.x.
// Keep worklet AudioParam scheduling on Tone's public time conversion API,
// which handles both absolute seconds and musical time expressions.
function timeToAudioSeconds(time) {
    return Tone.Time(time).toSeconds();
}

// WAV Encoder with Metadata support (Task 36)
function audioBufferToWav(buffer, metadata = {}) {
    const channels = 2;
    const pcmLength = buffer.length * channels * 2; 

    // Prepare LIST INFO chunk for metadata
    const infoChunks = [];
    if (metadata.title) infoChunks.push({ tag: 'INAM', val: metadata.title });
    if (metadata.artist) infoChunks.push({ tag: 'IART', val: metadata.artist });
    if (metadata.product) infoChunks.push({ tag: 'IPRD', val: metadata.product });
    if (metadata.software) infoChunks.push({ tag: 'ISFT', val: metadata.software });

    let listSize = 0;
    if (infoChunks.length > 0) {
        listSize = 12; // 'LIST' + size + 'INFO'
        infoChunks.forEach(c => {
            const evenSize = (c.val.length + 1) % 2 === 0 ? c.val.length + 1 : c.val.length + 2;
            listSize += 8 + evenSize;
        });
    }

    const totalSize = 44 + pcmLength + listSize;
    const view = new DataView(new ArrayBuffer(totalSize));
    
    // RIFF identifier
    writeString(view, 0, 'RIFF');
    view.setUint32(4, totalSize - 8, true);
    writeString(view, 8, 'WAVE');
    
    // format chunk
    writeString(view, 12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, channels, true);
    view.setUint32(24, buffer.sampleRate, true);
    view.setUint32(28, buffer.sampleRate * channels * 2, true);
    view.setUint16(32, channels * 2, true);
    view.setUint16(34, 16, true);
    
    // data chunk
    writeString(view, 36, 'data');
    view.setUint32(40, pcmLength, true);

    // Write interleaved data
    const left = buffer.getChannelData(0);
    const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left;
    
    let offset = 44;
    for (let i = 0; i < buffer.length; i++) {
        const sL = Math.max(-1, Math.min(1, left[i]));
        const sR = Math.max(-1, Math.min(1, right[i]));
        view.setInt16(offset, sL < 0 ? sL * 0x8000 : sL * 0x7FFF, true);
        offset += 2;
        view.setInt16(offset, sR < 0 ? sR * 0x8000 : sR * 0x7FFF, true);
        offset += 2;
    }

    // Write Metadata LIST INFO chunk if exists
    if (infoChunks.length > 0) {
        writeString(view, offset, 'LIST');
        view.setUint32(offset + 4, listSize - 8, true);
        writeString(view, offset + 8, 'INFO');
        offset += 12;
        infoChunks.forEach(c => {
            writeString(view, offset, c.tag);
            const strSize = c.val.length + 1;
            view.setUint32(offset + 4, strSize, true);
            writeString(view, offset + 8, c.val);
            view.setUint8(offset + 8 + c.val.length, 0); // null terminator
            const padding = strSize % 2 === 0 ? 0 : 1;
            offset += 8 + strSize + padding;
        });
    }

    return new Blob([view], { type: 'audio/wav' });
}

function writeString(view, offset, string) {
    for (let i = 0; i < string.length; i++) {
        view.setUint8(offset + i, string.charCodeAt(i));
    }
}

// Wrapper classes for AudioWorklet instruments to be compatible with Tone.PolySynth
// Moved outside constructor to ensure correct class evaluation and Tone.js base class resolution
function connectNativeToTone(nativeNode, toneNode) {
    let dest = toneNode;
    while (dest && dest.input && !(dest instanceof window.AudioNode)) {
        dest = dest.input;
    }
    nativeNode.connect(dest instanceof window.AudioNode ? dest : toneNode);
}

class WorkletFMVoice extends Tone.Synth {
    constructor(options) {
        const { harmonicity, modulationIndex, ...synthOptions } = options || {};
        super(synthOptions);
        this.name = "WorkletFMVoice";
        this.envelope.release = 0.4;
        try {
            this.worklet = new AudioWorkletNode(this.context.rawContext, 'fm-processor');
            connectNativeToTone(this.worklet, this.envelope);
            const harmonicityParam = this.worklet.parameters.get('harmonicity');
            const modulationParam = this.worklet.parameters.get('modulationIndex');
            if (harmonicityParam && Number.isFinite(harmonicity)) harmonicityParam.value = harmonicity;
            if (modulationParam && Number.isFinite(modulationIndex)) modulationParam.value = modulationIndex;
        } catch (e) { console.warn("FM Worklet failed to init", e); }
    }
    triggerAttack(freq, time, velocity) {
        const t = timeToAudioSeconds(time);
        const f = typeof freq === 'number' ? freq : Tone.Frequency(freq).toFrequency();
        try {
            this.worklet.parameters.get('amplitude').setTargetAtTime(velocity || 1, t, 0.01);
            this.worklet.parameters.get('frequency').setValueAtTime(f, t);
        } catch(e) { console.warn("FM Worklet Attack error:", e); }
    }
    triggerRelease(time) {
        const t = timeToAudioSeconds(time);
        try {
            this.worklet.parameters.get('amplitude').setTargetAtTime(0, t, 0.1);
        } catch(e) {}
        super.triggerRelease(time);
    }
    dispose() {
        super.dispose();
        this.worklet?.disconnect();
        return this;
    }
}

class WorkletKSVoice extends Tone.Synth {
    constructor(options) {
        super(options);
        this.name = "WorkletKSVoice";
        this.modelDamping = Number.isFinite(options?.damping) ? options.damping : 0.994;
        try {
            this.worklet = new AudioWorkletNode(this.context.rawContext, 'ks-processor');
            connectNativeToTone(this.worklet, this.envelope);
            const damping = this.worklet.parameters.get('damping');
            if (damping) damping.value = this.modelDamping;
        } catch (e) { console.warn("KS Worklet failed to init", e); }
    }
    triggerAttack(freq, time, velocity) {
        const t = timeToAudioSeconds(time);
        const f = typeof freq === 'number' ? freq : Tone.Frequency(freq).toFrequency();
        try {
            this.worklet.parameters.get('amplitude').setTargetAtTime(velocity || 1, t, 0.005);
            this.worklet.parameters.get('frequency').setValueAtTime(f, t);
            this.worklet.port.postMessage({ type: 'pluck', frequency: f });
        } catch(e) {}
    }
    triggerRelease(time) {
        const t = timeToAudioSeconds(time);
        try {
            this.worklet.parameters.get('amplitude').setTargetAtTime(0, t, 0.2);
        } catch(e) {}
        super.triggerRelease(time);
    }
    dispose() {
        super.dispose();
        this.worklet?.disconnect();
        return this;
    }
}

class WorkletWavetableVoice extends Tone.Synth {
    constructor(options) {
        const { wavetable, ...synthOptions } = options || {};
        super(synthOptions);
        this.name = "WorkletWavetableVoice";
        try {
            // Fix reported Task 58 Error: Ensure WorkletNode is created safely
            if (this.context && this.context.rawContext) {
                this.worklet = new AudioWorkletNode(this.context.rawContext, 'wavetable-processor');
                if (this.worklet) {
                    connectNativeToTone(this.worklet, this.envelope);
                    
                    const morphParam = this.worklet.parameters.get('morph');
                    if (morphParam) {
                        this.morph = new Tone.Param(morphParam, "morph");
                    }

                    if (wavetable && wavetable.frames) {
                        // Phase 82: Lazy-load frames on first use instead of at
                        // setInstrument time, deferring the TypedArray allocation
                        // (and its per-voice structured-clone) until audio is
                        // actually produced on this track.
                        this._pendingFrames = wavetable.frames;
                    }
                }
            }
        } catch (e) { console.warn("Wavetable Worklet failed to init", e); }
    }
    _ensureFramesLoaded() {
        if (!this._pendingFrames || !this.worklet) return;
        this.worklet.port.postMessage({ type: 'setFrames', frames: this._pendingFrames });
        this._pendingFrames = null;
    }
    triggerAttack(freq, time, velocity, morph = 0) {
        this._ensureFramesLoaded();
        const t = timeToAudioSeconds(time);
        const f = typeof freq === 'number' ? freq : Tone.Frequency(freq).toFrequency();
        try {
            this.worklet.parameters.get('amplitude').setTargetAtTime(velocity || 1, t, 0.01);
            this.worklet.parameters.get('frequency').setValueAtTime(f, t);
            if (typeof morph === 'number') {
                this.worklet.parameters.get('morph').setValueAtTime(morph, t);
            }
        } catch(e) {}
    }
    triggerRelease(time) {
        const t = timeToAudioSeconds(time);
        try {
            this.worklet.parameters.get('amplitude').setTargetAtTime(0, t, 0.1);
        } catch(e) {}
        super.triggerRelease(time);
    }
    dispose() {
        super.dispose();
        this.worklet?.disconnect();
        return this;
    }
}

class AudioEngine {
    constructor() {
        this.initialized = false;
        this.isPlaying = false;
        this.bpm = 100;
        
        // Master Bus (Anti-Aliasing/Smoothing)
        this.masterVCA = new Tone.Gain(0).toDestination();
        this.limiter = new Tone.Limiter(-2).connect(this.masterVCA);
        
        // Effects chain
        this.fft = new Tone.FFT(64);
        this.limiter.connect(this.fft);
        
        // Reverb nodes - Refactored for Task 286 Anti-Popping
        this.reverbA = new Tone.Reverb(REVERB_OPTS);
        this.reverbB = new Tone.Convolver();
        
        // Task 286: Use a CrossFade to eliminate impulse pops when switching environments
        this.reverbFade = new Tone.CrossFade(0).connect(this.limiter);
        this.reverbA.connect(this.reverbFade.a);
        this.reverbB.connect(this.reverbFade.b);
        
        this.currentReverbType = 'default';

        // Global FX
        this.distortionNode = new Tone.Distortion(0);
        this.distortionNode.connect(this.reverbA);
        this.distortionNode.connect(this.reverbB);
        this.compressor = new Tone.Compressor(COMPRESSOR_OPTS).connect(this.distortionNode);

        // Per-Track Mixer Channels (Remediation 12.15 + Task 44)
        const createChannel = (initialGain, destination = this.compressor) => {
            // Task 44: Parametric EQ (re-using EQ3 for high quality)
            const eq = new Tone.EQ3(0, 0, 0).connect(destination);
            
            // Task 44: Binaural Positioning (HRTF)
            // Note: Tone.Panner is 2D, but we can use native PannerNode with HRTF for true binaural
            const panner = new Tone.Panner3D({
                panningModel: 'HRTF',
                distanceModel: 'inverse',
                positionX: 0,
                positionY: 0,
                positionZ: 0
            }).connect(eq);

            const gain = new Tone.Gain(initialGain).connect(panner);
            return { gain, panner, eq };
        };

        // Task 244: SATB Mixer Expansion
        this.mixer = {};
        TrackRegistry.getTrackIds().forEach(id => {
            const track = TrackRegistry.getTrack(id);
            this.mixer[id] = createChannel(track.defaultVolume);
        });

        // Task 28 & 67: Metronome click synth. It belongs to the visible
        // Rhythm channel; never connect transport clicks directly to the
        // destination or they bypass mixer mute/solo state.
        this.metronome = new Tone.MembraneSynth({
            pitchDecay: 0.01,
            octaves: 2,
            oscillator: { type: "sine" },
            envelope: { attack: 0.001, decay: 0.05, sustain: 0, release: 0.05 },
            volume: -12
        }).connect(this.mixer.rhythm.gain);

        // Instruments map - Initialized with Tone.js synths, migrated to Worklets in init()
        this.instruments = {};
        this.instrumentTypes = {};
        TrackRegistry.getTrackIds().forEach(id => {
            if (id === 'drums') return;
            const track = TrackRegistry.getTrack(id);
            let opts = {};
            let SynthType = Tone.Synth;
            
            if (id === 'melody') { opts = MELODY_OPTS; SynthType = Tone.Synth; }
            else if (['harmony', 'soprano', 'alto', 'tenor', 'harmony_bass'].includes(id)) { opts = HARMONY_OPTS; SynthType = Tone.AMSynth; }
            else if (id === 'bass') { opts = BASS_OPTS; SynthType = Tone.Synth; }
            else if (id === 'pad') { opts = PAD_OPTS; SynthType = Tone.Synth; }
            else if (id === 'rhythm') { opts = { volume: -12 }; SynthType = Tone.MembraneSynth; }
            
            const poly = ['soprano','alto','tenor','harmony_bass'].includes(id) ? 8 :
                         ['bass', 'rhythm'].includes(id) ? Math.max(8, Math.floor(DYNAMIC_POLYPHONY/2)) :
                         DYNAMIC_POLYPHONY;

            this.instruments[id] = new Tone.PolySynth(SynthType, Object.assign({ maxPolyphony: poly }, opts)).connect(this.mixer[id].gain);
            this.instruments[id].__instrumentType = track.defaultInstrument;
            this.instrumentTypes[id] = track.defaultInstrument;
        });
        // Drums use three dedicated kit voices until a drum-specific modeled
        // instrument is explicitly selected.
        this.instrumentTypes.drums = 'drums';

        this.workletsLoaded = false;

        // Drum Kit - Connected to Drum Mixer Channel
        this.kick = new Tone.MembraneSynth(DRUM_OPTS.kick).connect(this.mixer.drums.gain);
        this.snare = new Tone.NoiseSynth(DRUM_OPTS.snare).connect(this.mixer.drums.gain);
        this.hihat = new Tone.MetalSynth(DRUM_OPTS.hihat).connect(this.mixer.drums.gain);
        
        // Tuning state
        this.tuning = '12tet';
        this.scalaData = null;
        this.customTuningData = null;

        // Custom Samples
        this.samplers = {}; // Store Tone.Sampler instances per track if active

        // Phase 84: Additive (bell/bowl) voice manager.
        // Per-track active additive voices so triggerRelease can gate them and a
        // polyphony cap prevents unbounded oscillator spawning.
        this._additiveVoices = {};
        this._additiveVoiceCap = Math.max(8, Math.min(24, DYNAMIC_POLYPHONY));
    }

    async init() {
        if (this.initialized) return;
        
        try {
            await Tone.start();
            // Phase 65: Sync Tone Transport to 480 PPQ
            Tone.Transport.PPQ = PPQ;
            
            // Task 223: Load AudioWorklet synthesis modules
            if (!this.workletsLoaded) {
                try {
                    const url = new URL('./audioProcessors.js', import.meta.url).href;
                    await Tone.getContext().addAudioWorkletModule(url);
                    this.workletsLoaded = true;
                } catch (err) {
                    console.warn("AudioWorklet loading failed, using fallback Tone.js synthesis.", err);
                }
            }

            // Algorithm Reverb Init
            if (this.reverbA && this.reverbA.ready) {
                await this.reverbA.ready;
            }
            
            this.initialized = true;
            console.log("Audio Engine Initialized");
        } catch(e) {
            console.error("Audio engine init error", e);
            throw e;
        }
    }

    getFFT() {
        return this.fft.getValue();
    }

    async setReverb(type) {
        if (type === this.currentReverbType) return;
        
        try {
            const now = Tone.now();
            
            if (type === 'default') {
                // Crossfade back to algorithmic reverb A
                this.reverbFade.fade.rampTo(0, 0.1, now);
                this.currentReverbType = type;
                return;
            }

            // Procedural IR parameters
            let duration = 2, decay = 2, complexity = 1.0;
            if (type === 'cathedral') { duration = 12; decay = 10; complexity = 0.8; }
            else if (type === 'salon') { duration = 2.5; decay = 4; complexity = 1.2; }
            else if (type === 'studio') { duration = 0.4; decay = 0.8; complexity = 1.5; }

            const sampleRate = Tone.context.sampleRate;
            const length = Math.floor(sampleRate * duration);
            const impulse = Tone.context.createBuffer(2, length, sampleRate);
            const left = impulse.getChannelData(0);
            const right = impulse.getChannelData(1);

            for (let i = 0; i < length; i++) {
                const time = i / sampleRate;
                const env = Math.exp(-decay * time) * (1 - time / duration);
                const resonance = Math.sin(time * 440 * complexity) * 0.1;
                left[i] = (Math.random() * 2 - 1 + resonance) * env;
                right[i] = (Math.random() * 2 - 1 + resonance) * env;
            }

            // A Convolver buffer replacement is discontinuous while that
            // convolver is audible. Fade to the algorithmic reverb first,
            // replace the silent B convolver, then fade back. The previous
            // implementation ramped to B before replacing B, which made every
            // environment change audible as a pop.
            const transitionTime = 0.08;
            const wasConvolution = this.currentReverbType !== 'default';
            if (wasConvolution) this.reverbFade.fade.rampTo(0, transitionTime, now);
            const swapDelay = wasConvolution ? transitionTime : 0;
            setTimeout(() => {
                try {
                    this.reverbB.buffer = impulse;
                    this.reverbFade.fade.rampTo(1, transitionTime, Tone.now());
                } catch (error) {
                    console.warn('[audio] Reverb transition failed:', error);
                }
            }, swapDelay * 1000);

            this.currentReverbType = type;
        } catch (e) {
            throw new Error(`Failed to set reverb type ${type}: ` + e.message);
        }
    }

    setBpm(bpm) {
        this.bpm = bpm;
        Tone.Transport.bpm.value = bpm;
    }

    setTuning(tuning, scalaData = null, customTuningData = null) {
        this.tuning = tuning;
        this.scalaData = scalaData;
        this.customTuningData = customTuningData;
    }

    async setInstrument(track, type) {
        try {
            if (!this.mixer[track]) return;
            // Ensure audio context is started and worklets are loaded
            await this.init();

            const oldSynth = this.instruments[track];
            let newSynth = null;
            // Task 289: Aggressive voice stealing for mobile/low-tier hardware
            const polyLimit = navigator.userAgent.includes('Mobile') ? 12 : DYNAMIC_POLYPHONY;
            const polyOpts = { maxPolyphony: polyLimit, voiceStealing: 'earliest' };
            
            let isWam = type.startsWith('http');

            if (type.startsWith('sample-')) {
                const sampleId = type.replace('sample-', '');
                const sampleData = window.koechlinState?.samples?.find(s => s.id === sampleId);
                if (sampleData) {
                    const rootPitch = sampleData.root || "C4";
                    newSynth = new Tone.Sampler({
                        urls: { [rootPitch]: sampleData.url },
                        onload: () => {
                            console.log("Sample loaded:", sampleData.name);
                        }
                    });
                    newSynth.trimPoints = { 
                        start: sampleData.trimStart || 0, 
                        end: sampleData.trimEnd !== undefined ? sampleData.trimEnd : 1 
                    };
                    // Store root midi for accurate buffer lookup during trigger
                    newSynth.rootMidi = Tone.Frequency(rootPitch).toMidi();
                }
            }

            if (!newSynth && type.startsWith('wavetable-')) {
                const wtId = type.replace('wavetable-', '');
                const wtData = window.koechlinState?.wavetables?.find(w => w.id === wtId);
                if (wtData && this.workletsLoaded) {
                    newSynth = new Tone.PolySynth(WorkletWavetableVoice, {
                        ...polyOpts,
                        wavetable: wtData
                    });
                }
            }

            // Task 374: Handle Sample Banks (Pitch Zones & Velocity Layers)
            if (type.startsWith('bank-')) {
                const bankId = type.replace('bank-', '');
                const bank = window.koechlinState?.sampleBanks?.find(b => b.id === bankId);
                if (bank) {
                    const urls = {};
                    bank.layers.forEach(layer => {
                        const s = window.koechlinState.samples.find(sample => sample.id === layer.sampleId);
                        if (s) {
                            // Map to root pitch for Tone.Sampler interpolation
                            urls[s.root || "C4"] = s.url;
                        }
                    });
                    newSynth = new Tone.Sampler({
                        urls,
                        onload: () => console.log("Bank loaded:", bank.name)
                    });
                    newSynth.isBank = true;
                    newSynth.bankData = bank;

                    // Custom trigger logic to enforce zones if needed
                    const originalTrigger = newSynth.triggerAttack.bind(newSynth);
                    newSynth.triggerAttack = (note, time, velocity, offset) => {
                        const midi = Tone.Frequency(note).toMidi();
                        const layer = bank.layers.find(l => {
                            const minM = Tone.Frequency(l.minNote || "C0").toMidi();
                            const maxM = Tone.Frequency(l.maxNote || "C8").toMidi();
                            return midi >= minM && midi <= maxM && velocity >= (l.minVel || 0);
                        });
                        if (layer) originalTrigger(note, time, velocity, offset);
                    };
                }
            }

            if (!newSynth && isWam) {
                try {
                    // Task 150, 151 & 287: WAM Registry & Parameter Mapping
                    await Tone.context.addAudioWorkletModule(type);
                    const workletNode = new AudioWorkletNode(Tone.context.rawContext, 'wam-processor');
                    
                    // Task 287: Map parameters from WorkletNode
                    const params = [];
                    workletNode.parameters.forEach((param, name) => {
                        params.push({
                            name,
                            defaultValue: param.defaultValue,
                            minValue: param.minValue,
                            maxValue: param.maxValue
                        });
                    });
                    this.mixer[track].wamParams = params;

                    // Create a Tone.js compatible wrapper
                    newSynth = new Tone.ToneAudioNode();
                    newSynth.worklet = workletNode; // Expose for parameter automation
                    newSynth.connect = (dest) => {
                        let target = dest;
                        while (target && target.input && !(target instanceof window.AudioNode)) {
                            target = target.input;
                        }
                        workletNode.connect(target instanceof window.AudioNode ? target : dest);
                    };
                    newSynth.disconnect = () => workletNode.disconnect();
                    newSynth.triggerAttack = (freq, time, vel) => {
                        const fParam = workletNode.parameters.get('frequency');
                        if (fParam) fParam.setValueAtTime(Tone.Frequency(freq).toFrequency(), Tone.now());
                    }; 
                    newSynth.triggerRelease = () => {};
                    newSynth.triggerAttackRelease = (freq, dur, time, vel) => {
                        this.triggerAttack(freq, time, track, vel);
                    };
                    console.log(`Successfully loaded WAM with ${params.length} parameters.`);
                } catch(e) {
                    console.warn("Failed to load WAM, falling back to default PolySynth", e);
                    isWam = false;
                }
            }

            if (!isWam && MODELED_INSTRUMENTS[type]) {
                newSynth = new ModeledInstrument({
                    context: Tone.context.rawContext,
                    definition: MODELED_INSTRUMENTS[type]
                });
                await newSynth.ready;
            }

            if (!isWam && !newSynth) {
                switch (type) {
                    case 'pluck': 
                        if (this.workletsLoaded) {
                            newSynth = new Tone.PolySynth(WorkletKSVoice, polyOpts);
                        } else {
                            newSynth = new Tone.PolySynth(Tone.Synth, Object.assign({}, polyOpts, MELODY_OPTS));
                        }
                        break;
                    case 'fm': 
                        if (this.workletsLoaded) {
                            newSynth = new Tone.PolySynth(WorkletFMVoice, polyOpts);
                        } else {
                            newSynth = new Tone.PolySynth(Tone.FMSynth, Object.assign({}, polyOpts, { volume: -6 }));
                        }
                        break;
                    case 'modeled-piano':
                        newSynth = new ModeledPiano({
                            context: Tone.context.rawContext,
                            sampleUrl: new URL('./piano.mp3', import.meta.url).href
                        });
                        await newSynth.ready;
                        break;
                    case 'am': newSynth = new Tone.PolySynth(Tone.AMSynth, Object.assign({}, polyOpts, HARMONY_OPTS)); break;
                    case 'sine': newSynth = new Tone.PolySynth(Tone.Synth, Object.assign({}, polyOpts, { oscillator: { type: 'sine' }, volume: -10 })); break;
                    case 'saw': newSynth = new Tone.PolySynth(Tone.Synth, Object.assign({}, polyOpts, BASS_OPTS)); break;
                    case 'sub': newSynth = new Tone.PolySynth(Tone.Synth, Object.assign({}, polyOpts, { oscillator: { type: 'sine' }, envelope: { attack: 0.1, release: 0.5 }, volume: -2 })); break;
                    case 'pad': newSynth = new Tone.PolySynth(Tone.Synth, Object.assign({}, polyOpts, PAD_OPTS)); break;
                    case 'choir': newSynth = new Tone.PolySynth(Tone.AMSynth, Object.assign({}, polyOpts, { oscillator: { type: 'sawtooth' }, volume: -12 })); break;
                    // Physical Modeling Instruments (from Radiance sequencer project)
                    case 'drum-model':
                        newSynth = new Tone.Gain(0.7);
                        newSynth.__track = track;
                        newSynth.physical = true;
                        newSynth.model = PHYSICAL_MODELS.drum_model;
                        newSynth.triggerAttack = (freq, time, velocity) => {
                            this._spawnAdditiveVoice(newSynth, freq, time, velocity, null);
                        };
                        newSynth.triggerAttackRelease = (freq, dur, time, velocity) => {
                            const durSec = Math.max(0.05, Tone.Time(dur).toSeconds());
                            this._spawnAdditiveVoice(newSynth, freq, time, velocity, 0.002 + durSec);
                        };
                        newSynth.triggerRelease = (freq, time) => {
                            this._releaseAdditiveFor(newSynth, freq, time);
                        };
                        break;
                    case 'cymbal':
                        newSynth = new Tone.Gain(0.7);
                        newSynth.__track = track;
                        newSynth.physical = true;
                        newSynth.model = PHYSICAL_MODELS.cymbal;
                        newSynth.triggerAttack = (freq, time, velocity) => {
                            this._spawnAdditiveVoice(newSynth, freq, time, velocity, null);
                        };
                        newSynth.triggerAttackRelease = (freq, dur, time, velocity) => {
                            const durSec = Math.max(0.05, Tone.Time(dur).toSeconds());
                            this._spawnAdditiveVoice(newSynth, freq, time, velocity, 0.002 + durSec);
                        };
                        newSynth.triggerRelease = (freq, time) => {
                            this._releaseAdditiveFor(newSynth, freq, time);
                        };
                        break;
                    case 'tubular-bell':
                    case 'tibetan-bowl':
                    case 'sigismund-bell':
                    case 'wine-glass':
                    case 'church-bell':
                        newSynth = new Tone.Gain(0.8);
                        newSynth.isAdditive = true;
                        newSynth.__track = track;
                        newSynth.model = ADDITIVE_VOICES[type === 'tubular-bell' ? 'tubular_bell' : type.replace(/-/g, '_')];
                        newSynth.triggerAttack = (freq, time, velocity) => {
                            this._spawnAdditiveVoice(newSynth, freq, time, velocity, null);
                        };
                        newSynth.triggerAttackRelease = (freq, dur, time, velocity) => {
                            const durSec = Math.max(0.05, Tone.Time(dur).toSeconds());
                            // Respect note duration: cap the partial tail at attack+duration
                            this._spawnAdditiveVoice(newSynth, freq, time, velocity, 0.005 + durSec);
                        };
                        newSynth.triggerRelease = (freq, time) => {
                            this._releaseAdditiveFor(newSynth, freq, time);
                        };
                        break;
                    case 'shaker':
                        newSynth = new Tone.PolySynth(Tone.NoiseSynth, Object.assign({}, polyOpts, {
                            noise: { type: 'white' },
                            envelope: { attack: 0.002, decay: 0.04, sustain: 0, release: 0.04 },
                            volume: -12
                        }));
                        break;
                    case 'scraper':
                        newSynth = new Tone.PolySynth(Tone.MonoSynth, Object.assign({}, polyOpts, {
                            oscillator: { type: 'sawtooth' },
                            filter: { type: 'bandpass', frequency: 3000, Q: 5 },
                            envelope: { attack: 0.005, decay: 0.08, sustain: 0, release: 0.08 },
                            volume: -8
                        }));
                        break;
                    default: newSynth = new Tone.PolySynth(Tone.Synth, polyOpts); break;
                }
            }

            if (newSynth) {
                if (newSynth.isModeledInstrument && typeof newSynth.setIRMix === 'function') {
                    const savedMix = window.koechlinState?.mixer?.[track]?.irMix;
                    newSynth.setIRMix(savedMix === undefined ? 1 : savedMix);
                }
                if (oldSynth) {
                    const tempGain = new Tone.Gain(1).connect(this.mixer[track].gain);
                    // Attach the fade path before removing the direct path.
                    // Disconnecting first left one render quantum with no
                    // destination and was another source of switch clicks.
                    try {
                        oldSynth.connect(tempGain);
                        oldSynth.disconnect(this.mixer[track].gain);
                    } catch {
                        oldSynth.disconnect();
                        oldSynth.connect(tempGain);
                    }
                    tempGain.gain.rampTo(0, 0.05);
                    setTimeout(() => {
                        if (oldSynth.releaseAll) oldSynth.releaseAll();
                        oldSynth.disconnect();
                        tempGain.dispose();
                    }, 50);
                }
                newSynth.connect(this.mixer[track].gain);
                this.instruments[track] = newSynth;
                newSynth.__instrumentType = type;
                this.instrumentTypes[track] = type;
            }
        } catch (e) {
            throw new Error(`Failed to set instrument ${type} for track ${track}: ` + e.message);
        }
    }

    /**
     * Hydrate the live audio graph from the persisted mixer selections.
     * Mixer controls are rendered from state before audio is allowed to start,
     * so without this pass a refreshed project could display (for example)
     * Flute while the engine still played its constructor default, Koechlin
     * Pluck.
     */
    async syncSelectedInstruments(mixerState = window.koechlinState?.mixer) {
        if (!mixerState) return;
        await this.init();
        for (const track of TrackRegistry.getTrackIds()) {
            const desired = mixerState[track]?.instrument;
            if (!desired || this.instrumentTypes[track] === desired) continue;
            try {
                await this.setInstrument(track, desired);
            } catch (error) {
                console.warn(`[audio] Could not restore ${track} instrument ${desired}:`, error);
            }
        }
    }

    ensureSelectedInstrument(track, mixerState = window.koechlinState?.mixer) {
        const desired = mixerState?.[track]?.instrument;
        if (!desired || this.instrumentTypes[track] === desired) return Promise.resolve();
        return this.setInstrument(track, desired);
    }

    /**
     * Centralized frequency calculation (Remediation 12.12)
     * Handles complex accidentals (G## -> A) and microtonal offsets.
     */
    getFrequency(pitch, tuning = this.tuning, scalaData = this.scalaData, customTuningData = this.customTuningData) {
        if (typeof pitch === 'number') return pitch;
        
        const simplifiedPitch = Note.simplify(pitch);
        const midi = Note.midi(simplifiedPitch);
        
        if (tuning === '12tet' || !midi) {
            // Always return a numeric Hz so consumers (additive partials, worklets,
            // mixers) never multiply a note-name string into NaN (Phase 84).
            return numericHz(simplifiedPitch);
        }

        const referenceMidi = 60; // C4
        const diff = midi - referenceMidi;
        const referenceFreq = Tone.Frequency(referenceMidi, "midi").toFrequency();
        
        let freq;
        if (tuning === 'scala' && scalaData) {
            const count = scalaData.count;
            const octave = Math.floor(diff / count);
            const degree = ((diff % count) + count) % count;
            const cents = scalaData.degrees[degree] + (octave * scalaData.octaveCents);
            freq = referenceFreq * Math.pow(2, cents / 1200);
        } else if (['just', 'pythagorean', 'pelog', 'javanese', 'peruvian', 'custom', 'mothra', 'dorias', 'rast', 'mohajira', 'otonal'].includes(tuning)) {
            let detune = 0;
            const pc = ((midi % 12) + 12) % 12;
            if (tuning === 'custom' && customTuningData) {
                detune = customTuningData[pc]?.cents || 0;
            } else if (tuning === 'mothra') {
                const mothraCents = [0, 120, 240, 360, 480, 600, 720, 840, 960, 1080, 1150, 1180];
                detune = mothraCents[pc] - (pc * 100);
            } else if (tuning === 'dorias') {
                const doriasCents = [0, 50, 110, 498, 702, 750, 810, 1200, 1220, 1250, 1310, 1698 % 1200];
                detune = doriasCents[pc] - (pc * 100);
            } else if (tuning === 'rast') {
                const deviations = [0, 0, 0, 0, -50, 0, 0, 0, 0, 0, 0, -50];
                detune = deviations[pc];
            } else if (tuning === 'mohajira') {
                const deviations = [0, 0, 0, -20, 0, 0, 0, 0, -20, 0, -20, 0];
                detune = deviations[pc];
            } else if (tuning === 'otonal') {
                const otonalCents = [0, 0, 204, 0, 386, 0, 551, 702, 0, 841, 969, 1088];
                detune = otonalCents[pc] - (pc * 100);
            } else if (tuning === 'just') {
                const deviations = [0, -29, 4, 16, -14, -2, -31, 2, 14, -16, 18, -12];
                detune = deviations[pc];
            } else if (tuning === 'pythagorean') {
                const pythDev = [0, 14, -4, 10, -6, 8, -10, 2, 16, -2, 12, -8];
                detune = pythDev[pc];
            } else if (tuning === 'pelog') {
                const pelogMap = {0: 0, 1: 120, 3: 310, 7: 710, 8: 820}; 
                detune = pelogMap[pc] !== undefined ? pelogMap[pc] - (pc * 100) : 50;
            } else if (tuning === 'javanese') {
                const slendro = [0, 240, 480, 720, 960]; 
                const deg = Math.floor(pc / (12/5));
                detune = slendro[deg % 5] - (pc * 100);
            } else if (tuning === 'peruvian') {
                const peru = [0, 316, 498, 702, 1018];
                const deg = Math.floor(pc / (12/5));
                detune = peru[deg % 5] - (pc * 100);
            }
            freq = Tone.Frequency(simplifiedPitch).toFrequency() * Math.pow(2, detune / 1200);
        } else if (tuning === '31tet') {
            const steps31 = [0, 2, 5, 8, 10, 13, 15, 18, 21, 23, 26, 28];
            const diff = midi - referenceMidi;
            const pc = ((diff % 12) + 12) % 12;
            const oct = Math.floor(diff / 12);
            freq = referenceFreq * Math.pow(2, (oct * 31 + steps31[pc]) / 31);
        } else if (tuning === '53tet') {
            const steps53 = [0, 5, 9, 14, 18, 22, 27, 31, 36, 40, 45, 49];
            const diff = midi - referenceMidi;
            const pc = ((diff % 12) + 12) % 12;
            const oct = Math.floor(diff / 12);
            freq = referenceFreq * Math.pow(2, (oct * 53 + steps53[pc]) / 53);
        }
        if (typeof freq === 'number' && isFinite(freq)) return freq;
        return numericHz(simplifiedPitch);
    }

    // === Phase 84: Additive voice manager (bell / bowl / glass realism) ===
    _spawnAdditiveVoice(note, freq, time, velocity, forceCutoff) {
        const track = note.__track || 'harmony';
        const model = note.model;
        if (!model || !model.partials) return null;
        const ac = Tone.context.rawContext;

        const freqNum = safeFreq(freq, note.model ? note.model.name || 'additive' : 'additive', freq);
        if (!freqNum) return null;

        const acTime = Tone.Time(time).toSeconds();
        const vel = Math.min(1, Math.max(0, (typeof velocity === 'number' && isFinite(velocity)) ? velocity : 1));
        const velAmp = Math.max(0.0001, vel) * 0.28;
        // Strike → brightness: stronger attacks emphasize upper partials (metallic/bell body)
        const strikeBright = 0.45 + 0.55 * vel;

        const voices = this._additiveVoices[track] || (this._additiveVoices[track] = []);
        // Polyphony cap — steal the oldest voice rather than spawning unbounded.
        while (voices.length >= this._additiveVoiceCap) {
            const oldest = voices.shift();
            this._stopAdditiveVoice(oldest, acTime, 0.03);
        }

        const oscs = [];
        const audioTarget = note?.input || note?.output || note;
        if (!audioTarget || typeof audioTarget.connect !== 'function') {
            console.warn(`[audio] ${model.name || 'physical model'} has no native output target`);
            return null;
        }
        for (const p of model.partials) {
            try {
                const osc = ac.createOscillator();
                const gain = ac.createGain();
                osc.type = p.type || 'sine';
                const f = Math.max(0.1, freqNum * (p.ratio || 1));
                osc.frequency.setValueAtTime(f, acTime);
                // Physical drums/cymbals: pitch-droop across the body response
                if (p.droop) {
                    osc.frequency.exponentialRampToValueAtTime(Math.max(0.5, f * (1 - p.droop)), acTime + (p.decay || 0.3) * 0.5);
                }
                const amp = Math.max(0.0002, (p.amplitude || 0.5) * velAmp * (p.ratio > 1 ? strikeBright : 1));
                const attack = (typeof p.attack === 'number') ? p.attack : 0.005;
                const naturalStop = Math.max(0.05, (p.decay || 0.5) * 0.6) + attack;
                // Respect an explicit note duration: cap the tail if the note is short.
                const stopTime = forceCutoff ? Math.min(forceCutoff, naturalStop) : naturalStop;
                gain.gain.setValueAtTime(0.0001, acTime);
                gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, amp), acTime + attack);
                gain.gain.exponentialRampToValueAtTime(0.0001, acTime + stopTime);
                osc.connect(gain);
                gain.connect(audioTarget);
                osc.start(acTime);
                osc.stop(acTime + stopTime);
                osc._stopAt = acTime + stopTime;
                oscs.push({
                    osc,
                    gain,
                    amp,
                    attack,
                    startTime: acTime,
                    stopTime: acTime + stopTime
                });
            } catch (err) {
                console.warn('physical partial spawn failed:', err);
            }
        }
        // Optional noise component (beater transient / plate air)
        if (model.noise && model.noise.decay) {
            try {
                const noise = ac.createBufferSource();
                const gain = ac.createGain();
                const nBuf = ac.createBuffer(1, Math.ceil((model.noise.decay + 0.1) * ac.sampleRate), ac.sampleRate);
                const data = nBuf.getChannelData(0);
                for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
                noise.buffer = nBuf;
                if (model.noise.color) noise.type = model.noise.color;
                const nAmp = Math.max(0.0002, (model.noise.amplitude || 0.4) * velAmp * 1.5);
                gain.gain.setValueAtTime(Math.max(0.0002, nAmp), acTime);
                gain.gain.exponentialRampToValueAtTime(0.0001, acTime + model.noise.decay);
                noise.connect(gain);
                gain.connect(audioTarget);
                noise.start(acTime);
                const nStop = acTime + model.noise.decay;
                noise.stop(nStop);
                oscs.push({
                    osc: noise,
                    gain,
                    amp: nAmp,
                    attack: 0,
                    startTime: acTime,
                    stopTime: nStop
                });
            } catch (err) {
                console.warn('physical noise burst failed:', err);
            }
        }
        if (!oscs.length) return null;
        const voice = { track, freq: freqNum, oscs, endTime: Math.max.apply(Math, oscs.map(o => o.stopTime)), released: false };
        voices.push(voice);
        return voice;
    }

    _stopAdditiveVoice(voice, time, ramp = 0.08) {
        if (!voice || voice.released) return;
        voice.released = true;
        const acTime = Tone.Time(time).toSeconds();
        const releaseTime = Math.max(acTime + 0.025, Math.min(acTime + Math.max(0.04, ramp), voice.endTime));
        voice.oscs.forEach(({ osc, gain, amp, attack, startTime, stopTime }) => {
            try {
                const elapsed = acTime - startTime;
                let currentLevel = 0.0001;
                if (elapsed > 0) {
                    if (attack > 0 && elapsed < attack) {
                        currentLevel = Math.max(0.0001, amp * (elapsed / attack));
                    } else {
                        const decaySpan = Math.max(0.001, stopTime - startTime - attack);
                        const decayProgress = Math.min(1, Math.max(0, (elapsed - attack) / decaySpan));
                        currentLevel = Math.max(0.0001, amp * Math.pow(0.0001 / Math.max(0.0001, amp), decayProgress));
                    }
                }
                gain.gain.cancelScheduledValues(acTime);
                // AudioParam.value does not include scheduled envelope events;
                // reading it here could jump a ringing partial to its base
                // value and create a sharp click.
                gain.gain.setValueAtTime(currentLevel, acTime);
                gain.gain.exponentialRampToValueAtTime(0.0001, releaseTime);
                if (osc._stopAt && releaseTime < osc._stopAt) {
                    osc.stop(releaseTime + 0.02);
                }
                const env = gain.gain;
                setTimeout(() => { try { osc.disconnect(); env.disconnect(); } catch (e) {} }, (ramp + 0.15) * 1000);
            } catch (e) {}
        });
        this._pruneAdditiveVoice(voice);
    }

    _releaseAdditiveFor(note, freq, time) {
        const track = note.__track || 'harmony';
        const voices = this._additiveVoices[track];
        if (!voices || !voices.length) return;
        const freqNum = numericHz(freq);
        if (typeof freqNum === 'number' && isFinite(freqNum) && freqNum > 0) {
            const match = voices.filter(v => !v.released)
                .sort((a, b) => b.endTime - a.endTime)
                .find(v => Math.abs(v.freq - freqNum) <= 0.5);
            if (match) return this._stopAdditiveVoice(match, time);
        }
        // Fallback: release the most recent unreleased voice on this track.
        const latest = voices.filter(v => !v.released).sort((a, b) => b.endTime - a.endTime)[0];
        if (latest) this._stopAdditiveVoice(latest, time);
    }

    _pruneAdditiveVoice(voice) {
        const arr = this._additiveVoices[voice.track];
        if (!arr) return;
        const i = arr.indexOf(voice);
        if (i !== -1) arr.splice(i, 1);
    }

    triggerAttack(note, time, type = 'melody', velocity = 1, metadata = {}) {
        try {
            if (note === null || note === undefined || (typeof note === 'number' && isNaN(note))) return;
            
            // Task 402: MPE Pitch Bend - apply per-note detune before frequency calculation
            if (metadata.pitch_bend !== undefined && metadata.pitch_bend !== 0) {
                const semitones = metadata.pitch_bend * 2; // ±2 semitone range
                const centsOffset = semitones * 100;
                const synth = this.instruments[type];
                if (synth && synth.set) {
                    synth.set({ detune: centsOffset });
                }
            }

            // Task 330: Binaural Inheritance Logic
            const spatial = metadata.spatialOverride || metadata.spatial;
            if (spatial && spatial.enabled && this.mixer[type]) {
                const chan = this.mixer[type];
                chan.panner.positionX.setValueAtTime(spatial.x || 0, time);
                chan.panner.positionY.setValueAtTime(spatial.y || 0, time);
                chan.panner.positionZ.setValueAtTime(spatial.z || 0, time);
            }

            const freq = this.getFrequency(note);

            if (type === 'drums') {
                const pitch = typeof note === 'number' ? note : Tone.Frequency(note).toMidi();
                if (pitch === 36) this.kick.triggerAttackRelease("C1", "8n", time, velocity);
                else if (pitch === 38) this.snare.triggerAttack(time, velocity);
                else if (pitch === 42) this.hihat.triggerAttack(time, velocity);
                else if (pitch === 44) this.hihat.triggerAttack(time, velocity, 0.8);
                else if (pitch === 49) this.snare.triggerAttack(time, velocity * 0.5);
                return;
            }

            // Additive instruments — direct handling
            const additiveInst = this.instruments[type];
            if (additiveInst && additiveInst.isAdditive) {
                additiveInst.triggerAttack(freq, time, velocity);
                return;
            }

            let synthType = type;
            const synth = this.instruments[synthType] || this.instruments.harmony || this.instruments.melody;
            if (synth) {
                // Task 339.2: Per-note automation support
                const detuneVal = (velocity - 0.5) * 20;

                if (synth instanceof Tone.PolySynth) {
                    // Automate morph on individual voices if they support it
                    if (metadata.wavetableMorph !== undefined) {
                        synth.voices.forEach(voice => {
                            if (voice.morph) {
                                voice.morph.setValueAtTime(metadata.wavetableMorph, time);
                            }
                        });
                    }
                    synth.set({ detune: detuneVal });
                }

                // Task 241: Respect trim points for samples
                if (synth instanceof Tone.Sampler && synth.trimPoints) {
                    const midi = Tone.Frequency(note).toMidi();
                    // Attempt to find the specific buffer being utilized
                    // Tone.Sampler stores buffers in an internal _buffers map (ToneAudioBuffers)
                    let buffer = synth._buffers.get(midi);
                    if (!buffer && synth.rootMidi) buffer = synth._buffers.get(synth.rootMidi);
                    
                    if (buffer && buffer.duration) {
                        const duration = buffer.duration;
                        const offset = (synth.trimPoints.start || 0) * duration;
                        synth.triggerAttack(freq, time, velocity, offset);
                        return;
                    }
                }
                
                synth.triggerAttack(freq, time, velocity);
            }
        } catch (e) {
            console.error(`Failed to triggerAttack ${note}: ` + e.message);
        }
    }

    triggerRelease(note, time, type = 'melody') {
        try {
            if (note === null || note === undefined || (typeof note === 'number' && isNaN(note))) return;
            
            if (type === 'drums') return;

            const freq = this.getFrequency(note);
            let synthType = type;
            const synth = this.instruments[synthType] || this.instruments.harmony || this.instruments.melody;
            if (synth) {
                synth.triggerRelease(freq, time);
            }
        } catch (e) {
            console.error(`Failed to triggerRelease ${note}: ` + e.message);
        }
    }

    playNote(note, duration, time, type = 'melody', velocity = 1, metadata = {}) {
        try {
            if (note === null || note === undefined || (typeof note === 'number' && isNaN(note))) return;
            
            // Task 330: Binaural Inheritance Logic
            const spatial = metadata.spatialOverride || metadata.spatial;
            if (spatial && spatial.enabled && this.mixer[type]) {
                const chan = this.mixer[type];
                chan.panner.positionX.setValueAtTime(spatial.x || 0, time);
                chan.panner.positionY.setValueAtTime(spatial.y || 0, time);
                chan.panner.positionZ.setValueAtTime(spatial.z || 0, time);
            }

            // Task 32: Enhanced Instrumental Response Jitter & Instrumental Lag
            let jitter = 0;
            if (type === 'bass') jitter = 0.02 + Math.random() * 0.03; // Heavier strings take longer to speak
            else if (type === 'pad') jitter = 0.05 + Math.random() * 0.1; // Slow pads
            else if (type === 'melody') jitter = Math.random() * 0.005; 
            else if (type === 'harmony') jitter = 0.01 + Math.random() * 0.01;
            
            const scheduledTime = time + jitter;

            const freq = this.getFrequency(note);

            if (type === 'drums') {
                const pitch = typeof note === 'number' ? note : Tone.Frequency(note).toMidi();
                if (pitch === 36) this.kick.triggerAttackRelease("C1", "8n", scheduledTime, velocity);
                else if (pitch === 38) this.snare.triggerAttackRelease("8n", scheduledTime, velocity);
                else if (pitch === 42) this.hihat.triggerAttackRelease("16n", scheduledTime, velocity);
                else if (pitch === 44) this.hihat.triggerAttackRelease("8n", scheduledTime, velocity);
                else if (pitch === 49) this.snare.triggerAttackRelease("32n", scheduledTime, velocity * 0.5);
                return;
            }

            // Additive instruments — direct handling
            const additiveInst = this.instruments[type];
            if (additiveInst && additiveInst.isAdditive) {
                additiveInst.triggerAttackRelease(freq, duration, scheduledTime, velocity);
                return;
            }

            let synthType = type;
            const synth = this.instruments[synthType] || this.instruments.harmony || this.instruments.melody;
            if (synth) {
                if (synthType !== 'drums' && velocity > 0) {
                    const detuneVal = (velocity - 0.5) * 20;
                    if (synth instanceof Tone.PolySynth) {
                        if (metadata.wavetableMorph !== undefined) {
                            synth.voices.forEach(voice => {
                                if (voice.morph) {
                                    voice.morph.setValueAtTime(metadata.wavetableMorph, scheduledTime);
                                }
                            });
                        }
                        synth.set({ detune: detuneVal });
                    }
                }

                // Task 241: Respect trim points for samples in playback
                if (synth instanceof Tone.Sampler && synth.trimPoints) {
                    const midi = Tone.Frequency(note).toMidi();
                    let buffer = synth._buffers.get(midi);
                    if (!buffer && synth.rootMidi) buffer = synth._buffers.get(synth.rootMidi);
                    
                    if (buffer && buffer.duration) {
                        const fullDuration = buffer.duration;
                        const offset = (synth.trimPoints.start || 0) * fullDuration;
                        synth.triggerAttackRelease(freq, duration, scheduledTime, velocity, offset);
                        return;
                    }
                }

                synth.triggerAttackRelease(freq, duration, scheduledTime, velocity);
            }
        } catch (e) {
            console.error(`Failed to play note ${note} of type ${type}: ` + e.message);
        }
    }

    async stopAll() {
        // 20ms fade-out trigger (Remediation 12.22)
        const now = Tone.now();
        this.masterVCA.gain.rampTo(0, 0.02, now);
        
        setTimeout(() => {
            Object.values(this.instruments).forEach(inst => {
                if (typeof inst.releaseAll === 'function') inst.releaseAll();
            });
        }, 25);
        // Release any active additive (bell/bowl) voices bound to their tracks
        Object.keys(this._additiveVoices).forEach(track => {
            (this._additiveVoices[track] || []).slice().forEach(v => this._stopAdditiveVoice(v, Tone.now(), 0.1));
        });
    }

    fadeIn() {
        this.masterVCA.gain.rampTo(1, 0.05, Tone.now());
    }

    async playPreRoll(beats = 4) {
        return new Promise(resolve => {
            const beatDur = 60 / this.bpm;
            const now = Tone.now();
            for (let i = 0; i < beats; i++) {
                const time = now + i * beatDur;
                const pitch = i === 0 ? "C5" : "C4"; // higher tick on downbeat
                this.metronome.triggerAttackRelease(pitch, "16n", time);
            }
            setTimeout(resolve, beats * beatDur * 1000);
        });
    }



    updateMixer(track, settings) {
        const chan = this.mixer[track];
        if (!chan) return;
        // Task 65/288: Updated 3D Spatial Mixing (X, Y, Z)
        if (settings.volume !== undefined) chan.gain.gain.rampTo(settings.volume, 0.05);
        
        // Scale normalized -1..1 values to audible space units
        const scale = 5;
        if (settings.pan !== undefined) chan.panner.positionX.rampTo(settings.pan * scale, 0.1);
        if (settings.dist !== undefined) chan.panner.positionZ.rampTo(settings.dist * scale, 0.1);
        if (settings.height !== undefined) chan.panner.positionY.rampTo(settings.height * scale, 0.1);
        
        if (settings.eq) {
            if (settings.eq.low !== undefined) chan.eq.low.value = settings.eq.low;
            if (settings.eq.mid !== undefined) chan.eq.mid.value = settings.eq.mid;
            if (settings.eq.high !== undefined) chan.eq.high.value = settings.eq.high;
        }
    }

    setInstrumentIRMix(track, value) {
        const instrument = this.instruments[track];
        if (!instrument?.isModeledInstrument || typeof instrument.setIRMix !== 'function') return null;
        return instrument.setIRMix(value);
    }

    // Offline Render (Remediation 12.15/12.18) & Task 149 (Chunking for stability)
    // Optimized playback buffer
    updatePlaybackBuffer(notes) {
        if (!this.playbackBuffer || this.playbackBuffer.length < notes.length * 5) {
            this.playbackBuffer = new Float32Array(Math.max(1024, notes.length * 5 * 2));
        }
        for (let i = 0; i < notes.length; i++) {
            const n = notes[i];
            const baseIdx = i * 5;
            // Phase 65: Use ticks for buffer
            const tickPos = n.ticks !== undefined ? n.ticks : (n.step * TICKS_PER_STEP);
            const tickDur = n.durationTicks !== undefined ? n.durationTicks : (n.duration * TICKS_PER_STEP);
            
            this.playbackBuffer[baseIdx] = tickPos / TICKS_PER_STEP; // Keep as virtual steps for buffer compat or update worker
            this.playbackBuffer[baseIdx + 1] = tickDur / TICKS_PER_STEP;
            this.playbackBuffer[baseIdx + 2] = Tone.Frequency(n.pitch).toMidi() || 0;
            this.playbackBuffer[baseIdx + 3] = n.velocity || 1;
            const typeMap = { 'melody': 0, 'harmony': 1, 'bass': 2, 'pad': 3, 'rhythm': 4, 'drums': 5, 'soprano': 6, 'alto': 7, 'tenor': 8, 'harmony_bass': 9 };
            this.playbackBuffer[baseIdx + 4] = typeMap[n.type] ?? 0;
        }
        this.playbackCount = notes.length;
    }

    async renderOffline(notes, bpm, tuning = this.tuning, scalaData = this.scalaData, customTuningData = this.customTuningData, metadata = {}) {
        const stepTime = 60 / bpm / 4; 
        const maxStep = notes.length > 0 ? notes.reduce((max, n) => Math.max(max, n.step + n.duration), 0) : 0;
        const totalDuration = Math.max(1, maxStep * stepTime + 2); 
        
        // Chunk rendering to prevent memory crashes on long tracks
        const CHUNK_SIZE = 30; // 30 seconds per chunk
        const chunks = [];
        
        for (let chunkStart = 0; chunkStart < totalDuration; chunkStart += CHUNK_SIZE) {
            const chunkEnd = Math.min(totalDuration, chunkStart + CHUNK_SIZE);
            const duration = chunkEnd - chunkStart;
            
            // Extend duration slightly for reverb tail if it's the last chunk, else we rely on overlap (simplified here)
            const buffer = await Tone.Offline(async () => {
                const reverb = new Tone.Reverb(REVERB_OPTS).toDestination();
                const comp = new Tone.Compressor(COMPRESSOR_OPTS).connect(reverb);
                
                const createPoly = (type, opts) => {
                    const s = new Tone.PolySynth(type, { maxPolyphony: DYNAMIC_POLYPHONY }).connect(comp);
                    if (opts) s.set(opts);
                    return s;
                };

                const kick = new Tone.MembraneSynth(DRUM_OPTS.kick).connect(comp);
                const snare = new Tone.NoiseSynth(DRUM_OPTS.snare).connect(comp);
                const hihat = new Tone.MetalSynth(DRUM_OPTS.hihat).connect(comp);
                const offlineByTrack = {};

                // Construct a deterministic Tone fallback for non-modeled
                // instruments, while modeled tracks use the same partial model
                // selected by the live engine below.
                const createOfflineTrack = (track) => {
                    if (offlineByTrack[track]) return offlineByTrack[track];
                    const selected = this.mixer[track]?.instrument;
                    let synth;
                    switch (selected) {
                        case 'am':
                        case 'choir':
                            synth = createPoly(Tone.AMSynth, selected === 'choir'
                                ? { ...HARMONY_OPTS, oscillator: { type: 'sawtooth' }, volume: -12 }
                                : HARMONY_OPTS);
                            break;
                        case 'fm':
                            synth = createPoly(Tone.FMSynth, { ...MELODY_OPTS, volume: -6 });
                            break;
                        case 'saw':
                            synth = createPoly(Tone.Synth, BASS_OPTS);
                            break;
                        case 'sub':
                            synth = createPoly(Tone.Synth, { oscillator: { type: 'sine' }, envelope: { attack: 0.1, release: 0.5 }, volume: -2 });
                            break;
                        case 'pad':
                            synth = createPoly(Tone.Synth, PAD_OPTS);
                            break;
                        case 'sine':
                            synth = createPoly(Tone.Synth, { oscillator: { type: 'sine' }, volume: -10 });
                            break;
                        case 'pluck':
                            synth = createPoly(Tone.Synth, MELODY_OPTS);
                            break;
                        case 'modeled-piano': {
                            // Reuse the decoded live sample when available.
                            // OfflineAudioContext cannot fetch during the
                            // synchronous note scheduling pass, so projects
                            // whose piano has not been loaded yet receive the
                            // existing deterministic synth fallback.
                            const livePiano = this.instruments[track];
                            if (livePiano?.isModeledPiano && livePiano.buffer) {
                                synth = new ModeledPiano({
                                    context: Tone.context.rawContext,
                                    buffer: livePiano.buffer
                                }).connect(comp);
                            } else {
                                synth = createPoly(Tone.Synth, MELODY_OPTS);
                            }
                            break;
                        }
                        default:
                            synth = createPoly(
                                ['soprano', 'alto', 'tenor', 'harmony_bass'].includes(track) ? Tone.AMSynth : Tone.Synth,
                                ['soprano', 'alto', 'tenor', 'harmony_bass'].includes(track) ? HARMONY_OPTS : MELODY_OPTS
                            );
                    }
                    offlineByTrack[track] = synth;
                    return synth;
                };

                // Route by track to the same modeled instrument the live engine uses.
                const modeledGain = new WeakMap();
                const synthFor = (track) => {
                    if (track === 'drums') return null;
                    const liveInst = this.instruments[track];
                    if (liveInst && (liveInst.isAdditive || liveInst.physical) && liveInst.model) {
                        let g = modeledGain.get(liveInst);
                        if (!g) {
                            g = new Tone.Gain(0.7).connect(comp);
                            g.__track = track;
                            g.model = liveInst.model;
                            g.triggerAttackRelease = (freq, dur, time, vel) => {
                                const d = Math.max(0.05, Tone.Time(dur).toSeconds());
                                this._spawnAdditiveVoice(g, freq, time, vel, 0.002 + d);
                            };
                            g.triggerAttack = (freq, time, vel) => this._spawnAdditiveVoice(g, freq, time, vel, null);
                            modeledGain.set(liveInst, g);
                        }
                        return g;
                    }
                    return createOfflineTrack(track);
                };

                // Reset shared additive voice registry for a clean offline pass
                const savedVoices = this._additiveVoices;
                this._additiveVoices = {};

                notes.forEach(n => {
                    const time = n.step * stepTime;
                    // Only schedule notes that start in this chunk or overlap into it
                    if (time + (n.duration * stepTime) > chunkStart && time < chunkEnd) {
                        const localTime = Math.max(0, time - chunkStart);
                        const dur = Math.max(0.01, n.duration * stepTime);
                        const vel = n.velocity || 1;
                        
                        try {
                            const noteTuning = n.tuningOverride || tuning;
                            const freq = this.getFrequency(n.pitch, noteTuning, scalaData, customTuningData);
                            const target = synthFor(n.type);
                            if (n.type === 'drums') {
                                const m = Tone.Frequency(n.pitch).toMidi();
                                if (m === 36) kick.triggerAttackRelease("C1", "8n", localTime, vel);
                                else if (m === 38) snare.triggerAttackRelease("8n", localTime, vel);
                                else if (m === 42) hihat.triggerAttackRelease("16n", localTime, vel);
                            } else if (target) {
                                target.triggerAttackRelease(freq, dur, localTime, vel);
                            }
                        } catch(e) {
                            console.warn(`Render issue on ${n.type}:`, e.message);
                        }
                    }
                });

                // Dispose offline-launched physical voices inside the offline context
                Object.keys(this._additiveVoices).forEach(tk => {
                    (this._additiveVoices[tk] || []).slice().forEach(v => this._stopAdditiveVoice(v, Tone.now(), 0.05));
                });
                this._additiveVoices = savedVoices;

                await reverb.ready;
            }, duration + (chunkEnd === totalDuration ? 2 : 0)); // Extra tail for the final chunk
            
            chunks.push(buffer);
        }

        // Concatenate buffers
        const finalLength = chunks.reduce((acc, buf) => acc + buf.length, 0);
        const finalBuffer = Tone.context.createBuffer(2, finalLength, Tone.context.sampleRate);
        let offset = 0;
        for (const buf of chunks) {
            finalBuffer.copyToChannel(buf.getChannelData(0), 0, offset);
            finalBuffer.copyToChannel(buf.numberOfChannels > 1 ? buf.getChannelData(1) : buf.getChannelData(0), 1, offset);
            offset += buf.length;
        }

        return audioBufferToWav(finalBuffer, metadata);
    }
}

export const audioEngine = new AudioEngine();
