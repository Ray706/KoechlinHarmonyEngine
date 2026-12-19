# Credits

## Imported modeled instruments

The following instruments were imported from project archives supplied by the
project creator. Original project author: **RaymondDukes706**.

| Instrument / preset | Source project | Imported body capture | Mixer key |
|---|---|---|---|
| Ukulele · Koa Synth | Ukelele Synthesizer | `KOA_BODY.mp3` | `modeled-ukulele-synth` |
| Ukulele · Teak | Ukelele Synthesizer | `TEAK_BODY.mp3` | `modeled-ukulele-teak` |
| Ukulele · Gourd | Ukelele Synthesizer | `GOURD.mp3` | `modeled-ukulele-gourd` |
| Ukulele · Mahogany | Ukelele Synthesizer | `MAHOGANY_BODY.mp3` | `modeled-ukulele-mahogany` |
| Ukulele · Spruce | Ukelele Synthesizer | `SPRUCE_TOP.mp3` | `modeled-ukulele-spruce` |
| Cello · Montagnana | Modeled Cello Instrument | `CELLO_MONTAGNANA.mp3` | `modeled-cello` |
| Cello · Stradivari | Modeled Cello Instrument | `CELLO_STRADIVARI.mp3` | `modeled-cello-stradivari` |
| Cello · Goffriller | Modeled Cello Instrument | `CELLO_GOFFRILLER.mp3` | `modeled-cello-goffriller` |
| Cello · Amati | Modeled Cello Instrument | `CELLO_AMATI.mp3` | `modeled-cello-amati` |
| Violin · Guarneri | Modeled Violin Instrument | `GUARNERI.mp3` | `modeled-violin` |
| Violin · Stradivarius | Modeled Violin Instrument | `Stradivarius-c.wav` | `modeled-violin-stradivarius` |
| Violin · Calcani | Modeled Violin Instrument | `CALCANI.wav` | `modeled-violin-calcani` |
| Violin · Klotz | Modeled Violin Instrument | `KLOTZ.wav` | `modeled-violin-klotz` |
| Violin · Langhof | Modeled Violin Instrument | `LANGHOF.wav` | `modeled-violin-langhof` |
| Violin · Guadagnini | Modeled Violin Instrument | `GUADAGNINI.mp3` | `modeled-violin-guadagnini` |
| Violin · Amati | Modeled Violin Instrument | `AMATI.mp3` | `modeled-violin-amati` |
| Cello Section · Resonant | Modeled Cello Section Instrument | `CELLO_SECTION_RESONANT.mp3` | `modeled-cello-section` |
| Cello Section · Dark | Modeled Cello Section Instrument | `CELLO_SECTION_DARK.mp3` | `modeled-cello-section-dark` |
| Cello Section · Mellow | Modeled Cello Section Instrument | `CELLO_SECTION_MELLOW.mp3` | `modeled-cello-section-mellow` |
| Cello Section · Bright | Modeled Cello Section Instrument | `CELLO_SECTION_BRIGHT.mp3` | `modeled-cello-section-bright` |
| Double Bass · Gasparo | Modeled Double Bass Instrument | `BASS_GASPARO.mp3` | `modeled-double-bass` |
| Double Bass · Testore | Modeled Double Bass Instrument | `BASS_TESTORE.mp3` | `modeled-double-bass-testore` |
| Double Bass · Prescott | Modeled Double Bass Instrument | `BASS_PRESCOTT.mp3` | `modeled-double-bass-prescott` |
| Double Bass · Panormo | Modeled Double Bass Instrument | `BASS_PANORMO.mp3` | `modeled-double-bass-panormo` |
| Nylon Guitar · Classical | Nylon Acoustic Classical Guitar | `CLASSICAL_BODY.mp3` | `modeled-nylon-guitar` |
| Nylon Guitar · Flamenco | Nylon Acoustic Classical Guitar | `FLAMENCO_BODY.mp3` | `modeled-nylon-guitar-flamenco` |
| Nylon Guitar · Studio | Nylon Acoustic Classical Guitar | `NYLON_STUDIO.mp3` | `modeled-nylon-guitar-studio` |
| Nylon Guitar · Concert Hall | Nylon Acoustic Classical Guitar | `CONCERT_HALL.mp3` | `modeled-nylon-guitar-concert-hall` |
| Viola d’Amore · Resonant | Modeled Viola d’Amore Instrument | `VDAMORE_RESONANT.mp3` | `modeled-viola-damore` |
| Viola d’Amore · Classic | Modeled Viola d’Amore Instrument | `VDAMORE_CLASSIC.mp3` | `modeled-viola-damore-classic` |
| Viola d’Amore · Warm | Modeled Viola d’Amore Instrument | `VDAMORE_WARM.mp3` | `modeled-viola-damore-warm` |
| Viola d’Amore · Bright | Modeled Viola d’Amore Instrument | `VDAMORE_BRIGHT.mp3` | `modeled-viola-damore-bright` |
| Harmonica · Blues | Modeled Harmonica Instrument | `HARMONICA_BLUES.mp3` | `modeled-harmonica` |
| Harmonica · Chromatic | Modeled Harmonica Instrument | `HARMONICA_CHROMATIC.mp3` | `modeled-harmonica-chromatic` |

## Integration note

The imported body captures are stored in
`assets/instruments/attached/`. Their source voice behavior was adapted to the
shared `ModeledInstrument` wrapper in `modeledInstruments.js`, so the
instruments can be selected from any Koechlin mixer track and share the
project’s routing, polyphony, and playback controls.
