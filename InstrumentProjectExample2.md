# Instrument Project Example 2 — The Ringing Chord

Barbershop quartet additive synthesis instruments derived from academic research on Tibetan bowls, bells, and wine glasses.

## Additive Synthesis Models

| Instrument | Partial Count | Base Frequency | Character |
|------------|--------------|----------------|-----------|
| `tibetan-bowl` | 5 | 220 Hz | Deep resonance, long decay |
| `sigismund-bell` | 7 | 330 Hz | Rich bell with sub-harmonic |
| `tubular-bell` | 5 | 261.6 Hz | Bright strike, fast decay |
| `wine-glass` | 3 | 880 Hz | High-pitched, delicate ring |
| `church-bell` | 9 | 261.6 Hz | Full-bodied, complex partials |

## Implementation

- **Voice class**: `AdditiveBellVoice` extends `Tone.Synth` in `audio.js`
- **Routing**: Each partial uses a native `OscillatorNode` + `GainNode` routed to the synth output
- **Envelope**: Per-partial exponential decay with 5ms attack
- **Polyphony**: Managed via `Tone.PolySynth(AdditiveBellVoice, ...)`