import { audioEngine } from './audio.js';
import { TrackRegistry, TICKS_PER_STEP } from './utils.js';
import { generateMelodyLines, generateHarmonization, generateFullComposition, mutateNotes } from './logic.js';

/**
 * Task 379: ProjectCoordinator.
 * Extracts orchestration and signal glue from main.js into a formal command pattern.
 * Centralizes cross-manager communication and high-level compositional actions.
 */
export class ProjectCoordinator {
    constructor(getState, updateState, subManagers) {
        this.getState = getState;
        this.updateState = updateState;
        this.managers = subManagers; // { pianoRoll, arrangement, midi, session, etc }
        this.commandQueue = [];
    }

    /**
     * Formal Command Dispatcher.
     * Centralizes all domain-specific state mutations.
     */
    async execute(command, data = {}) {
        console.log(`[ProjectCoordinator] Executing Command: ${command}`, data);
        
        switch (command) {
            case 'GENERATE_MELODY':
                return this.handleGenerateMelody(data);
            case 'GENERATE_HARMONY':
                return this.handleGenerateHarmony(data);
            case 'AUTO_COMPOSE':
                return this.handleAutoCompose(data);
            case 'MUTATE_COLLECTION':
                return this.handleMutation(data);
            case 'TRANSFORM_SELECTION':
                return this.handleTransform(data);
            case 'ADD_TO_LIBRARY':
                return this.handleAddToLibrary(data);
            case 'POPULATE_DRUMS':
                return this.handlePopulateDrums(data);
            case 'APPLY_MACRO':
                return this.handleApplyMacro(data);
            case 'CHANGE_COLLECTION_TRACK':
                return this.handleChangeTrack(data);
            case 'RECALCULATE_BOUNDS':
                this.managers.recalculateGhostBounds(data.instanceId, data.dStep, data.dPitch);
                break;
            case 'SYNC_PLAYBACK':
                this.managers.syncPlayback();
                break;
            case 'REFRESH_VIEWS':
                this.refreshViews();
                break;
            default:
                console.warn(`Unknown command: ${command}`);
        }
    }

    async handleGenerateMelody(data) {
        const state = this.getState();
        const { root, type, rhythmNotes } = data;
        
        this.showLoading(true);
        try {
            const newMelody = await this.managers.runAsyncGeneration('generateMelody', { 
                scaleRoot: root, 
                scaleType: type, 
                steps: 32,
                rhythmNotes 
            });
            
            this.updateState(draft => {
                draft.notes = draft.notes.filter(n => n.type !== 'melody');
                draft.notes.push(...newMelody);
            });
            
            this.refreshViews();
        } catch (e) {
            throw new Error("Melody generation failed: " + e.message);
        } finally {
            this.showLoading(false);
        }
    }

    async handleGenerateHarmony(data) {
        const state = this.getState();
        const melodyNotes = state.notes.filter(n => n.type === 'melody');
        if (melodyNotes.length === 0) throw new Error("Need a melody to harmonize!");

        this.showLoading(true);
        try {
            const newHarmony = await this.managers.runAsyncGeneration('generateHarmony', { 
                melodyNotes, 
                scaleRoot: data.root, 
                scaleType: data.type, 
                style: data.style,
                options: {
                    lockExisting: state.lockExistingHarmony,
                    existingNotes: state.notes,
                    profileKey: state.activeOrchestrationProfile
                }
            });
            
            this.updateState(draft => {
                draft.notes = draft.notes.filter(n => n.type !== 'harmony');
                draft.notes.push(...newHarmony);
            });
            
            this.refreshViews();
        } catch (e) {
            throw new Error("Harmony generation failed: " + e.message);
        } finally {
            this.showLoading(false);
        }
    }

    async handleAutoCompose(data) {
        const state = this.getState();
        this.showLoading(true);
        try {
            const newComp = await this.managers.runAsyncGeneration('generateAutoComp', {
                form: data.form,
                motifNotes: data.motifNotes,
                scaleRoot: data.root,
                scaleType: data.type,
                harmonyStyle: state.harmonyStyle,
                globalScale: state.globalScale,
                profileKey: state.activeOrchestrationProfile
            });

            this.updateState(draft => {
                draft.notes = newComp;
            });

            this.refreshViews();
        } catch (e) {
            throw new Error("Auto-composition failed: " + e.message);
        } finally {
            this.showLoading(false);
        }
    }

    handleMutation(data) {
        const { ghost, type } = data;
        this.updateState(draft => {
            const instNotes = draft.notes.filter(n => 
                String(n.instanceId) === String(ghost.instanceId) || 
                (n.memberships && n.memberships.some(m => String(m.instanceId) === String(ghost.instanceId)))
            );
            if (instNotes.length === 0) return;

            const mutated = mutateNotes(instNotes.map(n => ({...n})), type);
            instNotes.forEach((n, i) => {
                if (mutated[i]) {
                    n.step = mutated[i].step;
                    n.pitch = mutated[i].pitch;
                    n.duration = mutated[i].duration;
                }
            });
        });
        this.execute('RECALCULATE_BOUNDS', { instanceId: ghost.instanceId });
        this.refreshViews();
    }

    handleTransform(data) {
        // Logic for modal transformations like Negative Harmony or Scale Remapping
        // These are handled by calling logic.js pure functions within updateState
        console.log("Transform selection:", data.type);
    }

    handleAddToLibrary(data) {
        const { type, name, notes, color } = data;
        const TICKS_PER_STEP = 120;

        this.updateState(draft => {
            const id = Date.now();
            const instId = id + 1;
            
            const groupNotes = notes.map(n => ({
                ...n,
                groupNoteId: n.groupNoteId || 'n_' + Math.random().toString(36).substr(2, 9),
                ticks: n.ticks ?? Math.round(n.step * TICKS_PER_STEP),
                durationTicks: n.durationTicks ?? Math.round(n.duration * TICKS_PER_STEP)
            }));

            draft[type].push({ id, name, notes: groupNotes, color, showGhost: true });
            
            if (!draft.instances) draft.instances = [];
            draft.instances.push({
                id: instId, groupId: id, type, stepOffset: 0, pitchOffset: 0, baseBounds: null
            });

            // Link existing sequence notes
            const targetCoords = new Set(notes.map(sn => `${Math.round(sn.ticks || sn.step * 120)}-${sn.pitch}-${sn.type}`));
            draft.notes.forEach(n => {
                const coord = `${Math.round(n.ticks || n.step * 120)}-${n.pitch}-${n.type}`;
                if (targetCoords.has(coord)) {
                    const match = groupNotes.find(gn => gn.pitch === n.pitch); // Simplified matching
                    const gNoteId = match ? match.groupNoteId : 'n_' + Math.random().toString(36).substr(2, 9);
                    if (!n.groupId) {
                        n.groupId = id; n.instanceId = instId; n.groupNoteId = gNoteId;
                    } else {
                        if (!n.memberships) n.memberships = [];
                        n.memberships.push({ groupId: id, instanceId: instId, groupNoteId: gNoteId });
                    }
                }
            });
        });
        
        this.execute('RECALCULATE_BOUNDS');
        this.refreshViews();
    }

    handlePopulateDrums(data) {
        const { pattern } = data;
        const state = this.getState();
        const patternLen = pattern.grid[0].length || 16;
        const maxTicks = state.notes.reduce((max, n) => Math.max(max, (n.ticks || n.step * 120) + (n.durationTicks || n.duration * 120)), 0);
        const totalSteps = Math.max(64, Math.ceil(maxTicks / (16 * 120)) * 16);

        this.updateState(draft => {
            let local = draft.drumPatterns.find(dp => String(dp.id) === String(pattern.id));
            if (!local) {
                local = { ...pattern, id: pattern.id || Date.now(), notes: [], color: '#4ade80', showGhost: true };
                draft.drumPatterns.push(local);
            }
            
            local.notes = [];
            local.grid.forEach((row, pIdx) => {
                row.forEach((active, s) => {
                    if (active) local.notes.push({
                        step: s, ticks: s * 120, durationTicks: 120,
                        pitch: Note.fromMidi([36, 38, 42, 44, 49][pIdx]),
                        duration: 1, type: 'drums', groupNoteId: `dn_${pIdx}_${s}`
                    });
                });
            });

            draft.notes = draft.notes.filter(n => n.type !== 'drums');
            draft.instances = draft.instances.filter(i => i.type !== 'drumPatterns');

            for (let offset = 0; offset < totalSteps; offset += patternLen) {
                const instId = Date.now() + offset + Math.floor(Math.random() * 1000);
                draft.instances.push({
                    id: instId, groupId: local.id, type: 'drumPatterns',
                    stepOffset: offset, pitchOffset: 0,
                    baseBounds: { startStep: 0, endStep: patternLen, minMidi: 36, maxMidi: 49 }
                });
                local.notes.forEach(gn => {
                    draft.notes.push({
                        ...gn, step: gn.step + offset, ticks: (gn.step + offset) * 120,
                        groupId: local.id, instanceId: instId, groupNoteId: gn.groupNoteId
                    });
                });
            }
        });
        this.refreshViews();
    }

    handleApplyMacro(data) {
        const { macroType, selectedNotes } = data;
        if (!selectedNotes || selectedNotes.length === 0) return;

        this.updateState(draft => {
            const initialStates = selectedNotes.map(n => ({...n}));
            selectedNotes.forEach(sn => {
                const target = draft.notes.find(dn => 
                    (dn.ticks === sn.ticks || stepsEqual(dn.step, sn.step)) && dn.pitch === sn.pitch && dn.type === sn.type
                );
                if (!target) return;

                if (macroType === 'oct-up') target.pitch = Note.transpose(target.pitch, '8P');
                else if (macroType === 'oct-down') target.pitch = Note.transpose(target.pitch, '-8P');
                else if (macroType === 'dur-double') {
                    target.duration *= 2;
                    target.durationTicks = (target.durationTicks || target.duration * 120) * 2;
                }
                // ... additional macro logic as needed ...
            });
        });
        this.refreshViews();
    }

    handleChangeTrack(data) {
        const { ghost, trackType } = data;
        this.updateState(draft => {
            draft.notes.forEach(n => {
                const match = String(n.instanceId) === String(ghost.instanceId) || 
                             (n.memberships && n.memberships.some(m => String(m.instanceId) === String(ghost.instanceId)));
                if (match) n.type = trackType;
            });
            const group = draft[ghost.type].find(g => String(g.id) === String(ghost.id));
            if (group) group.notes.forEach(n => n.type = trackType);
        });
        this.refreshViews();
    }

    refreshViews() {
        const state = this.getState();
        if (this.managers.pianoRoll) this.managers.pianoRoll.setNotes(state.notes, state.annotations);
        if (this.managers.arrangement && state.currentView === 'arrangement') this.managers.arrangement.updateLanes();
        this.managers.syncPlayback();
        if (this.managers.updateHarmonicAnalysis) this.managers.updateHarmonicAnalysis();
    }

    showLoading(show) {
        const overlay = document.getElementById('loading-overlay');
        if (overlay) overlay.classList.toggle('hidden', !show);
    }
}