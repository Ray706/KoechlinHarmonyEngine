import * as Tone from 'tone';
import { Note } from 'tonal';
import { getNoteCoordKey, TICKS_PER_STEP } from './utils.js';

/**
 * Phase 76 Task 416: BinauralPathEditor
 * Allows defining XYZ spatial paths and assigning them to binaural node chains.
 */
export class BinauralPathEditor {
    constructor(getState, callbacks) {
        this.getState = getState;
        this.callbacks = callbacks; // { updateState, updateAnalysisOverlay }
        
        this.modal = null;
        this.topCanvas = null;
        this.frontCanvas = null;
        this.topCtx = null;
        this.frontCtx = null;
        
        this.editingPathId = null;
        this.drawingMode = 'freeform'; // 'freeform', 'line', 'curve', 'spiral', 'zigzag', 'figure8'
        this.isDrawing = false;
        this.isDragging = false;
        this.dragPointIdx = -1;
        this.dragView = null;
        
        this.previewPlayer = null;
        this.animFrame = null;
        
        this._buildModal();
    }

    _buildModal() {
        const modal = document.createElement('div');
        modal.id = 'binaural-path-modal';
        modal.className = 'hidden';
        modal.style.cssText = `
            position: fixed; top: 5%; left: 5%; width: 90%; height: 90%;
            background: var(--bg-panel); z-index: 3600;
            border: 2px solid var(--accent-gold); border-radius: 12px;
            box-shadow: 0 20px 60px rgba(0,0,0,0.9);
            display: flex; flex-direction: column; overflow: hidden;
        `;
        
        modal.innerHTML = `
            <div style="padding: 10px 20px; background: var(--bg-panel-header); border-bottom: 1px solid var(--accent-gold-dim); display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">
                <div style="display: flex; align-items: center; gap: 12px; flex-wrap: wrap;">
                    <h3 style="font-family: Cinzel; color: var(--accent-gold); margin: 0; font-size: 1rem;">Binaural Path Editor</h3>
                    <input type="text" id="bpath-name-input" placeholder="Path Name" style="background: transparent; border: none; border-bottom: 1px dashed rgba(197,160,89,0.5); color: #fff; font-size: 0.75rem; width: 160px;">
                </div>
                <div style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap;">
                    <select id="bpath-shape-select" style="font-size: 0.65rem; padding: 4px; background: var(--bg-dark); color: var(--accent-gold); border: 1px solid var(--accent-gold-dim);">
                        <option value="freeform">Freeform</option>
                        <option value="line">Straight Line</option>
                        <option value="curve">Curve</option>
                        <option value="spiral">Spiral</option>
                        <option value="zigzag">Zig-Zag</option>
                        <option value="figure8">Figure Eight</option>
                        <option value="circle">Circle</option>
                    </select>
                    <button id="bpath-btn-apply-shape" class="secondary-btn" style="font-size: 0.65rem; padding: 4px 8px;">GENERATE</button>
                    <button id="bpath-btn-clear" class="secondary-btn" style="font-size: 0.65rem; padding: 4px 8px; color: #f55;">CLEAR</button>
                    <button id="bpath-btn-preview" class="secondary-btn" style="font-size: 0.65rem; padding: 4px 8px; border-color: #4ade80; color: #4ade80;">▶ PREVIEW</button>
                    <button id="bpath-btn-export" class="secondary-btn" style="font-size: 0.65rem; padding: 4px 8px;">EXPORT .koechlinpath</button>
                    <button id="bpath-btn-import" class="secondary-btn" style="font-size: 0.65rem; padding: 4px 8px;">IMPORT</button>
                    <input type="file" id="bpath-file-import" accept=".koechlinpath,.json" class="hidden">
                    <button id="bpath-btn-save" class="secondary-btn" style="font-size: 0.65rem; padding: 4px 8px; border-color: var(--accent-gold); color: var(--accent-gold);">SAVE PATH</button>
                    <button id="bpath-btn-close" class="secondary-btn" style="font-size: 0.65rem; padding: 4px 8px; color: #f55;">&times; CLOSE</button>
                </div>
            </div>
            
            <div style="display: flex; flex: 1; gap: 12px; padding: 12px; overflow: hidden; min-height: 0;">
                <!-- Left: Canvas views -->
                <div style="display: flex; flex-direction: column; gap: 12px; flex: 2; min-width: 0;">
                    <div style="display: flex; gap: 12px; flex: 1; min-height: 0;">
                        <!-- Top view (X-Z plane: Width vs Depth) -->
                        <div style="flex: 1; display: flex; flex-direction: column; gap: 4px; min-width: 0;">
                            <div style="font-size: 0.55rem; color: var(--accent-gold); text-transform: uppercase; letter-spacing: 1px;">Top View (X=Width, Z=Depth)</div>
                            <div id="bpath-top-container" style="flex: 1; background: #000; border: 1px solid var(--accent-gold-dim); border-radius: 6px; position: relative; overflow: hidden; cursor: crosshair; min-height: 150px;">
                                <canvas id="bpath-top-canvas" style="width: 100%; height: 100%;"></canvas>
                                <div style="position:absolute; bottom:4px; left:50%; transform:translateX(-50%); font-size:0.45rem; color:rgba(255,255,255,0.3); pointer-events:none;">← LEFT | FRONT | RIGHT → / NEAR ↑ FAR ↓</div>
                            </div>
                        </div>
                        <!-- Front view (X-Y plane: Width vs Height) -->
                        <div style="flex: 1; display: flex; flex-direction: column; gap: 4px; min-width: 0;">
                            <div style="font-size: 0.55rem; color: var(--accent-gold); text-transform: uppercase; letter-spacing: 1px;">Front View (X=Width, Y=Height)</div>
                            <div id="bpath-front-container" style="flex: 1; background: #000; border: 1px solid var(--accent-gold-dim); border-radius: 6px; position: relative; overflow: hidden; cursor: crosshair; min-height: 150px;">
                                <canvas id="bpath-front-canvas" style="width: 100%; height: 100%;"></canvas>
                                <div style="position:absolute; bottom:4px; left:50%; transform:translateX(-50%); font-size:0.45rem; color:rgba(255,255,255,0.3); pointer-events:none;">← LEFT | CENTER | RIGHT → / ↑ UP | DOWN ↓</div>
                            </div>
                        </div>
                    </div>
                    
                    <!-- Time distribution slider -->
                    <div style="background: rgba(0,0,0,0.3); padding: 8px; border-radius: 6px;">
                        <div style="font-size: 0.6rem; color: var(--accent-gold); margin-bottom: 4px; text-transform: uppercase; letter-spacing: 1px;">Path Timing</div>
                        <div style="display: flex; align-items: center; gap: 8px;">
                            <label style="font-size: 0.6rem; color: var(--text-muted); flex-shrink: 0;">Start (0-1):</label>
                            <input type="range" id="bpath-time-start" min="0" max="1" step="0.01" value="0" style="flex: 1; height: 20px;">
                            <span id="bpath-time-start-val" style="font-size: 0.6rem; color: #fff; width: 35px;">0.00</span>
                            <label style="font-size: 0.6rem; color: var(--text-muted); flex-shrink: 0; margin-left: 8px;">End (0-1):</label>
                            <input type="range" id="bpath-time-end" min="0" max="1" step="0.01" value="1" style="flex: 1; height: 20px;">
                            <span id="bpath-time-end-val" style="font-size: 0.6rem; color: #fff; width: 35px;">1.00</span>
                        </div>
                        <div style="margin-top: 8px; display: flex; align-items: center; gap: 8px;">
                            <label style="font-size: 0.6rem; color: var(--text-muted); flex-shrink: 0;">Interpolation:</label>
                            <select id="bpath-interp-select" style="font-size: 0.6rem; padding: 2px; background: var(--bg-dark); color: var(--accent-gold); border: 1px solid var(--accent-gold-dim);">
                                <option value="linear">Linear</option>
                                <option value="bezier">Smooth (Bezier)</option>
                                <option value="step">Step</option>
                            </select>
                            <label style="font-size: 0.6rem; color: var(--text-muted); flex-shrink: 0; margin-left: 8px;">Loop:</label>
                            <input type="checkbox" id="bpath-loop-check" style="width: 14px; height: 14px;">
                        </div>
                    </div>
                    
                    <!-- Point list -->
                    <div style="background: rgba(0,0,0,0.2); padding: 8px; border-radius: 6px; max-height: 100px; overflow-y: auto;">
                        <div style="font-size: 0.6rem; color: var(--accent-gold); margin-bottom: 4px;">Points (<span id="bpath-point-count">0</span>)</div>
                        <div id="bpath-points-list" style="font-size: 0.55rem; color: var(--text-muted);"></div>
                    </div>
                </div>
                
                <!-- Right: Chain assignment -->
                <div style="width: 240px; flex-shrink: 0; display: flex; flex-direction: column; gap: 12px; overflow-y: auto;">
                    <div style="background: rgba(0,0,0,0.3); padding: 10px; border-radius: 6px;">
                        <div style="font-size: 0.7rem; color: var(--accent-gold); font-family: Cinzel; margin-bottom: 8px;">Assign to Node Chain</div>
                        <div style="font-size: 0.6rem; color: var(--text-muted); margin-bottom: 8px; line-height: 1.4;">Select a root node to assign this path. All child nodes in the chain will receive interpolated XYZ values during playback.</div>
                        <div id="bpath-chain-list" style="display: flex; flex-direction: column; gap: 4px; max-height: 200px; overflow-y: auto;">
                            <div style="font-size: 0.6rem; color: var(--text-muted); text-align: center; padding: 10px;">No spatial nodes available.</div>
                        </div>
                    </div>
                    
                    <div style="background: rgba(0,0,0,0.3); padding: 10px; border-radius: 6px;">
                        <div style="font-size: 0.7rem; color: var(--accent-gold); font-family: Cinzel; margin-bottom: 8px;">Existing Paths</div>
                        <div id="bpath-existing-list" style="display: flex; flex-direction: column; gap: 4px; max-height: 200px; overflow-y: auto;"></div>
                    </div>
                    
                    <div style="background: rgba(0,0,0,0.2); padding: 10px; border-radius: 6px;">
                        <div style="font-size: 0.6rem; color: var(--accent-gold); margin-bottom: 8px; text-transform: uppercase;">Instructions</div>
                        <div style="font-size: 0.55rem; color: var(--text-muted); line-height: 1.5;">
                            • Draw path in <strong>Top View</strong> (X/Z)<br>
                            • Draw path in <strong>Front View</strong> (X/Y)<br>
                            • Or use <strong>Generate</strong> to create shapes<br>
                            • Click points to select/drag<br>
                            • Assign to a node chain<br>
                            • Path plays during composition
                        </div>
                    </div>
                </div>
            </div>
        `;
        
        document.body.appendChild(modal);
        this.modal = modal;
        this._bindEvents();
    }

    _bindEvents() {
        this.modal.querySelector('#bpath-btn-close').onclick = () => this.close();
        this.modal.querySelector('#bpath-btn-save').onclick = () => this.savePath();
        this.modal.querySelector('#bpath-btn-clear').onclick = () => this.clearPoints();
        this.modal.querySelector('#bpath-btn-preview').onclick = () => this.previewPath();
        this.modal.querySelector('#bpath-btn-export').onclick = () => this.exportPath();
        this.modal.querySelector('#bpath-btn-apply-shape').onclick = () => this.applyShape();
        
        this.modal.querySelector('#bpath-btn-import').onclick = () => {
            this.modal.querySelector('#bpath-file-import').click();
        };
        this.modal.querySelector('#bpath-file-import').onchange = (e) => {
            if (e.target.files[0]) this.importPath(e.target.files[0]);
            e.target.value = null;
        };
        
        const startSlider = this.modal.querySelector('#bpath-time-start');
        const endSlider = this.modal.querySelector('#bpath-time-end');
        startSlider.oninput = () => {
            this.modal.querySelector('#bpath-time-start-val').innerText = parseFloat(startSlider.value).toFixed(2);
            this._updateCurrentPath();
        };
        endSlider.oninput = () => {
            this.modal.querySelector('#bpath-time-end-val').innerText = parseFloat(endSlider.value).toFixed(2);
            this._updateCurrentPath();
        };
        
        this.modal.querySelector('#bpath-shape-select').onchange = (e) => {
            this.drawingMode = e.target.value;
        };
        
        this.modal.querySelector('#bpath-name-input').oninput = (e) => {
            this._updateCurrentPath();
        };
        
        window.addEventListener('resize', () => { if (!this.modal.classList.contains('hidden')) this._resizeCanvases(); });
    }

    _resizeCanvases() {
        const dpr = window.devicePixelRatio || 1;
        ['top', 'front'].forEach(view => {
            const container = this.modal.querySelector(`#bpath-${view}-container`);
            const canvas = this.modal.querySelector(`#bpath-${view}-canvas`);
            if (!container || !canvas) return;
            const rect = container.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) return;
            canvas.width = Math.round(rect.width * dpr);
            canvas.height = Math.round(rect.height * dpr);
            canvas.style.width = rect.width + 'px';
            canvas.style.height = rect.height + 'px';
            const ctx = canvas.getContext('2d');
            ctx.resetTransform();
            ctx.scale(dpr, dpr);
        });
        
        this.topCanvas = this.modal.querySelector('#bpath-top-canvas');
        this.frontCanvas = this.modal.querySelector('#bpath-front-canvas');
        this.topCtx = this.topCanvas?.getContext('2d');
        this.frontCtx = this.frontCanvas?.getContext('2d');
        
        this._setupCanvasEvents();
        this._render();
    }

    _setupCanvasEvents() {
        const addEvents = (canvas, view) => {
            if (!canvas || canvas._bpathEventsAdded) return;
            canvas._bpathEventsAdded = true;
            
            canvas.addEventListener('mousedown', (e) => this._onCanvasDown(e, view));
            canvas.addEventListener('mousemove', (e) => this._onCanvasMove(e, view));
            canvas.addEventListener('mouseup', () => this._onCanvasUp());
            canvas.addEventListener('mouseleave', () => this._onCanvasUp());
            canvas.addEventListener('touchstart', (e) => { e.preventDefault(); this._onCanvasDown(e, view); }, { passive: false });
            canvas.addEventListener('touchmove', (e) => { e.preventDefault(); this._onCanvasMove(e, view); }, { passive: false });
            canvas.addEventListener('touchend', () => this._onCanvasUp());
        };
        addEvents(this.topCanvas, 'top');
        addEvents(this.frontCanvas, 'front');
    }

    _getCanvasCoords(e, canvas) {
        const rect = canvas.getBoundingClientRect();
        const clientX = e.touches ? e.touches[0].clientX : e.clientX;
        const clientY = e.touches ? e.touches[0].clientY : e.clientY;
        return {
            nx: (clientX - rect.left) / rect.width,
            ny: (clientY - rect.top) / rect.height
        };
    }

    _normalizedToXYZ(nx, ny, view) {
        // Map 0..1 canvas coords to -1..1 spatial space
        const x = (nx * 2 - 1);
        if (view === 'top') {
            const z = (ny * 2 - 1); // top view: Y axis is Z (depth)
            return { x, z };
        } else {
            const y = -(ny * 2 - 1); // front view: Y axis is Height (inverted)
            return { x, y };
        }
    }

    _getOrCreateWorkingPath() {
        const state = this.getState();
        if (!state.binauralPaths) return { id: 'new_' + Date.now(), name: 'New Path', points: [], chainId: null, timeStart: 0, timeEnd: 1, interpolation: 'linear', loop: false };
        if (this.editingPathId) {
            const p = state.binauralPaths.find(p => p.id === this.editingPathId);
            if (p) return JSON.parse(JSON.stringify(p));
        }
        return { id: 'new_' + Date.now(), name: 'New Path', points: [], chainId: null, timeStart: 0, timeEnd: 1, interpolation: 'linear', loop: false };
    }

    _onCanvasDown(e, view) {
        const canvas = view === 'top' ? this.topCanvas : this.frontCanvas;
        const { nx, ny } = this._getCanvasCoords(e, canvas);
        const path = this._getOrCreateWorkingPath();
        
        // Check if clicking near an existing point
        const hitIdx = this._findNearestPoint(nx, ny, view, path.points);
        if (hitIdx !== -1) {
            this.isDragging = true;
            this.dragPointIdx = hitIdx;
            this.dragView = view;
            return;
        }
        
        this.isDrawing = true;
        const coords = this._normalizedToXYZ(nx, ny, view);
        const t = path.points.length === 0 ? 0 : 1; // Will be recalculated
        
        if (view === 'top') {
            path.points.push({ x: coords.x, y: 0, z: coords.z, t });
        } else {
            path.points.push({ x: coords.x, y: coords.y, z: 0, t });
        }
        
        // Normalize t values
        this._normalizePathTime(path);
        this._saveWorkingPath(path);
        this._render();
        this._updatePointsList();
    }

    _onCanvasMove(e, view) {
        if (!this.isDragging || this.dragPointIdx === -1) return;
        const canvas = view === 'top' ? this.topCanvas : this.frontCanvas;
        if (view !== this.dragView) return;
        
        const { nx, ny } = this._getCanvasCoords(e, canvas);
        const coords = this._normalizedToXYZ(nx, ny, view);
        const path = this._getOrCreateWorkingPath();
        
        if (path.points[this.dragPointIdx]) {
            if (view === 'top') {
                path.points[this.dragPointIdx].x = coords.x;
                path.points[this.dragPointIdx].z = coords.z;
            } else {
                path.points[this.dragPointIdx].x = coords.x;
                path.points[this.dragPointIdx].y = coords.y;
            }
            this._saveWorkingPath(path);
            this._render();
        }
    }

    _onCanvasUp() {
        this.isDrawing = false;
        this.isDragging = false;
        this.dragPointIdx = -1;
        this.dragView = null;
    }

    _findNearestPoint(nx, ny, view, points) {
        const canvas = view === 'top' ? this.topCanvas : this.frontCanvas;
        const w = canvas ? canvas.width / (window.devicePixelRatio || 1) : 300;
        const h = canvas ? canvas.height / (window.devicePixelRatio || 1) : 200;
        
        for (let i = 0; i < points.length; i++) {
            const p = points[i];
            let px, py;
            if (view === 'top') {
                px = (p.x + 1) / 2;
                py = (p.z + 1) / 2;
            } else {
                px = (p.x + 1) / 2;
                py = (-p.y + 1) / 2;
            }
            const dist = Math.sqrt((nx - px) ** 2 + (ny - py) ** 2);
            if (dist < 15 / Math.max(w, h)) return i;
        }
        return -1;
    }

    _normalizePathTime(path) {
        if (path.points.length === 0) return;
        path.points.forEach((p, i) => {
            p.t = i / Math.max(1, path.points.length - 1);
        });
    }

    _saveWorkingPath(path) {
        // Store as temporary editing state in a component variable
        this._workingPath = path;
    }

    _updateCurrentPath() {
        if (!this._workingPath) this._workingPath = this._getOrCreateWorkingPath();
        const nameInput = this.modal.querySelector('#bpath-name-input');
        const startSlider = this.modal.querySelector('#bpath-time-start');
        const endSlider = this.modal.querySelector('#bpath-time-end');
        const interpSelect = this.modal.querySelector('#bpath-interp-select');
        const loopCheck = this.modal.querySelector('#bpath-loop-check');
        
        if (nameInput) this._workingPath.name = nameInput.value || 'Path';
        if (startSlider) this._workingPath.timeStart = parseFloat(startSlider.value);
        if (endSlider) this._workingPath.timeEnd = parseFloat(endSlider.value);
        if (interpSelect) this._workingPath.interpolation = interpSelect.value;
        if (loopCheck) this._workingPath.loop = loopCheck.checked;
    }

    _render() {
        const path = this._workingPath || this._getOrCreateWorkingPath();
        this._renderView('top', path);
        this._renderView('front', path);
    }

    _renderView(view, path) {
        const canvas = view === 'top' ? this.topCanvas : this.frontCanvas;
        const ctx = view === 'top' ? this.topCtx : this.frontCtx;
        if (!ctx || !canvas) return;
        
        const w = canvas.width / (window.devicePixelRatio || 1);
        const h = canvas.height / (window.devicePixelRatio || 1);
        
        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = '#050505';
        ctx.fillRect(0, 0, w, h);
        
        // Grid
        ctx.strokeStyle = 'rgba(255,255,255,0.05)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(w/2, 0); ctx.lineTo(w/2, h);
        ctx.moveTo(0, h/2); ctx.lineTo(w, h/2);
        ctx.stroke();
        
        // Range circles
        ctx.setLineDash([3, 5]);
        ctx.strokeStyle = 'rgba(197, 160, 89, 0.1)';
        for (let r = 1; r <= 3; r++) {
            ctx.beginPath();
            ctx.arc(w/2, h/2, (Math.min(w, h) / 8) * r, 0, Math.PI * 2);
            ctx.stroke();
        }
        ctx.setLineDash([]);
        
        // Listener
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.arc(w/2, h/2, 4, 0, Math.PI * 2);
        ctx.fill();
        
        if (path.points.length === 0) return;
        
        // Convert points to canvas coords
        const pts = path.points.map(p => {
            let cx, cy;
            if (view === 'top') {
                cx = (p.x + 1) / 2 * w;
                cy = (p.z + 1) / 2 * h;
            } else {
                cx = (p.x + 1) / 2 * w;
                cy = (-p.y + 1) / 2 * h;
            }
            return { cx, cy, t: p.t };
        });
        
        // Draw path line with gradient
        if (pts.length > 1) {
            const interp = this._workingPath?.interpolation || 'linear';
            ctx.lineWidth = 2;
            ctx.strokeStyle = 'rgba(197, 160, 89, 0.6)';
            ctx.beginPath();
            ctx.moveTo(pts[0].cx, pts[0].cy);
            
            if (interp === 'bezier' && pts.length > 2) {
                for (let i = 1; i < pts.length - 1; i++) {
                    const mx = (pts[i].cx + pts[i+1].cx) / 2;
                    const my = (pts[i].cy + pts[i+1].cy) / 2;
                    ctx.quadraticCurveTo(pts[i].cx, pts[i].cy, mx, my);
                }
                ctx.lineTo(pts[pts.length-1].cx, pts[pts.length-1].cy);
            } else {
                for (let i = 1; i < pts.length; i++) {
                    ctx.lineTo(pts[i].cx, pts[i].cy);
                }
            }
            ctx.stroke();
            
            // Direction arrows
            for (let i = 0; i < pts.length - 1; i++) {
                const mx = (pts[i].cx + pts[i+1].cx) / 2;
                const my = (pts[i].cy + pts[i+1].cy) / 2;
                const angle = Math.atan2(pts[i+1].cy - pts[i].cy, pts[i+1].cx - pts[i].cx);
                ctx.save();
                ctx.translate(mx, my);
                ctx.rotate(angle);
                ctx.fillStyle = 'rgba(197,160,89,0.7)';
                ctx.beginPath();
                ctx.moveTo(5, 0); ctx.lineTo(-3, -3); ctx.lineTo(-3, 3); ctx.closePath();
                ctx.fill();
                ctx.restore();
            }
        }
        
        // Draw points
        pts.forEach((p, i) => {
            const isFirst = i === 0;
            const isLast = i === pts.length - 1;
            
            // Color gradient start=green, end=red
            const t = pts.length > 1 ? i / (pts.length - 1) : 0;
            const r = Math.round(t * 255);
            const g = Math.round((1 - t) * 180);
            
            ctx.fillStyle = `rgb(${r}, ${g}, 50)`;
            ctx.shadowBlur = 8;
            ctx.shadowColor = `rgb(${r}, ${g}, 50)`;
            ctx.beginPath();
            ctx.arc(p.cx, p.cy, isFirst || isLast ? 7 : 5, 0, Math.PI * 2);
            ctx.fill();
            ctx.shadowBlur = 0;
            
            // Time label
            ctx.fillStyle = '#fff';
            ctx.font = '8px Lato';
            ctx.textAlign = 'center';
            ctx.fillText(`${i}`, p.cx, p.cy - 9);
        });
    }

    _updatePointsList() {
        const path = this._workingPath || this._getOrCreateWorkingPath();
        const listEl = this.modal.querySelector('#bpath-points-list');
        const countEl = this.modal.querySelector('#bpath-point-count');
        if (!listEl) return;
        
        countEl.innerText = path.points.length;
        listEl.innerHTML = path.points.slice(0, 10).map((p, i) => 
            `<span style="margin-right: 8px; cursor: pointer;" onclick="window._bpathDeletePoint(${i})">[${i}] X:${p.x.toFixed(2)} Y:${p.y.toFixed(2)} Z:${p.z.toFixed(2)}</span>`
        ).join('') + (path.points.length > 10 ? `<span>...+${path.points.length - 10} more</span>` : '');
        
        window._bpathDeletePoint = (idx) => {
            if (!this._workingPath) return;
            this._workingPath.points.splice(idx, 1);
            this._normalizePathTime(this._workingPath);
            this._render();
            this._updatePointsList();
        };
    }

    applyShape() {
        const shape = this.modal.querySelector('#bpath-shape-select').value;
        const points = [];
        const N = 32;
        
        for (let i = 0; i <= N; i++) {
            const t = i / N;
            let x = 0, y = 0, z = 0;
            
            switch (shape) {
                case 'line':
                    x = t * 2 - 1;
                    y = 0;
                    z = 0;
                    break;
                case 'curve':
                    x = Math.sin(t * Math.PI) * 0.8;
                    y = (t - 0.5) * 0.8;
                    z = t * 1.2 - 0.6;
                    break;
                case 'spiral':
                    const angle = t * Math.PI * 4;
                    const r = t * 0.8;
                    x = Math.cos(angle) * r;
                    z = Math.sin(angle) * r;
                    y = t - 0.5;
                    break;
                case 'zigzag':
                    x = (t % 0.25 < 0.125 ? t % 0.125 * 8 - 0.5 : 0.5 - (t % 0.125) * 8);
                    z = t * 1.6 - 0.8;
                    y = 0;
                    break;
                case 'figure8':
                    const a8 = t * Math.PI * 2;
                    x = Math.sin(a8) * 0.7;
                    z = Math.sin(a8 * 2) * 0.35;
                    y = 0;
                    break;
                case 'circle':
                    const ac = t * Math.PI * 2;
                    x = Math.cos(ac) * 0.7;
                    z = Math.sin(ac) * 0.7;
                    y = 0;
                    break;
                case 'freeform':
                default:
                    return; // No auto generation for freeform
            }
            points.push({ x, y, z, t });
        }
        
        if (!this._workingPath) this._workingPath = this._getOrCreateWorkingPath();
        this._workingPath.points = points;
        this._normalizePathTime(this._workingPath);
        this._render();
        this._updatePointsList();
        this.callbacks.updateAnalysisOverlay(`Generated ${shape} path with ${points.length} points`);
    }

    clearPoints() {
        if (!this._workingPath) this._workingPath = this._getOrCreateWorkingPath();
        this._workingPath.points = [];
        this._render();
        this._updatePointsList();
    }

    savePath() {
        this._updateCurrentPath();
        const path = this._workingPath;
        if (!path || path.points.length === 0) {
            this.callbacks.updateAnalysisOverlay('Add some points before saving', true);
            return;
        }
        
        this.callbacks.updateState(draft => {
            if (!draft.binauralPaths) draft.binauralPaths = [];
            const idx = draft.binauralPaths.findIndex(p => p.id === path.id);
            const saveable = JSON.parse(JSON.stringify(path));
            if (idx > -1) draft.binauralPaths[idx] = saveable;
            else {
                saveable.id = 'bpath_' + Date.now();
                draft.binauralPaths.push(saveable);
                this.editingPathId = saveable.id;
                this._workingPath = saveable;
            }
        });
        
        this._renderExistingPaths();
        this._renderChainList();
        this.callbacks.updateAnalysisOverlay(`Path "${path.name}" saved`);
    }

    exportPath() {
        this._updateCurrentPath();
        const path = this._workingPath;
        if (!path || path.points.length === 0) {
            this.callbacks.updateAnalysisOverlay('No path to export', true);
            return;
        }
        const data = {
            app: 'Koechlin Harmony Engine',
            version: '1.0',
            type: 'BinauralPath',
            path: JSON.parse(JSON.stringify(path))
        };
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = (path.name || 'binaural_path').replace(/\s+/g, '_') + '.koechlinpath';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }

    async importPath(file) {
        try {
            const text = await file.text();
            const data = JSON.parse(text);
            if (data.type !== 'BinauralPath' || !data.path) throw new Error('Invalid path file');
            const path = data.path;
            path.id = 'bpath_' + Date.now();
            this._workingPath = path;
            this.editingPathId = path.id;
            this._syncUIFromPath(path);
            this._render();
            this._updatePointsList();
            this.callbacks.updateAnalysisOverlay(`Imported path: ${path.name}`);
        } catch (e) {
            this.callbacks.updateAnalysisOverlay('Import failed: ' + e.message, true);
        }
    }

    _syncUIFromPath(path) {
        const nameInput = this.modal.querySelector('#bpath-name-input');
        const startSlider = this.modal.querySelector('#bpath-time-start');
        const endSlider = this.modal.querySelector('#bpath-time-end');
        const interpSelect = this.modal.querySelector('#bpath-interp-select');
        const loopCheck = this.modal.querySelector('#bpath-loop-check');
        
        if (nameInput) nameInput.value = path.name || '';
        if (startSlider) { startSlider.value = path.timeStart || 0; this.modal.querySelector('#bpath-time-start-val').innerText = (path.timeStart || 0).toFixed(2); }
        if (endSlider) { endSlider.value = path.timeEnd || 1; this.modal.querySelector('#bpath-time-end-val').innerText = (path.timeEnd || 1).toFixed(2); }
        if (interpSelect) interpSelect.value = path.interpolation || 'linear';
        if (loopCheck) loopCheck.checked = path.loop || false;
    }

    _renderChainList() {
        const container = this.modal.querySelector('#bpath-chain-list');
        if (!container) return;
        container.innerHTML = '';
        
        const state = this.getState();
        if (!state.spatialNodes || state.spatialNodes.length === 0) {
            container.innerHTML = '<div style="font-size: 0.6rem; color: var(--text-muted); text-align: center; padding: 10px;">No spatial nodes placed on canvas.</div>';
            return;
        }
        
        // Show root nodes only (chain starters)
        const roots = state.spatialNodes.filter(n => !n.parentId);
        if (roots.length === 0) {
            container.innerHTML = '<div style="font-size: 0.6rem; color: var(--text-muted); padding: 8px;">No root nodes (place nodes and create chains first).</div>';
            return;
        }
        
        roots.forEach(root => {
            const children = this._getChainNodes(root.id, state.spatialNodes);
            const currentPath = this._workingPath;
            const isAssigned = currentPath && currentPath.chainId === root.id;
            
            const div = document.createElement('div');
            div.style.cssText = `padding: 6px; border: 1px solid ${isAssigned ? 'var(--accent-gold)' : 'var(--accent-gold-dim)'}; border-radius: 4px; cursor: pointer; background: ${isAssigned ? 'rgba(197,160,89,0.1)' : 'transparent'}; margin-bottom: 4px;`;
            div.innerHTML = `
                <div style="font-size: 0.65rem; color: ${root.color || '#38bdf8'}; font-weight: bold;">${isAssigned ? '✓ ' : ''}ROOT: ${root.id.slice(-6)}</div>
                <div style="font-size: 0.55rem; color: var(--text-muted);">${children.length} nodes in chain</div>
                <div style="font-size: 0.55rem; color: var(--text-muted);">Coord: ${root.noteCoord}</div>
            `;
            div.onclick = () => {
                if (!this._workingPath) this._workingPath = this._getOrCreateWorkingPath();
                this._workingPath.chainId = isAssigned ? null : root.id;
                this._renderChainList();
                this.callbacks.updateAnalysisOverlay(isAssigned ? 'Chain unassigned' : `Path assigned to chain ${root.id.slice(-6)}`);
            };
            container.appendChild(div);
        });
    }

    _getChainNodes(rootId, allNodes) {
        const result = [];
        const queue = [rootId];
        const visited = new Set();
        while (queue.length > 0) {
            const id = queue.shift();
            if (visited.has(id)) continue;
            visited.add(id);
            const node = allNodes.find(n => n.id === id);
            if (node) {
                result.push(node);
                allNodes.filter(n => n.parentId === id).forEach(child => queue.push(child.id));
            }
        }
        return result;
    }

    _renderExistingPaths() {
        const container = this.modal.querySelector('#bpath-existing-list');
        if (!container) return;
        container.innerHTML = '';
        
        const state = this.getState();
        const paths = state.binauralPaths || [];
        
        if (paths.length === 0) {
            container.innerHTML = '<div style="font-size: 0.6rem; color: var(--text-muted); text-align: center; padding: 8px;">No saved paths yet.</div>';
            return;
        }
        
        paths.forEach(p => {
            const isEditing = this.editingPathId === p.id;
            const div = document.createElement('div');
            div.style.cssText = `padding: 6px; border: 1px solid ${isEditing ? 'var(--accent-gold)' : 'var(--accent-gold-dim)'}; border-radius: 4px; margin-bottom: 4px; display: flex; justify-content: space-between; align-items: center;`;
            div.innerHTML = `
                <div>
                    <div style="font-size: 0.65rem; color: var(--accent-gold);">${p.name}</div>
                    <div style="font-size: 0.55rem; color: var(--text-muted);">${p.points.length} pts ${p.chainId ? '· CHAINED' : ''}</div>
                </div>
                <div style="display: flex; gap: 4px;">
                    <button class="secondary-btn" style="font-size: 0.5rem; padding: 2px 5px;">EDIT</button>
                    <button class="secondary-btn" style="font-size: 0.5rem; padding: 2px 5px; color: #f55;">DEL</button>
                </div>
            `;
            const btns = div.querySelectorAll('.secondary-btn');
            btns[0].onclick = () => {
                this.editingPathId = p.id;
                this._workingPath = JSON.parse(JSON.stringify(p));
                this._syncUIFromPath(p);
                this._render();
                this._updatePointsList();
                this._renderChainList();
                this._renderExistingPaths();
            };
            btns[1].onclick = () => {
                if (confirm(`Delete path "${p.name}"?`)) {
                    this.callbacks.updateState(draft => {
                        draft.binauralPaths = (draft.binauralPaths || []).filter(bp => bp.id !== p.id);
                    });
                    if (this.editingPathId === p.id) { this.editingPathId = null; this._workingPath = null; }
                    this._renderExistingPaths();
                }
            };
            container.appendChild(div);
        });
    }

    previewPath() {
        if (this.animFrame) cancelAnimationFrame(this.animFrame);
        const path = this._workingPath;
        if (!path || path.points.length === 0) {
            this.callbacks.updateAnalysisOverlay('No path to preview', true);
            return;
        }
        // Animate a moving dot along the path
        let t = 0;
        const animate = () => {
            t = (t + 0.005) % 1;
            this._renderWithCursor(t);
            this.animFrame = requestAnimationFrame(animate);
            if (t < 0.005) setTimeout(() => { cancelAnimationFrame(this.animFrame); this._render(); }, 3000);
        };
        animate();
    }

    _renderWithCursor(t) {
        const path = this._workingPath;
        if (!path) return;
        this._render();
        
        const pos = this.interpolatePathAt(path, t);
        ['top', 'front'].forEach(view => {
            const canvas = view === 'top' ? this.topCanvas : this.frontCanvas;
            const ctx = view === 'top' ? this.topCtx : this.frontCtx;
            if (!ctx || !canvas) return;
            const w = canvas.width / (window.devicePixelRatio || 1);
            const h = canvas.height / (window.devicePixelRatio || 1);
            
            let cx, cy;
            if (view === 'top') {
                cx = (pos.x + 1) / 2 * w;
                cy = (pos.z + 1) / 2 * h;
            } else {
                cx = (pos.x + 1) / 2 * w;
                cy = (-pos.y + 1) / 2 * h;
            }
            
            ctx.fillStyle = '#fff';
            ctx.shadowBlur = 15;
            ctx.shadowColor = '#fff';
            ctx.beginPath();
            ctx.arc(cx, cy, 8, 0, Math.PI * 2);
            ctx.fill();
            ctx.shadowBlur = 0;
        });
    }

    /**
     * Interpolate path XYZ at time t (0-1)
     */
    interpolatePathAt(path, t, clampToRange = true) {
        if (!path || path.points.length === 0) return { x: 0, y: 0, z: 0 };
        if (path.points.length === 1) return { ...path.points[0] };
        
        // Apply time range
        const ts = path.timeStart || 0;
        const te = path.timeEnd || 1;
        let localT;
        if (clampToRange) {
            if (t < ts || t > te) {
                // Outside range: clamp to endpoints
                localT = t < ts ? 0 : 1;
            } else {
                localT = (t - ts) / (te - ts);
            }
        } else {
            localT = t;
        }
        
        if (path.loop) localT = localT % 1;
        localT = Math.max(0, Math.min(1, localT));
        
        const n = path.points.length - 1;
        const fIdx = localT * n;
        const i0 = Math.floor(fIdx);
        const i1 = Math.min(i0 + 1, n);
        const alpha = fIdx - i0;
        
        const p0 = path.points[i0];
        const p1 = path.points[i1];
        
        if (path.interpolation === 'step') {
            return { x: p0.x, y: p0.y, z: p0.z };
        } else if (path.interpolation === 'bezier') {
            const smooth = alpha * alpha * (3 - 2 * alpha);
            return {
                x: p0.x + (p1.x - p0.x) * smooth,
                y: p0.y + (p1.y - p0.y) * smooth,
                z: p0.z + (p1.z - p0.z) * smooth
            };
        }
        // Linear
        return {
            x: p0.x + (p1.x - p0.x) * alpha,
            y: p0.y + (p1.y - p0.y) * alpha,
            z: p0.z + (p1.z - p0.z) * alpha
        };
    }

    open(pathId = null) {
        this.editingPathId = pathId;
        this._workingPath = pathId ? null : { id: 'new_' + Date.now(), name: 'New Path', points: [], chainId: null, timeStart: 0, timeEnd: 1, interpolation: 'linear', loop: false };
        
        if (pathId) {
            const state = this.getState();
            const existing = (state.binauralPaths || []).find(p => p.id === pathId);
            if (existing) {
                this._workingPath = JSON.parse(JSON.stringify(existing));
                this._syncUIFromPath(this._workingPath);
            }
        } else {
            this.modal.querySelector('#bpath-name-input').value = 'New Path';
        }
        
        this.modal.classList.remove('hidden');
        setTimeout(() => {
            this._resizeCanvases();
            this._renderExistingPaths();
            this._renderChainList();
            this._updatePointsList();
        }, 50);
    }

    close() {
        this.modal.classList.add('hidden');
        if (this.animFrame) cancelAnimationFrame(this.animFrame);
    }
}

/**
 * Apply binaural path values to audio engine during playback.
 * Called from the main playback scheduler.
 */
export function applyBinauralPathsToPlayback(state, audioEngine, currentStep) {
    const paths = state.binauralPaths;
    if (!paths || paths.length === 0) return;
    
    const maxStep = state.notes.reduce((max, n) => Math.max(max, n.step + n.duration), 1);
    const t = currentStep / maxStep; // Global composition time 0-1
    
    const editor = window._binauralPathEditorInstance;
    
    paths.forEach(path => {
        if (!path.chainId || path.points.length === 0) return;
        
        const chain = getChainNodes(path.chainId, state.spatialNodes);
        if (chain.length === 0) return;
        
        const pos = (editor || { interpolatePathAt: _defaultInterp }).interpolatePathAt(path, t);
        
        // Apply to all notes in the chain
        chain.forEach((node, nodeIdx) => {
            const noteCoord = node.noteCoord;
            const note = state.notes.find(n => getNoteCoordKey(n) === noteCoord);
            if (note && note.type && audioEngine.mixer[note.type]) {
                const chan = audioEngine.mixer[note.type];
                const scale = 5;
                chan.panner.positionX.rampTo(pos.x * scale, 0.05);
                chan.panner.positionY.rampTo(pos.y * scale, 0.05);
                chan.panner.positionZ.rampTo(pos.z * scale, 0.05);
            }
        });
    });
}

function _defaultInterp(path, t) {
    if (!path || path.points.length === 0) return { x: 0, y: 0, z: 0 };
    const localT = Math.max(0, Math.min(1, t));
    const n = path.points.length - 1;
    const fIdx = localT * n;
    const i0 = Math.floor(fIdx);
    const i1 = Math.min(i0 + 1, n);
    const alpha = fIdx - i0;
    const p0 = path.points[i0];
    const p1 = path.points[i1];
    return { x: p0.x + (p1.x - p0.x) * alpha, y: p0.y + (p1.y - p0.y) * alpha, z: p0.z + (p1.z - p0.z) * alpha };
}

function getChainNodes(rootId, allNodes) {
    const result = [];
    const queue = [rootId];
    const visited = new Set();
    while (queue.length > 0) {
        const id = queue.shift();
        if (visited.has(id)) continue;
        visited.add(id);
        const node = allNodes.find(n => n.id === id);
        if (node) {
            result.push(node);
            allNodes.filter(n => n.parentId === id).forEach(child => queue.push(child.id));
        }
    }
    return result;
}