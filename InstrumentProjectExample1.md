# Instrument Project Example 1 — Radiance

Physical modeling percussion instruments from the Radiance sequencer project.

## Models

| Instrument | Type | Engine | Description |
|-----------|------|--------|-------------|
| `drum-model` | Modal | `Tone.MembraneSynth` | Multi-mode drum with pitch glide and noise transient |
| `cymbal` | Modal | `Tone.MetalSynth` | 4-mode cymbal with high-frequency partials and bloom |
| `shaker` | Noise | `Tone.NoiseSynth` | Bandpass-filtered white noise burst |
| `scraper` | Sawtooth | `Tone.MonoSynth` | Sawtooth + bandpass filter with stochastic grains |

## Implementation

Added to `audio.js` `setInstrument()` switch statement. All selectable from any track's mixer instrument dropdown.