import * as Tone from 'tone';

const ROOT_MIDI = 60;

const ATTACHED_ASSET_ROOT = './assets/instruments/attached/';
const attachedAsset = (filename) => `${ATTACHED_ASSET_ROOT}${filename}`;
const inferModeledKind = (definition = {}) => {
    if (definition.kind) return definition.kind;

    // Imported instrument definitions may omit `kind`. Keep string
    // instruments from falling through to the woodwind renderer: that
    // fallback is why an otherwise valid ukulele can sound like a reed.
    const label = String(definition.label || '').toLowerCase();
    if (/(?:ukulele|ukelele|guitar|banjo|mandolin|harp|plucked)/.test(label)) {
        return 'plucked';
    }
    if (definition.sampleUrl) return 'sample';
    return 'woodwind';
};
const pluckedPreset = (label, filename, profile = {}) => ({
    label,
    kind: 'plucked',
    irUrl: attachedAsset(filename),
    profile: {
        attack: 0.02,
        release: 0.8,
        brightness: 1800,
        sawMix: 0.2,
        highpass: 60,
        ...profile
    }
});
const bowedPreset = (label, filename, profile = {}) => ({
    label,
    kind: 'bowed',
    irUrl: attachedAsset(filename),
    profile: {
        attack: 0.35,
        release: 0.9,
        brightness: 1600,
        vibratoRate: 5.5,
        vibratoDepth: 15,
        subGain: 0.14,
        bowNoise: 0.34,
        ...profile
    }
});
const bowedSectionPreset = (label, filename, profile = {}) => ({
    label,
    kind: 'bowed-section',
    irUrl: attachedAsset(filename),
    profile: {
        attack: 0.3,
        release: 0.8,
        brightness: 2000,
        vibratoRate: 5.5,
        vibratoDepth: 15,
        subGain: 0.2,
        bowNoise: 0.2,
        players: 10,
        ...profile
    }
});
const harmonicaPreset = (label, filename, profile = {}) => ({
    label,
    kind: 'harmonica',
    irUrl: attachedAsset(filename),
    profile: {
        attack: 0.02,
        release: 0.1,
        brightness: 4500,
        vibratoRate: 5,
        vibratoDepth: 2,
        subGain: 0.2,
        air: 0.15,
        ...profile
    }
});

export const MODELED_INSTRUMENTS = {
    'modeled-acoustic-guitar': {
        label: 'Acoustic Guitar',
        kind: 'sample',
        sampleUrl: './assets/instruments/guitar.mp3'
    },
    'modeled-electric-guitar': {
        label: 'Electric Guitar',
        kind: 'sample',
        sampleUrl: './assets/instruments/eguitar.mp3'
    },
    'modeled-strings': {
        label: 'Modeled Strings',
        kind: 'strings',
        irUrl: './assets/instruments/SYMPHONIC.mp3',
        profile: {
            attack: 0.3,
            release: 0.8,
            brightness: 2000,
            vibratoRate: 5.5,
            vibratoDepth: 15,
            subGain: 0.15,
            bowNoise: 0.2,
            players: 14
        }
    },
    'modeled-flute': {
        label: 'Modeled Flute',
        kind: 'flute',
        irUrl: './assets/instruments/FLUTE_ROSEWOOD.mp3'
    },
    'modeled-flute-bamboo': {
        label: 'Flute · Bamboo',
        kind: 'flute',
        irUrl: './assets/instruments/FLUTE_BAMBOO.mp3'
    },
    'modeled-flute-silver': {
        label: 'Flute · Silver',
        kind: 'flute',
        irUrl: './assets/instruments/FLUTE_SILVER.mp3'
    },
    'modeled-flute-ceramic': {
        label: 'Flute · Ceramic',
        kind: 'flute',
        irUrl: './assets/instruments/FLUTE_CERAMIC.mp3'
    },
    'modeled-bassoon': {
        label: 'Bassoon Section',
        kind: 'woodwind',
        preset: 'bassoon',
        irUrl: './assets/instruments/bassoon_ir.mp3'
    },
    'modeled-clarinet': {
        label: 'Clarinet Section',
        kind: 'woodwind',
        preset: 'clarinet',
        irUrl: './assets/instruments/clarinet_ir.mp3'
    },
    'modeled-oboe': {
        label: 'Oboe Section',
        kind: 'woodwind',
        preset: 'oboe',
        irUrl: './assets/instruments/oboe_ir.mp3'
    },
    'modeled-cor-anglais': {
        label: 'Cor Anglais Section',
        kind: 'woodwind',
        preset: 'coranglais',
        irUrl: './assets/instruments/cor_anglais_ir.mp3'
    },
    // Instruments imported from the attached RaymondDukes706 projects.
    // The small body captures are used as convolution resonators while the
    // voice profiles below preserve the source projects' synthesis character.
    'modeled-ukulele-synth': pluckedPreset('Ukulele · Koa Synth', 'KOA_BODY.mp3', { attack: 0.015, release: 0.4, brightness: 3000, sawMix: 0.16, highpass: 120 }),
    'modeled-ukulele-teak': pluckedPreset('Ukulele · Teak', 'TEAK_BODY.mp3', { attack: 0.015, release: 0.4, brightness: 2900, sawMix: 0.16, highpass: 120 }),
    'modeled-ukulele-gourd': pluckedPreset('Ukulele · Gourd', 'GOURD.mp3', { attack: 0.015, release: 0.42, brightness: 2700, sawMix: 0.14, highpass: 120 }),
    'modeled-ukulele-mahogany': pluckedPreset('Ukulele · Mahogany', 'MAHOGANY_BODY.mp3', { attack: 0.015, release: 0.42, brightness: 2500, sawMix: 0.14, highpass: 120 }),
    'modeled-ukulele-spruce': pluckedPreset('Ukulele · Spruce', 'SPRUCE_TOP.mp3', { attack: 0.015, release: 0.38, brightness: 3300, sawMix: 0.18, highpass: 120 }),

    'modeled-cello': bowedPreset('Cello · Montagnana', 'CELLO_MONTAGNANA.mp3', { attack: 0.4, brightness: 1200, subGain: 0.15, bowNoise: 0.4 }),
    'modeled-cello-stradivari': bowedPreset('Cello · Stradivari', 'CELLO_STRADIVARI.mp3', { attack: 0.4, brightness: 1300, subGain: 0.15, bowNoise: 0.4 }),
    'modeled-cello-goffriller': bowedPreset('Cello · Goffriller', 'CELLO_GOFFRILLER.mp3', { attack: 0.4, brightness: 1150, subGain: 0.15, bowNoise: 0.4 }),
    'modeled-cello-amati': bowedPreset('Cello · Amati', 'CELLO_AMATI.mp3', { attack: 0.4, brightness: 1100, subGain: 0.15, bowNoise: 0.4 }),

    'modeled-violin': bowedPreset('Violin · Guarneri', 'GUARNERI.mp3', { attack: 0.3, release: 0.8, brightness: 2000, subGain: 0.12 }),
    'modeled-violin-stradivarius': bowedPreset('Violin · Stradivarius', 'Stradivarius-c.wav', { attack: 0.3, release: 0.8, brightness: 2100, subGain: 0.12 }),
    'modeled-violin-calcani': bowedPreset('Violin · Calcani', 'CALCANI.wav', { attack: 0.3, release: 0.8, brightness: 1950, subGain: 0.12 }),
    'modeled-violin-klotz': bowedPreset('Violin · Klotz', 'KLOTZ.wav', { attack: 0.3, release: 0.8, brightness: 1850, subGain: 0.12 }),
    'modeled-violin-langhof': bowedPreset('Violin · Langhof', 'LANGHOF.wav', { attack: 0.3, release: 0.8, brightness: 1900, subGain: 0.12 }),
    'modeled-violin-guadagnini': bowedPreset('Violin · Guadagnini', 'GUADAGNINI.mp3', { attack: 0.3, release: 0.8, brightness: 2050, subGain: 0.12 }),
    'modeled-violin-amati': bowedPreset('Violin · Amati', 'AMATI.mp3', { attack: 0.3, release: 0.8, brightness: 1750, subGain: 0.12 }),

    'modeled-cello-section': bowedSectionPreset('Cello Section · Resonant', 'CELLO_SECTION_RESONANT.mp3'),
    'modeled-cello-section-dark': bowedSectionPreset('Cello Section · Dark', 'CELLO_SECTION_DARK.mp3', { brightness: 1500 }),
    'modeled-cello-section-mellow': bowedSectionPreset('Cello Section · Mellow', 'CELLO_SECTION_MELLOW.mp3', { brightness: 1750 }),
    'modeled-cello-section-bright': bowedSectionPreset('Cello Section · Bright', 'CELLO_SECTION_BRIGHT.mp3', { brightness: 2500 }),

    'modeled-double-bass': bowedPreset('Double Bass · Gasparo', 'BASS_GASPARO.mp3', { attack: 0.6, release: 1.2, brightness: 800, vibratoRate: 4.5, vibratoDepth: 10, subGain: 0.18, bowNoise: 0.4 }),
    'modeled-double-bass-testore': bowedPreset('Double Bass · Testore', 'BASS_TESTORE.mp3', { attack: 0.6, release: 1.2, brightness: 780, vibratoRate: 4.5, vibratoDepth: 10, subGain: 0.18, bowNoise: 0.4 }),
    'modeled-double-bass-prescott': bowedPreset('Double Bass · Prescott', 'BASS_PRESCOTT.mp3', { attack: 0.6, release: 1.2, brightness: 850, vibratoRate: 4.5, vibratoDepth: 10, subGain: 0.18, bowNoise: 0.4 }),
    'modeled-double-bass-panormo': bowedPreset('Double Bass · Panormo', 'BASS_PANORMO.mp3', { attack: 0.6, release: 1.2, brightness: 900, vibratoRate: 4.5, vibratoDepth: 10, subGain: 0.18, bowNoise: 0.4 }),

    'modeled-nylon-guitar': pluckedPreset('Nylon Guitar · Classical', 'CLASSICAL_BODY.mp3', { attack: 0.02, release: 2, brightness: 1200, sawMix: 0.3, highpass: 70 }),
    'modeled-nylon-guitar-flamenco': pluckedPreset('Nylon Guitar · Flamenco', 'FLAMENCO_BODY.mp3', { attack: 0.018, release: 1.8, brightness: 1500, sawMix: 0.38, highpass: 70 }),
    'modeled-nylon-guitar-studio': pluckedPreset('Nylon Guitar · Studio', 'NYLON_STUDIO.mp3', { attack: 0.02, release: 1.9, brightness: 1300, sawMix: 0.28, highpass: 70 }),
    'modeled-nylon-guitar-concert-hall': pluckedPreset('Nylon Guitar · Concert Hall', 'CONCERT_HALL.mp3', { attack: 0.02, release: 2.2, brightness: 1250, sawMix: 0.26, highpass: 70 }),

    'modeled-viola-damore': bowedPreset("Viola d'Amore · Resonant", 'VDAMORE_RESONANT.mp3', { attack: 0.4, brightness: 1200, subGain: 0.15, bowNoise: 0.4 }),
    'modeled-viola-damore-classic': bowedPreset("Viola d'Amore · Classic", 'VDAMORE_CLASSIC.mp3', { attack: 0.4, brightness: 1250, subGain: 0.15, bowNoise: 0.4 }),
    'modeled-viola-damore-warm': bowedPreset("Viola d'Amore · Warm", 'VDAMORE_WARM.mp3', { attack: 0.4, brightness: 1050, subGain: 0.15, bowNoise: 0.4 }),
    'modeled-viola-damore-bright': bowedPreset("Viola d'Amore · Bright", 'VDAMORE_BRIGHT.mp3', { attack: 0.4, brightness: 1700, subGain: 0.15, bowNoise: 0.4 }),

    'modeled-harmonica': harmonicaPreset('Harmonica · Blues', 'HARMONICA_BLUES.mp3'),
    'modeled-harmonica-chromatic': harmonicaPreset('Harmonica · Chromatic', 'HARMONICA_CHROMATIC.mp3', { brightness: 4200, vibratoDepth: 1.5 })
};

// Normalize imported definitions at the registry boundary as well as in the
// synth wrapper. This keeps the metadata consumed by the UI and any future
// callers consistent with the voice renderer.
Object.values(MODELED_INSTRUMENTS).forEach(definition => {
    definition.kind = inferModeledKind(definition);
});

const WOODWIND_PRESETS = {
    bassoon: {
        harmonics: (n) => {
            let value = 1 / n;
            if (n === 1) value *= 0.25;
            if (n === 3) value *= 2;
            if (n === 2) value *= 0.7;
            if (n > 5 && n < 10) value *= 1.2;
            return value;
        },
        formants: [[500, 9, 4.5], [1180, 6, 5.5], [2250, 5, 6.5], [3500, 4, 8]],
        brightness: 1200,
        attack: 0.08,
        release: 0.3,
        noise: 0.15
    },
    clarinet: {
        harmonics: (n) => (n % 2 === 0 ? 0.1 : 1) / n,
        formants: [[1500, 5, 2], [2500, 4, 3], [3800, 3, 4], [5000, 2, 5]],
        brightness: 800,
        attack: 0.05,
        release: 0.2,
        noise: 0.2
    },
    oboe: {
        harmonics: (n) => {
            let value = 1 / Math.pow(n, 1.1);
            if (n === 2) value *= 0.6;
            if (n === 3) value *= 1.4;
            return value;
        },
        formants: [[1100, 6, 3.5], [2800, 5, 4], [4200, 4, 4.5], [5500, 3, 5]],
        brightness: 1600,
        attack: 0.06,
        release: 0.2,
        noise: 0.12
    },
    coranglais: {
        harmonics: (n) => {
            let value = 1 / Math.pow(n, 1.2);
            if (n === 2) value *= 0.8;
            return value;
        },
        formants: [[400, 8, 3], [1000, 6, 4], [1800, 5, 5], [3000, 3, 6]],
        brightness: 1000,
        attack: 0.06,
        release: 0.25,
        noise: 0.12
    }
};

function nativeTarget(destination) {
    let target = destination;
    while (target && target.input && !(target instanceof window.AudioNode)) target = target.input;
    return target || destination;
}

function timeToSeconds(time) {
    try {
        const value = Tone.Time(time === undefined ? Tone.now() : time).toSeconds();
        return Number.isFinite(value) ? value : Tone.now();
    } catch {
        return Tone.now();
    }
}

function durationToSeconds(duration) {
    if (typeof duration === 'number' && Number.isFinite(duration)) {
        return Math.max(0.04, duration);
    }
    if (typeof duration === 'string' && duration.trim().endsWith('i')) {
        const ticks = Number.parseFloat(duration);
        const bpm = Number(Tone.Transport.bpm?.value) || 100;
        const ppq = Number(Tone.Transport.PPQ) || 480;
        if (Number.isFinite(ticks)) {
            return Math.max(0.04, ticks * 60 / (bpm * ppq));
        }
    }
    try {
        const value = Tone.Time(duration).toSeconds();
        return Number.isFinite(value) && value > 0 ? value : 0.2;
    } catch {
        return 0.2;
    }
}

function pitchToMidi(pitch) {
    try {
        const value = Tone.Frequency(pitch).toMidi();
        return Number.isFinite(value) ? value : NaN;
    } catch {
        return NaN;
    }
}

function frequencyFor(pitch) {
    const midi = pitchToMidi(pitch);
    return Number.isFinite(midi) ? 440 * Math.pow(2, (midi - 69) / 12) : 0;
}

function safeParam(param, value, fallback) {
    const number = Number(value);
    if (!Number.isFinite(number)) return fallback;
    param.value = number;
    return number;
}

function makePeriodicWave(context, harmonics) {
    const real = new Float32Array(64);
    const imag = new Float32Array(64);
    for (let n = 1; n < imag.length; n++) imag[n] = harmonics(n);
    return context.createPeriodicWave(real, imag);
}

// The ukulele reference project uses a pre-rendered Karplus–Strong string
// rather than a pair of continuously running oscillators. Cache one short
// excitation/decay buffer per pitch so the modeled instrument keeps the
// reference's pluck transient without allocating a delay line per voice.
class KSCache {
    static buffers = new Map();

    static getBuffer(context, frequency) {
        const freq = Number(frequency);
        if (!Number.isFinite(freq) || freq <= 0) return null;
        const key = freq.toFixed(2);
        if (this.buffers.has(key)) return this.buffers.get(key);

        const sampleRate = context.sampleRate;
        const duration = 4;
        const length = Math.floor(sampleRate * duration);
        const buffer = context.createBuffer(1, length, sampleRate);
        const data = buffer.getChannelData(0);
        const period = Math.max(2, sampleRate / freq);
        const readOffset = period - 0.5;
        const t60 = 2.5;
        const loss = Math.pow(0.001, 1 / (t60 * freq));

        for (let i = 0; i < Math.ceil(period) && i < length; i++) {
            const flesh = Math.sin(Math.PI * i / period);
            const nail = Math.exp(-i / Math.max(1, period * 0.1));
            data[i] = (Math.random() * 2 - 1) * (flesh * 0.6 + nail * 0.4);
        }

        let previous = 0;
        for (let i = Math.floor(period); i < length; i++) {
            const readPosition = i - readOffset;
            const index = Math.floor(readPosition);
            const fraction = readPosition - index;
            const first = index >= 0 ? data[index] : 0;
            const second = index + 1 >= 0 && index + 1 < length ? data[index + 1] : 0;
            const sample = first * (1 - fraction) + second * fraction;
            const filtered = (sample + previous) * 0.5;
            previous = sample;
            data[i] = filtered * loss;
        }

        this.buffers.set(key, buffer);
        return buffer;
    }
}

/**
 * Native Web Audio instrument wrapper for the attached modeled-instrument
 * projects. It intentionally follows the small Tone-compatible surface used
 * by audio.js, while keeping the source projects' physical character:
 * sampled plucks, detuned bowed sections, breathy flute, and reed formants.
 */
export class ModeledInstrument {
    constructor({ context = Tone.context.rawContext, definition } = {}) {
        this.context = context;
        this.kind = inferModeledKind(definition);
        // Keep the definition itself in sync with the resolved voice family
        // so consumers inspecting a constructed instrument see the same kind
        // that triggerAttack() will dispatch.
        this.definition = { ...definition, kind: this.kind };
        this.isModeledInstrument = true;
        this.output = context.createGain();
        this.output.gain.value = this.kind === 'sample' ? 0.7 : 0.48;
        this.activeVoices = new Map();
        this.buffer = null;
        this.irBuffer = null;
        this.noiseBuffer = null;
        this.irApplied = false;
        this.ready = this.load();

        this.bodyDry = context.createGain();
        this.bodyDry.gain.value = definition.irUrl
            ? 0
            : 0.9;
        this.bodyDry.connect(this.output);

        this.bodyTone = context.createBiquadFilter();
        this.bodyTone.type = this.kind === 'sample' ? 'lowpass' : 'lowpass';
        this.bodyTone.frequency.value = this.kind === 'sample' ? 7600 : 5600;
        this.bodyTone.Q.value = 0.35;
        this.bodyTone.connect(this.bodyDry);

        this.bodyConvolver = context.createConvolver();
        this.bodyConvolver.normalize = true;
        this.bodyWet = context.createGain();
        this.irDryLevel = definition.irUrl
            ? 0
            : 0.9;
        this.irWetLevel = definition.irUrl
            ? (this.kind === 'plucked' ? 2.0 : 3.5)
            : 0;
        // IR-bearing instruments default fully wet so every preset actually
        // uses its supplied body response until the mixer overrides it.
        this.irMix = definition.irUrl ? 1 : 0;
        this.bodyWet.gain.value = definition.irUrl
            ? (this.kind === 'plucked' ? 2.0 : 3.5)
            : 0;
        this.bodyConvolver.connect(this.bodyWet);
        this.bodyWet.connect(this.output);

        // Match the reference projects' instrument-specific low-end cleanup
        // before both the synthetic and body-capture paths. The guitar sample
        // branch intentionally keeps its existing route unchanged.
        if (this.kind !== 'sample') {
            const label = String(definition.label || '').toLowerCase();
            let cutoff = 100;
            if (this.kind === 'plucked') cutoff = 120;
            else if (this.kind === 'flute' || this.kind === 'woodwind') cutoff = 250;
            else if (this.kind === 'strings' || /violin/.test(label)) cutoff = 190;
            else if (this.kind === 'bowed-section' || /cello/.test(label)) cutoff = 60;
            else if (/double bass/.test(label)) cutoff = 30;
            else if (/viola/.test(label)) cutoff = 140;
            this.bodyInputFilter = context.createBiquadFilter();
            this.bodyInputFilter.type = 'highpass';
            this.bodyInputFilter.frequency.value = cutoff;
            this.bodyInputFilter.Q.value = 0.5;
            this.bodyInputFilter.connect(this.bodyTone);
            this.bodyInputFilter.connect(this.bodyConvolver);
        }

        if (this.kind === 'woodwind') {
            const preset = WOODWIND_PRESETS[definition.preset] || WOODWIND_PRESETS.bassoon;
            this.wave = makePeriodicWave(context, preset.harmonics);
        }
    }

    async load() {
        const tasks = [];
        if (this.definition.sampleUrl) {
            tasks.push(fetch(this.definition.sampleUrl)
                .then(response => {
                    if (!response.ok) throw new Error(`Unable to load ${this.definition.sampleUrl}`);
                    return response.arrayBuffer();
                })
                .then(data => this.context.decodeAudioData(data))
                .then(buffer => { this.buffer = buffer; }));
        }
        if (this.definition.irUrl) {
            tasks.push(fetch(this.definition.irUrl)
                .then(response => {
                    if (!response.ok) throw new Error(`Unable to load ${this.definition.irUrl}`);
                    return response.arrayBuffer();
                })
                .then(data => this.context.decodeAudioData(data))
                .then(buffer => this.applyImpulseResponse(buffer)));
        }
        if (this.kind !== 'sample') {
            const length = Math.max(1, Math.floor(this.context.sampleRate * 2));
            this.noiseBuffer = this.context.createBuffer(1, length, this.context.sampleRate);
            const data = this.noiseBuffer.getChannelData(0);
            for (let i = 0; i < data.length; i++) {
                data[i] = Math.random() * 2 - 1;
            }
        }
        await Promise.all(tasks);
        return this;
    }

    applyImpulseResponse(buffer) {
        if (!buffer || !this.bodyConvolver) return this;
        this.irBuffer = buffer;
        this.bodyConvolver.buffer = buffer;
        this.irApplied = true;

        // Apply the decoded source IR as a real wet/dry transition. This is
        // intentionally explicit rather than relying on the initial gain
        // values, so a preset can never report as loaded while its convolver
        // remains effectively bypassed.
        this.setIRMix(this.irMix);
        return this;
    }

    setIRMix(value = 1) {
        if (!this.definition.irUrl) return 0;
        const mix = Math.min(1, Math.max(0, Number(value)));
        this.irMix = Number.isFinite(mix) ? mix : 1;
        const now = this.context.currentTime;
        if (this.bodyWet?.gain && this.bodyDry?.gain) {
            this.bodyWet.gain.cancelScheduledValues(now);
            this.bodyDry.gain.cancelScheduledValues(now);
            this.bodyWet.gain.setTargetAtTime(this.irWetLevel * this.irMix, now, 0.015);
            this.bodyDry.gain.setTargetAtTime(this.irDryLevel * (1 - this.irMix), now, 0.015);
        }
        return this.irMix;
    }

    connect(destination) {
        this.output.connect(nativeTarget(destination));
        return this;
    }

    disconnect() {
        try { this.output.disconnect(); } catch {}
        return this;
    }

    _key(pitch) {
        const midi = pitchToMidi(pitch);
        return Number.isFinite(midi) ? Math.round(midi * 100) / 100 : String(pitch);
    }

    _route(node) {
        if (this.bodyInputFilter) node.connect(this.bodyInputFilter);
        else {
            node.connect(this.bodyTone);
            node.connect(this.bodyConvolver);
        }
    }

    _makeEnvelope(start, velocity, attack, release) {
        const gain = this.context.createGain();
        const level = Math.max(0.01, Math.min(1, Number(velocity) || 1));
        const attackTime = Math.max(0.008, Number(attack) || 0.02);
        gain.gain.setValueAtTime(0, start);
        gain.gain.linearRampToValueAtTime(level, start + attackTime);
        return {
            gain,
            level,
            attack: attackTime,
            start,
            release: Math.max(0.06, Number(release) || 0.3)
        };
    }

    _startSample(pitch, time, velocity) {
        if (!this.buffer) return null;
        const midi = pitchToMidi(pitch);
        const start = Math.max(this.context.currentTime + 0.001, timeToSeconds(time));
        const source = this.context.createBufferSource();
        source.buffer = this.buffer;
        source.playbackRate.value = Math.pow(2, ((midi || ROOT_MIDI) - ROOT_MIDI) / 12);
        const filter = this.context.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = this.definition.label === 'Electric Guitar' ? 6200 : 8200;
        filter.Q.value = 0.4;
        const envelope = this._makeEnvelope(start, velocity, 0.012, 0.55);
        source.connect(filter);
        filter.connect(envelope.gain);
        this._route(envelope.gain);
        source.start(start);
        const voice = {
            key: this._key(pitch),
            sources: [source],
            gain: envelope.gain,
            level: envelope.level,
            attack: envelope.attack,
            release: envelope.release,
            start,
            naturalStop: start + (this.buffer.duration / Math.max(0.05, source.playbackRate.value)) + envelope.release
        };
        source.onended = () => this._removeVoice(voice);
        try { source.stop(voice.naturalStop); } catch {}
        return voice;
    }

    _startFlute(pitch, time, velocity) {
        const freq = frequencyFor(pitch);
        if (!freq) return null;
        const start = Math.max(this.context.currentTime + 0.001, timeToSeconds(time));
        const profile = this._profile();
        const attack = Math.max(0.01, Number(profile.attack) || 0.1);
        const release = Math.max(0.06, Number(profile.release) || 0.15);
        const brightness = Math.max(800, Number(profile.brightness) || 4000);
        const env = this._makeEnvelope(start, velocity, attack, release);
        const mix = this.context.createGain();
        mix.gain.value = 0.6;
        const filter = this.context.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = brightness * 0.4;
        filter.Q.value = 0.5;
        const osc = this.context.createOscillator();
        const edge = this.context.createOscillator();
        const overtone = this.context.createOscillator();
        osc.type = 'sine';
        edge.type = 'triangle';
        overtone.type = 'sine';
        osc.frequency.value = freq;
        edge.frequency.value = freq;
        overtone.frequency.value = freq * 2;
        const edgeGain = this.context.createGain();
        edgeGain.gain.value = 0.15;
        const overtoneGain = this.context.createGain();
        overtoneGain.gain.value = 0.1;
        const lfo = this.context.createOscillator();
        const lfoGain = this.context.createGain();
        lfo.frequency.value = Number(profile.vibratoRate) || 4.0;
        lfoGain.gain.value = freq * ((Number(profile.vibratoDepth) || 15) / 1200);
        lfo.connect(lfoGain);
        lfoGain.connect(osc.frequency);
        lfoGain.connect(edge.frequency);
        lfoGain.connect(overtone.frequency);
        const noise = this.context.createBufferSource();
        noise.buffer = this.noiseBuffer;
        noise.loop = true;
        const noiseFilter = this.context.createBiquadFilter();
        noiseFilter.type = 'bandpass';
        noiseFilter.frequency.value = Math.min(freq * 2.5, 8000);
        noiseFilter.Q.value = 1.5;
        const noiseGain = this.context.createGain();
        const breath = Math.max(0.02, (Number(velocity) || 1) * 0.15);
        noiseGain.gain.setValueAtTime(0, start);
        noiseGain.gain.linearRampToValueAtTime(breath, start + attack * 0.5);
        noiseGain.gain.exponentialRampToValueAtTime(Math.max(0.003, breath * 0.2), start + attack + 0.1);
        osc.connect(mix);
        edge.connect(edgeGain);
        edgeGain.connect(mix);
        overtone.connect(overtoneGain);
        overtoneGain.connect(mix);
        mix.connect(filter);
        filter.connect(env.gain);
        noise.connect(noiseFilter);
        noiseFilter.connect(noiseGain);
        noiseGain.connect(env.gain);
        this._route(env.gain);
        [osc, edge, overtone, lfo, noise].forEach(source => source.start(start));
        filter.frequency.setValueAtTime(brightness * 0.4, start);
        filter.frequency.linearRampToValueAtTime(brightness, start + attack);
        return {
            key: this._key(pitch),
            sources: [osc, edge, overtone, lfo, noise],
            gain: env.gain,
            level: env.level,
            attack: env.attack,
            release,
            start,
            nodes: [mix, edgeGain, overtoneGain, filter, env.gain, lfoGain, noiseFilter, noiseGain]
        };
    }

    _startStrings(pitch, time, velocity) {
        const freq = frequencyFor(pitch);
        if (!freq) return null;
        const profile = this._profile();
        const start = Math.max(this.context.currentTime + 0.001, timeToSeconds(time));
        const attack = Math.max(0.02, Number(profile.attack) || 0.3);
        const release = Math.max(0.06, Number(profile.release) || 0.8);
        const brightness = Math.max(500, Number(profile.brightness) || 2000);
        const players = Math.max(2, Math.min(16, Math.floor(Number(profile.players) || 14)));
        const env = this._makeEnvelope(start, velocity, attack, release);
        const ensemble = this.context.createGain();
        ensemble.gain.value = 1 / Math.sqrt(players);
        const sources = [];
        const nodes = [ensemble, env.gain];
        const depthHz = freq * (Math.pow(2, (Number(profile.vibratoDepth) || 15) / 1200) - 1);

        for (let index = 0; index < players; index++) {
            const playerStart = start + Math.random() * 0.04;
            const osc = this.context.createOscillator();
            osc.type = 'sawtooth';
            const detune = Math.random() * 30 - 15;
            osc.frequency.setValueAtTime(freq * Math.pow(2, detune / 1200), playerStart);

            const lfo = this.context.createOscillator();
            lfo.frequency.value = (Number(profile.vibratoRate) || 5.5) * (0.85 + Math.random() * 0.3);
            const lfoGain = this.context.createGain();
            lfoGain.gain.setValueAtTime(0, playerStart);
            lfoGain.gain.linearRampToValueAtTime(
                depthHz * (0.8 + Math.random() * 0.4),
                playerStart + attack + 0.5
            );
            lfo.connect(lfoGain);
            lfoGain.connect(osc.frequency);

            const panner = this.context.createStereoPanner();
            panner.pan.value = Math.random() * 1.7 - 0.85;
            osc.connect(panner);
            panner.connect(ensemble);
            osc.start(playerStart);
            lfo.start(playerStart);
            sources.push(osc, lfo);
            nodes.push(lfoGain, panner);
        }

        const subOsc = this.context.createOscillator();
        subOsc.type = 'sawtooth';
        subOsc.frequency.value = freq / 2;
        const subGain = this.context.createGain();
        subGain.gain.value = Number(profile.subGain) || 0.15;
        subOsc.connect(subGain);
        subGain.connect(ensemble);
        subOsc.start(start);
        sources.push(subOsc);
        nodes.push(subGain);

        const filter = this.context.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(brightness * 0.7, start);
        filter.frequency.linearRampToValueAtTime(brightness * 1.2, start + attack * 0.4);
        filter.frequency.exponentialRampToValueAtTime(brightness, start + attack);
        filter.Q.value = 0.6;
        ensemble.connect(filter);
        filter.connect(env.gain);

        const noise = this.context.createBufferSource();
        noise.buffer = this.noiseBuffer;
        noise.loop = true;
        const noiseFilter = this.context.createBiquadFilter();
        noiseFilter.type = 'bandpass';
        noiseFilter.frequency.value = freq * 2;
        noiseFilter.Q.value = 1;
        const noiseGain = this.context.createGain();
        const bowNoise = Math.max(0.01, Number(profile.bowNoise) || 0.2);
        noiseGain.gain.setValueAtTime(0, start);
        noiseGain.gain.linearRampToValueAtTime(bowNoise, start + 0.05);
        noiseGain.gain.exponentialRampToValueAtTime(Math.max(0.003, bowNoise * 0.25), start + 0.3);
        noise.connect(noiseFilter).connect(noiseGain).connect(env.gain);
        noise.start(start);
        sources.push(noise);
        nodes.push(filter, noiseFilter, noiseGain);
        this._route(env.gain);
        return {
            key: this._key(pitch),
            sources,
            gain: env.gain,
            level: env.level,
            attack: env.attack,
            release,
            start,
            nodes
        };
    }

    _profile() {
        return this.definition.profile || {};
    }

    _scheduleFrequency(oscillator, frequency, start, startFrequency = null, glide = 0) {
        if (startFrequency && glide > 0) {
            oscillator.frequency.setValueAtTime(startFrequency, start);
            oscillator.frequency.exponentialRampToValueAtTime(frequency, start + glide);
        } else {
            oscillator.frequency.value = frequency;
        }
    }

    _startPlucked(pitch, time, velocity) {
        const freq = frequencyFor(pitch);
        if (!freq) return null;
        const profile = this._profile();
        const start = Math.max(this.context.currentTime + 0.001, timeToSeconds(time));
        const attack = Math.max(0.005, Number(profile.attack) || 0.015);
        const release = Math.max(0.06, Number(profile.release) || 0.4);
        const env = this._makeEnvelope(start, velocity, attack, release);
        const buffer = KSCache.getBuffer(this.context, freq);
        if (!buffer) return null;
        const source = this.context.createBufferSource();
        source.buffer = buffer;
        source.playbackRate.value = 1;
        const filter = this.context.createBiquadFilter();
        filter.type = 'lowpass';
        filter.Q.value = 0.5;
        const highpass = this.context.createBiquadFilter();
        highpass.type = 'highpass';
        highpass.frequency.value = Math.max(20, Number(profile.highpass) || 120);
        const brightness = Math.max(500, Number(profile.brightness) || 3000);
        filter.frequency.setValueAtTime(Math.min(20000, brightness * 2), start);
        filter.frequency.exponentialRampToValueAtTime(brightness, start + 0.1);
        source.connect(highpass).connect(filter).connect(env.gain);
        this._route(env.gain);
        source.start(start);
        const naturalStop = start + buffer.duration + release;
        const voice = {
            key: this._key(pitch),
            sources: [source],
            gain: env.gain,
            level: env.level,
            attack: env.attack,
            release,
            start,
            naturalStop,
            nodes: [highpass, filter, env.gain]
        };
        source.onended = () => this._removeVoice(voice);
        try { source.stop(naturalStop); } catch {}
        return voice;
    }

    _startBowed(pitch, time, velocity) {
        const freq = frequencyFor(pitch);
        if (!freq) return null;
        const profile = this._profile();
        const start = Math.max(this.context.currentTime + 0.001, timeToSeconds(time));
        const attack = Math.max(0.02, Number(profile.attack) || 0.35);
        const release = Math.max(0.06, Number(profile.release) || 0.9);
        const brightness = Math.max(500, Number(profile.brightness) || 1600);
        const env = this._makeEnvelope(start, velocity, attack, release);
        const filter = this.context.createBiquadFilter();
        filter.type = 'lowpass';
        filter.Q.value = 0.6;
        filter.frequency.setValueAtTime(brightness, start);
        filter.frequency.linearRampToValueAtTime(brightness * 1.3, start + 0.05);
        filter.frequency.exponentialRampToValueAtTime(brightness, start + 0.3);
        const gain = env.gain;
        const sources = [];
        const nodes = [filter, gain];
        const playerCount = this.kind === 'bowed-section'
            ? Math.max(2, Math.min(12, Math.floor(Number(profile.players) || 10)))
            : 1;
        const mix = this.context.createGain();
        nodes.push(mix);
        const detuneSpread = this.kind === 'bowed-section' ? 0.18 : 0;

        for (let index = 0; index < playerCount; index++) {
            const osc = this.context.createOscillator();
            osc.type = 'sawtooth';
            const detune = detuneSpread
                ? ((index - (playerCount - 1) / 2) * (detuneSpread / playerCount)) + (Math.random() * 0.02 - 0.01)
                : (Math.random() * 0.04 - 0.02);
            osc.frequency.value = freq * Math.pow(2, detune / 12);
            osc.detune.value = Math.random() * 5 - 2.5;
            const oscGain = this.context.createGain();
            oscGain.gain.value = (this.kind === 'bowed-section' ? 0.14 : 0.46) / Math.sqrt(playerCount);
            const panner = this.context.createStereoPanner();
            panner.pan.value = this.kind === 'bowed-section' ? (Math.random() * 1.4 - 0.7) : 0;
            osc.connect(oscGain).connect(panner).connect(mix);
            osc.start(start + (this.kind === 'bowed-section' ? Math.random() * 0.04 : 0));
            sources.push(osc);
            nodes.push(oscGain, panner);
        }

        const subOsc = this.context.createOscillator();
        subOsc.type = 'sine';
        subOsc.frequency.value = freq / 2;
        const subGain = this.context.createGain();
        subGain.gain.value = Number(profile.subGain) || 0.14;
        subOsc.connect(subGain).connect(mix);
        subOsc.start(start);
        sources.push(subOsc);
        nodes.push(subGain);

        const lfo = this.context.createOscillator();
        lfo.frequency.value = (profile.vibratoRate || 5.5) + (Math.random() * 0.4 - 0.2);
        const lfoGain = this.context.createGain();
        lfoGain.gain.value = freq * (Math.pow(2, (profile.vibratoDepth || 15) / 1200) - 1);
        lfo.connect(lfoGain);
        for (const source of sources.slice(0, playerCount + 1)) lfoGain.connect(source.frequency);
        lfo.start(start);
        sources.push(lfo);
        nodes.push(lfoGain);

        const noise = this.context.createBufferSource();
        noise.buffer = this.noiseBuffer;
        noise.loop = true;
        const noiseFilter = this.context.createBiquadFilter();
        noiseFilter.type = 'bandpass';
        noiseFilter.frequency.value = Math.min(8000, freq * 2);
        noiseFilter.Q.value = 1;
        const noiseGain = this.context.createGain();
        const bowNoise = Math.max(0.01, (Number(profile.bowNoise) || 0.3) * (Number(velocity) || 1));
        noiseGain.gain.setValueAtTime(0, start);
        noiseGain.gain.linearRampToValueAtTime(bowNoise, start + 0.025);
        noiseGain.gain.exponentialRampToValueAtTime(0.01, start + 0.12);
        noise.connect(noiseFilter).connect(noiseGain).connect(gain);
        noise.start(start);
        sources.push(noise);
        nodes.push(noiseFilter, noiseGain);

        mix.connect(filter).connect(gain);
        this._route(gain);
        return {
            key: this._key(pitch),
            sources,
            gain,
            level: env.level,
            attack: env.attack,
            release,
            start,
            nodes
        };
    }

    _startHarmonica(pitch, time, velocity) {
        const freq = frequencyFor(pitch);
        if (!freq) return null;
        const profile = this._profile();
        const start = Math.max(this.context.currentTime + 0.001, timeToSeconds(time));
        const attack = Math.max(0.008, Number(profile.attack) || 0.02);
        const release = Math.max(0.06, Number(profile.release) || 0.1);
        const brightness = Math.max(800, Number(profile.brightness) || 4500);
        const env = this._makeEnvelope(start, velocity, attack, release);
        const filter = this.context.createBiquadFilter();
        filter.type = 'lowpass';
        filter.Q.value = 1;
        filter.frequency.setValueAtTime(brightness * 0.5, start);
        filter.frequency.linearRampToValueAtTime(brightness, start + attack);
        const mix = this.context.createGain();
        mix.gain.value = 0.4;
        const osc = this.context.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = freq;
        const oscGain = this.context.createGain();
        oscGain.gain.value = 0.4;
        osc.connect(oscGain).connect(mix);
        const reed = this.context.createOscillator();
        reed.type = 'square';
        reed.frequency.value = freq * Math.pow(2, (Number(profile.vibratoDepth) || 2) / 1200);
        const reedGain = this.context.createGain();
        reedGain.gain.value = Number(profile.vibratoDepth) > 1 ? 0.35 : 0.05;
        reed.connect(reedGain).connect(mix);
        const sub = this.context.createOscillator();
        sub.type = 'square';
        sub.frequency.value = freq / 2;
        const subGain = this.context.createGain();
        subGain.gain.value = Number(profile.subGain) || 0.2;
        sub.connect(subGain).connect(mix);

        const tremolo = this.context.createOscillator();
        tremolo.frequency.value = profile.vibratoRate || 5;
        const tremoloGain = this.context.createGain();
        tremoloGain.gain.value = 0.15;
        const tremoloAmp = this.context.createGain();
        tremoloAmp.gain.value = 1;
        tremolo.connect(tremoloGain).connect(tremoloAmp.gain);

        const noise = this.context.createBufferSource();
        noise.buffer = this.noiseBuffer;
        noise.loop = true;
        const noiseFilter = this.context.createBiquadFilter();
        noiseFilter.type = 'lowpass';
        noiseFilter.frequency.value = brightness * 0.8;
        const noiseGain = this.context.createGain();
        const air = Math.max(0.01, Number(profile.air) || 0.15);
        noiseGain.gain.setValueAtTime(0, start);
        noiseGain.gain.linearRampToValueAtTime(air, start + attack);
        noise.connect(noiseFilter).connect(noiseGain);

        mix.connect(filter).connect(tremoloAmp).connect(env.gain);
        noiseGain.connect(env.gain);
        this._route(env.gain);
        [osc, reed, sub, tremolo, noise].forEach(source => source.start(start));
        return {
            key: this._key(pitch),
            sources: [osc, reed, sub, tremolo, noise],
            gain: env.gain,
            level: env.level,
            attack: env.attack,
            release,
            start,
            nodes: [filter, mix, oscGain, reedGain, subGain, tremoloGain, tremoloAmp, noiseFilter, noiseGain, env.gain]
        };
    }

    _startWoodwind(pitch, time, velocity) {
        const freq = frequencyFor(pitch);
        if (!freq) return null;
        const preset = WOODWIND_PRESETS[this.definition.preset] || WOODWIND_PRESETS.bassoon;
        const start = Math.max(this.context.currentTime + 0.001, timeToSeconds(time));
        const env = this._makeEnvelope(start, velocity, preset.attack, preset.release);
        const mix = this.context.createGain();
        const formantChain = preset.formants.map(([frequency, gain, Q]) => {
            const filter = this.context.createBiquadFilter();
            filter.type = 'peaking';
            filter.frequency.value = frequency;
            filter.gain.value = gain;
            filter.Q.value = Q;
            return filter;
        });
        mix.connect(formantChain[0]);
        for (let i = 1; i < formantChain.length; i++) {
            formantChain[i - 1].connect(formantChain[i]);
        }
        const lowpass = this.context.createBiquadFilter();
        lowpass.type = 'lowpass';
        lowpass.frequency.setValueAtTime(preset.brightness * 0.2, start);
        lowpass.frequency.exponentialRampToValueAtTime(
            preset.brightness * (0.6 + (Math.min(1, Math.max(0, Number(velocity) || 1)) * 0.6)),
            start + preset.attack * 1.2
        );
        lowpass.Q.value = 1.2;
        formantChain[formantChain.length - 1].connect(lowpass);
        const tremolo = this.context.createGain();
        tremolo.gain.value = 1;
        lowpass.connect(tremolo);
        tremolo.connect(env.gain);
        const lfo = this.context.createOscillator();
        const lfoGain = this.context.createGain();
        lfo.frequency.value = this.definition.preset === 'bassoon' ? 1.2 : 4.8;
        lfoGain.gain.value = this.definition.preset === 'clarinet' ? 0.018 : 0.026;
        lfo.connect(lfoGain);
        lfoGain.connect(tremolo.gain);
        const sources = [lfo];
        [0, -10, 11].forEach((detune, index) => {
            const osc = this.context.createOscillator();
            try {
                osc.setPeriodicWave(this.wave);
            } catch {
                // Keep the reed section playable if a browser rejects a
                // custom PeriodicWave; the formant bank still supplies the
                // instrument's character.
                osc.type = 'sawtooth';
            }
            osc.frequency.value = freq;
            osc.detune.value = detune + (Math.random() * 4 - 2);
            const gain = this.context.createGain();
            gain.gain.value = 0.34 / Math.sqrt(3);
            osc.connect(gain);
            gain.connect(mix);
            osc.start(start + Math.random() * 0.018);
            sources.push(osc);
        });
        const noise = this.context.createBufferSource();
        noise.buffer = this.noiseBuffer;
        noise.loop = true;
        const noiseFilter = this.context.createBiquadFilter();
        noiseFilter.type = 'highpass';
        noiseFilter.frequency.value = 1400;
        const noiseGain = this.context.createGain();
        const noiseLevel = preset.noise * 0.6 * Math.min(1, Math.max(0, Number(velocity) || 1));
        noiseGain.gain.setValueAtTime(0, start);
        noiseGain.gain.linearRampToValueAtTime(noiseLevel * 3, start + preset.attack * 0.3);
        noiseGain.gain.exponentialRampToValueAtTime(Math.max(0.003, noiseLevel), start + preset.attack + 0.2);
        noise.connect(noiseFilter);
        noiseFilter.connect(noiseGain);
        noiseGain.connect(formantChain[0]);
        noise.start(start);
        sources.push(noise);
        lfo.start(start);
        this._route(env.gain);
        return {
            key: this._key(pitch),
            sources,
            gain: env.gain,
            level: env.level,
            attack: env.attack,
            release: env.release,
            start,
            nodes: [mix, ...formantChain, lowpass, tremolo, lfoGain, noiseFilter, noiseGain, env.gain]
        };
    }

    _removeVoice(voice) {
        if (!voice) return;
        const voices = this.activeVoices.get(voice.key);
        if (voices) {
            const remaining = voices.filter(item => item !== voice);
            if (remaining.length) this.activeVoices.set(voice.key, remaining);
            else this.activeVoices.delete(voice.key);
        }
        this._cleanupVoice(voice);
    }

    _cleanupVoice(voice) {
        if (!voice || voice.cleaned) return;
        voice.cleaned = true;
        [...(voice.sources || []), ...(voice.nodes || [])].forEach(node => {
            try { node.disconnect(); } catch {}
        });
    }

    _estimateEnvelopeLevel(voice, time) {
        const level = Math.max(0.0001, Number(voice.level) || 0.5);
        const start = Number(voice.start);
        const attack = Math.max(0.008, Number(voice.attack) || 0.02);
        if (!Number.isFinite(start) || time <= start) return 0.0001;
        if (time < start + attack) {
            return Math.max(0.0001, level * ((time - start) / attack));
        }
        return level;
    }

    _releaseVoice(voice, time = Tone.now(), release = voice.release || 0.3) {
        if (!voice || voice.released) return;
        voice.released = true;
        const t = Math.max(this.context.currentTime, timeToSeconds(time));
        const releaseTime = Math.max(0.06, Number(release) || 0.3);
        const end = t + releaseTime;
        const currentLevel = this._estimateEnvelopeLevel(voice, t);
        voice.gain.gain.cancelScheduledValues(t);
        // AudioParam.value is the base value, not the value of the scheduled
        // envelope at `t`. Using it here caused live voices to jump to the
        // near-zero base value on release, producing clicks and crackles.
        voice.gain.gain.setValueAtTime(currentLevel, t);
        voice.gain.gain.exponentialRampToValueAtTime(0.0001, end);
        voice.sources.forEach(source => {
            try { source.stop(end + 0.03); } catch {}
        });
        setTimeout(() => this._removeVoice(voice), Math.max(100, (releaseTime + 0.12) * 1000));
    }

    triggerAttack(pitch, time, velocity = 1) {
        const key = this._key(pitch);
        const previous = this.activeVoices.get(key);
        if (previous) previous.slice().forEach(voice => this._releaseVoice(voice, time, 0.04));
        let voice = null;
        if (this.kind === 'sample') voice = this._startSample(pitch, time, velocity);
        else if (this.kind === 'flute') voice = this._startFlute(pitch, time, velocity);
        else if (this.kind === 'strings') voice = this._startStrings(pitch, time, velocity);
        else if (this.kind === 'plucked') voice = this._startPlucked(pitch, time, velocity);
        else if (this.kind === 'bowed' || this.kind === 'bowed-section') voice = this._startBowed(pitch, time, velocity);
        else if (this.kind === 'harmonica') voice = this._startHarmonica(pitch, time, velocity);
        else voice = this._startWoodwind(pitch, time, velocity);
        if (voice) {
            const voices = this.activeVoices.get(key) || [];
            voices.push(voice);
            this.activeVoices.set(key, voices);
        }
    }

    triggerRelease(pitch, time) {
        const voices = this.activeVoices.get(this._key(pitch));
        if (voices) voices.slice().forEach(voice => this._releaseVoice(voice, time));
    }

    triggerAttackRelease(pitch, duration, time, velocity = 1) {
        this.triggerAttack(pitch, time, velocity);
        const start = timeToSeconds(time);
        const durationSeconds = durationToSeconds(duration);
        const key = this._key(pitch);
        const voices = this.activeVoices.get(key);
        if (voices) {
            voices.slice().forEach(voice => this._releaseVoice(voice, start + durationSeconds));
        }
    }

    releaseAll() {
        this.activeVoices.forEach(voices => voices.slice().forEach(voice => this._releaseVoice(voice, Tone.now(), 0.08)));
    }
}
