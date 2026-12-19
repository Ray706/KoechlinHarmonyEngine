import * as Tone from 'tone';

/**
 * Task 399: AssetManager
 * Centralizes loading, caching and memory management for audio assets.
 */
export class AssetManager {
    constructor() {
        this.cache = new Map(); // url -> AudioBuffer
        this.loading = new Set(); // url
        this.manifest = [];
    }

    async loadSample(url) {
        if (this.cache.has(url)) return this.cache.get(url);
        if (this.loading.has(url)) {
            // Wait for existing load
            return new Promise((resolve) => {
                const check = () => {
                    if (this.cache.has(url)) resolve(this.cache.get(url));
                    else setTimeout(check, 50);
                };
                check();
            });
        }

        this.loading.add(url);
        try {
            const response = await fetch(url);
            const arrayBuffer = await response.arrayBuffer();
            const audioBuffer = await Tone.context.decodeAudioData(arrayBuffer);
            this.cache.set(url, audioBuffer);
            return audioBuffer;
        } catch (e) {
            console.error(`AssetManager: Failed to load ${url}`, e);
            throw e;
        } finally {
            this.loading.delete(url);
        }
    }

    getBuffer(url) {
        return this.cache.get(url);
    }

    /**
     * Frees buffers not present in the current active list
     * Helps with memory pressure on mobile.
     */
    prune(activeUrls) {
        const active = new Set(activeUrls);
        for (const url of this.cache.keys()) {
            if (!active.has(url)) {
                this.cache.delete(url);
                console.log(`AssetManager: Evicted ${url}`);
            }
        }
    }
}

export const assetManager = new AssetManager();