import Vex from "vexflow";
import * as Tone from 'tone';
import { Note } from 'tonal';

/**
 * Encapsulated Notation Engine
 * Handles rendering and interactive score elements.
 */
export class NotationEngine {
    constructor(containerId, onNoteClick) {
        this.container = document.getElementById(containerId);
        this.onNoteClick = onNoteClick;
        this.renderer = null;
    }

    /**
     * Deep Clear SVG elements and internal VexFlow caches to prevent memory leaks (Task 294)
     */
    dispose() {
        if (this.container) {
            // Remove all event listeners before clearing innerHTML
            const clickable = this.container.querySelectorAll('.vf-note-clickable');
            clickable.forEach(el => {
                const clone = el.cloneNode(true);
                el.parentNode?.replaceChild(clone, el);
            });
            this.container.innerHTML = '';
        }
        if (this.renderer) {
            // VexFlow 4 doesn't have a deep clean method, but nullifying the context helps
            try { this.renderer.getContext()?.clear(); } catch(e) {}
        }
        this.renderer = null;
    }

    render(notes, scaleInfo = 'C major') {
        try {
            this.dispose();
            
            if (notes.length === 0) {
                this.container.innerHTML = '<p style="color: #666; padding: 20px;">No notes to display.</p>';
                return;
            }

            const VF = Vex.Flow;
            this.renderer = new VF.Renderer(this.container, VF.Renderer.Backends.SVG);

            const maxStep = notes.reduce((max, n) => Math.max(max, n.step + n.duration), 32);
            const numMeasures = Math.ceil(maxStep / 16);
            
            const measureWidth = 400;
            const measuresPerRow = Math.max(1, Math.floor((this.container.clientWidth - 50) / measureWidth));
            const numRows = Math.ceil(numMeasures / measuresPerRow);
            
            const trackTypes = [...new Set(notes.map(n => n.type))];
            const maxStaves = Math.max(2, trackTypes.length);
            const rowHeight = maxStaves * 100 + 50;

            this.renderer.resize(this.container.clientWidth, numRows * rowHeight + 50);
            const context = this.renderer.getContext();

            const tonic = scaleInfo.split(' ')[0];

            let xOffset = 30;
            let yOffset = 40;

            // Task 224: Asynchronous Notation Rendering using requestIdleCallback
            // This prevents the main thread from locking up during heavy VexFlow formatting
            const requestIdle = window.requestIdleCallback || ((cb) => setTimeout(() => cb({ timeRemaining: () => 50, didTimeout: false }), 1));
            
            let currentMeasure = 0;

            const renderBatch = (deadline) => {
                // Process measures while browser is idle, or if we have a deadline timeout
                while ((deadline.timeRemaining() > 5 || deadline.didTimeout) && currentMeasure < numMeasures) {
                    const i = currentMeasure;
                    const systemIdx = Math.floor(i / measuresPerRow);
                    const measureInSystemIdx = i % measuresPerRow;
                    
                    const batchXOffset = 30 + (measureInSystemIdx * measureWidth);
                    const batchYOffset = 40 + (systemIdx * rowHeight);

                    const startStep = i * 16;
                    const endStep = (i + 1) * 16;

                    const voicesData = this.prepareVoices(notes, startStep, endStep, VF, tonic);
                    const voiceKeys = Object.keys(voicesData);
                    
                    if (voiceKeys.length > 0) {
                        const staves = [];
                        let currentY = batchYOffset;
                        voiceKeys.forEach((k, idx) => {
                            const stave = new VF.Stave(batchXOffset, currentY, measureWidth);
                            // Add clef and time sig only at start of systems
                            if (measureInSystemIdx === 0) {
                                stave.addClef(voicesData[k].clef).addTimeSignature("4/4");
                            }
                            stave.setContext(context).draw();
                            staves.push(stave);
                            currentY += 100; 
                        });

                        // Draw connectors for multi-stave orchestral parts
                        if (measureInSystemIdx === 0 && staves.length > 1) {
                            new VF.StaveConnector(staves[0], staves[staves.length - 1]).setType(VF.StaveConnector.type.BRACE).setContext(context).draw();
                            new VF.StaveConnector(staves[0], staves[staves.length - 1]).setType(VF.StaveConnector.type.SINGLE_LEFT).setContext(context).draw();
                        }

                        try {
                            const formatter = new VF.Formatter();
                            const vfVoices = voiceKeys.map(k => voicesData[k].voice);
                            formatter.joinVoices(vfVoices).format(vfVoices, measureWidth - 50);
                            voiceKeys.forEach((k, idx) => {
                                voicesData[k].voice.draw(context, staves[idx]);
                                if (voicesData[k].tuplets) {
                                    voicesData[k].tuplets.forEach(tuplet => tuplet.setContext(context).draw());
                                }
                            });
                        } catch(e) { console.warn("VexFlow batch layout error", e); }
                    }
                    currentMeasure++;
                }

                if (currentMeasure < numMeasures) {
                    requestIdle(renderBatch);
                } else {
                    // Finalize interactions once everything is in the DOM
                    this.attachInteractions(notes);
                }
            };

            requestIdle(renderBatch);
        } catch (e) {
            console.error("Notation Render Failed", e);
        }
    }

    attachInteractions(notes) {
        const svg = this.container.querySelector('svg');
        if (!svg) return;

        notes.forEach(n => {
            const id = `vf-${n.step}-${Note.midi(n.pitch)}`;
            const el = svg.getElementById(id);
            if (el) {
                el.style.cursor = 'pointer';
                
                const handleClick = (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (this.onNoteClick) this.onNoteClick(n);
                    
                    // Brief highlight for feedback on touch/click
                    el.style.opacity = '0.5';
                    setTimeout(() => { if (el) el.style.opacity = '1.0'; }, 200);
                };

                el.addEventListener('mousedown', handleClick);
                el.addEventListener('touchstart', handleClick, { passive: false });

                // Highlight on hover (desktop)
                el.addEventListener('mouseenter', () => { el.style.opacity = '0.5'; });
                el.addEventListener('mouseleave', () => { el.style.opacity = '1.0'; });
            }
        });
    }

    prepareVoices(notes, start, end, VF, tonic) {
        const createVexNotes = (filterFn, clef) => {
            const filtered = notes.filter(n => n.step >= start && n.step < end && filterFn(n));
            const vfNotes = [];
            const tuplets = [];
            let currentTupletNotes = [];
            let cursor = start;
            
            [...filtered].sort((a,b) => a.step - b.step).forEach(n => {
                if (n.step > cursor + 0.05) {
                    const gap = n.step - cursor;
                    // Only add exact rests to avoid tuplet fraction corruption
                    if (Math.abs(Math.round(gap) - gap) < 0.1) {
                        const restType = gap >= 4 ? "qr" : (gap >= 2 ? "8r" : "16r");
                        vfNotes.push(new VF.StaveNote({ keys: ["b/4"], duration: restType, clef }));
                    }
                }
                const p = n.pitch.toLowerCase().replace(/(\d+)/, '/$1');
                
                let isTriplet = n.tuplet === '3' || Math.abs(n.duration - 4/3) < 0.05 || Math.abs(n.duration - 2/3) < 0.05;
                let dur = n.duration >= 16 ? 'w' : (n.duration >= 8 ? 'h' : (n.duration >= 4 ? 'q' : '8'));
                if (isTriplet) {
                    dur = n.duration > 1 ? '8' : '16';
                }

                const vn = new VF.StaveNote({ keys: [p], duration: dur, clef });
                vn.setAttribute('id', `vf-${n.step}-${Note.midi(n.pitch)}`);
                vn.setAttribute('class', 'vf-note-clickable');
                
                if (p.includes('#')) vn.addModifier(new VF.Accidental("#"), 0);
                if (p.includes('b')) vn.addModifier(new VF.Accidental("b"), 0);

                if (clef === "bass") {
                    const midiVal = Note.midi(n.pitch);
                    const tonicMidi = Note.midi(tonic + "2");
                    const deg = ((midiVal - tonicMidi) % 12 + 12) % 12;
                    let fig = "";
                    if (deg === 7) fig = "7";
                    if (deg === 5) fig = "6/4";
                    if (fig) vn.addModifier(new VF.Annotation(fig).setVerticalJustification(VF.Annotation.VerticalJustify.BOTTOM), 0);
                }

                vfNotes.push(vn);
                
                if (isTriplet) {
                    currentTupletNotes.push(vn);
                    if (currentTupletNotes.length === 3) {
                        tuplets.push(new VF.Tuplet(currentTupletNotes));
                        currentTupletNotes = [];
                    }
                } else {
                    currentTupletNotes = [];
                }

                cursor = n.step + n.duration;
            });

            while (cursor < end - 0.1) {
                vfNotes.push(new VF.GhostNote({ duration: "q" }));
                cursor += 4;
            }

            return {
                voice: new VF.Voice({ num_beats: 4, beat_value: 4 }).setMode(VF.Voice.Mode.SOFT).addTickables(vfNotes),
                tuplets
            };
        };

        const trackTypes = [...new Set(notes.map(n => n.type))];
        const hasMultipleTracks = trackTypes.length > 1;
        
        if (hasMultipleTracks) {
            const voices = {};
            trackTypes.forEach(t => {
                const clef = (t === 'bass' || t === 'harmony_bass' || t === 'tenor') ? 'bass' : 'treble';
                const hasNotes = notes.some(n => n.type === t && n.step >= start && n.step < end);
                if (hasNotes) {
                    const result = createVexNotes(n => n.type === t, clef);
                    voices[t] = { voice: result.voice, tuplets: result.tuplets, clef, type: t };
                }
            });
            return voices;
        } else {
            const trebleRes = createVexNotes(n => Note.midi(n.pitch) >= 60, "treble");
            const bassRes = createVexNotes(n => Note.midi(n.pitch) < 60, "bass");
            return {
                treble: { voice: trebleRes.voice, tuplets: trebleRes.tuplets, clef: "treble", type: "melody_top" },
                bass: { voice: bassRes.voice, tuplets: bassRes.tuplets, clef: "bass", type: "melody_bottom" }
            };
        }
    }

}