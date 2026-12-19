/**
 * IndexedDB Service for Koechlin Harmony Engine
 * Provides persistent storage for projects, phrases, melodies, drum patterns,
 * tunings, multi-collections, library items, wavetables, and samples.
 */
export class IndexedDBService {
    constructor(dbName = 'koechlin_harmony_engine', version = 2) {
        this.dbName = dbName;
        this.version = version;
        this.db = null;
        this.available = typeof indexedDB !== 'undefined';
    }

    async open() {
        if (this.db) return this.db;
        if (!this.available) {
            throw new Error('IndexedDB is not available in this browser context');
        }
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(this.dbName, this.version);
            request.onupgradeneeded = (event) => {
                const db = event.target.result;
                if (!db.objectStoreNames.contains('projects')) {
                    const store = db.createObjectStore('projects', { keyPath: 'id' });
                    store.createIndex('name', 'name', { unique: false });
                    store.createIndex('updated_at', 'updated_at', { unique: false });
                }
                if (!db.objectStoreNames.contains('phrases')) {
                    const store = db.createObjectStore('phrases', { keyPath: 'id' });
                    store.createIndex('name', 'name', { unique: false });
                }
                if (!db.objectStoreNames.contains('melodies')) {
                    const store = db.createObjectStore('melodies', { keyPath: 'id' });
                    store.createIndex('name', 'name', { unique: false });
                }
                if (!db.objectStoreNames.contains('drumPatterns')) {
                    const store = db.createObjectStore('drumPatterns', { keyPath: 'id' });
                    store.createIndex('name', 'name', { unique: false });
                }
                if (!db.objectStoreNames.contains('tunings')) {
                    const store = db.createObjectStore('tunings', { keyPath: 'id' });
                    store.createIndex('name', 'name', { unique: false });
                }
                if (!db.objectStoreNames.contains('multiCollections')) {
                    const store = db.createObjectStore('multiCollections', { keyPath: 'id' });
                    store.createIndex('name', 'name', { unique: false });
                }
                if (!db.objectStoreNames.contains('library')) {
                    const store = db.createObjectStore('library', { keyPath: 'id' });
                    store.createIndex('name', 'name', { unique: false });
                }
                if (!db.objectStoreNames.contains('wavetables')) {
                    const store = db.createObjectStore('wavetables', { keyPath: 'id' });
                    store.createIndex('name', 'name', { unique: false });
                }
                if (!db.objectStoreNames.contains('samples')) {
                    const store = db.createObjectStore('samples', { keyPath: 'id' });
                    store.createIndex('name', 'name', { unique: false });
                }
                if (!db.objectStoreNames.contains('envPresets')) {
                    const store = db.createObjectStore('envPresets', { keyPath: 'id' });
                    store.createIndex('name', 'name', { unique: false });
                }

                // Version 2 adds indexes used for stable recency sorting without
                // changing the existing record keys (important for old projects).
                for (const storeName of db.objectStoreNames) {
                    const store = event.target.transaction.objectStore(storeName);
                    if (!store.indexNames.contains('lastAccessed')) {
                        store.createIndex('lastAccessed', 'lastAccessed', { unique: false });
                    }
                }
            };
            request.onsuccess = (event) => {
                this.db = event.target.result;
                resolve(this.db);
            };
            request.onerror = (event) => {
                console.error('IndexedDB open error:', event.target.error);
                reject(event.target.error);
            };
        });
    }

    async _getAll(storeName) {
        const db = await this.open();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(storeName, 'readonly');
            const store = tx.objectStore(storeName);
            const request = store.getAll();
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }

    async _get(storeName, id) {
        const db = await this.open();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(storeName, 'readonly');
            const store = tx.objectStore(storeName);
            const request = store.get(id);
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }

    async _put(storeName, data) {
        const db = await this.open();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(storeName, 'readwrite');
            const store = tx.objectStore(storeName);
            const request = store.put(data);
            let result;
            request.onsuccess = () => { result = request.result; };
            request.onerror = () => reject(request.error);
            tx.oncomplete = () => resolve(result);
            tx.onerror = () => reject(tx.error || new Error(`IndexedDB write failed for ${storeName}`));
            tx.onabort = () => reject(tx.error || new Error(`IndexedDB write aborted for ${storeName}`));
        });
    }

    async _delete(storeName, id) {
        const db = await this.open();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(storeName, 'readwrite');
            const store = tx.objectStore(storeName);
            const request = store.delete(id);
            request.onsuccess = () => {};
            request.onerror = () => reject(request.error);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error || new Error(`IndexedDB delete failed for ${storeName}`));
            tx.onabort = () => reject(tx.error || new Error(`IndexedDB delete aborted for ${storeName}`));
        });
    }

    async _clear(storeName) {
        const db = await this.open();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(storeName, 'readwrite');
            const store = tx.objectStore(storeName);
            const request = store.clear();
            request.onsuccess = () => {};
            request.onerror = () => reject(request.error);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error || new Error(`IndexedDB clear failed for ${storeName}`));
            tx.onabort = () => reject(tx.error || new Error(`IndexedDB clear aborted for ${storeName}`));
        });
    }

    async _count(storeName) {
        const db = await this.open();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(storeName, 'readonly');
            const store = tx.objectStore(storeName);
            const request = store.count();
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }

    _record(input, data = {}) {
        const now = Date.now();
        if (typeof input === 'string' || typeof input === 'number') {
            return {
                ...data,
                id: String(input),
                name: data.name || String(input),
                updated_at: now,
                lastAccessed: now
            };
        }
        return { ...(input || {}), updated_at: now, lastAccessed: now };
    }

    // Projects
    async saveProject(projectOrState, projectName) {
        const project = projectName
            ? { id: `proj_${Date.now()}`, name: projectName, state: projectOrState }
            : projectOrState;
        return this._put('projects', this._record(project));
    }
    async loadProject(id) {
        const project = await this._get('projects', id);
        return project ? { ...project, lastAccessed: Date.now() } : project;
    }
    async listProjects() {
        const projects = await this._getAll('projects');
        return projects.map(project => ({
            ...project,
            noteCount: project.noteCount ?? project.state?.notes?.length ?? 0
        }));
    }
    async deleteProject(id) {
        return this._delete('projects', id);
    }
    async clearProjects() {
        return this._clear('projects');
    }
    async countProjects() {
        return this._count('projects');
    }
    async updateProject(projectId, state) {
        const existing = await this._get('projects', projectId);
        if (!existing) return null;
        return this.saveProject({ ...existing, state });
    }

    // Phrases
    async savePhrase(nameOrPhrase, phraseData) {
        return this._put('phrases', this._record(nameOrPhrase, phraseData));
    }
    async loadPhrase(id) {
        return this._get('phrases', id);
    }
    async listPhrases() {
        return this._getAll('phrases');
    }
    async deletePhrase(id) {
        return this._delete('phrases', id);
    }
    async clearPhrases() {
        return this._clear('phrases');
    }
    async countPhrases() {
        return this._count('phrases');
    }
    async updatePhrase(name, phraseData) { return this.savePhrase(name, phraseData); }

    // Melodies
    async saveMelody(nameOrMelody, melodyData) {
        return this._put('melodies', this._record(nameOrMelody, melodyData));
    }
    async loadMelody(id) {
        return this._get('melodies', id);
    }
    async listMelodies() {
        return this._getAll('melodies');
    }
    async deleteMelody(id) {
        return this._delete('melodies', id);
    }
    async clearMelodies() {
        return this._clear('melodies');
    }
    async countMelodies() {
        return this._count('melodies');
    }
    async updateMelody(name, melodyData) { return this.saveMelody(name, melodyData); }

    // Drum Patterns
    async saveDrumPattern(nameOrPattern, patternData) {
        return this._put('drumPatterns', this._record(nameOrPattern, patternData));
    }
    async loadDrumPattern(id) {
        return this._get('drumPatterns', id);
    }
    async listDrumPatterns() {
        return this._getAll('drumPatterns');
    }
    async deleteDrumPattern(id) {
        return this._delete('drumPatterns', id);
    }
    async clearDrumPatterns() {
        return this._clear('drumPatterns');
    }
    async countDrumPatterns() {
        return this._count('drumPatterns');
    }
    async updateDrumPattern(name, patternData) { return this.saveDrumPattern(name, patternData); }

    // Tunings
    async saveTuning(nameOrTuning, tuningData) {
        return this._put('tunings', this._record(nameOrTuning, tuningData));
    }
    async loadTuning(id) {
        return this._get('tunings', id);
    }
    async listTunings() {
        return this._getAll('tunings');
    }
    async deleteTuning(id) {
        return this._delete('tunings', id);
    }
    async clearTunings() {
        return this._clear('tunings');
    }
    async countTunings() {
        return this._count('tunings');
    }
    async updateTuning(name, tuningData) { return this.saveTuning(name, tuningData); }

    // Multi-Collections
    async saveMulti(nameOrMulti, multiData) {
        return this._put('multiCollections', this._record(nameOrMulti, multiData));
    }
    async loadMulti(id) {
        return this._get('multiCollections', id);
    }
    async listMultis() {
        return this._getAll('multiCollections');
    }
    async deleteMulti(id) {
        return this._delete('multiCollections', id);
    }
    async clearMultis() {
        return this._clear('multiCollections');
    }
    async countMultis() {
        return this._count('multiCollections');
    }
    async updateMulti(name, multiData) { return this.saveMulti(name, multiData); }

    // Library
    async saveLibraryItem(nameOrItem, itemData) {
        return this._put('library', this._record(nameOrItem, itemData));
    }
    async loadLibraryItem(id) {
        return this._get('library', id);
    }
    async listLibrary() {
        return this._getAll('library');
    }
    async deleteLibraryItem(id) {
        return this._delete('library', id);
    }
    async clearLibrary() {
        return this._clear('library');
    }
    async countLibrary() {
        return this._count('library');
    }
    async updateLibraryItem(name, itemData) { return this.saveLibraryItem(name, itemData); }

    // Wavetables
    async saveWavetable(nameOrWavetable, wavetableData) {
        return this._put('wavetables', this._record(nameOrWavetable, wavetableData));
    }
    async loadWavetable(id) {
        return this._get('wavetables', id);
    }
    async listWavetables() {
        return this._getAll('wavetables');
    }
    async deleteWavetable(id) {
        return this._delete('wavetables', id);
    }
    async clearWavetables() {
        return this._clear('wavetables');
    }
    async countWavetables() {
        return this._count('wavetables');
    }
    async updateWavetable(name, wavetableData) { return this.saveWavetable(name, wavetableData); }

    // Samples
    async saveSample(nameOrSample, sampleData) {
        return this._put('samples', this._record(nameOrSample, sampleData));
    }
    async loadSample(id) {
        return this._get('samples', id);
    }
    async listSamples() {
        return this._getAll('samples');
    }
    async deleteSample(id) {
        return this._delete('samples', id);
    }
    async clearSamples() {
        return this._clear('samples');
    }
    async countSamples() {
        return this._count('samples');
    }
    async updateSample(name, sampleData) { return this.saveSample(name, sampleData); }

    // Environment Presets
    async saveEnvPreset(preset) {
        return this._put('envPresets', { ...preset, updated_at: Date.now() });
    }
    async loadEnvPreset(id) {
        return this._get('envPresets', id);
    }
    async listEnvPresets() {
        return this._getAll('envPresets');
    }
    async deleteEnvPreset(id) {
        return this._delete('envPresets', id);
    }
    async clearEnvPresets() {
        return this._clear('envPresets');
    }
    async countEnvPresets() {
        return this._count('envPresets');
    }

    async getStorageEstimate() {
        if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
            return navigator.storage.estimate();
        }
        return null;
    }

    // Bulk operations
    async clearAll() {
        const stores = ['projects', 'phrases', 'melodies', 'drumPatterns', 'tunings', 'multiCollections', 'library', 'wavetables', 'samples', 'envPresets'];
        for (const store of stores) {
            await this._clear(store);
        }
    }

    async getStorageInfo() {
        const stores = ['projects', 'phrases', 'melodies', 'drumPatterns', 'tunings', 'multiCollections', 'library', 'wavetables', 'samples', 'envPresets'];
        const info = {};
        for (const store of stores) {
            info[store] = await this._count(store);
        }
        return info;
    }

    async close() {
        if (this.db) {
            this.db.close();
            this.db = null;
        }
    }
}

export const dbService = new IndexedDBService();
