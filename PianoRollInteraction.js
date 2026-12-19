import { CoordinateService, quantizeStep } from './utils.js';

/**
 * Task 397: InteractionManager
 * Encapsulates all event handling and input state for the Piano Roll.
 */
export class InteractionManager {
    constructor(pianoRoll, callbacks) {
        this.pr = pianoRoll;
        this.callbacks = callbacks;
        this.isDragging = false;
        this.startX = 0;
        this.startY = 0;
    }

    handleDown(e) {
        const { x, y } = this.pr.getCoords(e);
        this.isDragging = true;
        this.startX = x;
        this.startY = y;
        this.startPanX = this.pr.panX;
        this.startPanY = this.pr.panY;

        if (this.pr.tool === 'pan') {
            this.pr.canvas.style.cursor = 'grabbing';
        }

        const note = this.pr.getNoteAt(x, y);
        if (note) {
            this.callbacks.onSelectNote?.(note);
        }
    }

    handleMove(e) {
        if (!this.isDragging) return;
        const { x, y } = this.pr.getCoords(e);
        const dx = x - this.startX;
        const dy = y - this.startY;

        if (this.pr.tool === 'pan') {
            this.pr.panX = this.startPanX - dx;
            this.pr.panY = this.startPanY - dy;
            this.pr.clampPan();
            this.pr.bgNeedsUpdate = true;
            this.pr.dataNeedsUpdate = true;
            this.pr.overlayNeedsUpdate = true;
        }

        if (this.pr.tool === 'select') {
            this.pr.selectionBox = { 
                x1: this.startX, y1: this.startY, 
                x2: x, y2: y 
            };
        }
    }

    handleUp(e) {
        this.isDragging = false;
        this.pr.selectionBox = null;
        if (this.pr.tool === 'pan') {
            this.pr.canvas.style.cursor = 'grab';
        }
    }

    handleWheel(e) {
        if (e.ctrlKey) {
            const zoomDelta = e.deltaY > 0 ? 0.9 : 1.1;
            this.pr.setZoom(this.pr.zoom * zoomDelta);
        } else {
            this.pr.panX += e.deltaX;
            this.pr.panY += e.deltaY;
            this.pr.clampPan();
        }
        this.pr.bgNeedsUpdate = true;
        this.pr.dataNeedsUpdate = true;
        this.pr.overlayNeedsUpdate = true;
    }
}