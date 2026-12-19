import { Note } from "tonal";
import { TrackRegistry, CoordinateService, SplineInterpolator } from "./utils.js";

/**
 * ArrangementView handles the linear timeline display of tracks and instances.
 * Phase 44/69 implementation.
 */
export class ArrangementView {
    constructor(containerId, callbacks) {
        this.container = document.getElementById(containerId);
        
        // Build toolbar
        this._toolbar = document.createElement('div');
        this._toolbar.style.cssText = `
            display: flex; align-items: center; gap: 8px; padding: 4px 10px;
            background: var(--bg-panel-header); border-bottom: 1px solid var(--accent-gold-dim);
            font-size: 0.65rem; flex-shrink: 0;
        `;
        this._toolbar.innerHTML = `
            <span style="color: var(--accent-gold); font-family: Cinzel; text-transform: uppercase; letter-spacing: 1px;">Automation:</span>
            <select id="arr-automation-param" style="font-size: 0.65rem; padding: 2px 4px; background: var(--bg-dark); color: var(--accent-gold); border: 1px solid var(--accent-gold-dim);">
                <option value="volume">Volume</option>
                <option value="pan">Pan</option>
                <option value="modulation">Modulation (CC1)</option>
                <option value="expression">Expression (CC11)</option>
                <option value="velocity">Note Velocity</option>
            </select>
            <span style="color: var(--text-muted); margin-left: 6px;">Curve:</span>
            <select id="arr-curve-type" style="font-size: 0.65rem; padding: 2px 4px; background: var(--bg-dark); color: var(--accent-gold); border: 1px solid var(--accent-gold-dim);">
                <option value="linear">Linear</option>
                <option value="exp">Exponential</option>
                <option value="bezier">Bezier (Smooth)</option>
            </select>
            <span style="color: var(--text-muted); font-size: 0.55rem; margin-left: 8px;">Click lane = add node | Alt+Click = delete | Drag = move</span>
            <button id="arr-clear-lane" class="secondary-btn" style="font-size: 0.55rem; padding: 2px 8px; margin-left: auto;">CLEAR LANE</button>
        `;
        this.container.appendChild(this._toolbar);

        this.canvas = document.createElement('canvas');
        this.canvas.style.flex = '1';
        this.container.appendChild(this.canvas);
        this.ctx = this.canvas.getContext('2d');

        // Ensure container uses column flex layout
        this.container.style.display = 'flex';
        this.container.style.flexDirection = 'column';

        this.callbacks = callbacks; // { getState, onSelectNote, onSeek, ... }
        
        this.panX = 0;
        this.zoomX = 1.0;
        this.laneHeight = 50;
        this.automationHeight = 60; // Taller for better usability
        this.headerWidth = 150;
        this.timelineHeight = 30;
        
        this.width = 0;
        this.height = 0;
        this.colWidth = 40; 
        
        this.playheadStep = -1;
        this.lanes = []; 
        this.expandedLanes = new Set();
        
        this.dragMode = null; 
        this.dragData = null;
        this.hoveredLaneId = null;
        this.bladeX = null;
        this._currentParam = 'volume';
        this._defaultCurveType = 'linear';
        
        this.nodeContextMenu = document.createElement('div');
        this.nodeContextMenu.className = 'hidden';
        this.nodeContextMenu.style.cssText = 'position:fixed; background:var(--bg-panel); border:1px solid var(--accent-gold); border-radius:4px; z-index:10000; padding:5px; display:flex; flex-direction:column; box-shadow:0 5px 20px rgba(0,0,0,0.5);';
        document.body.appendChild(this.nodeContextMenu);

        // Toolbar event bindings
        this._toolbar.querySelector('#arr-automation-param').addEventListener('change', (e) => {
            this._currentParam = e.target.value;
        });
        this._toolbar.querySelector('#arr-curve-type').addEventListener('change', (e) => {
            this._defaultCurveType = e.target.value;
        });
        this._toolbar.querySelector('#arr-clear-lane').addEventListener('click', () => {
            const state = this.callbacks.getState();
            const lanes = this.lanes.filter(l => l.expanded);
            if (lanes.length === 0) {
                // Clear for all tracks
                if (confirm('Clear all automation nodes for all tracks?')) {
                    const trackIds = lanes.length > 0
                        ? lanes.map(l => l.id.replace('track-', ''))
                        : Object.keys(state.automationCurves || {});
                    trackIds.forEach(tid => {
                        this.callbacks.onDeleteAutomationNode?.(tid, this._currentParam, -1);
                    });
                }
            } else {
                lanes.forEach(lane => {
                    const tid = lane.id.replace('track-', '');
                    const curves = state.automationCurves?.[tid]?.[this._currentParam] || [];
                    for (let i = curves.length - 1; i >= 0; i--) {
                        this.callbacks.onDeleteAutomationNode?.(tid, this._currentParam, i);
                    }
                });
            }
        });

        window.addEventListener('resize', () => this.resize());
        this.canvas.addEventListener('mousedown', (e) => this.onDown(e));
        this.canvas.addEventListener('mousemove', (e) => this.onMove(e));
        this.canvas.addEventListener('mouseup', () => this.onUp());
        this.canvas.addEventListener('mouseleave', () => this.onUp());
        this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
        this.canvas.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });

        this.canvas.addEventListener('touchstart', (e) => this.onDown(e), { passive: false });
        this.canvas.addEventListener('touchmove', (e) => this.onMove(e), { passive: false });
        this.canvas.addEventListener('touchend', () => this.onUp());
        
        this.resize();
        this.renderLoop();
    }

    getCoords(e) {
        const rect = this.canvas.getBoundingClientRect();
        let clientX, clientY;
        if (e.touches && e.touches.length > 0) {
            clientX = e.touches[0].clientX;
            clientY = e.touches[0].clientY;
        } else {
            clientX = e.clientX;
            clientY = e.clientY;
        }
        return {
            x: clientX - rect.left,
            y: clientY - rect.top
        };
    }

    resize() {
        const toolbarH = this._toolbar ? this._toolbar.getBoundingClientRect().height : 0;
        const rect = this.container.getBoundingClientRect();
        if (rect.width <= 0) return;
        
        const dpr = window.devicePixelRatio || 1;
        this.width = rect.width;
        this.height = Math.max(0, rect.height - toolbarH);
        
        this.canvas.width = Math.round(this.width * dpr);
        this.canvas.height = Math.round(this.height * dpr);
        this.canvas.style.width = `${this.width}px`;
        this.canvas.style.height = `${this.height}px`;
        
        this.ctx.resetTransform();
        this.ctx.scale(dpr, dpr);
    }

    updateLanes() {
        const state = this.callbacks.getState();
        const trackTypes = TrackRegistry.getTrackIds();
        const availableLanes = [];

        trackTypes.forEach(t => {
            const trackNotes = state.notes.filter(n => n.type === t && !n.instanceId);
            if (trackNotes.length > 0 || t === 'melody') {
                const id = `track-${t}`;
                availableLanes.push({
                    id, label: TrackRegistry.getTrack(t)?.name || t.toUpperCase(),
                    type: 'track', color: TrackRegistry.getColor(t),
                    notes: trackNotes, expanded: this.expandedLanes.has(id)
                });
            }
        });

        if (state.instances) {
            state.instances.forEach(inst => {
                const group = (state[inst.type] || []).find(g => String(g.id) === String(inst.groupId));
                const instNotes = state.notes.filter(n => String(n.instanceId) === String(inst.id));
                const id = `inst-${inst.id}`;
                availableLanes.push({
                    id, label: (group ? group.name : 'Instance') + ` (${String(inst.id).slice(-4)})`,
                    type: 'instance', color: group ? group.color : TrackRegistry.getColor('melody'),
                    notes: instNotes, instanceId: inst.id, expanded: this.expandedLanes.has(id)
                });
            });
        }

        if (state.arrangementOrder && state.arrangementOrder.length > 0) {
            const ordered = [];
            state.arrangementOrder.forEach(id => {
                const lane = availableLanes.find(l => l.id === id);
                if (lane) ordered.push(lane);
            });
            availableLanes.forEach(l => { if (!ordered.find(o => o.id === l.id)) ordered.push(l); });
            this.lanes = ordered;
        } else {
            this.lanes = availableLanes;
        }
    }

    onDown(e) {
        if (e.cancelable) e.preventDefault();
        this.nodeContextMenu.classList.add('hidden');
        const { x, y } = this.getCoords(e);
        const state = this.callbacks.getState();
        this.startX = x; this.startY = y; this.startPanX = this.panX;

        if (y < this.timelineHeight) {
            if (e.button === 0 || e.touches) {
                this.dragMode = 'seek';
                this.callbacks.onSeek?.(CoordinateService.getStep(x, this.headerWidth, this.panX, this.colWidth * this.zoomX));
            } else this.dragMode = 'scroll';
            return;
        }

        if (x < this.headerWidth) {
            let currentY = this.timelineHeight;
            for (let i = 0; i < this.lanes.length; i++) {
                const lane = this.lanes[i];
                const h = lane.expanded ? this.laneHeight + this.automationHeight : this.laneHeight;
                if (y >= currentY && y < currentY + h) {
                    if (y < currentY + 15) {
                        this.dragMode = 'lane-reorder';
                        this.dragData = { laneId: lane.id, initialIdx: i, currentY: y };
                        return;
                    }
                    if (this.expandedLanes.has(lane.id)) this.expandedLanes.delete(lane.id);
                    else this.expandedLanes.add(lane.id);
                    this.updateLanes();
                    return;
                }
                currentY += h;
            }
        } else {
            let currentY = this.timelineHeight;
            for (let lane of this.lanes) {
                const h = lane.expanded ? this.laneHeight + this.automationHeight : this.laneHeight;
                if (lane.expanded && y >= currentY + this.laneHeight && y < currentY + h) {
                    const step = CoordinateService.getStep(x, this.headerWidth, this.panX, this.colWidth * this.zoomX);
                    const trackId = lane.id.replace('track-', '');
                    const param = state.automationTarget || 'volume';
                    const curves = state.automationCurves?.[trackId]?.[param] || [];
                    
                    const nodeIdx = curves.findIndex(n => {
                        const nx = CoordinateService.getPixelX(n.step, this.headerWidth, this.panX, this.colWidth * this.zoomX);
                        const ny = currentY + this.laneHeight + (1 - n.value) * (this.automationHeight - 10) + 5;
                        return Math.sqrt((x - nx)**2 + (y - ny)**2) < 14;
                    });

                    if (nodeIdx !== -1) {
                        if (e.button === 2) {
                            this.showNodeContextMenu(x, y, trackId, param, nodeIdx);
                            return;
                        }
                        if (e.altKey) {
                            this.callbacks.onDeleteAutomationNode?.(trackId, param, nodeIdx);
                        } else {
                            this.dragMode = 'move-automation';
                            this.dragData = { trackId, param, nodeIdx, laneY: currentY + this.laneHeight, lastStep: curves[nodeIdx].step, lastVal: curves[nodeIdx].value };
                        }
                        return;
                    }

                    if (e.button === 0 && !e.altKey) {
                        const val = 1 - (y - (currentY + this.laneHeight) - 5) / (this.automationHeight - 10);
                        const clampedVal = Math.max(0, Math.min(1, val));
                        // New nodes use the currently selected curve type
                        const addedStep = Math.max(0, step);
                        this.callbacks.onAddAutomationNode?.(trackId, param, addedStep, clampedVal, this._defaultCurveType);
                    }
                    return;
                }
                currentY += h;
            }
            if (e.button !== 0) { this.dragMode = 'scroll'; return; }
            currentY = this.timelineHeight;
            for (let lane of this.lanes) {
                const h = lane.expanded ? this.laneHeight + this.automationHeight : this.laneHeight;
                if (y >= currentY && y < currentY + h) {
                    const step = CoordinateService.getStep(x, this.headerWidth, this.panX, this.colWidth * this.zoomX);
                    const clickedNote = lane.notes.find(n => step >= n.step && step <= n.step + n.duration);
                    if (clickedNote) this.callbacks.onSelectNote?.([clickedNote]);
                    else this.callbacks.onSelectNote?.(lane.notes);
                    return;
                }
                currentY += h;
            }
            this.dragMode = 'scroll';
        }
    }

    showNodeContextMenu(x, y, trackId, param, nodeIdx) {
        this.nodeContextMenu.innerHTML = '';
        const types = [
            { label: 'Linear', value: 'linear' },
            { label: 'Exponential', value: 'exp' },
            { label: 'Bezier (Smooth)', value: 'bezier' }
        ];
        
        types.forEach(t => {
            const btn = document.createElement('button');
            btn.className = 'secondary-btn';
            btn.style.cssText = 'font-size:0.7rem; text-align:left; border:none; padding:8px;';
            btn.innerText = t.label;
            btn.onclick = () => {
                this.callbacks.onSetAutomationCurveType?.(trackId, param, nodeIdx, t.value);
                this.nodeContextMenu.classList.add('hidden');
            };
            this.nodeContextMenu.appendChild(btn);
        });

        const delBtn = document.createElement('button');
        delBtn.className = 'secondary-btn';
        delBtn.style.cssText = 'font-size:0.7rem; text-align:left; border:none; padding:8px; color:#f55;';
        delBtn.innerText = 'Delete Node';
        delBtn.onclick = () => {
            this.callbacks.onDeleteAutomationNode?.(trackId, param, nodeIdx);
            this.nodeContextMenu.classList.add('hidden');
        };
        this.nodeContextMenu.appendChild(delBtn);

        const rect = this.canvas.getBoundingClientRect();
        this.nodeContextMenu.style.left = `${x + rect.left}px`;
        this.nodeContextMenu.style.top = `${y + rect.top}px`;
        this.nodeContextMenu.classList.remove('hidden');
    }

    onMove(e) {
        const { x, y } = this.getCoords(e);
        if (e.touches && e.touches.length === 2) {
            const dx = Math.abs(e.touches[0].clientX - e.touches[1].clientX);
            if (!this.lastPinchDist) this.lastPinchDist = dx;
            const pinchDelta = this.lastPinchDist - dx;
            const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2 - this.canvas.getBoundingClientRect().left;
            if (Math.abs(pinchDelta) > 10 && midX > this.headerWidth) this.bladeX = midX;
            if (pinchDelta > 40) {
                const step = CoordinateService.getStep(midX, this.headerWidth, this.panX, this.colWidth * this.zoomX);
                let currentY = this.timelineHeight;
                for (let lane of this.lanes) {
                    const h = lane.expanded ? this.laneHeight + this.automationHeight : this.laneHeight;
                    if (y >= currentY && y < currentY + h && lane.type === 'instance') {
                        if (this.callbacks.onSliceInstance) {
                            this.callbacks.onSliceInstance(lane.instanceId, step);
                            this.lastPinchDist = dx; return;
                        }
                    }
                    currentY += h;
                }
            }
            this.lastPinchDist = dx; return;
        }
        
        if (x < this.headerWidth) {
            let currentY = this.timelineHeight; this.hoveredLaneId = null;
            for (let lane of this.lanes) {
                const h = lane.expanded ? this.laneHeight + this.automationHeight : this.laneHeight;
                if (y >= currentY && y < currentY + h) { this.hoveredLaneId = lane.id; break; }
                currentY += h;
            }
        }

        if (!this.dragMode) return;
        if (e.cancelable) e.preventDefault();
        
        if (this.dragMode === 'scroll') {
            this.panX = this.startPanX - (x - this.startX); this.clampPan();
        } else if (this.dragMode === 'move-automation') {
            const step = CoordinateService.getStep(x, this.headerWidth, this.panX, this.colWidth * this.zoomX);
            const val = 1 - (y - this.dragData.laneY - 5) / (this.automationHeight - 10);
            const finalVal = Math.max(0, Math.min(1, val));
            const finalStep = Math.max(0, step);
            this.dragData.lastStep = finalStep;
            this.dragData.lastVal = finalVal;
            this.callbacks.onMoveAutomationNode?.(this.dragData.trackId, this.dragData.param, this.dragData.nodeIdx, finalStep, finalVal, false);
        } else if (this.dragMode === 'seek') {
            this.callbacks.onSeek?.(CoordinateService.getStep(x, this.headerWidth, this.panX, this.colWidth * this.zoomX));
        } else if (this.dragMode === 'lane-reorder') {
            this.dragData.currentY = y;
            let currentY = this.timelineHeight;
            for (let i = 0; i < this.lanes.length; i++) {
                const h = this.lanes[i].expanded ? this.laneHeight + this.automationHeight : this.laneHeight;
                if (y >= currentY && y < currentY + h && i !== this.dragData.initialIdx) {
                    const newOrder = this.lanes.map(l => l.id);
                    const movedId = newOrder.splice(this.dragData.initialIdx, 1)[0];
                    newOrder.splice(i, 0, movedId);
                    this.callbacks.onReorderLanes?.(newOrder);
                    this.dragData.initialIdx = i; break;
                }
                currentY += h;
            }
        }
    }

    onUp() {
        if (this.dragMode === 'move-automation' && this.dragData) {
            this.callbacks.onMoveAutomationNode?.(this.dragData.trackId, this.dragData.param, this.dragData.nodeIdx, this.dragData.lastStep, this.dragData.lastVal, true);
        }
        this.dragMode = null; this.dragData = null; this.bladeX = null;
    }

    clampPan() {
        if (this.panX < 0) this.panX = 0;
        const state = this.callbacks.getState();
        const lastNoteStep = state.notes.length > 0 ? state.notes.reduce((max, n) => Math.max(max, n.step + n.duration), 0) : 0;
        const maxStep = Math.max(64, lastNoteStep + 32); 
        const maxPanX = Math.max(0, (maxStep * this.colWidth * this.zoomX) - (this.width - this.headerWidth));
        if (this.panX > maxPanX) this.panX = maxPanX;
    }

    onWheel(e) {
        if (e.ctrlKey) {
            e.preventDefault();
            this.zoomX *= (e.deltaY > 0 ? 0.9 : 1.1);
            this.zoomX = Math.max(0.1, Math.min(10, this.zoomX));
            this.clampPan();
        } else {
            this.panX += e.deltaX || e.deltaY;
            this.clampPan();
        }
    }

    renderLoop() {
        this.draw();
        requestAnimationFrame(() => this.renderLoop());
    }

    draw() {
        if (this.width === 0) return;
        this.updateLanes();
        const state = this.callbacks.getState();
        const computed = getComputedStyle(document.body);
        const bgColor = computed.getPropertyValue('--bg-dark').trim();
        const headerColor = computed.getPropertyValue('--bg-panel-header').trim();
        const gridColor = computed.getPropertyValue('--grid-line').trim();
        const textColor = computed.getPropertyValue('--text-main').trim();
        const goldColor = computed.getPropertyValue('--accent-gold').trim();

        const ctx = this.ctx;
        ctx.fillStyle = bgColor; ctx.fillRect(0, 0, this.width, this.height);

        const currentStepWidth = this.colWidth * this.zoomX;
        let currentY = this.timelineHeight;

        this.lanes.forEach((lane) => {
            const isDraggingThis = this.dragMode === 'lane-reorder' && this.dragData.laneId === lane.id;
            const h = lane.expanded ? this.laneHeight + this.automationHeight : this.laneHeight;
            
            ctx.fillStyle = isDraggingThis ? '#333' : headerColor;
            ctx.fillRect(0, currentY, this.headerWidth, h);
            ctx.strokeStyle = isDraggingThis ? goldColor : gridColor;
            ctx.strokeRect(0, currentY, this.headerWidth, h);
            
            if (this.hoveredLaneId === lane.id || isDraggingThis) {
                ctx.fillStyle = goldColor; ctx.globalAlpha = 0.2; ctx.fillRect(0, currentY, this.headerWidth, 15); ctx.globalAlpha = 1.0;
            }

            ctx.fillStyle = lane.color; ctx.font = 'bold 10px Lato';
            ctx.fillText(lane.expanded ? '▼ ' + lane.label : '▶ ' + lane.label, 10, currentY + 28);

            ctx.save();
            ctx.beginPath(); ctx.rect(this.headerWidth, currentY, this.width - this.headerWidth, h); ctx.clip();
            ctx.translate(this.headerWidth - this.panX, currentY);

            // Grid
            ctx.strokeStyle = gridColor; ctx.beginPath();
            for (let s = 0; s <= 1000; s += 4) {
                const gx = s * currentStepWidth;
                ctx.moveTo(gx, 0); ctx.lineTo(gx, h);
            }
            ctx.stroke();

            // Notes
            if (lane.notes.length > 0) {
                const midis = lane.notes.map(n => Note.midi(n.pitch)).filter(m => m !== null);
                const minM = Math.min(...midis); const maxM = Math.max(...midis);
                const range = (maxM - minM) || 12;
                lane.notes.forEach(note => {
                    const nx = note.step * currentStepWidth; const nw = note.duration * currentStepWidth;
                    const relY = (1 - (Note.midi(note.pitch) - minM) / range) * (this.laneHeight - 15) + 5;
                    ctx.fillStyle = lane.color; ctx.globalAlpha = 0.8; ctx.fillRect(nx, relY, Math.max(1, nw), 3);
                });
            }

            // Splines (Phase 69)
            if (lane.expanded) {
                const trackId = lane.id.replace('track-', '');
                const param = state.automationTarget || 'volume';
                const curves = (state.automationCurves?.[trackId]?.[param] || []).slice().sort((a,b) => a.step - b.step);

                if (curves.length > 0) {
                    ctx.strokeStyle = lane.color; ctx.lineWidth = 2; ctx.beginPath();
                    curves.forEach((p, idx) => {
                        const px = p.step * currentStepWidth;
                        const py = this.laneHeight + (1 - p.value) * (this.automationHeight - 10) + 5;
                        if (idx === 0) ctx.moveTo(px, py);
                        else {
                            const prev = curves[idx - 1];
                            const ppx = prev.step * currentStepWidth;
                            const ppy = this.laneHeight + (1 - prev.value) * (this.automationHeight - 10) + 5;
                            const type = p.type || 'linear';
                            if (type === 'exp' || type === 'bezier') {
                                for (let stepX = ppx; stepX <= px; stepX += 2) {
                                    const val = SplineInterpolator.interpolate(stepX / currentStepWidth, prev, p);
                                    ctx.lineTo(stepX, this.laneHeight + (1 - val) * (this.automationHeight - 10) + 5);
                                }
                            } else ctx.lineTo(px, py);
                        }
                    });
                    ctx.stroke();

                    curves.forEach((p) => {
                        const px = p.step * currentStepWidth;
                        const py = this.laneHeight + (1 - p.value) * (this.automationHeight - 10) + 5;
                        ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(px, py, 3.5, 0, Math.PI * 2); ctx.fill();
                        ctx.strokeStyle = lane.color; ctx.stroke();
                    });
                }
            }
            ctx.restore();
            currentY += h;
        });

        // Ruler & Playhead
        ctx.fillStyle = headerColor; ctx.fillRect(this.headerWidth, 0, this.width - this.headerWidth, this.timelineHeight);
        ctx.save(); ctx.translate(this.headerWidth - this.panX, 0);
        ctx.fillStyle = textColor; ctx.font = '10px Lato';
        for (let s = 0; s < 1000; s += 4) {
            const tx = s * currentStepWidth; if (s % 16 === 0) ctx.fillText(`M${Math.floor(s/16) + 1}`, tx + 5, 15);
        }
        ctx.restore();

        if (this.playheadStep >= 0) {
            const px = this.playheadStep * currentStepWidth - this.panX + this.headerWidth;
            if (px >= this.headerWidth && px <= this.width) {
                ctx.strokeStyle = '#ff5555'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, this.height); ctx.stroke();
            }
        }
    }
}