export const EPSILON = 0.001;

// Phase 65: Task 378 - Discrete MIDI Ticks System
export const PPQ = 480; 
export const TICKS_PER_STEP = 120; // 16th note is 120 ticks at 480 PPQ

export function stepsEqual(step1, step2) {
    return Math.abs(step1 - step2) < EPSILON;
}

export function ticksEqual(t1, t2) {
    return Math.abs(t1 - t2) < 1; // Discrete integer comparison
}

export function quantizeStep(step, snap) {
    if (snap <= 0) return Math.max(0, step);
    return Math.max(0, Math.round(step / snap) * snap);
}

export function quantizeTicks(ticks, snapSteps) {
    if (snapSteps <= 0) return Math.max(0, Math.round(ticks));
    const snapTicksVal = snapSteps * (PPQ * 4); 
    return Math.max(0, Math.round(ticks / snapTicksVal) * snapTicksVal);
}

export function getNoteCoordKey(note) {
    if (!note) return "";
    const t = typeof note.ticks === 'number' ? note.ticks : (note.step * TICKS_PER_STEP);
    return `${Math.round(t)}-${note.pitch}-${note.type}`;
}

/**
 * Phase 69: Task 387 - Spline Interpolation Engine
 * Handles math for various curve types used in arrangement automation.
 */
export const SplineInterpolator = {
    interpolate(x, p1, p2) {
        if (p2.step <= p1.step) return p2.value;
        const t = Math.min(1, Math.max(0, (x - p1.step) / (p2.step - p1.step)));
        const type = p2.type || 'linear';
        
        if (type === 'exp') {
            // Exponential curve: faster rise/fall at the end
            // y = (exp(k*t) - 1) / (exp(k) - 1)
            const k = 4;
            const val = (Math.exp(k * t) - 1) / (Math.exp(k) - 1);
            return p1.value + (p2.value - p1.value) * val;
        } else if (type === 'bezier') {
            // Cubic Bezier interpolation. Optional control values let callers
            // shape the curve; defaults preserve a smooth ease-in/ease-out
            // curve when nodes only contain step/value.
            const c1 = Number.isFinite(p1.controlOut) ? p1.controlOut : p1.value;
            const c2 = Number.isFinite(p2.controlIn) ? p2.controlIn : p2.value;
            const mt = 1 - t;
            return (mt ** 3) * p1.value +
                3 * (mt ** 2) * t * c1 +
                3 * mt * (t ** 2) * c2 +
                (t ** 3) * p2.value;
        }
        return p1.value + (p2.value - p1.value) * t; // linear
    }
};

export const CoordinateService = {
    getStep(pixelX, offsetX, panX, colWidth) {
        return (pixelX - offsetX + panX) / colWidth;
    },
    getTicks(pixelX, offsetX, panX, colWidth) {
        const step = (pixelX - offsetX + panX) / colWidth;
        return Math.max(0, Math.round(step * TICKS_PER_STEP));
    },
    getTicksFromStep(step) {
        return Math.round(step * TICKS_PER_STEP);
    },
    getPixelX(step, offsetX, panX, colWidth) {
        return step * colWidth - panX + offsetX;
    },
    getPixelXFromTicks(ticks, offsetX, panX, colWidth) {
        return (ticks / TICKS_PER_STEP) * colWidth - panX + offsetX;
    },
    getRowIndex(pixelY, offsetY, panY, rowHeight) {
        return Math.floor((pixelY - offsetY + panY) / rowHeight);
    },
    getPixelY(rowIndex, offsetY, panY, rowHeight) {
        return rowIndex * rowHeight - panY + offsetY;
    }
};

export const TrackRegistry = {
    tracks: [
        { id: 'melody', name: 'Melody Track', abbr: 'MEL', color: '#c5a059', defaultInstrument: 'pluck', defaultVolume: 1.0 },
        { id: 'harmony', name: 'Harmony Track', abbr: 'HRM', color: '#5d7c80', defaultInstrument: 'am', defaultVolume: 0.8 },
        { id: 'soprano', name: '↳ Soprano Line', abbr: 'SOP', color: '#5d7c80', defaultInstrument: 'am', defaultVolume: 0.8 },
        { id: 'alto', name: '↳ Alto Line', abbr: 'ALT', color: '#5d7c80', defaultInstrument: 'am', defaultVolume: 0.8 },
        { id: 'tenor', name: '↳ Tenor Line', abbr: 'TEN', color: '#5d7c80', defaultInstrument: 'am', defaultVolume: 0.8 },
        { id: 'harmony_bass', name: '↳ Bass Line', abbr: 'HBS', color: '#5d7c80', defaultInstrument: 'am', defaultVolume: 0.8 },
        { id: 'bass', name: 'Bass Track', abbr: 'BSS', color: '#8b5cf6', defaultInstrument: 'saw', defaultVolume: 1.0 },
        { id: 'pad', name: 'Pad Track', abbr: 'PAD', color: '#ec4899', defaultInstrument: 'pad', defaultVolume: 0.7 },
        { id: 'rhythm', name: 'Rhythm Guide', abbr: 'RHY', color: '#facc15', defaultInstrument: 'fm', defaultVolume: 0.5 },
        { id: 'drums', name: 'Drum Track', abbr: 'DRM', color: '#4ade80', defaultInstrument: 'drums', defaultVolume: 1.0 }
    ],

    getTrackIds() {
        return this.tracks.map(t => t.id);
    },

    getTrack(id) {
        return this.tracks.find(t => t.id === id);
    },

    getColor(id) {
        const t = this.getTrack(id);
        return t ? t.color : '#ffffff';
    },

    getAbbr(id) {
        const t = this.getTrack(id);
        return t ? t.abbr : id.toUpperCase().slice(0, 3);
    }
};
