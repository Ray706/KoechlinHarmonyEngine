import { Note } from "tonal";
import { pack, unpack } from "msgpackr";
import { TrackRegistry } from "./utils.js";
import { dbService } from './db.js';

/**
 * Project Manager for Koechlin Harmony Engine
 * Handles binary serialization, persistence, metadata, and file I/O.
 * Optimized for Phase 38 Task 222 (Binary project serialization).
 */
export class ProjectManager {
    constructor() {
        this.autosaveKey = 'koechlin_autosave_v3'; // Version bump for binary format
        this.legacyKey = 'koechlin_autosave_v2';
        this.autosaveProjectId = 'autosave';
        this._debounceTimer = null;
        this._projectDebounceTimer = null;
        this._initPromise = null;
    }

    async init() {
        if (!this._initPromise) {
            this._initPromise = dbService.open().catch(err => {
                console.warn('IndexedDB unavailable, falling back to localStorage:', err);
                this._initPromise = null;
            });
        }
        return this._initPromise;
    }

    async persistCollections(state) {
        try {
            await this.init();
            const ops = [];

            if (state.phrases) {
                for (const item of state.phrases) {
                    ops.push(dbService.savePhrase({ id: String(item.id), ...item }));
                }
            }
            if (state.melodies) {
                for (const item of state.melodies) {
                    ops.push(dbService.saveMelody({ id: String(item.id), ...item }));
                }
            }
            if (state.drumPatterns) {
                for (const item of state.drumPatterns) {
                    ops.push(dbService.saveDrumPattern({ id: String(item.id), ...item }));
                }
            }
            if (state.tuningGroups) {
                for (const item of state.tuningGroups) {
                    ops.push(dbService.saveTuning({ id: String(item.id), ...item }));
                }
            }
            if (state.multiCollections) {
                for (const item of state.multiCollections) {
                    ops.push(dbService.saveMulti({ id: String(item.id), ...item }));
                }
            }
            if (state.samples) {
                for (const item of state.samples) {
                    ops.push(dbService.saveSample({ id: String(item.id), ...item }));
                }
            }
            if (state.wavetables) {
                for (const item of state.wavetables) {
                    ops.push(dbService.saveWavetable({ id: String(item.id), ...item }));
                }
            }
            if (state.spatialNodes) {
                for (const item of state.spatialNodes) {
                    ops.push(dbService._put('envPresets', { id: 'spatial_' + item.id, ...item }));
                }
            }

            await Promise.allSettled(ops);
        } catch (e) {
            console.warn('IndexedDB persist failed:', e);
        }
    }

    debouncedPersistCollections(state) {
        if (this._debounceTimer) clearTimeout(this._debounceTimer);
        this._debounceTimer = setTimeout(() => {
            this.persistCollections(state);
            this._debounceTimer = null;
        }, 2000);
    }

    async persistProject(state) {
        try {
            await this.init();
            const snapshot = typeof structuredClone === 'function'
                ? structuredClone(state)
                : JSON.parse(JSON.stringify(state));
            await dbService.saveProject({
                id: this.autosaveProjectId,
                name: state.metadata?.title || 'Autosave',
                state: snapshot,
                metadata: snapshot.metadata
            });
        } catch (e) {
            // localStorage remains the synchronous fallback used by older
            // browsers and private contexts where IndexedDB is unavailable.
            console.warn('IndexedDB project autosave failed; local fallback remains active:', e);
        }
    }

    debouncedPersistProject(state) {
        if (this._projectDebounceTimer) clearTimeout(this._projectDebounceTimer);
        this._projectDebounceTimer = setTimeout(() => {
            this.persistProject(state);
            this._projectDebounceTimer = null;
        }, 2000);
    }

    async loadAutosaveFromIndexedDB() {
        try {
            await this.init();
            const saved = await dbService.loadProject(this.autosaveProjectId);
            return saved?.state ? this.migrateToTicks(saved.state) : null;
        } catch (e) {
            console.warn('IndexedDB project load unavailable:', e);
            return null;
        }
    }

    async loadAllCollections() {
        try {
            await this.init();
            const [phrases, melodies, drumPatterns, tunings, multis, samples, wavetables] = await Promise.all([
                dbService.listPhrases().catch(() => []),
                dbService.listMelodies().catch(() => []),
                dbService.listDrumPatterns().catch(() => []),
                dbService.listTunings().catch(() => []),
                dbService.listMultis().catch(() => []),
                dbService.listSamples().catch(() => []),
                dbService.listWavetables().catch(() => [])
            ]);
            return { phrases, melodies, drumPatterns, tunings, multis, samples, wavetables };
        } catch (e) {
            console.warn('IndexedDB load failed:', e);
            return { phrases: [], melodies: [], drumPatterns: [], tunings: [], multis: [], samples: [], wavetables: [] };
        }
    }

    saveToLocalStorage(state) {
        try {
            const payload = {
                notes: state.notes,
                markers: state.markers,
                tempo: state.tempo,
                harmonyStyle: state.harmonyStyle,
                scale: state.scale,
                tuning: state.tuning,
                mixer: state.mixer,
                showChordLabels: state.showChordLabels,
                useFlats: state.useFlats,
                tuningGroups: state.tuningGroups,
                phrases: state.phrases,
                melodies: state.melodies,
                instances: state.instances,
                samples: state.samples,
                wavetables: state.wavetables,
                mutedTracks: Array.from(state.mutedTracks || []),
                soloTracks: Array.from(state.soloTracks || []),
                hiddenTracks: Array.from(state.hiddenTracks || []),
                // Environment settings
                theme: state.theme,
                reverb: state.reverb,
                courseMode: state.courseMode,
                checkVoiceCrossing: state.checkVoiceCrossing,
                minimapPosition: state.minimapPosition,
                showGhostLabels: state.showGhostLabels,
                chordLabelMode: state.chordLabelMode,
                chordRespell: state.chordRespell,
                mergeLabels: state.mergeLabels,
                disambiguateOverlaps: state.disambiguateOverlaps,
                globalScale: state.globalScale,
                metadata: state.metadata,
                annotations: state.annotations,
                showAnnotationsAlways: state.showAnnotationsAlways,
                spatialNodes: state.spatialNodes,
                showSpatialRouting: state.showSpatialRouting,
                
                binauralPaths: state.binauralPaths || [],
                // localLibrary is now stored globally across projects in project.js
            };

            // Phase 38 Task 222: Binary Project Serialization
            const buffer = pack(payload);
            
            let binaryString = "";
            const len = buffer.byteLength;
            for (let i = 0; i < len; i++) {
                binaryString += String.fromCharCode(buffer[i]);
            }
            
            localStorage.setItem(this.autosaveKey, binaryString);
        } catch (e) {
            console.error("Binary autosave failed", e);
        }

        // IndexedDB is the durable project store. Keep the binary local copy as
        // a synchronous compatibility fallback for older/private browsers.
        this.debouncedPersistProject(state);
        this.debouncedPersistCollections(state);
    }

    /**
     * Phase 65: Task 378.1 - Data Migration
     * Converts legacy projects using float 'step' to discrete 'ticks'.
     */
    migrateToTicks(payload) {
        if (!payload || !payload.notes) return payload;
        const TICKS_PER_STEP = 120;
        
        payload.notes = payload.notes.map(n => {
            if (n.ticks === undefined && n.step !== undefined) {
                n.ticks = Math.round(n.step * TICKS_PER_STEP);
                n.durationTicks = Math.round(n.duration * TICKS_PER_STEP);
            }
            return n;
        });

        if (payload.phrases) {
            payload.phrases.forEach(p => {
                p.notes = p.notes.map(n => {
                    if (n.ticks === undefined && n.step !== undefined) {
                        n.ticks = Math.round(n.step * TICKS_PER_STEP);
                        n.durationTicks = Math.round(n.duration * TICKS_PER_STEP);
                    }
                    return n;
                });
            });
        }
        // Repeat for melodies, tuningGroups etc if necessary
        ['phrases', 'melodies', 'tuningGroups', 'drumPatterns', 'multiCollections'].forEach(type => {
            if (payload[type]) {
                payload[type].forEach(item => {
                    if (item.notes) {
                        item.notes.forEach(n => {
                            if (n.ticks === undefined && n.step !== undefined) {
                                n.ticks = Math.round(n.step * TICKS_PER_STEP);
                                n.durationTicks = Math.round(n.duration * TICKS_PER_STEP);
                            }
                        });
                    }
                });
            }
        });

        return payload;
    }

    async saveGlobalLocalLibrary(data) {
        localStorage.setItem('koechlin_global_local_library', JSON.stringify(data));
        try {
            await this.init();
            for (const item of data) {
                await dbService.saveLibraryItem({ id: String(item.id), ...item });
            }
        } catch (e) {
            console.warn('IndexedDB library save failed:', e);
        }
    }

    loadGlobalLocalLibrary() {
        const saved = localStorage.getItem('koechlin_global_local_library');
        try {
            return saved ? JSON.parse(saved) : [];
        } catch (e) {
            return [];
        }
    }

    async loadFromIndexedDB() {
        try {
            const { phrases, melodies, drumPatterns, tunings, multis, samples, wavetables } = await this.loadAllCollections();
            const libraryItems = await dbService.listLibrary().catch(() => []);
            const autosave = await this.loadAutosaveFromIndexedDB();
            return { phrases, melodies, drumPatterns, tunings, multis, samples, wavetables, libraryItems, autosave };
        } catch (e) {
            return null;
        }
    }

    loadFromLocalStorage() {
        const saved = localStorage.getItem(this.autosaveKey);
        if (!saved) {
            // Check legacy JSON storage for backward compatibility
            const legacy = localStorage.getItem(this.legacyKey);
            if (legacy) {
                try { return JSON.parse(legacy); } catch(e) { return null; }
            }
            return null;
        }

        try {
            // Convert binary string back to Uint8Array
            const buffer = new Uint8Array(saved.length);
            for (let i = 0; i < saved.length; i++) {
                buffer[i] = saved.charCodeAt(i);
            }
            const payload = unpack(buffer);
            return this.migrateToTicks(payload);
        } catch (e) {
            console.error("Binary unpack failed, checking legacy fallback", e);
            // Fallback for corrupted binary string
            try { return JSON.parse(saved); } catch(err) { return null; }
        }
    }

    exportProject(state) {
        const data = {
            metadata: {
                app: "Koechlin Harmony Engine",
                version: "3.0.0 (Binary)",
                author: state.metadata?.author || "Anonymous",
                timestamp: new Date().toISOString(),
                tags: [state.harmonyStyle, state.scale]
            },
            payload: {
                notes: state.notes,
                markers: state.markers,
                tempo: state.tempo,
                settings: {
                    harmonyStyle: state.harmonyStyle,
                    scale: state.scale,
                    tuning: state.tuning,
                    mixer: state.mixer,
                    showChordLabels: state.showChordLabels,
                    useFlats: state.useFlats,
                    tuningGroups: state.tuningGroups,
                    phrases: state.phrases,
                    melodies: state.melodies,
                    instances: state.instances,
                    samples: state.samples,
                    mutedTracks: Array.from(state.mutedTracks || []),
                    soloTracks: Array.from(state.soloTracks || []),
                    hiddenTracks: Array.from(state.hiddenTracks || []),
                    // Environment settings
                    theme: state.theme,
                    reverb: state.reverb,
                    courseMode: state.courseMode,
                    checkVoiceCrossing: state.checkVoiceCrossing,
                    minimapPosition: state.minimapPosition,
                    showGhostLabels: state.showGhostLabels,
                    chordLabelMode: state.chordLabelMode,
                    chordRespell: state.chordRespell,
                    mergeLabels: state.mergeLabels,
                    disambiguateOverlaps: state.disambiguateOverlaps,
                    globalScale: state.globalScale,
                    metadata: state.metadata,
                    annotations: state.annotations,
                    showAnnotationsAlways: state.showAnnotationsAlways,
                    spatialNodes: state.spatialNodes,
                    showSpatialRouting: state.showSpatialRouting,

                    binauralPaths: state.binauralPaths || []
                }
            }
        };

        // Export as raw binary file
        const buffer = pack(data);
        const blob = new Blob([buffer], { type: "application/octet-stream" });
        this._download(blob, (state.metadata?.title?.replace(/\s+/g, '_') || "project") + ".koechlin");
    }

    _download(blob, filename) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    exportABC(state) {
        const title = state.metadata?.title || "Koechlin Composition";
        const author = state.metadata?.author || "Anonymous";
        let abc = `X:1\nT:${title}\nC:${author}\nM:4/4\nL:1/16\nQ:1/4=${state.tempo}\nK:${state.scale}\n`;
        
        const trackTypes = TrackRegistry.getTrackIds().filter(t => t !== 'rhythm' && t !== 'drums');
        
        trackTypes.forEach((track, idx) => {
            const trackNotes = state.notes.filter(n => n.type === track).sort((a,b) => a.step - b.step);
            if (trackNotes.length === 0) return;
            
            abc += `V:${idx + 1} name="${track.toUpperCase()}"\n`;
            let cursor = 0;
            trackNotes.forEach(n => {
                if (n.step > cursor) {
                    const gap = Math.round(n.step - cursor);
                    if (gap > 0) abc += `z${gap} `;
                }
                const p = n.pitch.replace('#', '^').replace('b', '_');
                abc += `[${p}]${Math.round(n.duration)} `;
                cursor = n.step + n.duration;
            });
            abc += `\n`;
        });
        
        const blob = new Blob([abc], { type: "text/plain" });
        this._download(blob, (title.replace(/\s+/g, '_') || "score") + ".abc");
    }

    exportMusicXML(state) {
        const title = state.metadata?.title || "Koechlin Composition";
        const author = state.metadata?.author || "Anonymous";
        
        let xml = `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
        <!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 3.1 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
        <score-partwise version="3.1">
          <work><work-title>${title}</work-title></work>
          <identification><creator type="composer">${author}</creator></identification>
          <part-list>`;
        
        const trackTypes = TrackRegistry.getTrackIds().filter(t => t !== 'rhythm' && t !== 'drums');
        const activeTracks = trackTypes.filter(t => state.notes.some(n => n.type === t));
        
        // Task 382: Logic for Orchestral Part Grouping
        const groupings = {
            'SATB': ['soprano', 'alto', 'tenor', 'harmony_bass'],
            'Winds': ['melody', 'harmony'], // Heuristic mapping
            'Strings': ['bass', 'pad']
        };

        let groupCount = 1;
        const processedTracks = new Set();

        Object.entries(groupings).forEach(([groupName, tracks]) => {
            const activeInGroup = tracks.filter(t => activeTracks.includes(t));
            if (activeInGroup.length > 1) {
                xml += `<part-group type="start" number="${groupCount}">
                    <group-name>${groupName}</group-name>
                    <group-symbol>bracket</group-symbol>
                </part-group>`;
                
                activeInGroup.forEach(t => {
                    const idx = activeTracks.indexOf(t);
                    xml += `<score-part id="P${idx+1}"><part-name>${t.toUpperCase()}</part-name></score-part>`;
                    processedTracks.add(t);
                });

                xml += `<part-group type="stop" number="${groupCount}"/>`;
                groupCount++;
            }
        });

        // Add remaining single tracks
        activeTracks.forEach((t, i) => {
            if (!processedTracks.has(t)) {
                xml += `<score-part id="P${i+1}"><part-name>${t.toUpperCase()}</part-name></score-part>`;
            }
        });
        
        xml += `</part-list>`;

        activeTracks.forEach((t, i) => {
            xml += `<part id="P${i+1}"><measure number="1">`;
            xml += `<attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time></attributes>`;
            
            const trackNotes = state.notes.filter(n => n.type === t).sort((a,b) => a.step - b.step);
            let cursor = 0;
            trackNotes.forEach(n => {
                if (n.step > cursor) {
                    const gap = Math.round(n.step - cursor);
                    xml += `<note><rest/><duration>${gap}</divisions></note>`;
                }
                const p = Note.get(n.pitch);
                xml += `<note><pitch><step>${p.step}</step><octave>${p.oct}</octave>${p.acc ? `<alter>${p.acc === '#' ? 1 : -1}</alter>` : ''}</pitch><duration>${Math.round(n.duration)}</duration><type>16th</type></note>`;
                cursor = n.step + n.duration;
            });
            xml += `</measure></part>`;
        });
        
        xml += `</score-partwise>`;
        const blob = new Blob([xml], { type: "application/vnd.recordare.musicxml+xml" });
        this._download(blob, (title.replace(/\s+/g, '_') || "score") + ".musicxml");
    }
}
