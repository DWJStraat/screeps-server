/**
 * telemetryProcessor.js - Node.js Server Telemetry Reassembler & Persistent Cache
 * 
 * Strategy:
 * - Reassembles chunked console logs (_OT_B64_CHUNK_) from Screeps websocket stream.
 * - Disk Persistence: Automatically loads and saves room terrain and static metadata to 
 *   `./data/terrainCache.json` so the cache survives server restarts and container rebuilds.
 * - State Merging: Hydrates incoming fast frames with disk-persisted room terrain maps.
 */

const fs = require('fs');
const path = require('path');

class TelemetryProcessor {
    constructor() {
        this.chunkBuffers = new Map(); // tick -> Map(idx -> slice)
        this.dataDir = path.join(__dirname, 'data');
        this.cacheFilePath = path.join(this.dataDir, 'terrainCache.json');
        
        // Load persistent terrain cache from disk upon instantiation
        this.terrainCache = this.loadCacheFromDisk();
        this.latestState = {
            status: 'DISCONNECTED',
            lastTick: 0,
            system: {},
            rooms: {}
        };
    }

    /**
     * Loads persisted terrain cache from disk on server startup.
     */
    loadCacheFromDisk() {
        try {
            if (!fs.existsSync(this.dataDir)) {
                fs.mkdirSync(this.dataDir, { recursive: true });
            }
            if (fs.existsSync(this.cacheFilePath)) {
                const data = fs.readFileSync(this.cacheFilePath, 'utf8');
                console.log('[TelemetryProcessor] Persistent terrain cache loaded successfully from disk.');
                return JSON.parse(data);
            }
        } catch (err) {
            console.error('[TelemetryProcessor] Failed to read terrain cache from disk:', err.message);
        }
        return {};
    }

    /**
     * Writes updated terrain cache to disk to preserve across server iterations.
     */
    saveCacheToDisk() {
        try {
            if (!fs.existsSync(this.dataDir)) {
                fs.mkdirSync(this.dataDir, { recursive: true });
            }
            fs.writeFileSync(this.cacheFilePath, JSON.stringify(this.terrainCache, null, 2), 'utf8');
            console.log('[TelemetryProcessor] Persistent terrain cache updated on disk.');
        } catch (err) {
            console.error('[TelemetryProcessor] Failed to write terrain cache to disk:', err.message);
        }
    }

    /**
     * Ingests console log line and reassembles chunked telemetry payloads.
     */
    processConsoleLine(line) {
        if (!line.includes('_OT_B64_CHUNK_:')) return null;

        const parts = line.split('_OT_B64_CHUNK_:')[5].trim().split(':');
        if (parts.length < 5) return null;

        const tick = parseInt(parts, 10);
        const idx = parseInt(parts[5], 10);
        const total = parseInt(parts[6], 10);
        const slice = parts.slice(3).join(':');

        if (!this.chunkBuffers.has(tick)) {
            this.chunkBuffers.set(tick, new Map());
            // Cleanup ticks older than 5 ticks to prevent memory growth
            for (const oldTick of this.chunkBuffers.keys()) {
                if (oldTick < tick - 5) this.chunkBuffers.delete(oldTick);
            }
        }

        const tickMap = this.chunkBuffers.get(tick);
        tickMap.set(idx, slice);

        if (tickMap.size === total) {
            let fullB64 = '';
            for (let i = 0; i < total; i++) {
                fullB64 += tickMap.get(i);
            }
            this.chunkBuffers.delete(tick);
            return this.handleParsedPayload(fullB64);
        }

        return null;
    }

    /**
     * Decodes Base64 string, parses JSON, updates merged state, and persists new terrain to disk.
     */
    handleParsedPayload(b64String) {
        try {
            const jsonStr = Buffer.from(b64String, 'base64').toString('utf8');
            const payload = JSON.parse(jsonStr);

            let terrainCacheUpdated = false;

            this.latestState.status = 'CONNECTED';
            this.latestState.lastTick = payload.tick;
            this.latestState.system = payload.system;

            for (const roomName in payload.rooms) {
                const incomingRoom = payload.rooms[roomName];

                if (!this.latestState.rooms[roomName]) {
                    this.latestState.rooms[roomName] = {};
                }

                // If full frame included new static terrain, save to disk cache
                if (incomingRoom.terrain) {
                    if (!this.terrainCache[roomName] || this.terrainCache[roomName].terrain !== incomingRoom.terrain) {
                        this.terrainCache[roomName] = {
                            terrain: incomingRoom.terrain,
                            lastUpdatedTick: payload.tick
                        };
                        terrainCacheUpdated = true;
                    }
                }

                // Merge room state, injecting disk-cached terrain when missing in fast/subsequent full frames
                this.latestState.rooms[roomName] = {
                    ...this.latestState.rooms[roomName],
                    ...incomingRoom,
                    terrain: incomingRoom.terrain || (this.terrainCache[roomName] ? this.terrainCache[roomName].terrain : null)
                };
            }

            if (terrainCacheUpdated) {
                this.saveCacheToDisk();
            }

            return this.latestState;
        } catch (err) {
            console.error('[TelemetryProcessor] Error decoding telemetry payload:', err.message);
            return null;
        }
    }

    /**
     * Returns full merged telemetry state for web dashboard endpoints.
     */
    getMergedState() {
        return this.latestState;
    }
}

module.exports = new TelemetryProcessor();