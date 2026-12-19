import { Note, Chord, Scale } from "tonal";
import { stepsEqual, quantizeStep, TrackRegistry, CoordinateService, getNoteCoordKey, TICKS_PER_STEP } from './utils.js';
import { PianoRollRenderer } from './PianoRollRenderer.js';
import { InteractionManager } from './PianoRollInteraction.js';

export class PianoRoll {
    constructor(canvasId, callbacks) {
        this.canvas = document.getElementById(canvasId);
        this.ctx = this.canvas.getContext('2d');
        
        // Layered Canvases (Phase 38 Task 221)
        this.bgCanvasLayer = document.getElementById('canvas-bg');
        this.bgCtxLayer = this.bgCanvasLayer.getContext('2d', { alpha: false });
        
        this.dataCanvasLayer = document.getElementById('canvas-data');
        this.dataCtxLayer = this.dataCanvasLayer.getContext('2d');
        
        this.overlayCanvasLayer = document.getElementById('canvas-overlay');
        this.overlayCtxLayer = this.overlayCanvasLayer.getContext('2d');

        // Task 397: Architecture Split
        this.renderer = new PianoRollRenderer(
            { bg: this.bgCanvasLayer, data: this.dataCanvasLayer, overlay: this.overlayCanvasLayer, ui: this.canvas },
            { bg: this.bgCtxLayer, data: this.dataCtxLayer, overlay: this.overlayCtxLayer, ui: this.ctx }
        );
        this.interaction = new InteractionManager(this, callbacks);

        this.onChange = callbacks.onChange;
        this.onPreview = callbacks.onPreview;
        this.onZoomChange = callbacks.onZoomChange;
        this.onSelectNote = callbacks.onSelectNote;
        this.onUnfoldRequired = callbacks.onUnfoldRequired;
        
        this.notes = [];
        this.markers = [];
        this.ghostGroups = []; // { id, startStep, endStep, minMidi, maxMidi, color, active }
        this.selectedNotes = [];
        this.selectionBox = null;
        this.spatialHash = new Map();
        this.additiveSelect = false;
        this.edgeScroll = { vx: 0, vy: 0 };
        this.drawMode = 'normal';
        this.activeDrawGroupId = null;
        this.activeDrawInstanceId = null;
        this.selectedGhostId = null;
        this.selectedGhostInstId = null;
        this.highlightedInstanceId = null;
        this.ghostHoldTimer = null;
        this.onEmptyBoxCreated = callbacks.onEmptyBoxCreated;
        this.onNewGroupStarted = callbacks.onNewGroupStarted;
        this.onToolChanged = callbacks.onToolChanged;
        this.onNotesEdited = callbacks.onNotesEdited;
        this.onNotesDeleted = callbacks.onNotesDeleted;
        this.onInstanceMoved = callbacks.onInstanceMoved;
        this.onNoteAdded = callbacks.onNoteAdded;
        this.onGhostDeleted = callbacks.onGhostDeleted;
        this.onGhostLongPress = callbacks.onGhostLongPress;
        this.onAnnotationPlaced = callbacks.onAnnotationPlaced;
        this.onAnnotationClicked = callbacks.onAnnotationClicked;
        this.onNodePlacedOnNote = callbacks.onNodePlacedOnNote;
        this.onNodeToNodeLinked = callbacks.onNodeToNodeLinked;
        this.onNodeUnlinked = callbacks.onNodeUnlinked;
        this.onNodeMoved = callbacks.onNodeMoved;
        this.onNodeDelete = callbacks.onNodeDelete;
        this.onScroll = callbacks.onScroll;
        this.annotations = [];
        this.spatialNodes = [];
        this.showAnnotationsAlways = true;
        this.labelHitBoxes = [];
        
        // Load Icons for Spatial Nodes (Phase 71 Refinement)
        this.spatialIcons = {
            origin: new Image(),
            pin: new Image()
        };
        this.spatialIcons.origin.src = '/trip_origin.svg';
        this.spatialIcons.pin.src = '/location_pin.svg';
        this.visibleRange = { min: 21, max: 108 }; // A0 to C8
        this.globalScale = '12-tone';
        this.validMidis = [];
        this.hiddenTracks = new Set();
        this.moveSnapMode = 'none';
        this.panLockMode = 'both';
        this.showSpatialRouting = true;
        this.spatialRouteMode = 'place';
        this.selectedAnnotations = new Set();
        this.updateValidMidis();
        
        this.activeTuning = '12tet';
        this.pickingModeActive = false;
        this.pickingColor = '#fff';
        this.lastClickedNote = null;
        this.disambiguateOverlaps = false;
        this.onDisambiguateRequired = callbacks.onDisambiguateRequired;
        this.onSingletonLabelClicked = callbacks.onSingletonLabelClicked;
        this.remoteSelections = new Map(); // userId -> { selections: [], username: "", color: "" }
        // Dimensions
        this.width = 0;
        this.height = 0;
        this.keysWidth = 50;
        this.baseColWidth = 40;
        this.baseRowHeight = 20;
        this.zoom = 1;
        this.colWidth = this.baseColWidth * this.zoom;
        this.rowHeight = this.baseRowHeight * this.zoom;
        this.showChordLabels = false;
        this.chordLabelMode = 'vertical';
        this.showGhostLabels = false;
        this.useFlats = false;
        this.chordRespell = 'auto';
        this.mergeLabels = false;
        
        this.panX = 0;
        this.panY = 0;
        this.playheadStep = -1;
        this.tool = 'draw';
        this.showVelocity = false;
        this.automationTarget = 'velocity';
        this.velocityHeight = 60;
        this.snap = 0.25;

        // Interaction state
        this.isDragging = false;
        this.dragNote = null;
        this.dragAction = null; 
        this.startX = 0;
        this.startY = 0;
        this.startPanX = 0;
        this.startPanY = 0;
        this.initialNote = null;
        this.currentX = 0;
        this.currentY = 0;
        
        this.isPinching = false;
        this.initialPinchDist = 0;
        this.initialZoom = 1;
        
        this.onLibraryDrop = callbacks.onLibraryDrop;

        // Bind events
        window.addEventListener('resize', () => this.resize());
        this.canvas.addEventListener('mousedown', (e) => this.onDown(e));
        
        this.canvas.addEventListener('dragover', (e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
        });

        this.canvas.addEventListener('drop', (e) => {
            e.preventDefault();
            const dataStr = e.dataTransfer.getData('application/json');
            if (!dataStr) return;
            try {
                const data = JSON.parse(dataStr);
                if (this.onLibraryDrop) {
                    const {x, y} = this.getCoords(e);
                    const step = this.getStepAt(x);
                    const pitch = this.getPitchAt(y);
                    this.onLibraryDrop(data.type, data.id, step, pitch);
                }
            } catch(err) {
                console.error("Drop error", err);
            }
        });
        this.canvas.addEventListener('mousemove', (e) => this.onMove(e));
        this.canvas.addEventListener('mouseup', (e) => this.onUp(e));
        this.canvas.addEventListener('mouseleave', (e) => this.onUp(e));
        
        this.canvas.addEventListener('touchstart', (e) => this.onDown(e), {passive: false});
        this.canvas.addEventListener('touchmove', (e) => this.onMove(e), {passive: false});
        this.canvas.addEventListener('touchend', (e) => this.onUp(e));
        
        this.activeVelocityNote = null;

        // Selective Redraw Flags
        this.bgNeedsUpdate = true;
        this.dataNeedsUpdate = true;
        this.overlayNeedsUpdate = true;

        // Minimap settings
        this.minimapWidth = 160;
        this.minimapHeight = 100;
        this.minimapPadding = 10;
        this.minimapPosition = 'bottom-right';

        this.bgCanvas = document.createElement('canvas');
        this.bgCtx = this.bgCanvas.getContext('2d', { alpha: false });
        this.keysCanvas = document.createElement('canvas');
        this.keysCtx = this.keysCanvas.getContext('2d');
        this.minimapCanvas = document.createElement('canvas');
        this.minimapCtx = this.minimapCanvas.getContext('2d');
        this.bgNeedsUpdate = true;

        this.resize();
        this.renderLoop();
    }

    renderLoop() {
        // User interaction updates
        if (this.interaction.isDragging) {
            // ... existing edge scroll logic ...
        }

        // Task 397: Delegation to Renderer
        this.renderer.draw(window.koechlinState, this);
        
        requestAnimationFrame(() => this.renderLoop());
    }

    get numRows() {
        return this.validMidis.length;
    }

    getMidiFromRow(rowIndex) {
        if (rowIndex < 0 || rowIndex >= this.numRows) return null;
        return this.validMidis[this.numRows - 1 - rowIndex];
    }

    getRowFromMidi(midi) {
        const idx = this.validMidis.indexOf(midi);
        if (idx === -1) return -1;
        return this.numRows - 1 - idx;
    }

    updateValidMidis() {
        this.validMidis = [];
        if (this.globalScale === '12-tone') {
            for (let m = this.visibleRange.min; m <= this.visibleRange.max; m++) {
                this.validMidis.push(m);
            }
        } else if (this.globalScale.startsWith('custom-')) {
            const customScale = window.customScales && window.customScales[this.globalScale];
            if (customScale) {
                const degrees = new Set(customScale.activeDegrees);
                const tones = customScale.tones;
                for (let m = this.visibleRange.min; m <= this.visibleRange.max; m++) {
                    // For custom ET, just use the modulo of the midi note against the ET size
                    // Since midi notes represent steps in the custom tuning in PianoRoll
                    // e.g. for 31-tet, visibleRange might be 0 to 124, steps are 0,1,2...30 per octave.
                    if (degrees.has(m % tones)) {
                        this.validMidis.push(m);
                    }
                }
            }
        } else if (this.globalScale === 'scala-custom' && window.scalaTuningData) {
            const count = window.scalaTuningData.count;
            // Assumes scala degrees are all valid in the scale if we select "Scala Custom"
            for (let m = this.visibleRange.min; m <= this.visibleRange.max; m++) {
                this.validMidis.push(m);
            }
        } else if (['31-tet', '53-tet', 'just-intonation', 'pythagorean'].includes(this.globalScale)) {
            for (let m = this.visibleRange.min; m <= this.visibleRange.max; m++) {
                this.validMidis.push(m);
            }
        } else if (this.globalScale === 'pelog') {
            const validPCs = new Set([0, 1, 3, 7, 8]);
            for (let m = this.visibleRange.min; m <= this.visibleRange.max; m++) {
                if (validPCs.has(m % 12)) this.validMidis.push(m);
            }
        } else if (this.globalScale === 'javanese-slendro' || this.globalScale === 'peruvian-pentatonic') {
            const validPCs = new Set([0, 3, 5, 8, 10]);
            for (let m = this.visibleRange.min; m <= this.visibleRange.max; m++) {
                if (validPCs.has(m % 12)) this.validMidis.push(m);
            }
        } else {
            const scale = Scale.get(this.globalScale);
            if (scale && scale.notes && scale.notes.length > 0) {
                // Fix Task 87: Use chromas (0-11) for robust enharmonic matching.
                // pcSet comparison fails on keys like C# Major where E# (chroma 5) is expected but MIDI returns F.
                const chromas = new Set(scale.notes.map(n => Note.chroma(n)));
                for (let m = this.visibleRange.min; m <= this.visibleRange.max; m++) {
                    if (chromas.has(m % 12)) {
                        this.validMidis.push(m);
                    }
                }
            } else {
                for (let m = this.visibleRange.min; m <= this.visibleRange.max; m++) {
                    this.validMidis.push(m);
                }
            }
        }
    }

    setGlobalScale(scaleStr) {
        const centerRow = CoordinateService.getRowIndex(this.height / 2, 0, this.panY, this.rowHeight);
        const centerMidi = this.getMidiFromRow(centerRow) || 60;
        
        this.globalScale = scaleStr;
        this.updateValidMidis();
        
        let newCenterRow = this.getRowFromMidi(centerMidi);
        if (newCenterRow === -1) {
            let minDist = Infinity;
            for (let i = 0; i < this.validMidis.length; i++) {
                const dist = Math.abs(this.validMidis[i] - centerMidi);
                if (dist < minDist) {
                    minDist = dist;
                    newCenterRow = this.numRows - 1 - i;
                }
            }
        }
        
        this.panY = Math.max(0, newCenterRow * this.rowHeight - this.height / 2);
        this.clampPan();
        this.bgNeedsUpdate = true;
        this.triggerRedraw();
    }

    triggerRedraw() {
        this.bgNeedsUpdate = true;
        this.dataNeedsUpdate = true;
        this.overlayNeedsUpdate = true;
    }

    triggerDataRedraw() {
        this.dataNeedsUpdate = true;
    }

    triggerOverlayRedraw() {
        this.overlayNeedsUpdate = true;
    }

    setZoom(newZoom) {
        const centerX = this.panX + (this.width - this.keysWidth) / 2;
        const centerY = this.panY + this.height / 2;
        
        const logicalX = centerX / this.colWidth;
        const logicalY = centerY / this.rowHeight;

        this.zoom = newZoom;
        this.colWidth = this.baseColWidth * this.zoom;

        // Task 64: Dynamic Grid Row Count based on Tuning
        if (this.activeTuning === '31tet') {
            this.visibleRange = { min: 0, max: 124 }; // 4 octaves of 31
            this.rowHeight = (this.baseRowHeight * this.zoom) * (12/31);
        } else if (this.activeTuning === '53tet') {
            this.visibleRange = { min: 0, max: 212 }; // 4 octaves of 53
            this.rowHeight = (this.baseRowHeight * this.zoom) * (12/53);
        } else {
            this.visibleRange = { min: 21, max: 108 }; 
            this.rowHeight = this.baseRowHeight * this.zoom;
        }
        this.updateValidMidis();

        this.panX = logicalX * this.colWidth - (this.width - this.keysWidth) / 2;
        this.panY = logicalY * this.rowHeight - this.height / 2;
        
        this.clampPan();
        this.bgNeedsUpdate = true;
        this.triggerRedraw();
    }

    clampPan() {
        if (this.panX < 0) this.panX = 0;
        const maxPanY = Math.max(0, this.numRows * this.rowHeight - this.height);
        if (this.panY < 0) this.panY = 0;
        if (this.panY > maxPanY) this.panY = maxPanY;
    }

    setSnap(val) {
        this.snap = val;
    }

    setMinimapPosition(pos) {
        this.minimapPosition = pos;
        this.triggerRedraw();
    }

    setPickingMode(active, color = '#fff') {
        this.pickingModeActive = active;
        this.pickingColor = color;
        this.triggerRedraw();
    }

    setTool(tool, options = {}) {
        const oldTool = this.tool;
        const oldDrawMode = this.drawMode;
        
        if (tool !== 'draw') {
            this.drawMode = 'normal';
            this.activeDrawGroupId = null;
            this.activeDrawInstanceId = null;
        }
        if (tool === 'velocity') {
            this.showVelocity = !this.showVelocity;
            this.bgNeedsUpdate = true;
            this.triggerRedraw();
            return;
        }
        if (tool === 'automation-change') {
             this.bgNeedsUpdate = true;
             this.triggerRedraw();
             return;
        }
        
        this.tool = tool;
        
        if (oldTool !== tool || (tool !== 'draw' && oldDrawMode !== 'normal')) {
            if (this.onToolChanged) this.onToolChanged();
        }
        
        if (this.onSelectNote) this.onSelectNote(options);
        if (tool === 'pan') this.canvas.style.cursor = 'grab';
        else if (tool === 'erase') this.canvas.style.cursor = 'no-drop';
        else if (tool === 'resize') this.canvas.style.cursor = 'ew-resize';
        else if (tool === 'move') this.canvas.style.cursor = 'move';
        else if (tool === 'select') this.canvas.style.cursor = 'default';
        else if (tool === 'inspect') this.canvas.style.cursor = 'help';
        else this.canvas.style.cursor = 'crosshair';
        this.triggerRedraw();
    }

    resize() {
        const parent = this.canvas.parentElement;
        if (!parent) return;
        const rect = parent.getBoundingClientRect();
        
        if (rect.width <= 0 || rect.height <= 0) {
            if (!this._resizeRetryCount) this._resizeRetryCount = 0;
            if (this._resizeRetryCount < 10) {
                this._resizeRetryCount++;
                setTimeout(() => this.resize(), 100);
            }
            return;
        }
        this._resizeRetryCount = 0;

        const dpr = window.devicePixelRatio || 1;
        this.dpr = dpr;
        this.width = Math.floor(rect.width);
        this.height = Math.floor(rect.height);

        const canvases = [this.canvas, this.bgCanvasLayer, this.dataCanvasLayer, this.overlayCanvasLayer];
        const contexts = [this.ctx, this.bgCtxLayer, this.dataCtxLayer, this.overlayCtxLayer];

        canvases.forEach((c, idx) => {
            c.width = Math.round(this.width * dpr);
            c.height = Math.round(this.height * dpr);
            c.style.width = `${this.width}px`;
            c.style.height = `${this.height}px`;
            
            const ctx = contexts[idx];
            ctx.resetTransform();
            ctx.scale(dpr, dpr);
            if (idx === 0 || idx === 1) ctx.translate(0.5, 0.5); // Snap grid lines
        });
        
        if (this.panY === 0 && this.height > 0) {
            const c4Index = this.getRowFromMidi(60) !== -1 ? this.getRowFromMidi(60) : Math.floor(this.numRows / 2);
            this.panY = Math.max(0, (c4Index * this.rowHeight) - (this.height / 2));
        }
        
        this.bgNeedsUpdate = true;
        this.dataNeedsUpdate = true;
        this.overlayNeedsUpdate = true;
    }

    updateSpatialHash() {
        this.spatialHash.clear();
        this.notes.forEach(note => {
            const startChunk = Math.floor(note.step / 4);
            const endChunk = Math.floor((note.step + note.duration) / 4);
            for (let i = startChunk; i <= endChunk; i++) {
                if (!this.spatialHash.has(i)) this.spatialHash.set(i, []);
                this.spatialHash.get(i).push(note);
            }
        });
    }

    setMarkers(markers) {
        this.markers = Array.isArray(markers) ? markers : [];
        this.triggerRedraw();
    }

    setSpatialNodes(nodes) {
        this.spatialNodes = Array.isArray(nodes) ? nodes : [];
        this.bgNeedsUpdate = true;
        this.triggerRedraw();
    }

    setNotes(notes, annotations = null) {
        const oldSelected = this.selectedNotes || [];
        this.annotations = annotations || (window.koechlinState ? window.koechlinState.annotations : []) || [];
        this.notes = Array.isArray(notes) ? notes.map(n => ({ ...n })) : [];
        
        if (this.globalScale !== '12-tone') {
            let outOfScale = false;
            for (let n of this.notes) {
                const midi = Note.midi(n.pitch);
                if (midi && !this.validMidis.includes(midi)) {
                    outOfScale = true;
                    break;
                }
            }
            if (outOfScale && this.onUnfoldRequired) this.onUnfoldRequired();
        }

        this.selectedNotes = this.notes.filter(n => 
            oldSelected.some(os => stepsEqual(os.step, n.step) && os.pitch === n.pitch && os.type === n.type)
        );

        this.updateSpatialHash();
        this.bgNeedsUpdate = true;
        this.dataNeedsUpdate = true;
        this.overlayNeedsUpdate = true;
    }

    setPlayhead(step) {
        this.playheadStep = step;
        this.overlayNeedsUpdate = true;
    }

    getCoords(e) {
        const rect = this.canvas.getBoundingClientRect();
        let clientX, clientY;
        if (e.touches && e.touches.length > 0) {
            clientX = e.touches[0].clientX;
            clientY = e.touches[0].clientY;
        } else if (e.changedTouches && e.changedTouches.length > 0) {
            clientX = e.changedTouches[0].clientX;
            clientY = e.changedTouches[0].clientY;
        } else {
            clientX = e.clientX;
            clientY = e.clientY;
        }
        return {
            x: clientX - rect.left,
            y: clientY - rect.top
        };
    }

    getTouchDist(touches) {
        const dx = touches[0].clientX - touches[1].clientX;
        const dy = touches[0].clientY - touches[1].clientY;
        return Math.sqrt(dx * dx + dy * dy);
    }

    getNoteAt(x, y) {
        if (x < this.keysWidth) return null;
        if (this.showVelocity && y > this.height - this.velocityHeight) {
            // Note hit testing in velocity lane
            const stepX = CoordinateService.getStep(x, this.keysWidth, this.panX, this.colWidth);
            const chunk = Math.floor(stepX / 4);
            const candidates = this.spatialHash.get(chunk) || [];
            for (let i = candidates.length - 1; i >= 0; i--) {
                const n = candidates[i];
                if (stepX >= n.step && stepX <= n.step + n.duration) {
                    return n;
                }
            }
            return null;
        }
        const stepX = CoordinateService.getStep(x, this.keysWidth, this.panX, this.colWidth);
        const chunk = Math.floor(stepX / 4);
        const candidates = this.spatialHash.get(chunk) || [];
        const pitchIndex = CoordinateService.getRowIndex(y, 0, this.panY, this.rowHeight);
        const midiVal = this.getMidiFromRow(pitchIndex);
        
        // Reverse iteration over candidates
        for (let i = candidates.length - 1; i >= 0; i--) {
            const n = candidates[i];
            const nMidi = Note.midi(n.pitch);
            if (nMidi === midiVal && stepX >= n.step && stepX <= n.step + n.duration) {
                return n;
            }
        }
        return null;
    }

    formatPitch(pitch) {
        if (!pitch) return "";
        const note = Note.get(pitch);
        if (!note.acc) return pitch;
        
        let useFlats = this.useFlats;
        if (this.chordRespell === 'auto') {
            const scaleName = this.globalScale || '12-tone';
            const scaleLower = scaleName.toLowerCase();
            const flatScales = ['f ', 'bb', 'eb', 'ab', 'db', 'gb', 'cb', 'd minor', 'g minor', 'c minor', 'f minor', 'bb minor', 'eb minor'];
            if (flatScales.some(s => scaleLower.startsWith(s))) {
                useFlats = true;
            } else if (scaleName !== '12-tone' && !scaleName.startsWith('custom-') && !scaleName.startsWith('scala-')) {
                const sInfo = Scale.get(scaleName);
                if (sInfo && sInfo.notes) {
                    let fCount = 0, sCount = 0;
                    sInfo.notes.forEach(n => {
                        if (n.includes('b')) fCount++;
                        if (n.includes('#')) sCount++;
                    });
                    if (fCount > sCount) useFlats = true;
                }
            }
        }
        
        const forceFlats = this.chordRespell === 'flats' || (this.chordRespell === 'auto' && useFlats);
        const forceSharps = this.chordRespell === 'sharps' || (this.chordRespell === 'auto' && !useFlats);
        
        // Logic to force sharps or flats
        if (forceFlats) {
            return note.acc.includes('#') ? Note.enharmonic(pitch) : pitch;
        } else if (forceSharps) {
            return note.acc.includes('b') ? Note.enharmonic(pitch) : pitch;
        }
        return pitch;
    }

    formatChordName(name) {
        if (!name) return "";
        const match = name.match(/^([A-G][#b]*)(.*)$/);
        if (!match) return name;
        
        let root = this.formatPitch(match[1]);
        let suffix = match[2] || "";

        suffix = suffix.replace(/no5/gi, '(no 5)');
        suffix = suffix.replace(/M7/g, 'Maj7');
        suffix = suffix.replace(/maj7/gi, 'Maj7');
        
        if (suffix.trim() === 'M') suffix = ' Maj';
        
        suffix = suffix.replace(/B(\d)/g, 'b$1');
        suffix = suffix.replace(/b5/gi, 'b5');
        suffix = suffix.replace(/b9/gi, 'b9');
        
        return root + suffix;
    }

    getGhostsAt(x, y) {
        if (!this.ghostGroups) return [];
        const stepX = CoordinateService.getStep(x, this.keysWidth, this.panX, this.colWidth);
        const pitchIndex = CoordinateService.getRowIndex(y, 0, this.panY, this.rowHeight);
        const midiVal = this.getMidiFromRow(pitchIndex);
        if (!midiVal) return [];

        return this.ghostGroups.filter(g => 
            g.active && stepX >= g.startStep && stepX <= g.endStep && midiVal >= g.minMidi && midiVal <= g.maxMidi
        );
    }

    getGhostAt(x, y) {
        const hits = this.getGhostsAt(x, y);
        if (hits.length === 0) return null;
        
        // Task 233: Default behavior is still Z-Order Hit-Testing
        const sorted = [...hits].sort((a, b) => {
            const areaA = (a.endStep - a.startStep) * (a.maxMidi - a.minMidi);
            const areaB = (b.endStep - b.startStep) * (b.maxMidi - b.minMidi);
            if (areaA !== areaB) return areaA - areaB; 
            return b.instanceId - a.instanceId;
        });

        const g = sorted[0];
        const stepX = CoordinateService.getStep(x, this.keysWidth, this.panX, this.colWidth);
        const midiVal = this.getMidiFromRow(CoordinateService.getRowIndex(y, 0, this.panY, this.rowHeight));

        const distLeft = (stepX - g.startStep) * this.colWidth;
        const distRight = (g.endStep - stepX) * this.colWidth;
        const distTop = Math.abs(g.maxMidi - midiVal) * this.rowHeight;
        const distBottom = Math.abs(midiVal - g.minMidi) * this.rowHeight;
        
        return { ghost: g, edgeDist: Math.min(distLeft, distRight, distTop, distBottom) };
    }

    getPitchAt(y) {
        const pitchIndex = CoordinateService.getRowIndex(y, 0, this.panY, this.rowHeight);
        const midiVal = this.getMidiFromRow(pitchIndex);
        return this.formatPitch(Note.fromMidi(midiVal) || "");
    }
    
    getStepAt(x) {
        return CoordinateService.getStep(x, this.keysWidth, this.panX, this.colWidth);
    }

    getMinimapRect() {
        if (this.minimapPosition === 'off') return null;
        let mx, my;
        const p = this.minimapPadding;
        const w = this.minimapWidth;
        const h = this.minimapHeight;
        const analysisHeight = 25; // Height of analysis-strip to avoid overlap

        switch (this.minimapPosition) {
            case 'top-left':
                mx = p + this.keysWidth;
                my = p;
                break;
            case 'top-right':
                mx = this.width - w - p;
                my = p;
                break;
            case 'bottom-left':
                mx = p + this.keysWidth;
                my = this.height - h - p - analysisHeight;
                break;
            case 'bottom-right':
            default:
                mx = this.width - w - p;
                my = this.height - h - p - analysisHeight;
                break;
        }
        return { x: mx, y: my, w: w, h: h };
    }

    onDown(e) {
        e.preventDefault();
        const {x, y} = this.getCoords(e);

        if (this.ghostHoldTimer) {
            clearTimeout(this.ghostHoldTimer);
            this.ghostHoldTimer = null;
        }
        
        // Tuning State Check for Adaptive Grid (Remediation 12.8)
        const tuningPreset = document.getElementById('tuning-preset')?.value;
        this.activeTuning = tuningPreset;

        // Minimap hit test
        const mRect = this.getMinimapRect();
        if (mRect && x >= mRect.x && x <= mRect.x + mRect.w && y >= mRect.y && y <= mRect.y + mRect.h) {
            this.dragAction = 'minimap';
            this.isDragging = true;
            this.handleMinimapClick(x, y);
            return;
        }

        // Velocity editing check before note selection
        if (this.showVelocity && y > this.height - this.velocityHeight) {
            this.dragAction = 'velocity';
            this.isDragging = true;
            this.handleVelocityEdit(x, y);
            return;
        }

        let clickedNote = this.getNoteAt(x, y);

        // Check for staggered label hits first (singleton clicks handle in onUp or here if context menu is needed)
        const labelHit = (this.ghostLabelHitBoxes || []).find(h => x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h);
        if (labelHit) {
            // Task 366: Long-press on staggered or singleton labels for context menu access
            this.ghostHoldTimer = setTimeout(() => {
                if (this.onDisambiguateRequired && labelHit.ghosts.length > 1) {
                    const rect = this.canvas.getBoundingClientRect();
                    this.onDisambiguateRequired(labelHit.ghosts, x + rect.left, y + rect.top, true);
                } else if (labelHit.ghosts.length === 1 && this.onGhostLongPress) {
                    const rect = this.canvas.getBoundingClientRect();
                    this.onGhostLongPress(labelHit.ghosts[0], x + rect.left, y + rect.top);
                }
                this.isDragging = false;
                this.ghostHoldTimer = null;
            }, 1000);
        }

        const overlappingGhosts = this.getGhostsAt(x, y);
        const clickedGhostData = this.getGhostAt(x, y);
        let clickedGhost = clickedGhostData ? clickedGhostData.ghost : null;



        // Task 328: Spatial Routing Tool (REFINED - Drag to link support)
        if (this.tool === 'spatial-route') {
            const stepX = this.getStepAt(x);
            const pitchY = this.getPitchAt(y);
            const note = this.getNoteAt(x, y);

            // Robust hit detection for nodes (6px visual radius)
            const nodeAtPos = this.spatialNodes.find(sn => {
                const parts = sn.noteCoord.split('-');
                const s = parseFloat(parts[0]); // This is in Ticks
                const p = parts[1];
                const nodeX = (s / TICKS_PER_STEP) * this.colWidth - this.panX + this.keysWidth + 5;
                const nodeY = this.getRowFromMidi(Note.midi(p)) * this.rowHeight - this.panY + this.rowHeight/2;
                const dist = Math.sqrt((x - nodeX)**2 + (y - nodeY)**2);
                return dist < 15; 
            });

            if (this.spatialRouteMode === 'delete') {
                if (nodeAtPos) this.onNodeDelete(nodeAtPos.id);
                return;
            } else if (this.spatialRouteMode === 'unlink') {
                if (note) this.onNodeUnlinked(note);
                return;
            }

            // Unify: Touching a node always enables linking via drag
            if (nodeAtPos) {
                this.dragAction = 'link-nodes';
                this.dragNode = nodeAtPos;
                this.isDragging = true;
                this.startX = x;
                this.startY = y;
                this.currentX = x;
                this.currentY = y;
            } else if (this.spatialRouteMode === 'place' && note) {
                this.onNodePlacedOnNote(note);
            }
            return;
        }

        // Selection Priority: Notes always override ghost boxes. 
        // Clicking a note selects just that note; clicking an empty area of a box selects the collection.
        if (clickedNote) {
            clickedGhost = null;
        }

        // Clear selection if clicking empty space in select tool or draw tool
        if (!clickedNote && !clickedGhost && !e.shiftKey && !this.additiveSelect && this.tool !== 'move' && this.tool !== 'pan') {
            this.selectedNotes = [];
            this.selectedGhostId = null;
            this.selectedGhostInstId = null;
        }
        
        if (e.touches && e.touches.length >= 2) {
            this.isPinching = true;
            this.initialPinchDist = this.getTouchDist(e.touches);
            this.initialPinchDistX = Math.abs(e.touches[0].clientX - e.touches[1].clientX) || 1;
            this.initialPinchDistY = Math.abs(e.touches[0].clientY - e.touches[1].clientY) || 1;
            this.initialZoom = this.zoom;
            this.initialRowHeight = this.rowHeight;
            return;
        }

        this.isDragging = true;
        this.startX = x;
        this.startY = y;
        this.startPanX = this.panX;
        this.startPanY = this.panY;

        // Phase 62 Task 365: Logical Disambiguation flow (Selection vs Context Menu)
        this.awaitingDisambiguation = (!clickedNote && this.disambiguateOverlaps && overlappingGhosts.length > 1 && this.tool === 'select');
        this.overlappingGhostsAtDown = overlappingGhosts;

        const step = this.getStepAt(x);
        const pitch = this.getPitchAt(y);

        if (this.pickingModeActive) {
            if (clickedNote) {
                this.lastClickedNote = clickedNote;
                if (this.onSelectNote) this.onSelectNote();
            } else {
                this.lastClickedNote = null;
                if (this.onSelectNote) this.onSelectNote({ finishPicking: true });
            }
            return;
        }

        // Tapping highlighted text
        for (const hit of this.labelHitBoxes) {
            if (x >= hit.x && x <= hit.x + hit.w && y >= hit.y && y <= hit.y + hit.h) {
                if (this.onAnnotationClicked) {
                    this.onAnnotationClicked(hit.annoId);
                    return; // Intercept click
                }
            }
        }



        if (this.tool === 'annotate-freeform') {
            const step = this.getStepAt(x);
            const midi = Note.midi(this.getPitchAt(y));
            if (this.onAnnotationPlaced) {
                this.onAnnotationPlaced(step, midi);
            }
            return;
        }

        if (this.tool === 'select') {
            if (clickedNote) {
                const isSelected = this.selectedNotes.some(sn => stepsEqual(sn.step, clickedNote.step) && sn.pitch === clickedNote.pitch && sn.type === clickedNote.type);
                if (e.shiftKey || this.additiveSelect) {
                    if (isSelected) {
                        this.selectedNotes = this.selectedNotes.filter(n => !(stepsEqual(n.step, clickedNote.step) && n.pitch === clickedNote.pitch && n.type === clickedNote.type));
                    } else {
                        this.selectedNotes.push(clickedNote);
                    }
                } else {
                    if (!isSelected) {
                        this.selectedNotes = [clickedNote];
                    }
                }
                this.dragNote = clickedNote;
                this.dragAction = 'move'; // Allow immediate move
                this.initialNotesState = this.selectedNotes.map(n => ({ ...n }));
                this.selectedGhostId = null;
                this.selectedGhostInstId = null;
            } else if (clickedGhost) {
                this.selectedGhostId = clickedGhost.id;
                this.selectedGhostInstId = clickedGhost.instanceId;

                // Long press logic for Ghost Context Menu (Task 173)
                if (!this.ghostHoldTimer) {
                    this.ghostHoldTimer = setTimeout(() => {
                        if (this.isDragging && !this.dragAction) {
                            const rect = this.canvas.getBoundingClientRect();
                            if (this.awaitingDisambiguation && this.onDisambiguateRequired) {
                                // Trigger disambiguation for context menu
                                this.onDisambiguateRequired(this.overlappingGhostsAtDown, x + rect.left, y + rect.top, true);
                            } else if (this.onGhostLongPress && clickedGhost) {
                                this.onGhostLongPress(clickedGhost, x + rect.left, y + rect.top);
                            }
                            this.awaitingDisambiguation = false;
                            this.isDragging = false;
                            this.ghostHoldTimer = null;
                        }
                    }, 1000);
                }

                if (this.awaitingDisambiguation) return;

                const newSel = this.notes.filter(n => 
                    String(n.instanceId) === String(clickedGhost.instanceId) || 
                    (n.memberships && n.memberships.some(m => String(m.instanceId) === String(clickedGhost.instanceId)))
                );
                if (e.shiftKey || this.additiveSelect) {
                    this.selectedNotes.push(...newSel);
                } else {
                    this.selectedNotes = newSel;
                }
                this.triggerRedraw();
            } else {
                this.dragAction = 'lasso';
                this.selectionBox = { x1: x, y1: y, x2: x, y2: y };
            }
        } else if (this.tool === 'pan') {
            this.dragAction = 'pan';
            this.canvas.style.cursor = 'grabbing';
        } else if (this.tool === 'erase') {
            // Prioritize single note deletion if clicked on a note
            if (clickedNote) {
                const isSelected = this.selectedNotes.some(sn => stepsEqual(sn.step, clickedNote.step) && sn.pitch === clickedNote.pitch && sn.type === clickedNote.type);
                const toRemove = isSelected ? this.selectedNotes : [clickedNote];
                
                // Task Refinement: Delegate entire deletion to main controller to ensure 
                // consistent definition cleanup and sequence removal in one block.
                if (this.onNotesDeleted) {
                    this.onNotesDeleted(toRemove);
                    this.selectedNotes = [];
                } else {
                    // Fallback
                    this.notes = this.notes.filter(n => !toRemove.some(r => stepsEqual(r.step, n.step) && r.pitch === n.pitch && r.type === n.type));
                    this.selectedNotes = [];
                    this.updateSpatialHash();
                    if(this.onChange) this.onChange(this.notes);
                    this.triggerRedraw();
                }
            } else if (clickedGhost) {
                // If clicked on an empty part of a ghosted box
                if (this.onGhostDeleted) {
                    this.onGhostDeleted(clickedGhost.instanceId, clickedGhost.id, clickedGhost.type);
                }
                this.isDragging = false;
                return;
            }
            this.isDragging = false;
        } else if (this.tool === 'draw') {
            // Task 205 & 206: Handle manual box drawing and overlap detection
            if (this.drawMode.startsWith('new_') && !this.activeDrawGroupId) {
                const overlap = this.getGhostAt(x, y);
                if (overlap) {
                    this.activeDrawGroupId = overlap.ghost.id;
                    this.activeDrawInstanceId = overlap.ghost.instanceId;
                } else {
                    const typeMap = { 'new_phrase': 'phrases', 'new_melody': 'melodies', 'new_tuning': 'tuningGroups' };
                    const libType = typeMap[this.drawMode] || 'phrases';
                    const name = prompt("Enter new group name:", (libType.charAt(0).toUpperCase() + libType.slice(1, -1)));
                    if (name) {
                        const gId = Date.now();
                        const iId = gId + 1;
                        this.activeDrawGroupId = gId;
                        this.activeDrawInstanceId = iId;
                        
                        const initialStep = quantizeStep(step, this.snap);
                        
                        if (this.onNewGroupStarted) {
                            this.onNewGroupStarted(libType, name, gId, iId, initialStep, initialStep + (this.snap > 0 ? this.snap : 0.5), Note.midi(pitch), Note.midi(pitch));
                        }
                    } else {
                        this.drawMode = 'normal';
                        if (this.onToolChanged) this.onToolChanged();
                        return;
                    }
                }
            }

            const isCreationStart = this.drawMode.startsWith('draw_empty_');
            if (isCreationStart) {
                this.dragAction = 'draw_empty_box';
                this.isDragging = true;
                this.startX = x;
                this.startY = y;
                this.currentX = x; // Initialize for immediate visual feedback
                this.currentY = y;
                this.emptyBoxType = this.drawMode;
                this.triggerRedraw();
                return;
            }

            if (x < this.keysWidth) return;
            
            const initialStep = quantizeStep(step, this.snap);

            const trackSelect = document.getElementById('track-select');
            const trackType = trackSelect ? trackSelect.value : 'melody';

            // Collision Prevention (Remediation 12.13)
            const exists = this.notes.some(n => n.step === initialStep && n.pitch === pitch && n.type === trackType);
            if (exists) return;

            this.dragNote = {
                step: initialStep,
                pitch: pitch,
                duration: this.snap > 0 ? this.snap : 0.5,
                type: trackType
            };
            
            if (clickedGhost) {
                this.activeDrawGroupId = clickedGhost.id;
                this.activeDrawInstanceId = clickedGhost.instanceId;
            }

            if (this.activeDrawGroupId) {
                this.dragNote.groupId = this.activeDrawGroupId;
                this.dragNote.instanceId = this.activeDrawInstanceId;
            }

            this.notes.push(this.dragNote);
            this.dragAction = 'draw';
            if (this.onPreview) this.onPreview(pitch, this.dragNote.type);
            this.triggerRedraw();
        } else if (this.tool === 'inspect') {
            if (clickedNote) {
                this.selectedNotes = [clickedNote];
                this.selectedGhostId = null;
                this.selectedGhostInstId = null;
                this.triggerRedraw();
            } else {
                this.selectedNotes = [];
            }
        } else if (this.tool === 'move') {
            if (clickedNote) {
                const isSelected = this.selectedNotes.some(sn => stepsEqual(sn.step, clickedNote.step) && sn.pitch === clickedNote.pitch && sn.type === clickedNote.type);
                if (!isSelected) {
                    this.selectedNotes = [clickedNote];
                }
                this.dragNote = clickedNote;
                this.initialNotesState = this.selectedNotes.map(n => ({ ...n }));
                this.dragAction = 'move';
                if (this.onPreview) this.onPreview(clickedNote.pitch, clickedNote.type);
            } else if (clickedGhost) {
                this.selectedNotes = this.notes.filter(n => 
                    String(n.instanceId) === String(clickedGhost.instanceId) || 
                    (n.memberships && n.memberships.some(m => String(m.instanceId) === String(clickedGhost.instanceId)))
                );
                this.initialNotesState = this.selectedNotes.map(n => ({ ...n }));
                this.dragAction = 'move_instance';
                this.dragGhost = clickedGhost;
                if (this.selectedNotes.length === 0) {
                     // Empty box still needs some visual anchors for move_instance
                }
            } else {
                this.isDragging = false;
            }
        } else if (this.tool === 'resize') {
            if (clickedNote) {
                const isSelected = this.selectedNotes.some(sn => stepsEqual(sn.step, clickedNote.step) && sn.pitch === clickedNote.pitch && sn.type === clickedNote.type);
                if (!isSelected) {
                    this.selectedNotes = [clickedNote];
                }
                this.dragNote = clickedNote;
                this.initialNote = { ...clickedNote };
                this.initialNotesState = this.selectedNotes.map(n => ({ ...n }));
                this.dragAction = 'resize';
            } else if (clickedGhost) {
                // Task 284: Allow resizing ghost boxes for Smart Tiling
                this.dragAction = 'resize_instance';
                this.dragGhost = clickedGhost;
                this.isDragging = true;
                this.startX = x;
                this.startGhostBounds = { ...clickedGhost };
            } else {
                this.isDragging = false;
            }
        }

    }

    handleVelocityEdit(x, y) {
        if (x < this.keysWidth) return;

        const key = this.automationTarget || 'velocity';
        const relY = y - (this.height - this.velocityHeight);
        let val;

        if (key === 'pitch_bend') {
            // Center = 0, top = +1, bottom = -1
            val = 1 - (relY / this.velocityHeight) * 2;
            val = Math.max(-1, Math.min(1, val));
        } else {
            val = 1 - (relY / this.velocityHeight);
            if (val < 0) val = 0;
            if (val > 1) val = 1;
        }

        if (this.selectedNotes.length > 0) {
            this.selectedNotes.forEach(n => {
                if (key === 'velocity' && val < 0.1) val = 0.1;
                n[key] = val;
            });
        } else {
            const stepX = CoordinateService.getStep(x, this.keysWidth, this.panX, this.colWidth);
            const chunk = Math.floor(stepX / 4);
            const candidates = this.spatialHash.get(chunk) || [];
            candidates.forEach(n => {
                if (stepX >= n.step && stepX <= n.step + n.duration) {
                    if (key === 'velocity' && val < 0.1) val = 0.1;
                    n[key] = val;
                }
            });
        }
        this.triggerRedraw();
    }

    handleMinimapClick(x, y) {
        const mRect = this.getMinimapRect();
        if (!mRect) return;
        const relX = (x - mRect.x) / mRect.w;
        const relY = (y - mRect.y) / mRect.h;

        // Total bounds for mapping - dynamic based on content
        const maxNoteStep = this.notes.reduce((max, n) => Math.max(max, n.step + n.duration), 0);
        const totalSteps = Math.max(128, Math.ceil(maxNoteStep / 16) * 16);
        const totalPitches = this.numRows;

        // Center the viewport on the click
        this.panX = (relX * totalSteps * this.colWidth) - (this.width - this.keysWidth) / 2;
        this.panY = (relY * totalPitches * this.rowHeight) - this.height / 2;

        this.clampPan();
        if (this.onScroll) this.onScroll();
        this.bgNeedsUpdate = true;
        this.triggerRedraw();
    }

    onMove(e) {
        const {x, y} = this.getCoords(e);
        this.currentX = x;
        this.currentY = y;

        // Clear hold timers if moved significantly to distinguish hold from drag
        if (Math.abs(x - this.startX) > 5 || Math.abs(y - this.startY) > 5) {
            if (this.ghostHoldTimer) { clearTimeout(this.ghostHoldTimer); this.ghostHoldTimer = null; }
            if (this.labelHoldTimer) { clearTimeout(this.labelHoldTimer); this.labelHoldTimer = null; }
        }

        if (this.dragAction === 'minimap') {
            this.handleMinimapClick(x, y);
            return;
        }
        if (this.dragAction === 'velocity') {
            this.handleVelocityEdit(x, y);
            return;
        }

        if (this.isPinching && e.touches && e.touches.length >= 2) {
            e.preventDefault();
            const currentDist = this.getTouchDist(e.touches);
            const dx = Math.abs(e.touches[0].clientX - e.touches[1].clientX);
            const dy = Math.abs(e.touches[0].clientY - e.touches[1].clientY);
            
            const scaleX = dx / this.initialPinchDistX;
            const scaleY = dy / this.initialPinchDistY;

            // Task 189: Mobile Pinch-to-Scale Vertical
            if (dy > dx * 1.5 && dy > 30) {
                let newRowHeight = this.initialRowHeight * scaleY;
                if (newRowHeight < 10) newRowHeight = 10;
                if (newRowHeight > 60) newRowHeight = 60;
                this.rowHeight = newRowHeight;
                this.bgNeedsUpdate = true;
                this.triggerRedraw();
            } else {
                const scale = currentDist / this.initialPinchDist;
                let newZoom = this.initialZoom * scale;
                if (newZoom < 0.25) newZoom = 0.25;
                if (newZoom > 4) newZoom = 4;
                this.setZoom(newZoom);
                if (this.onZoomChange) this.onZoomChange(newZoom);
            }
            
            return;
        }

        if (!this.isDragging) return;
        e.preventDefault();
        const dx = x - this.startX;
        const dy = y - this.startY;

        if (this.dragAction === 'pan') {
            if (this.panLockMode === 'both' || this.panLockMode === 'horizontal') {
                this.panX = this.startPanX - dx;
            }
            if (this.panLockMode === 'both' || this.panLockMode === 'vertical') {
                this.panY = this.startPanY - dy;
            }
            
            this.clampPan();
            if (this.onScroll) this.onScroll();
            this.bgNeedsUpdate = true;
            this.triggerRedraw();
        } else if (this.dragAction === 'lasso') {
            this.selectionBox.x2 = x;
            this.selectionBox.y2 = y;
            
            // Edge scrolling logic
            const edgeMargin = 40;
            const maxScrollSpeed = 15;
            
            this.edgeScroll.vx = 0;
            this.edgeScroll.vy = 0;
            
            if (x < this.keysWidth + edgeMargin) {
                this.edgeScroll.vx = -maxScrollSpeed * Math.min(1, Math.max(0, 1 - (x - this.keysWidth) / edgeMargin));
            } else if (x > this.width - edgeMargin) {
                this.edgeScroll.vx = maxScrollSpeed * Math.min(1, Math.max(0, 1 - (this.width - x) / edgeMargin));
            }
            
            if (y < edgeMargin) {
                this.edgeScroll.vy = -maxScrollSpeed * Math.min(1, Math.max(0, 1 - y / edgeMargin));
            } else if (y > this.height - edgeMargin && !(this.showVelocity && y > this.height - this.velocityHeight)) {
                this.edgeScroll.vy = maxScrollSpeed * Math.min(1, Math.max(0, 1 - (this.height - y) / edgeMargin));
            }

            this.triggerRedraw();
        } else if (this.dragAction === 'draw') {
            let newDur = dx / this.colWidth;
            if (this.snap > 0) newDur = Math.round(newDur / this.snap) * this.snap;
            if (newDur < (this.snap || 0.125)) newDur = (this.snap || 0.125); 
            this.dragNote.duration = newDur;
            this.triggerRedraw();
        } else if (this.dragAction === 'move' || this.dragAction === 'move_instance') {
            const dTicks = Math.round((dx / this.colWidth) * TICKS_PER_STEP);
            let snappedDTicks = dTicks;
            const snapTicks = (this.snap > 0) ? Math.round(this.snap * TICKS_PER_STEP) : 0;
            if (snapTicks > 0) snappedDTicks = Math.round(dTicks / snapTicks) * snapTicks;
            
            let dPitchIndex = Math.round(dy / this.rowHeight);

            // Real-time Move Snapping Logic
            if (this.moveSnapMode === 'tone' && this.initialNotesState && this.initialNotesState.length > 0) {
                // Determine scale size in current folding (notes per octave)
                const c4Idx = this.getRowFromMidi(60);
                const c5Idx = this.getRowFromMidi(72);
                if (c4Idx !== -1 && c5Idx !== -1) {
                    const octaveSize = Math.abs(c5Idx - c4Idx);
                    if (octaveSize > 0) {
                        dPitchIndex = Math.round(dPitchIndex / octaveSize) * octaveSize;
                    }
                }
            } else if (this.moveSnapMode === 'octave' && this.initialNotesState && this.initialNotesState.length > 0) {
                // Constrain move to only rows within the original octave boundaries
                // Simplest is to force dPitchIndex to 0 for strict octave preservation, 
                // but let's allow movement within the octave and clamp newRowIndex later.
            } else if (this.moveSnapMode === 'note') {
                // Task: Snap to Note restricts vertical movement entirely
                dPitchIndex = 0;
            }
            
            // Task Snap: Ensure Drum Note Collections don't drift vertically and stay on valid triggers
            if (this.dragAction === 'move_instance' && this.dragGhost && this.dragGhost.type === 'drumPatterns') {
                dPitchIndex = 0;
            }

            if (this.dragAction === 'move_instance' && this.selectedNotes.length === 0) {
                this.currentInstanceMove = { dStep, dPitchIndex };
                this.triggerRedraw();
                return;
            }

            this.selectedNotes.forEach((note, idx) => {
                const initial = this.initialNotesState[idx];
                
                const initialTicks = initial.ticks ?? Math.round(initial.step * TICKS_PER_STEP);
                let newTicks = initialTicks + snappedDTicks;
                if (newTicks < 0) newTicks = 0;
                
                const currentPitchIndex = this.getRowFromMidi(Note.midi(initial.pitch));
                let newRowIndex = currentPitchIndex + dPitchIndex;

                if (this.moveSnapMode === 'octave') {
                    // Clamp to same octave band
                    const c4Idx = this.getRowFromMidi(60);
                    const c5Idx = this.getRowFromMidi(72);
                    if (c4Idx !== -1 && c5Idx !== -1) {
                        const octaveSize = Math.abs(c5Idx - c4Idx);
                        const initialOctaveStart = Math.floor(currentPitchIndex / octaveSize) * octaveSize;
                        newRowIndex = Math.max(initialOctaveStart, Math.min(initialOctaveStart + octaveSize - 1, newRowIndex));
                    }
                }

                if (newRowIndex < 0) newRowIndex = 0;
                if (newRowIndex >= this.numRows) newRowIndex = this.numRows - 1;
                
                const newMidi = this.getMidiFromRow(newRowIndex);
                const newPitch = Note.fromMidi(newMidi);

                // Task Snap: Ensure Drum notes don't drift vertically and stay on valid drum triggers
                if (note.type === 'drums' || (this.dragGhost && this.dragGhost.type === 'drumPatterns')) {
                    // Only apply vertical snap if the movement actually changes the MIDI note
                    // For drums, we generally want to preserve the relative mapping to Kick/Snare/etc.
                    // If we are moving a ghost box (instance), we force the offset to be 0 vertically.
                }
                
                // Task 63: Note Pushing Logic
                // If the new position overlaps another note, push that note forward
                this.notes.forEach(other => {
                    if (other !== note && other.type === note.type && other.pitch === newPitch) {
                        if (newStep + note.duration > other.step && newStep < other.step + other.duration) {
                            // Push 'other' note forward
                            other.step = newStep + note.duration;
                        }
                    }
                });

                if (note === this.dragNote && note.pitch !== newPitch) {
                    if (this.onPreview) this.onPreview(newPitch, note.type);
                }
                
                note.ticks = newTicks;
                note.step = newTicks / TICKS_PER_STEP;
                note.pitch = newPitch;
            });
            this.triggerRedraw();
        } else if (this.dragAction === 'move_annotations') {
            const dStep = dx / this.colWidth;
            const dRow = Math.round(dy / this.rowHeight);
            
            if (this.onAnnotationsMoved) {
                this.onAnnotationsMoved(Array.from(this.selectedAnnotations), dStep, dRow);
            }
            this.triggerRedraw();
        } else if (this.dragAction === 'resize') {
            let dDur = dx / this.colWidth;
            let newDur = this.initialNote.duration + dDur;
            if (this.snap > 0) newDur = Math.round(newDur / this.snap) * this.snap;
            if (newDur < (this.snap || 0.125)) newDur = (this.snap || 0.125);
            this.dragNote.duration = newDur;
            this.triggerRedraw();
        } else if (this.dragAction === 'resize_instance') {
            let dStep = dx / this.colWidth;
            if (this.snap > 0) dStep = Math.round(dStep / this.snap) * this.snap;
            this.currentInstanceResize = dStep;
            this.triggerRedraw();
        } else if (this.dragAction === 'link-nodes' && this.dragNode) {
            this.triggerRedraw();
        } else if (this.dragAction === 'draw_empty_box') {
            this.triggerRedraw();
        }
    }

    onUp(e) {
        if (this.ghostHoldTimer) {
            clearTimeout(this.ghostHoldTimer);
            this.ghostHoldTimer = null;
        }

        if (this.isPinching) {
            if (!e.touches || e.touches.length < 2) {
                this.isPinching = false;
            }
            return;
        }

        const wasDragging = this.isDragging;
        if (!this.isDragging) {
            // Even if not dragging, on release of a select action we show properties (Task 178)
            if (this.tool === 'select' && this.onSelectNote) {
                this.onSelectNote();
            }
            return;
        }
        this.isDragging = false;
        if (this.tool === 'pan') this.canvas.style.cursor = 'grab';

        this.activeVelocityNote = null;
        
        this.edgeScroll.vx = 0;
        this.edgeScroll.vy = 0;

        // Unified click detection for annotation toggling (Task Fix: prevents accidental toggle on drag)
        const { x, y } = this.getCoords(e);
        const dxClick = Math.abs(x - this.startX);
        const dyClick = Math.abs(y - this.startY);
        const isTrueClick = dxClick < 5 && dyClick < 5;

        if (isTrueClick) {
            if (this.awaitingDisambiguation && this.onDisambiguateRequired) {
                const rect = this.canvas.getBoundingClientRect();
                this.onDisambiguateRequired(this.overlappingGhostsAtDown, x + rect.left, y + rect.top, false);
                this.awaitingDisambiguation = false;
                return;
            }

            const clickedNote = this.getNoteAt(x, y);
            if (clickedNote && clickedNote.annotationId && this.onNoteAnnotationToggle) {
                this.onNoteAnnotationToggle(clickedNote.annotationId);
            }

            // Task 367: singleton ghost label click
            if (this.ghostLabelHitBoxes) {
                const labelHit = this.ghostLabelHitBoxes.find(h => x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h);
                if (labelHit && !labelHit.staggered && this.onSingletonLabelClicked) {
                    if (!wasDragging) {
                        this.onSingletonLabelClicked(labelHit.ghosts[0]);
                    }
                }
            }
        }
        this.awaitingDisambiguation = false;

        if (this.dragAction === 'draw_empty_box') {
            const startStep = this.getStepAt(this.startX);
            const currentStep = this.getStepAt(this.currentX);
            
            const startRowIdx = Math.max(0, Math.min(this.numRows - 1, CoordinateService.getRowIndex(this.startY, 0, this.panY, this.rowHeight)));
            const currentRowIdx = Math.max(0, Math.min(this.numRows - 1, CoordinateService.getRowIndex(this.currentY, 0, this.panY, this.rowHeight)));
            
            const startMidi = this.getMidiFromRow(startRowIdx);
            const currentMidi = this.getMidiFromRow(currentRowIdx);
            
            let minStep = Math.min(startStep, currentStep);
            let maxStep = Math.max(startStep, currentStep);
            let minMidi = Math.min(startMidi, currentMidi);
            let maxMidi = Math.max(startMidi, currentMidi);
            
            // Ensure minimum dimensions if just clicked
            if (maxStep - minStep < 1) maxStep = minStep + 4;
            if (maxMidi - minMidi < 1) { minMidi -= 2; maxMidi += 2; }

            const typeMap = { 
                'draw_empty_phrase': 'phrases', 'draw_empty_melody': 'melodies', 'draw_empty_tuning': 'tuningGroups'
            };
            const libType = typeMap[this.emptyBoxType] || 'phrases';
            
            const name = prompt("Enter new group name:", (libType.charAt(0).toUpperCase() + libType.slice(1, -1)));
            if (name) {
                const gId = Date.now();
                const iId = gId + 1;
                if (this.onEmptyBoxCreated) {
                    this.onEmptyBoxCreated(libType, name, minStep, maxStep, minMidi, maxMidi, gId, iId);
                }
            }
            this.drawMode = 'normal';
            if (this.onToolChanged) this.onToolChanged();
        } else if (this.dragAction === 'lasso') {
            const x1 = Math.min(this.selectionBox.x1, this.selectionBox.x2);
            const x2 = Math.max(this.selectionBox.x1, this.selectionBox.x2);
            const y1 = Math.min(this.selectionBox.y1, this.selectionBox.y2);
            const y2 = Math.max(this.selectionBox.y1, this.selectionBox.y2);

            const isClick = (x2 - x1 < 2) && (y2 - y1 < 2);

            const newlySelected = this.notes.filter(note => {
                const nx = note.step * this.colWidth - this.panX + this.keysWidth;
                const nw = note.duration * this.colWidth;
                
                if (this.showVelocity && this.selectionBox.y1 > this.height - this.velocityHeight) {
                    const key = this.automationTarget || 'velocity';
                    const val = note[key] !== undefined ? note[key] : (key === 'velocity' ? 1 : 0);
                    const h = val * (this.velocityHeight - 8);
                    const ny = this.height - h - 4;
                    const nh = 6;
                    return nx < x2 && nx + nw > x1 && ny < y2 && ny + nh > y1;
                } else {
                    const midi = Note.midi(note.pitch);
                    const rowIndex = this.getRowFromMidi(midi);
                    if (rowIndex === -1) return false;
                    const ny = rowIndex * this.rowHeight - this.panY;
                    const nh = this.rowHeight;
                    return nx < x2 && nx + nw > x1 && ny < y2 && ny + nh > y1;
                }
            });

            if (isClick && (this.additiveSelect || e.shiftKey)) {
                // If they clicked empty space in additive mode, clear selection
                this.selectedNotes = [];
            } else if (e.shiftKey || this.additiveSelect) {
                const currentIds = new Set(this.selectedNotes.map(n => `${n.step}-${n.pitch}-${n.type}`));
                newlySelected.forEach(n => {
                    const id = `${n.step}-${n.pitch}-${n.type}`;
                    if (!currentIds.has(id)) {
                        this.selectedNotes.push(n);
                    }
                });
            } else {
                this.selectedNotes = newlySelected;
            }

            this.selectionBox = null;
            if (this.onSelectNote) this.onSelectNote({ hideInspector: true });
        } else if (['draw', 'move', 'resize', 'velocity', 'move_instance', 'resize_instance'].includes(this.dragAction)) {
            this.updateSpatialHash();
            
            // Only fire onChange if we aren't handling instance movement separately via onInstanceMoved
            if (this.dragAction !== 'move_instance' && this.onChange) {
                this.onChange([...this.notes]);
            }

            if (this.dragAction === 'draw') {
                if (this.onNoteAdded) {
                    this.onNoteAdded(this.dragNote);
                }
            }
            if (this.dragAction === 'move' || this.dragAction === 'resize') {
                if (this.onNotesEdited) this.onNotesEdited(this.selectedNotes, this.initialNotesState);
            }

            if (this.dragAction === 'move_instance') {
                if (this.selectedNotes.length === 0) {
                    if (this.onInstanceMoved && this.currentInstanceMove) {
                        const dStep = this.currentInstanceMove.dStep;
                        let snappedDStep = dStep;
                        if (this.snap > 0) snappedDStep = Math.round(dStep / this.snap) * this.snap;
                        
                        const minRow = this.getRowFromMidi(this.dragGhost.minMidi);
                        let newMinRow = minRow + this.currentInstanceMove.dPitchIndex;
                        if (newMinRow < 0) newMinRow = 0;
                        if (newMinRow >= this.numRows) newMinRow = this.numRows - 1;
                        
                        let actualDPitch = this.getMidiFromRow(newMinRow) - this.dragGhost.minMidi;
                        if (this.dragGhost && this.dragGhost.type === 'drumPatterns') actualDPitch = 0;
                        this.onInstanceMoved(this.dragGhost.instanceId, snappedDStep, actualDPitch, true);
                    }
                } else {
                    const initial = this.initialNotesState[0];
                    const current = this.selectedNotes[0];
                    const actualDStep = current.step - initial.step;
                    let actualDPitch = Note.midi(current.pitch) - Note.midi(initial.pitch);
                    if (this.dragGhost && this.dragGhost.type === 'drumPatterns') actualDPitch = 0;
                    if (this.onInstanceMoved) this.onInstanceMoved(this.dragGhost.instanceId, actualDStep, actualDPitch, true);
                }
            }

            if (this.dragAction === 'resize_instance') {
                if (this.onInstanceResized && this.dragGhost) {
                    this.onInstanceResized(this.dragGhost.instanceId, this.currentInstanceResize || 0);
                }
            }
        } else if (this.dragAction === 'link-nodes' && this.dragNode) {
            const targetNote = this.getNoteAt(this.currentX, this.currentY);
            const parentNote = this.notes.find(n => getNoteCoordKey(n) === this.dragNode.noteCoord);
            if (targetNote && parentNote && this.onNodeToNodeLinked) {
                this.onNodeToNodeLinked(parentNote, targetNote);
            }
        }
        
        this.dragNote = null;
        this.dragAction = null;
        this.dragGhost = null;
        this.currentInstanceMove = null;

        // Task 178: Trigger inspector on release
        if (this.onSelectNote) {
            this.onSelectNote();
        }

        this.triggerRedraw();
    }

    updateBackgroundCache() {
        if (this.width <= 0 || this.height <= 0) return;
        const dpr = this.dpr || 1;

        if (!this.bgCanvas) return;
        this.bgCanvas.width = this.width * dpr;
        this.bgCanvas.height = this.height * dpr;
        this.bgCtx.resetTransform();
        this.bgCtx.scale(dpr, dpr);

        this.keysCanvas.width = this.keysWidth * dpr;
        this.keysCanvas.height = this.height * dpr;
        this.keysCtx.resetTransform();
        this.keysCtx.scale(dpr, dpr);
        
        this.bgCtx.fillStyle = getComputedStyle(document.body).getPropertyValue('--bg-dark').trim() || '#1a1a1c';
        this.bgCtx.fillRect(0, 0, this.width, this.height);

        // Clean Grid Rendering (Fixed Task 2.2)
        const gridLineColor = getComputedStyle(document.body).getPropertyValue('--grid-line').trim() || '#333';
        const beatLineColor = getComputedStyle(document.body).getPropertyValue('--text-muted').trim() || '#444';
        const accentColor = 'rgba(197, 160, 89, 0.2)';
        const isMicrotonal = this.activeTuning && this.activeTuning !== '12tet';

        this.bgCtx.save();
        this.bgCtx.translate(-Math.floor(this.panX) + this.keysWidth, -Math.floor(this.panY));
        const totalLogicalWidth = 5000; // Large enough bounds
        const totalLogicalHeight = (this.visibleRange.max - this.visibleRange.min) * this.rowHeight;

        // Background Rows
        const numRows = this.numRows;
        const startRow = Math.max(0, Math.floor(this.panY / this.rowHeight));
        const endRow = Math.min(numRows - 1, Math.ceil((this.panY + this.height) / this.rowHeight));

        for (let i = startRow; i <= endRow; i++) {
            const y = i * this.rowHeight;
            const midi = this.getMidiFromRow(i);
            const noteNameRaw = Note.fromMidi(midi) || "";
            const noteNameFormatted = this.formatPitch(noteNameRaw);
            
            if (!isMicrotonal && (noteNameRaw.includes('#') || noteNameRaw.includes('b'))) {
                this.bgCtx.fillStyle = 'rgba(255,255,255,0.03)';
                this.bgCtx.fillRect(this.panX, y, this.width, this.rowHeight);
            } else if (noteNameRaw.startsWith('C')) {
                this.bgCtx.fillStyle = 'rgba(255,255,255,0.02)';
                this.bgCtx.fillRect(this.panX, y, this.width, this.rowHeight);
            }
            
            if (isMicrotonal && i % 12 === 0) {
                this.bgCtx.fillStyle = 'rgba(197, 160, 89, 0.05)';
                this.bgCtx.fillRect(this.panX, y, this.width, this.rowHeight);
            }

            // Faint pitch labels in the grid for orientation
            if (this.rowHeight > 14) {
                this.bgCtx.fillStyle = 'rgba(255, 255, 255, 0.05)';
                this.bgCtx.font = '10px Lato, sans-serif';
                this.bgCtx.textBaseline = 'middle';
                this.bgCtx.fillText(noteNameFormatted, this.panX + 5, y + this.rowHeight / 2);
            }
        }

        // Horizontal Lines
        this.bgCtx.beginPath();
        this.bgCtx.strokeStyle = gridLineColor;
        this.bgCtx.lineWidth = 1;
        for (let i = startRow; i <= endRow; i++) {
            const y = Math.floor(i * this.rowHeight);
            this.bgCtx.moveTo(this.panX, y);
            this.bgCtx.lineTo(this.panX + this.width, y);
        }
        this.bgCtx.stroke();

        // Vertical Lines (Columns)
        const startCol = Math.max(0, Math.floor(this.panX / this.colWidth));
        const endCol = Math.ceil((this.panX + this.width - this.keysWidth) / this.colWidth);

        // Draw regular vertical lines
        this.bgCtx.beginPath();
        this.bgCtx.strokeStyle = gridLineColor;
        for (let i = startCol; i <= endCol + 1; i++) {
            if (i % 4 !== 0) {
                const x = Math.round(i * this.colWidth);
                this.bgCtx.moveTo(x, Math.round(this.panY));
                this.bgCtx.lineTo(x, Math.round(this.panY + this.height));
            }
        }
        this.bgCtx.stroke();

        // Draw beat vertical lines
        this.bgCtx.beginPath();
        this.bgCtx.strokeStyle = beatLineColor;
        this.bgCtx.lineWidth = 1.5;
        for (let i = startCol; i <= endCol + 1; i++) {
            if (i % 4 === 0) {
                const x = Math.round(i * this.colWidth);
                this.bgCtx.moveTo(x, Math.round(this.panY));
                this.bgCtx.lineTo(x, Math.round(this.panY + this.height));
            }
        }
        this.bgCtx.stroke();

        // Task 29 & 33: Microtonal Grid Visuals (Dotted lines for non-12tet steps)
        if (isMicrotonal) {
            this.bgCtx.setLineDash([2, 4]);
            this.bgCtx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
            this.bgCtx.beginPath();
            for (let i = startRow; i <= endRow; i++) {
                if (i % 12 !== 0) {
                    const y = Math.floor(i * this.rowHeight);
                    this.bgCtx.moveTo(this.panX, y);
                    this.bgCtx.lineTo(this.panX + this.width, y);
                }
            }
            this.bgCtx.stroke();
            this.bgCtx.setLineDash([]);
        }

        this.bgCtx.restore();

        // Keys
        this.keysCtx.fillStyle = getComputedStyle(document.body).getPropertyValue('--bg-panel').trim() || '#242426';
        this.keysCtx.fillRect(0, 0, this.keysWidth, this.height);
        this.keysCtx.save();
        this.keysCtx.translate(0, -this.panY);
        this.keysCtx.lineWidth = 1;
        
        for (let i = startRow; i <= endRow; i++) {
            const y = i * this.rowHeight;
            const midi = this.getMidiFromRow(i);
            const noteNameRaw = Note.fromMidi(midi) || "";
            const noteNameFormatted = this.formatPitch(noteNameRaw);
            const isBlackKey = noteNameRaw.includes('#') || noteNameRaw.includes('b');
            
            const gold = getComputedStyle(document.body).getPropertyValue('--accent-gold').trim() || '#c5a059';
            const textMuted = getComputedStyle(document.body).getPropertyValue('--text-muted').trim() || '#888';
            
            this.keysCtx.fillStyle = isBlackKey ? gold : 'transparent';
            if (!isBlackKey) {
                this.keysCtx.fillStyle = getComputedStyle(document.body).getPropertyValue('--bg-dark').trim() || '#1a1a1c';
            }
            this.keysCtx.fillRect(0, y, this.keysWidth, this.rowHeight);
            
            this.keysCtx.strokeStyle = textMuted;
            this.keysCtx.beginPath();
            this.keysCtx.moveTo(0, y);
            this.keysCtx.lineTo(this.keysWidth, y);
            this.keysCtx.stroke();
            
            this.keysCtx.fillStyle = isBlackKey ? (getComputedStyle(document.body).getPropertyValue('--bg-dark').trim() || '#1a1a1c') : gold;
            let fontSize = this.rowHeight * 0.7;
            let drawText = true;
            if (fontSize < 10) {
                fontSize = 10;
                if (!noteNameRaw.startsWith('C') || isBlackKey) drawText = false;
            }
            if (fontSize > 16) fontSize = 16;
            
            if (drawText) {
                this.keysCtx.font = `${fontSize}px Lato, sans-serif`;
                this.keysCtx.textBaseline = 'middle';
                this.keysCtx.fillText(noteNameFormatted, 5, y + this.rowHeight / 2);
            }
        }
        this.keysCtx.restore();
        this.keysCtx.beginPath();
        this.keysCtx.moveTo(this.keysWidth, 0);
        this.keysCtx.lineTo(this.keysWidth, this.height);
        this.keysCtx.strokeStyle = '#000';
        this.keysCtx.lineWidth = 2;
        this.keysCtx.stroke();
        
        this.bgNeedsUpdate = false;
    }

    setGhostGroups(groups) {
        this.ghostGroups = Array.isArray(groups) ? groups : [];
        this.triggerRedraw();
    }

    drawLayers() {
        // Task 397: Delegation to Renderer
        this.renderer.draw(window.koechlinState, this);
        
        // Sync hitboxes generated during render pass
        this.ghostLabelHitBoxes = this.renderer.ghostLabelHitBoxes;
        this.labelHitBoxes = this.renderer.labelHitBoxes;
    }

    drawNote(ctx, note, playHeight) {
        if (this.hiddenTracks && this.hiddenTracks.has(note.type)) return;
        const midi = Note.midi(note.pitch);
        if (!midi || midi < this.visibleRange.min || midi >= this.visibleRange.max) return;
        const rowIndex = this.getRowFromMidi(midi);
        if (rowIndex === -1) return;
        const x = note.step * this.colWidth;
        const y = rowIndex * this.rowHeight;
        const w = note.duration * this.colWidth - 1;
        const h = this.rowHeight - 1;
        if (x + w < this.panX || x > this.panX + this.width - this.keysWidth || y + h < this.panY || y > this.panY + playHeight) return;

        this.setContextColorForNote(note, ctx);
        ctx.shadowBlur = 10;
        this.roundRect(x, y, w, h, 3, ctx);
        ctx.fill();
        ctx.shadowBlur = 0;

        if (note.spatial && note.spatial.enabled) {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
            ctx.beginPath(); ctx.arc(x + w - 6, y + 6, 2, 0, Math.PI * 2); ctx.fill();
        }
        const vel = note.velocity || 1;
        ctx.fillStyle = `rgba(255, 255, 255, ${0.1 + vel * 0.4})`;
        ctx.fillRect(x + 2, y + h - 5, (w - 4) * vel, 2);
        if (w > 30) {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
            ctx.font = 'bold 10px Lato, sans-serif'; ctx.textBaseline = 'middle';
            ctx.fillText(this.formatPitch(note.pitch), x + 6, y + h / 2);
        }
    }

    drawVelocityLaneData(ctx) {
        ctx.restore(); ctx.save();
        const vY = this.height - this.velocityHeight;
        ctx.fillStyle = getComputedStyle(document.body).getPropertyValue('--bg-panel').trim() || '#242426';
        ctx.fillRect(this.keysWidth, vY, this.width - this.keysWidth, this.velocityHeight);
        ctx.strokeStyle = getComputedStyle(document.body).getPropertyValue('--accent-gold').trim() || '#c5a059';
        ctx.beginPath(); ctx.moveTo(this.keysWidth, vY); ctx.lineTo(this.width, vY); ctx.stroke();
        ctx.translate(-this.panX + this.keysWidth, 0);
        ctx.fillStyle = 'rgba(255,255,255,0.4)'; ctx.font = 'italic 10px Lato';
        ctx.fillText(this.automationTarget.toUpperCase(), this.panX + 10, vY + 12);
        this.notes.forEach(note => {
            if (this.hiddenTracks && this.hiddenTracks.has(note.type)) return;
            const x = note.step * this.colWidth;
            const w = note.duration * this.colWidth - 1;
            if (x + w < this.panX || x > this.panX + this.width - this.keysWidth) return;
            const key = this.automationTarget || 'velocity';
            const val = note[key] !== undefined ? note[key] : (key === 'velocity' ? 1 : 0);
            const h = val * (this.velocityHeight - 8);
            const y = this.height - h - 4;
            this.setContextColorForNote(note, ctx);
            ctx.globalAlpha = 0.7; ctx.fillRect(x + w/2 - 2, y, 4, h);
            ctx.globalAlpha = 1.0; ctx.beginPath(); ctx.arc(x + w/2, y, 3, 0, Math.PI*2); ctx.fill();
        });
    }

    drawEmptyBoxPreview(ctx) {
        const startStep = this.getStepAt(this.startX);
        const currentStep = this.getStepAt(this.currentX);
        const startRowIdx = Math.max(0, Math.min(this.numRows - 1, CoordinateService.getRowIndex(this.startY, 0, this.panY, this.rowHeight)));
        const currentRowIdx = Math.max(0, Math.min(this.numRows - 1, CoordinateService.getRowIndex(this.currentY, 0, this.panY, this.rowHeight)));
        const startMidi = this.getMidiFromRow(startRowIdx);
        const currentMidi = this.getMidiFromRow(currentRowIdx);
        let minS = Math.min(startStep, currentStep); let maxS = Math.max(startStep, currentStep);
        let minM = Math.min(startMidi, currentMidi); let maxM = Math.max(startMidi, currentMidi);
        if (maxS - minS < 1) maxS = minS + 4;
        if (maxM - minM < 1) { minM -= 2; maxM += 2; }
        let rStart = this.getRowFromMidi(maxM); let rEnd = this.getRowFromMidi(minM);
        if (rStart === -1) {
            let minDist = Infinity;
            for(let i=0; i<this.validMidis.length; i++) {
                const d = Math.abs(this.validMidis[i] - maxM);
                if(d < minDist) { minDist = d; rStart = this.numRows - 1 - i; }
            }
        }
        if (rEnd === -1) {
            let minDist = Infinity;
            for(let i=0; i<this.validMidis.length; i++) {
                const d = Math.abs(this.validMidis[i] - minM);
                if(d < minDist) { minDist = d; rEnd = this.numRows - 1 - i; }
            }
        }
        if (rStart !== -1 && rEnd !== -1) {
            const typeMapColor = { 'draw_empty_phrase': '#c5a059', 'draw_empty_melody': '#5d7c80', 'draw_empty_tuning': '#8b5cf6' };
            const color = typeMapColor[this.emptyBoxType] || '#c5a059';
            ctx.fillStyle = color + '33'; ctx.strokeStyle = color + 'aa';
            ctx.setLineDash([10, 5]);
            ctx.fillRect(minS * this.colWidth, rStart * this.rowHeight, (maxS - minS) * this.colWidth, (rEnd - rStart + 1) * this.rowHeight);
            ctx.strokeRect(minS * this.colWidth, rStart * this.rowHeight, (maxS - minS) * this.colWidth, (rEnd - rStart + 1) * this.rowHeight);
            ctx.setLineDash([]);
        }
    }

    drawGhostGroup(ctx, g) {
        let visualDStep = 0; let visualDPitch = 0; let visualDEnd = 0;
        const isMovingThisGhost = (this.dragAction === 'move_instance' && this.dragGhost && String(this.dragGhost.instanceId) === String(g.instanceId)) ||
                                 (this.dragAction === 'move' && this.dragNote && String(this.dragNote.instanceId) === String(g.instanceId));

        if (this.dragAction === 'resize_instance' && this.dragGhost && String(this.dragGhost.instanceId) === String(g.instanceId)) {
            visualDEnd = this.currentInstanceResize || 0;
        }
        if (isMovingThisGhost) {
            const dx = this.currentX - this.startX; const dy = this.currentY - this.startY;
            visualDStep = dx / this.colWidth;
            if (this.snap > 0) visualDStep = Math.round(visualDStep / this.snap) * this.snap;
            const dPitchIndex = Math.round(dy / this.rowHeight);
            const minRow = this.getRowFromMidi(g.minMidi);
            let newMinRow = minRow + dPitchIndex;
            if (newMinRow < 0) newMinRow = 0; if (newMinRow >= this.numRows) newMinRow = this.numRows - 1;
            visualDPitch = this.getMidiFromRow(newMinRow) - g.minMidi;
        } else if (this.dragAction === 'move_instance' && this.selectedNotes.length === 0 && this.dragGhost && this.dragGhost.instanceId === g.instanceId && this.currentInstanceMove) {
            visualDStep = this.currentInstanceMove.dStep;
            if (this.snap > 0) visualDStep = Math.round(visualDStep / this.snap) * this.snap;
            const dPitchIndex = this.currentInstanceMove.dPitchIndex;
            const minRow = this.getRowFromMidi(g.minMidi);
            let newMinRow = minRow + dPitchIndex;
            if (newMinRow < 0) newMinRow = 0; if (newMinRow >= this.numRows) newMinRow = this.numRows - 1;
            visualDPitch = this.getMidiFromRow(newMinRow) - g.minMidi;
        }
        let startRow = this.getRowFromMidi(g.maxMidi + visualDPitch);
        let endRow = this.getRowFromMidi(g.minMidi + visualDPitch);
        if (startRow === -1) {
            let minDist = Infinity;
            for(let i=0; i<this.validMidis.length; i++) {
                const d = Math.abs(this.validMidis[i] - (g.maxMidi + visualDPitch));
                if(d < minDist) { minDist = d; startRow = this.numRows - 1 - i; }
            }
        }
        if (endRow === -1) {
            let minDist = Infinity;
            for(let i=0; i<this.validMidis.length; i++) {
                const d = Math.abs(this.validMidis[i] - (g.minMidi + visualDPitch));
                if(d < minDist) { minDist = d; endRow = this.numRows - 1 - i; }
            }
        }
        if (startRow === -1 || endRow === -1) return;
        const gx = (g.startStep + visualDStep) * this.colWidth;
        const gy = startRow * this.rowHeight;
        const gw = (g.endStep + visualDEnd - g.startStep) * this.colWidth;
        const gh = (endRow - startRow + 1) * this.rowHeight;
        const isHighlighted = String(this.highlightedInstanceId) === String(g.instanceId);
        ctx.fillStyle = isHighlighted ? g.color + '66' : g.color + '33'; 
        ctx.strokeStyle = isHighlighted ? '#fff' : g.color + 'aa';
        ctx.lineWidth = isHighlighted ? 3 : 2;
        ctx.setLineDash([10, 5]);
        ctx.fillRect(gx, gy, gw, gh); ctx.strokeRect(gx, gy, gw, gh);
        ctx.setLineDash([]);

        // Task 285: Ghost Label Collision Avoidance (Staggering)
        if (this.showGhostLabels) {
            const groupItem = (window.koechlinState && window.koechlinState[g.type]) ? window.koechlinState[g.type].find(item => String(item.id) === String(g.id)) : null;
            let label = groupItem ? groupItem.name : (g.type.charAt(0).toUpperCase() + g.type.slice(1, -1));
            label += ` (ID: ${String(g.instanceId).slice(-4)})`;
            ctx.fillStyle = g.color; ctx.font = 'bold 10px Lato, sans-serif';
            
            // Calculate a stagger offset if multiple boxes start at similar steps
            if (!this._labelSlots) this._labelSlots = new Map();
            const slotKey = Math.floor((g.startStep + visualDStep) * 10) / 10;
            let slot = this._labelSlots.get(slotKey) || 0;
            const staggerY = gy - 4 - (slot * 12);
            
            ctx.fillText(label.toUpperCase(), gx + 4, staggerY);
            
            // Phase 62: Store label hitboxes for disambiguation
            if (!this.ghostLabelHitBoxes) this.ghostLabelHitBoxes = [];
            const textWidth = ctx.measureText(label.toUpperCase()).width;
            this.ghostLabelHitBoxes.push({
                x: gx + 4,
                y: staggerY - 10,
                w: textWidth,
                h: 12,
                ghosts: [g],
                staggered: slot > 0
            });

            // If this is part of a stagger, mark previous ones at this slotKey as staggered too
            if (slot > 0) {
                this.ghostLabelHitBoxes.forEach(h => {
                    const hStep = Math.floor((h.x / this.colWidth) * 10) / 10;
                    if (hStep === slotKey) {
                        h.staggered = true;
                        if (!h.ghosts.includes(g)) h.ghosts.push(g);
                    }
                });
            }

            this._labelSlots.set(slotKey, slot + 1);
        }
    }

    drawRemoteSelections(ctx, playHeight) {
        this.remoteSelections.forEach((data, userId) => {
            if (!data.selections || data.selections.length === 0) return;
            ctx.strokeStyle = data.color || '#fff';
            ctx.fillStyle = data.color || '#fff';
            ctx.lineWidth = 2;

            data.selections.forEach(key => {
                const note = this.notes.find(n => getNoteCoordKey(n) === key);
                if (!note) return;

                const midi = Note.midi(note.pitch);
                const rowIndex = this.getRowFromMidi(midi);
                if (rowIndex === -1) return;

                const nx = note.step * this.colWidth;
                const ny = rowIndex * this.rowHeight;
                const nw = note.duration * this.colWidth;
                const nh = this.rowHeight;

                if (nx + nw < this.panX || nx > this.panX + this.width - this.keysWidth || ny + nh < this.panY || ny > this.panY + playHeight) return;

                ctx.globalAlpha = 0.3;
                ctx.strokeRect(nx - 2, ny - 2, nw + 4, nh + 4);
                
                // Draw remote user label
                ctx.globalAlpha = 0.8;
                ctx.font = '9px Lato';
                ctx.fillText(data.username.toUpperCase(), nx, ny - 5);
            });
            ctx.globalAlpha = 1.0;
        });
    }

    drawChordLabels(ctx, playHeight) {
        ctx.save();
        try {
            ctx.font = 'bold 11px Lato, sans-serif';
            ctx.fillStyle = 'rgba(197, 160, 89, 0.9)';
            ctx.translate(-this.panX + this.keysWidth, 0);
            const startStepVisible = Math.max(0, Math.floor(this.panX / this.colWidth));
            const endStepVisible = Math.ceil((this.panX + this.width) / this.colWidth);
            const stepGroups = {};
            const mode = this.chordLabelMode || 'vertical';
            let boundaries = new Set();
            if (mode === 'measure') {
                for (let s = Math.floor(startStepVisible / 16) * 16; s <= endStepVisible + 16; s += 16) boundaries.add(s);
            } else if (mode === 'beat') {
                for (let s = Math.floor(startStepVisible / 4) * 4; s <= endStepVisible + 4; s += 4) boundaries.add(s);
            } else {
                boundaries.add(Math.max(0, startStepVisible));
                for (let n of this.notes) {
                    if (n.type !== 'drums') {
                        if (n.step >= startStepVisible && n.step <= endStepVisible) boundaries.add(n.step);
                        else if (n.step < startStepVisible && n.step + n.duration > startStepVisible) boundaries.add(Math.max(0, startStepVisible));
                    }
                }
            }
            let sortedBoundaries = Array.from(boundaries).sort((a, b) => a - b);
            let labelPlacements = []; const yOffsets = [18, 30, 42, 54]; let lastLabel = null;
            for (let step of sortedBoundaries) {
                stepGroups[step] = [];
                for (let n of this.notes) {
                    if (n.type !== 'drums' && !(this.hiddenTracks && this.hiddenTracks.has(n.type))) {
                        if (mode === 'vertical') { if (n.step <= step && n.step + n.duration > step) stepGroups[step].push(n); }
                        else { let interval = mode === 'measure' ? 16 : 4; if (n.step < step + interval && n.step + n.duration > step) stepGroups[step].push(n); }
                    }
                }
            }
            for (let stepStr in stepGroups) {
                const step = parseFloat(stepStr);
                const tonalNotes = stepGroups[stepStr];
                if (tonalNotes.length >= 2) {
                    const sortedNotes = [...tonalNotes].sort((a,b) => Note.midi(a.pitch) - Note.midi(b.pitch));
                    const pitchClasses = []; const withOctaves = [];
                    for (let n of sortedNotes) {
                        const pc = Note.get(n.pitch).pc;
                        if (pc && !pitchClasses.includes(pc)) { pitchClasses.push(pc); withOctaves.push(n.pitch); }
                    }
                    if (pitchClasses.length > 0) {
                        let detected = Chord.detect(pitchClasses);
                        if (detected.length === 0 && pitchClasses.length > 2) detected = Chord.detect(withOctaves);
                        if (detected.length === 0) {
                            if (pitchClasses.length === 2) {
                                const root = pitchClasses[0]; const other = pitchClasses[1]; const rootMidi = Note.midi(root + '4'); let diff = Note.midi(other + '4') - rootMidi; if (diff < 0) diff += 12;
                                if (diff === 2) detected = [root + 'sus2']; else if (diff === 3) detected = [root + 'm']; else if (diff === 4) detected = [root + 'M']; else if (diff === 5) detected = [other + '5']; else if (diff === 7) detected = [root + '5']; else if (diff === 8) detected = [other + 'M']; else if (diff === 9) detected = [other + 'm']; else if (diff === 10) detected = [other + 'sus2'];
                            } else if (pitchClasses.length === 3) {
                                for (let root of pitchClasses) {
                                    const rootMidi = Note.midi(root + '4'); const diffs = pitchClasses.map(p => { let m = Note.midi(p + '4') - rootMidi; if (m < 0) m += 12; return m; }).sort((a, b) => a - b);
                                    if (diffs[0]===0 && diffs[1]===2 && diffs[2]===7) { detected = [root + 'sus2']; break; } if (diffs[0]===0 && diffs[1]===5 && diffs[2]===7) { detected = [root + 'sus4']; break; }
                                }
                            }
                        }
                        let label = "";
                        if (detected && detected.length > 0) {
                            let bestChord = detected.sort((a, b) => a.length - b.length)[0];
                            let sus = detected.find(c => c.includes('sus2') && !c.includes('/')); if (sus) bestChord = sus; else { let sus4 = detected.find(c => c.includes('sus4') && !c.includes('/')); if (sus4) bestChord = sus4; }
                            label = this.formatChordName(bestChord);
                            const chordInfo = Chord.get(bestChord.split('/')[0]);
                            if (chordInfo && !chordInfo.empty && chordInfo.intervals.includes('5P')) {
                                const expectedFifth = Note.transpose(chordInfo.tonic, '5P'); if (expectedFifth) { const expectedFifthChroma = Note.chroma(expectedFifth); const hasFifth = pitchClasses.some(p => Note.chroma(p) === expectedFifthChroma); if (!hasFifth && !label.includes('no 5') && !label.includes('no5') && !label.includes('5')) label += '(no 5)'; }
                            }
                        } else label = pitchClasses.map(p => this.formatPitch(p)).join('-');
                        if (this.mergeLabels && label === lastLabel) continue;
                        lastLabel = label;
                        const xPos = (step * this.colWidth) + 4; const textWidth = ctx.measureText(label).width; let yPos = 18; let slotFound = false;
                        for (let slotY of yOffsets) { let collides = labelPlacements.some(p => { return p.y === slotY && xPos < p.endX + 5 && xPos + textWidth > p.startX - 5; }); if (!collides) { yPos = slotY; slotFound = true; break; } }
                        if (!slotFound) yPos = Math.max(...labelPlacements.map(p => p.y), 18) + 12;
                        labelPlacements.push({ startX: xPos, endX: xPos + textWidth, y: yPos }); ctx.fillText(label, xPos, yPos);
                    }
                }
            }
        } catch (err) { console.warn("Chord label rendering error:", err); } finally { ctx.restore(); }
    }

    drawHighlights(ctx) {
        ctx.save();
        this.notes.forEach(note => {
            if (note.highlightColor) {
                const anno = this.annotations.find(a => a.id === note.annotationId);
                const isGloballyVisible = this.showAnnotationsAlways === true;
                const isManuallyVisible = anno && anno.manuallyVisible === true;

                if (!isGloballyVisible && !isManuallyVisible) return;

                const midi = Note.midi(note.pitch);
                const rowIndex = this.getRowFromMidi(midi);
                if (rowIndex === -1) return;
                
                const x = note.step * this.colWidth;
                const y = rowIndex * this.rowHeight;
                const w = note.duration * this.colWidth;
                const h = this.rowHeight;

                ctx.globalAlpha = 0.4;
                ctx.fillStyle = note.highlightColor;
                ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
                
                ctx.globalAlpha = 1.0;
                ctx.strokeStyle = note.highlightColor;
                ctx.lineWidth = 1.5;
                ctx.strokeRect(x - 2, y - 2, w + 4, h + 4);
            }
        });
        ctx.restore();
    }

    getEffectiveNodeColor(node) {
        let current = node;
        let visited = new Set();
        while (current && current.parentId && !visited.has(current.id)) {
            visited.add(current.id);
            const parent = this.spatialNodes.find(p => p.id === current.parentId);
            if (!parent) break;
            current = parent;
        }
        return current.color || '#38bdf8';
    }

    drawSpatialNodes(ctx, playHeight) {
        ctx.save();
        
        // Pass 1: Connection Lines
        this.spatialNodes.forEach(node => {
            if (node.parentId) {
                const parent = this.spatialNodes.find(p => p.id === node.parentId);
                if (parent) {
                    const parts = node.noteCoord.split('-');
                    const pParts = parent.noteCoord.split('-');
                    
                    const nx = Math.round((parseFloat(parts[0]) / TICKS_PER_STEP) * this.colWidth) + 5;
                    const ny = Math.round(this.getRowFromMidi(Note.midi(parts[1])) * this.rowHeight) + this.rowHeight/2;
                    const px = Math.round((parseFloat(pParts[0]) / TICKS_PER_STEP) * this.colWidth) + 5;
                    const py = Math.round(this.getRowFromMidi(Note.midi(pParts[1])) * this.rowHeight) + this.rowHeight/2;
                    
                    const effectiveColor = this.getEffectiveNodeColor(node);
                    
                    ctx.strokeStyle = effectiveColor;
                    ctx.lineWidth = 3;
                    ctx.setLineDash([8, 4]);
                    ctx.beginPath();
                    ctx.moveTo(px, py);
                    ctx.lineTo(nx, ny);
                    ctx.stroke();
                    ctx.setLineDash([]);
                    
                    // Draw direction arrow
                    const angle = Math.atan2(ny - py, nx - px);
                    ctx.save();
                    ctx.translate((nx + px)/2, (ny + py)/2);
                    ctx.rotate(angle);
                    ctx.fillStyle = effectiveColor;
                    ctx.beginPath();
                    ctx.moveTo(4, 0); ctx.lineTo(-4, -4); ctx.lineTo(-4, 4); ctx.closePath();
                    ctx.fill();
                    ctx.restore();
                }
            }
        });

        // Pass 2: Nodes
        this.spatialNodes.forEach(node => {
            const parts = node.noteCoord.split('-');
            const ticks = parseFloat(parts[0]);
            const pitch = parts[1];
            const row = this.getRowFromMidi(Note.midi(pitch));
            if (row === -1) return;
            
            // Phase 65: Convert discrete ticks to visual step coordinate
            const nx = (ticks / TICKS_PER_STEP) * this.colWidth;
            const ny = row * this.rowHeight;

            const effectiveColor = this.getEffectiveNodeColor(node);
            if (nx < this.panX - 50 || nx > this.panX + this.width + 50) return;

            // Draw Node Icon (Phase 71 Refinement)
            const isRoot = !node.parentId;
            const icon = isRoot ? this.spatialIcons.origin : this.spatialIcons.pin;
            const iconSize = 22;
            
            // Draw background circle for color context
            ctx.fillStyle = effectiveColor;
            ctx.shadowBlur = 8;
            ctx.shadowColor = effectiveColor;
            ctx.beginPath();
            ctx.arc(nx + 5, ny + this.rowHeight/2, isRoot ? 10 : 9, 0, Math.PI * 2);
            ctx.fill();
            ctx.shadowBlur = 0;

            if (icon.complete) {
                const ox = nx + 5 - iconSize / 2;
                // Center origin icon, offset pin icon so the tip is on the coordinate
                const oy = isRoot ? (ny + this.rowHeight/2 - iconSize / 2) : (ny + this.rowHeight/2 - iconSize + 2);
                
                // Task: Make SVG icons white and visible (Phase 71 Refinement)
                ctx.save();
                ctx.filter = 'brightness(0) invert(1)';
                ctx.drawImage(icon, ox, oy, iconSize, iconSize);
                ctx.restore();
            } else {
                // Fallback while loading
                ctx.strokeStyle = '#fff';
                ctx.lineWidth = 1;
                ctx.stroke();
            }
            
            // ID Label
            ctx.fillStyle = '#fff';
            ctx.font = 'bold 8px Lato';
            ctx.textAlign = 'center';
            const nodeLabel = (node.id && node.id.includes('_')) ? node.id.split('_')[1].slice(-3) : '??';
            // Adjust label position: Root labels are positioned below, Pin labels are inside the bulb
            const labelY = isRoot ? (ny + this.rowHeight/2 + 18) : (ny + this.rowHeight/2 - 10);
            ctx.fillText(nodeLabel, nx + 5, labelY);
        });

        // Dragging Link Preview
        if (this.dragAction === 'link-nodes' && this.dragNode) {
            const parts = this.dragNode.noteCoord.split('-');
            const sx = (parseFloat(parts[0]) / TICKS_PER_STEP) * this.colWidth + 5;
            const sy = this.getRowFromMidi(Note.midi(parts[1])) * this.rowHeight + this.rowHeight/2;
            ctx.strokeStyle = this.getEffectiveNodeColor(this.dragNode);
            ctx.lineWidth = 2;
            ctx.setLineDash([5, 5]);
            ctx.beginPath();
            ctx.moveTo(sx, sy);
            ctx.lineTo(this.currentX + this.panX - this.keysWidth, this.currentY + this.panY);
            ctx.stroke();
            ctx.setLineDash([]);
        }
        ctx.restore();
    }

    drawLabels(ctx) {
        ctx.save();
        ctx.font = 'bold 11px Lato, sans-serif';
        ctx.textBaseline = 'bottom';
        this.labelHitBoxes = []; 

        this.annotations.forEach(anno => {
            let lx, ly, label, rowIdx;
            if (anno.type === 'freeform') {
                rowIdx = this.getRowFromMidi(anno.midi); if (rowIdx === -1) return;
                lx = anno.step * this.colWidth; ly = rowIdx * this.rowHeight;
                label = `• ${anno.text}`;
            } else if (anno.type === 'selection') {
                const isGloballyVisible = this.showAnnotationsAlways === true;
                const isManuallyVisible = anno.manuallyVisible === true;
                if (!isGloballyVisible && !isManuallyVisible) return;
                const note = this.notes.find(n => n.annotationId === anno.id);
                if (!note) return;
                rowIdx = this.getRowFromMidi(Note.midi(note.pitch)); if (rowIdx === -1) return;
                lx = note.step * this.colWidth; ly = rowIdx * this.rowHeight;
                label = anno.text || "• Highlight";
            } else return;

            const textWidth = ctx.measureText(label).width;
            const sx = lx - this.panX + this.keysWidth;
            const sy = ly - this.panY;

            const isSelected = this.selectedAnnotations && this.selectedAnnotations.has(anno.id);
            ctx.fillStyle = isSelected ? 'rgba(197, 160, 89, 0.4)' : 'rgba(0,0,0,0.7)';
            ctx.strokeStyle = isSelected ? '#fff' : 'transparent';
            ctx.lineWidth = 1;

            ctx.fillRect(sx - 2, sy - 16, textWidth + 8, 15);
            if (isSelected) {
                ctx.strokeRect(sx - 2, sy - 16, textWidth + 8, 15);
            }
            
            ctx.fillStyle = anno.color || '#fff';
            ctx.fillText(label, sx + 2, sy - 3);

            this.labelHitBoxes.push({ annoId: anno.id, x: sx - 2, y: sy - 16, w: textWidth + 8, h: 15 });
        });
        ctx.restore();
    }

    setContextColorForNote(note, ctx) {
        let noteColor = TrackRegistry.getColor(note.type);
        
        // Task 330: Visually inherit color if linked to a binaural node
        const node = this.spatialNodes.find(sn => sn.noteCoord === getNoteCoordKey(note));
        if (node) {
            noteColor = this.getEffectiveNodeColor(node);
        }

        ctx.fillStyle = noteColor; 
        ctx.shadowColor = noteColor;
        
        const isSelected = this.selectedNotes.some(sn => stepsEqual(sn.step, note.step) && sn.pitch === note.pitch && sn.type === note.type);
        if (isSelected) { ctx.fillStyle = '#ffffff'; ctx.shadowColor = '#ffffff'; }
        if (this.dragNote === note) ctx.shadowBlur = 15;
    }



    roundRect(x, y, w, h, r, ctx = this.ctx) {
        if (w < 2 * r) r = w / 2;
        if (h < 2 * r) r = h / 2;
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.arcTo(x + w, y, x + w, y + h, r);
        ctx.arcTo(x + w, y + h, x, y + h, r);
        ctx.arcTo(x, y + h, x, y, r);
        ctx.arcTo(x, y, x + w, y, r);
        ctx.closePath();
    }
}