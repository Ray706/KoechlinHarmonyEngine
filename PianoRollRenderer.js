import { Note, Chord } from "tonal";
import { TrackRegistry, CoordinateService, getNoteCoordKey, TICKS_PER_STEP, stepsEqual } from './utils.js';

/**
 * Task 397: PianoRollRenderer
 * Isolates all drawing logic from user interaction.
 * Task 398: Dirty-Rect tracking implemented via layer flags.
 */
export class PianoRollRenderer {
    constructor(canvases, contexts) {
        this.layers = canvases; // { bg, data, overlay, ui }
        this.ctxs = contexts;
        this.ghostLabelHitBoxes = [];
        this.labelHitBoxes = [];
        this._labelSlots = new Map();
        
        this.spatialIcons = {
            origin: new Image(),
            pin: new Image()
        };
        this.spatialIcons.origin.src = '/trip_origin.svg';
        this.spatialIcons.pin.src = '/location_pin.svg';
    }

    draw(state, pianoRoll) {
        const { width, height, dpr } = pianoRoll;
        if (width === 0 || height === 0) return;

        // Selective Redrawing based on state mutation flags (Task 398)
        if (pianoRoll.bgNeedsUpdate) {
            this.drawBackground(state, pianoRoll);
            pianoRoll.bgNeedsUpdate = false;
        }

        if (pianoRoll.dataNeedsUpdate) {
            this.updateMinimapCache(state, pianoRoll);
            this.drawData(state, pianoRoll);
            pianoRoll.dataNeedsUpdate = false;
        }

        if (pianoRoll.overlayNeedsUpdate) {
            this.drawOverlay(state, pianoRoll);
            pianoRoll.overlayNeedsUpdate = false;
        }

        this.drawUI(state, pianoRoll);
    }

    updateMinimapCache(state, pianoRoll) {
        const mRect = pianoRoll.getMinimapRect();
        if (!mRect) return;
        const { minimapCanvas, minimapCtx, dpr, notes, numRows } = pianoRoll;
        
        minimapCanvas.width = mRect.w * dpr;
        minimapCanvas.height = mRect.h * dpr;
        minimapCtx.resetTransform();
        minimapCtx.scale(dpr, dpr);
        
        minimapCtx.fillStyle = 'rgba(0, 0, 0, 0.7)';
        minimapCtx.fillRect(0, 0, mRect.w, mRect.h);

        const maxNoteStep = notes.reduce((max, n) => Math.max(max, n.step + n.duration), 0);
        const totalSteps = Math.max(128, Math.ceil(maxNoteStep / 16) * 16);
        const scaleX = mRect.w / totalSteps;
        const scaleY = mRect.h / numRows;

        notes.forEach(note => {
            if (pianoRoll.hiddenTracks.has(note.type)) return;
            const midi = Note.midi(note.pitch);
            const rowIndex = pianoRoll.getRowFromMidi(midi);
            if (rowIndex === -1) return;
            
            minimapCtx.fillStyle = TrackRegistry.getColor(note.type);
            minimapCtx.fillRect(note.step * scaleX, rowIndex * scaleY, Math.max(1, note.duration * scaleX), Math.max(1, scaleY));
        });
    }

    drawBackground(state, pianoRoll) {
        const ctx = this.ctxs.bg;
        const { width, height, panX, panY, rowHeight, colWidth, keysWidth, validMidis, activeTuning } = pianoRoll;
        
        ctx.save();
        ctx.fillStyle = getComputedStyle(document.body).getPropertyValue('--bg-dark') || '#1a1a1c';
        ctx.fillRect(0, 0, width, height);

        ctx.translate(-Math.floor(panX) + keysWidth, -Math.floor(panY));
        const gridColor = getComputedStyle(document.body).getPropertyValue('--grid-line') || '#333';
        const beatColor = getComputedStyle(document.body).getPropertyValue('--grid-beat') || '#444';
        const isMicrotonal = activeTuning && activeTuning !== '12tet';

        const numRows = validMidis.length;
        const startRow = Math.max(0, Math.floor(panY / rowHeight));
        const endRow = Math.min(numRows - 1, Math.ceil((panY + height) / rowHeight));

        // Horizontal Grid & Row Highlighting
        for (let i = startRow; i <= endRow; i++) {
            const y = Math.floor(i * rowHeight);
            const midi = validMidis[numRows - 1 - i];
            const name = Note.fromMidi(midi) || "";
            
            if (!isMicrotonal && (name.includes('#') || name.includes('b'))) {
                ctx.fillStyle = 'rgba(255,255,255,0.03)';
                ctx.fillRect(panX, y, width, rowHeight);
            } else if (name.startsWith('C')) {
                ctx.fillStyle = 'rgba(255,255,255,0.02)';
                ctx.fillRect(panX, y, width, rowHeight);
            }
            
            if (isMicrotonal && i % 12 === 0) {
                ctx.fillStyle = 'rgba(197, 160, 89, 0.05)';
                ctx.fillRect(panX, y, width, rowHeight);
            }

            // Horizontal line
            ctx.beginPath();
            ctx.strokeStyle = gridColor;
            ctx.lineWidth = 1;
            ctx.moveTo(panX, y);
            ctx.lineTo(panX + width, y);
            ctx.stroke();

            // Faint pitch labels in the grid for orientation
            if (rowHeight > 14) {
                ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
                ctx.font = '10px Lato, sans-serif';
                ctx.textBaseline = 'middle';
                const formattedName = pianoRoll.formatPitch(name);
                ctx.fillText(formattedName, panX + 5, y + rowHeight / 2);
            }
        }

        // Vertical Grid
        const startCol = Math.max(0, Math.floor(panX / colWidth));
        const endCol = Math.ceil((panX + width - keysWidth) / colWidth);
        
        for (let i = startCol; i <= endCol + 1; i++) {
            ctx.beginPath();
            ctx.strokeStyle = (i % 4 === 0) ? beatColor : gridColor;
            ctx.lineWidth = (i % 4 === 0) ? 1.5 : 1;
            const x = Math.round(i * colWidth);
            ctx.moveTo(x, panY);
            ctx.lineTo(x, panY + height);
            ctx.stroke();
        }

        // Microtonal Dotted Lines
        if (isMicrotonal) {
            ctx.setLineDash([2, 4]);
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
            ctx.beginPath();
            for (let i = startRow; i <= endRow; i++) {
                if (i % 12 !== 0) {
                    const y = Math.floor(i * rowHeight);
                    ctx.moveTo(panX, y);
                    ctx.lineTo(panX + width, y);
                }
            }
            ctx.stroke();
            ctx.setLineDash([]);
        }

        ctx.restore();

        // Draw Keys axis (separate layer/call)
        this.drawKeys(this.ctxs.bg, pianoRoll);
    }

    drawKeys(ctx, pianoRoll) {
        const { height, panY, rowHeight, keysWidth, validMidis } = pianoRoll;
        const gold = getComputedStyle(document.body).getPropertyValue('--accent-gold') || '#c5a059';
        const dark = getComputedStyle(document.body).getPropertyValue('--bg-dark') || '#1a1a1c';
        
        ctx.save();
        ctx.fillStyle = getComputedStyle(document.body).getPropertyValue('--bg-panel') || '#242426';
        ctx.fillRect(0, 0, keysWidth, height);
        
        ctx.translate(0, -panY);
        const startRow = Math.max(0, Math.floor(panY / rowHeight));
        const endRow = Math.min(validMidis.length - 1, Math.ceil((panY + height) / rowHeight));

        for (let i = startRow; i <= endRow; i++) {
            const y = i * rowHeight;
            const midi = validMidis[validMidis.length - 1 - i];
            const name = Note.fromMidi(midi) || "";
            const isBlack = name.includes('#') || name.includes('b');
            const formatted = pianoRoll.formatPitch(name);
            
            ctx.fillStyle = isBlack ? gold : dark;
            ctx.fillRect(0, y, keysWidth, rowHeight);
            
            ctx.strokeStyle = 'rgba(255,255,255,0.1)';
            ctx.strokeRect(0, y, keysWidth, rowHeight);
            
            ctx.fillStyle = isBlack ? dark : gold;
            let fontSize = Math.min(16, Math.max(10, rowHeight * 0.7));
            let drawText = true;
            if (rowHeight < 12 && (!name.startsWith('C') || isBlack)) drawText = false;
            
            if (drawText) {
                ctx.font = `bold ${fontSize}px Lato`;
                ctx.textBaseline = 'middle';
                ctx.fillText(formatted, 5, y + rowHeight / 2);
            }
        }
        
        ctx.restore();
        
        // Vertical divider
        ctx.beginPath();
        ctx.moveTo(keysWidth, 0);
        ctx.lineTo(keysWidth, height);
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 2;
        ctx.stroke();
    }

    drawData(state, pianoRoll) {
        const ctx = this.ctxs.data;
        const { width, height, panX, panY, keysWidth, colWidth, rowHeight, showVelocity, velocityHeight } = pianoRoll;
        ctx.clearRect(0, 0, width, height);
        this.ghostLabelHitBoxes = [];
        this._labelSlots.clear();

        const playHeight = showVelocity ? height - velocityHeight : height;

        ctx.save();
        ctx.beginPath();
        ctx.rect(keysWidth, 0, width - keysWidth, height);
        ctx.clip();
        ctx.translate(-panX + keysWidth, -panY);

        // 1. Draw Selection Highlights
        this.drawHighlights(ctx, state, pianoRoll);

        // 2. Render Ghost Collections
        pianoRoll.ghostGroups.forEach(g => {
            if (g.active) this.drawGhostGroup(ctx, g, pianoRoll);
        });

        // 3. Render Notes
        state.notes.forEach(note => {
            if (pianoRoll.hiddenTracks.has(note.type)) return;
            this.drawNote(ctx, note, pianoRoll, playHeight);
        });

        // 4. Render Spatial Overlay
        if (pianoRoll.showSpatialRouting) {
            this.drawSpatialRouting(ctx, state, pianoRoll);
        }

        // 5. Remote Selections
        this.drawRemoteSelections(ctx, pianoRoll, playHeight);

        ctx.restore();

        // Automation/Velocity lane content
        if (showVelocity) {
            this.drawVelocityLaneData(this.ctxs.data, state, pianoRoll);
        }
    }

    drawHighlights(ctx, state, pianoRoll) {
        state.notes.forEach(note => {
            if (note.highlightColor) {
                const anno = state.annotations.find(a => a.id === note.annotationId);
                const isGloballyVisible = pianoRoll.showAnnotationsAlways === true;
                const isManuallyVisible = anno && anno.manuallyVisible === true;

                if (!isGloballyVisible && !isManuallyVisible) return;

                const midi = Note.midi(note.pitch);
                const rowIndex = pianoRoll.getRowFromMidi(midi);
                if (rowIndex === -1) return;
                
                const x = note.step * pianoRoll.colWidth;
                const y = rowIndex * pianoRoll.rowHeight;
                const w = note.duration * pianoRoll.colWidth;
                const h = pianoRoll.rowHeight;

                ctx.globalAlpha = 0.4;
                ctx.fillStyle = note.highlightColor;
                ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
                
                ctx.globalAlpha = 1.0;
                ctx.strokeStyle = note.highlightColor;
                ctx.lineWidth = 1.5;
                ctx.strokeRect(x - 2, y - 2, w + 4, h + 4);
            }
        });
    }

    drawNote(ctx, note, pianoRoll, playHeight) {
        const midi = Note.midi(note.pitch);
        const rowIndex = pianoRoll.getRowFromMidi(midi);
        if (rowIndex === -1) return;

        const x = note.step * pianoRoll.colWidth;
        const y = rowIndex * pianoRoll.rowHeight;
        const w = note.duration * pianoRoll.colWidth - 1;
        const h = pianoRoll.rowHeight - 1;

        if (x + w < pianoRoll.panX || x > pianoRoll.panX + pianoRoll.width) return;

        const baseColor = TrackRegistry.getColor(note.type);
        let noteColor = baseColor;
        
        // Resolve Binaural color inheritance
        const spatialNode = (window.koechlinState.spatialNodes || []).find(sn => sn.noteCoord === getNoteCoordKey(note));
        if (spatialNode) {
            noteColor = this.getEffectiveNodeColor(spatialNode, window.koechlinState.spatialNodes);
        }

        const isSelected = pianoRoll.selectedNotes.some(sn => stepsEqual(sn.step, note.step) && sn.pitch === note.pitch && sn.type === note.type);
        
        ctx.save();
        if (isSelected) {
            ctx.fillStyle = '#ffffff';
            ctx.shadowBlur = 15;
            ctx.shadowColor = '#ffffff';
        } else {
            ctx.fillStyle = noteColor;
            ctx.shadowBlur = 10;
            ctx.shadowColor = noteColor;
        }

        this.roundRect(ctx, x, y, w, h, 3);
        ctx.fill();
        ctx.shadowBlur = 0;

        // Visual Binaural Indicator
        if (note.spatial && note.spatial.enabled) {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
            ctx.beginPath(); ctx.arc(x + w - 6, y + 6, 2, 0, Math.PI * 2); ctx.fill();
        }

        // Velocity Bar
        const vel = note.velocity || 1;
        ctx.fillStyle = `rgba(255, 255, 255, ${0.1 + vel * 0.4})`;
        ctx.fillRect(x + 2, y + h - 5, (w - 4) * vel, 2);

        // Note Name
        if (w > 30) {
            ctx.fillStyle = isSelected ? '#000' : 'rgba(255, 255, 255, 0.8)';
            ctx.font = 'bold 10px Lato, sans-serif'; 
            ctx.textBaseline = 'middle';
            ctx.fillText(pianoRoll.formatPitch(note.pitch), x + 6, y + h / 2);
        }
        ctx.restore();
    }

    drawGhostGroup(ctx, g, pianoRoll) {
        const { colWidth, rowHeight } = pianoRoll;
        const gx = g.startStep * colWidth;
        const gy = pianoRoll.getRowFromMidi(g.maxMidi) * rowHeight;
        const gw = (g.endStep - g.startStep) * colWidth;
        const gh = (pianoRoll.getRowFromMidi(g.minMidi) - pianoRoll.getRowFromMidi(g.maxMidi) + 1) * rowHeight;

        const isHighlighted = String(pianoRoll.highlightedInstanceId) === String(g.instanceId);
        ctx.fillStyle = isHighlighted ? g.color + '66' : g.color + '33'; 
        ctx.strokeStyle = isHighlighted ? '#fff' : g.color + 'aa';
        ctx.lineWidth = isHighlighted ? 3 : 2;

        ctx.setLineDash([10, 5]);
        ctx.fillRect(gx, gy, gw, gh);
        ctx.strokeRect(gx, gy, gw, gh);
        ctx.setLineDash([]);
        
        if (pianoRoll.showGhostLabels) {
            const groupItem = window.koechlinState[g.type]?.find(item => String(item.id) === String(g.id));
            let label = groupItem ? groupItem.name : g.type.toUpperCase();
            label += ` (${String(g.instanceId).slice(-4)})`;
            
            ctx.fillStyle = g.color;
            ctx.font = 'bold 10px Lato';
            
            const slotKey = Math.floor(g.startStep * 10) / 10;
            let slot = this._labelSlots.get(slotKey) || 0;
            const staggerY = gy - 4 - (slot * 12);
            
            ctx.fillText(label.toUpperCase(), gx + 4, staggerY);
            
            const textWidth = ctx.measureText(label.toUpperCase()).width;
            this.ghostLabelHitBoxes.push({
                x: gx + 4, y: staggerY - 10, w: textWidth, h: 12, ghosts: [g], staggered: slot > 0
            });
            this._labelSlots.set(slotKey, slot + 1);
        }
    }

    drawSpatialRouting(ctx, state, pianoRoll) {
        const { colWidth, rowHeight, panX, panY } = pianoRoll;
        
        // Pass 1: Connection Lines with Arrows
        state.spatialNodes.forEach(node => {
            if (node.parentId) {
                const parent = state.spatialNodes.find(p => p.id === node.parentId);
                if (parent) {
                    const parts = node.noteCoord.split('-');
                    const pParts = parent.noteCoord.split('-');
                    
                    const nx = Math.round((parseFloat(parts[0]) / TICKS_PER_STEP) * colWidth) + 5;
                    const ny = Math.round(pianoRoll.getRowFromMidi(Note.midi(parts[1])) * rowHeight) + rowHeight/2;
                    const px = Math.round((parseFloat(pParts[0]) / TICKS_PER_STEP) * colWidth) + 5;
                    const py = Math.round(pianoRoll.getRowFromMidi(Note.midi(pParts[1])) * rowHeight) + rowHeight/2;
                    
                    const effectiveColor = this.getEffectiveNodeColor(node, state.spatialNodes);
                    
                    ctx.strokeStyle = effectiveColor;
                    ctx.lineWidth = 3;
                    ctx.setLineDash([8, 4]);
                    ctx.beginPath();
                    ctx.moveTo(px, py); ctx.lineTo(nx, ny);
                    ctx.stroke();
                    ctx.setLineDash([]);
                    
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

        // Pass 2: Node Icons
        state.spatialNodes.forEach(node => {
            const parts = node.noteCoord.split('-');
            const ticks = parseFloat(parts[0]);
            const pitch = parts[1];
            const row = pianoRoll.getRowFromMidi(Note.midi(pitch));
            if (row === -1) return;

            const nx = (ticks / TICKS_PER_STEP) * colWidth;
            const ny = row * rowHeight;
            const effectiveColor = this.getEffectiveNodeColor(node, state.spatialNodes);

            const isRoot = !node.parentId;
            const icon = isRoot ? this.spatialIcons.origin : this.spatialIcons.pin;
            const iconSize = 22;
            
            ctx.fillStyle = effectiveColor;
            ctx.shadowBlur = 8;
            ctx.shadowColor = effectiveColor;
            ctx.beginPath();
            ctx.arc(nx + 5, ny + rowHeight/2, isRoot ? 10 : 9, 0, Math.PI * 2);
            ctx.fill();
            ctx.shadowBlur = 0;

            if (icon.complete) {
                const ox = nx + 5 - iconSize / 2;
                const oy = isRoot ? (ny + rowHeight/2 - iconSize / 2) : (ny + rowHeight/2 - iconSize + 2);
                ctx.save();
                ctx.filter = 'brightness(0) invert(1)';
                ctx.drawImage(icon, ox, oy, iconSize, iconSize);
                ctx.restore();
            }
            
            ctx.fillStyle = '#fff';
            ctx.font = 'bold 8px Lato';
            ctx.textAlign = 'center';
            const nodeLabel = (node.id && node.id.includes('_')) ? node.id.split('_')[1].slice(-3) : '??';
            const labelY = isRoot ? (ny + rowHeight/2 + 18) : (ny + rowHeight/2 - 10);
            ctx.fillText(nodeLabel, nx + 5, labelY);
        });

        // Drag Preview
        if (pianoRoll.dragAction === 'link-nodes' && pianoRoll.dragNode) {
            const parts = pianoRoll.dragNode.noteCoord.split('-');
            const sx = (parseFloat(parts[0]) / TICKS_PER_STEP) * colWidth + 5;
            const sy = pianoRoll.getRowFromMidi(Note.midi(parts[1])) * rowHeight + rowHeight/2;
            ctx.strokeStyle = this.getEffectiveNodeColor(pianoRoll.dragNode, state.spatialNodes);
            ctx.lineWidth = 2;
            ctx.setLineDash([5, 5]);
            ctx.beginPath();
            ctx.moveTo(sx, sy);
            ctx.lineTo(pianoRoll.currentX + panX - pianoRoll.keysWidth, pianoRoll.currentY + panY);
            ctx.stroke();
            ctx.setLineDash([]);
        }
    }

    drawRemoteSelections(ctx, pianoRoll, playHeight) {
        pianoRoll.remoteSelections.forEach((data, userId) => {
            if (!data.selections) return;
            ctx.strokeStyle = data.color || '#fff';
            ctx.fillStyle = data.color || '#fff';
            ctx.lineWidth = 2;

            data.selections.forEach(key => {
                const note = pianoRoll.notes.find(n => getNoteCoordKey(n) === key);
                if (!note) return;
                const rowIndex = pianoRoll.getRowFromMidi(Note.midi(note.pitch));
                if (rowIndex === -1) return;
                const nx = note.step * pianoRoll.colWidth;
                const ny = rowIndex * pianoRoll.rowHeight;
                const nw = note.duration * pianoRoll.colWidth;
                ctx.globalAlpha = 0.3;
                ctx.strokeRect(nx - 2, ny - 2, nw + 4, pianoRoll.rowHeight + 4);
                ctx.globalAlpha = 0.8;
                ctx.font = '9px Lato';
                ctx.fillText(data.username.toUpperCase(), nx, ny - 5);
            });
            ctx.globalAlpha = 1.0;
        });
    }

    drawVelocityLaneData(ctx, state, pianoRoll) {
        const { width, height, panX, keysWidth, colWidth, velocityHeight, automationTarget } = pianoRoll;
        const vY = height - velocityHeight;
        const isPitchBend = automationTarget === 'pitch_bend';
        
        ctx.save();
        ctx.fillStyle = getComputedStyle(document.body).getPropertyValue('--bg-panel').trim() || '#242426';
        ctx.fillRect(keysWidth, vY, width - keysWidth, velocityHeight);
        ctx.strokeStyle = getComputedStyle(document.body).getPropertyValue('--accent-gold').trim() || '#c5a059';
        ctx.beginPath(); ctx.moveTo(keysWidth, vY); ctx.lineTo(width, vY); ctx.stroke();
        
        ctx.translate(-panX + keysWidth, 0);

        // Center line for pitch bend
        if (isPitchBend) {
            const centerY = vY + velocityHeight / 2;
            ctx.strokeStyle = 'rgba(197, 160, 89, 0.3)';
            ctx.setLineDash([4, 4]);
            ctx.beginPath(); ctx.moveTo(panX, centerY); ctx.lineTo(panX + width, centerY); ctx.stroke();
            ctx.setLineDash([]);
            // Label
            ctx.fillStyle = 'rgba(255,255,255,0.4)'; ctx.font = 'italic 10px Lato';
            ctx.fillText('PITCH BEND (MPE)', panX + 10, vY + 12);
            ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.font = '8px Lato';
            ctx.fillText('+2st', panX + 10, vY + 4);
            ctx.fillText('-2st', panX + 10, vY + velocityHeight - 4);
        } else {
            ctx.fillStyle = 'rgba(255,255,255,0.4)'; ctx.font = 'italic 10px Lato';
            ctx.fillText(automationTarget.toUpperCase(), panX + 10, vY + 12);
        }
        
        state.notes.forEach(note => {
            if (pianoRoll.hiddenTracks.has(note.type)) return;
            const x = note.step * colWidth;
            const w = note.duration * colWidth - 1;
            if (x + w < panX || x > panX + width - keysWidth) return;

            const noteColor = TrackRegistry.getColor(note.type);
            
            if (isPitchBend) {
                // Pitch bend: range -1 to 1, center is 0
                const val = note.pitch_bend !== undefined ? note.pitch_bend : 0;
                const centerY = vY + velocityHeight / 2;
                const barH = val * (velocityHeight / 2 - 4);
                const barY = val >= 0 ? centerY - barH : centerY;
                const absH = Math.abs(barH);
                
                ctx.fillStyle = noteColor;
                ctx.globalAlpha = 0.7;
                ctx.fillRect(x + w/2 - 2, barY, 4, absH || 1);
                ctx.globalAlpha = 1.0;
                ctx.beginPath(); ctx.arc(x + w/2, centerY - barH, 3, 0, Math.PI*2);
                ctx.fillStyle = noteColor;
                ctx.fill();
            } else {
                const val = note[automationTarget] !== undefined ? note[automationTarget] : (automationTarget === 'velocity' ? 1 : 0);
                const h = val * (velocityHeight - 8);
                const y = height - h - 4;
                
                ctx.fillStyle = noteColor;
                ctx.globalAlpha = 0.7; ctx.fillRect(x + w/2 - 2, y, 4, h);
                ctx.globalAlpha = 1.0; ctx.beginPath(); ctx.arc(x + w/2, y, 3, 0, Math.PI*2); ctx.fill();
            }
        });
        ctx.restore();
    }

    drawOverlay(state, pianoRoll) {
        const ctx = this.ctxs.overlay;
        const { width, height, playheadStep, panX, keysWidth, colWidth, showVelocity, velocityHeight } = pianoRoll;
        ctx.clearRect(0, 0, width, height);
        const playHeight = showVelocity ? height - velocityHeight : height;

        ctx.save();
        ctx.beginPath(); ctx.rect(keysWidth, 0, width - keysWidth, playHeight); ctx.clip();

        // 1. Playhead
        if (playheadStep >= 0) {
            const x = playheadStep * colWidth - panX + keysWidth;
            ctx.strokeStyle = '#ff5555';
            ctx.lineWidth = 2;
            ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, playHeight); ctx.stroke();
        }

        // 2. Markers & Labels (logic simplified for space)
        this.drawLabels(ctx, state, pianoRoll);

        ctx.restore();
        this.drawMinimap(ctx, state, pianoRoll);
    }

    drawLabels(ctx, state, pianoRoll) {
        ctx.save();
        ctx.font = 'bold 11px Lato, sans-serif';
        ctx.textBaseline = 'bottom';
        this.labelHitBoxes = [];

        state.annotations.forEach(anno => {
            let lx, ly, label;
            if (anno.type === 'freeform') {
                const row = pianoRoll.getRowFromMidi(anno.midi);
                if (row === -1) return;
                lx = anno.step * pianoRoll.colWidth;
                ly = row * pianoRoll.rowHeight;
                label = `• ${anno.text}`;
            } else {
                const isGloballyVisible = pianoRoll.showAnnotationsAlways === true;
                if (!isGloballyVisible && !anno.manuallyVisible) return;
                const note = state.notes.find(n => n.annotationId === anno.id);
                if (!note) return;
                const row = pianoRoll.getRowFromMidi(Note.midi(note.pitch));
                if (row === -1) return;
                lx = note.step * pianoRoll.colWidth;
                ly = row * pianoRoll.rowHeight;
                label = anno.text || "• Highlight";
            }

            const sx = lx - pianoRoll.panX + pianoRoll.keysWidth;
            const sy = ly - pianoRoll.panY;
            const textWidth = ctx.measureText(label).width;

            ctx.fillStyle = 'rgba(0,0,0,0.7)';
            ctx.fillRect(sx - 2, sy - 16, textWidth + 8, 15);
            ctx.fillStyle = anno.color || '#fff';
            ctx.fillText(label, sx + 2, sy - 3);
            this.labelHitBoxes.push({ annoId: anno.id, x: sx - 2, y: sy - 16, w: textWidth + 8, h: 15 });
        });
        ctx.restore();
    }

    drawMinimap(ctx, state, pianoRoll) {
        const mRect = pianoRoll.getMinimapRect();
        if (!mRect) return;
        const { x: mx, y: my, w: mw, h: mh } = mRect;

        ctx.drawImage(pianoRoll.minimapCanvas, mx, my, mw, mh);
        ctx.strokeStyle = 'rgba(197, 160, 89, 0.5)';
        ctx.lineWidth = 1;
        ctx.strokeRect(mx, my, mw, mh);

        const maxNoteStep = pianoRoll.notes.reduce((max, n) => Math.max(max, n.step + n.duration), 0);
        const totalSteps = Math.max(128, Math.ceil(maxNoteStep / 16) * 16);
        const totalPitches = pianoRoll.numRows;
        const scaleX = mw / totalSteps;
        const scaleY = mh / totalPitches;

        ctx.save();
        ctx.translate(mx, my);
        
        // Playhead
        if (pianoRoll.playheadStep >= 0) {
            ctx.fillStyle = '#ff5555';
            ctx.fillRect(pianoRoll.playheadStep * scaleX, 0, 1, mh);
        }
        
        // Viewport rectangle
        const viewX = (pianoRoll.panX / (totalSteps * pianoRoll.colWidth)) * mw;
        const viewY = (pianoRoll.panY / (totalPitches * pianoRoll.rowHeight)) * mh;
        const viewW = ((pianoRoll.width - pianoRoll.keysWidth) / (totalSteps * pianoRoll.colWidth)) * mw;
        const viewH = (pianoRoll.height / (totalPitches * pianoRoll.rowHeight)) * mh;
        
        ctx.strokeStyle = 'white';
        ctx.lineWidth = 1;
        ctx.strokeRect(viewX, viewY, viewW, viewH);
        ctx.restore();
    }

    drawUI(state, pianoRoll) {
        const ctx = this.ctxs.ui;
        ctx.clearRect(0, 0, pianoRoll.width, pianoRoll.height);
        
        if (pianoRoll.selectionBox) {
            const sb = pianoRoll.selectionBox;
            ctx.fillStyle = 'rgba(197, 160, 89, 0.2)';
            ctx.strokeStyle = 'rgba(197, 160, 89, 0.8)';
            ctx.fillRect(sb.x1, sb.y1, sb.x2 - sb.x1, sb.y2 - sb.y1);
            ctx.strokeRect(sb.x1, sb.y1, sb.x2 - sb.x1, sb.y2 - sb.y1);
        }
    }

    getEffectiveNodeColor(node, allNodes) {
        let current = node;
        let visited = new Set();
        while (current && current.parentId && !visited.has(current.id)) {
            visited.add(current.id);
            const parent = allNodes.find(p => p.id === current.parentId);
            if (!parent) break;
            current = parent;
        }
        return current.color || '#38bdf8';
    }

    roundRect(ctx, x, y, w, h, r) {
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