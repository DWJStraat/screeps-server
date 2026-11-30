/**
 * telemetryProcessor.js - Node.js Server Telemetry Reassembler & Persistent Cache
 * 
 * Strategy:
 * - Named Export: Exports { TelemetryProcessor } matching server.js destructuring.
 * - Array Push & Event Hook: Captures logs pushed to client.logs array.
 * - Raw Item Sampling: Logs first 5 raw console messages to docker logs for verification.
 * - Fixed Capture Group Indexing: Uses match[1], match[2], match[3], match[4].
 * - Disk Persistence: Preserves static room terrain in ./data/terrainCache.json.
 */

const fs = require('fs');
const path = require('path');

class TelemetryProcessor {
    constructor(client = null) {
        console.log('[TelemetryProcessor] Initializing TelemetryProcessor instance...');
        this.client = client;
        this.chunkBuffers = new Map(); // tick -> Map(idx -> slice)
        this.dataDir = path.join(__dirname, 'data');
        this.cacheFilePath = path.join(this.dataDir, 'terrainCache.json');
        this.debugLogCount = 0; // Sample counter for incoming raw logs
        
        // Load persistent terrain cache from disk upon instantiation
        this.terrainCache = this.loadCacheFromDisk();
        this.latestState = {
            status: client ? 'CONNECTED' : 'DISCONNECTED',
            lastTick: 0,
            system: {},
            rooms: {}
        };

        // Bind automatically to API client events/stream if client instance is provided
        if (this.client) {
            this.bindClientListeners();
        } else {
            console.warn('[TelemetryProcessor] Warning: No client instance passed to constructor.');
        }
    }

    /**
     * Binds to WebSocket / Screeps API client streams.
     */
    bindClientListeners() {
        console.log('[TelemetryProcessor] Inspecting client object for event stream binding...');

        if (!this.client) return;

        let bound = false;

        // Check 1: Is client.logs an Array? Intercept .push() calls directly
        if (this.client.logs && Array.isArray(this.client.logs)) {
            console.log('[TelemetryProcessor] Hooked into client.logs array stream.');
            const originalPush = this.client.logs.push.bind(this.client.logs);
            const self = this;
            this.client.logs.push = function(...args) {
                for (const item of args) {
                    self.handleIncomingData(item);
                }
                return originalPush(...args);
            };
            for (const item of this.client.logs) {
                this.handleIncomingData(item);
            }
            bound = true;
        }

        // Check 2: Look for event emitter methods (.on, .addListener, .subscribe)
        const targets = [
            { name: 'client.logs', obj: this.client.logs },
            { name: 'client', obj: this.client },
            { name: 'client.socket', obj: this.client.socket },
            { name: 'client.ws', obj: this.client.ws }
        ];

        for (const target of targets) {
            if (target.obj) {
                const onFn = target.obj.on || target.obj.addListener || target.obj.subscribe;
                if (typeof onFn === 'function') {
                    console.log(`[TelemetryProcessor] Attaching listeners to ${target.name}...`);
                    const safeOn = onFn.bind(target.obj);
                    ['log', 'line', 'console', 'message', 'data'].forEach(evt => {
                        try {
                            safeOn(evt, (data) => this.handleIncomingData(data));
                        } catch (e) {
                            // Ignore unsupported event names
                        }
                    });
                    bound = true;
                }
            }
        }

        this.latestState.status = 'CONNECTED';
        console.log('[TelemetryProcessor] Stream binding complete. Status set to CONNECTED.');
    }

    /**
     * Deep handler for incoming log items. Recursively unpacks nested objects/arrays.
     */
    handleIncomingData(data) {
        if (!data) return;

        // Print initial raw log samples to docker logs to confirm stream flow
        if (this.debugLogCount < 5) {
            this.debugLogCount++;
            console.log(`[TelemetryProcessor DEBUG] Sample raw log item #${this.debugLogCount}:`, typeof data === 'object' ? JSON.stringify(data).slice(0, 150) : String(data).slice(0, 150));
        }

        if (typeof data === 'string') {
            this.processConsoleLine(data);
        } else if (Array.isArray(data)) {
            for (const item of data) {
                this.handleIncomingData(item);
            }
        } else if (typeof data === 'object') {
            if (data.messages && Array.isArray(data.messages.log)) {
                for (const line of data.messages.log) {
                    this.handleIncomingData(line);
                }
            }
            if (data.log && Array.isArray(data.log)) {
                for (const line of data.log) {
                    this.handleIncomingData(line);
                }
            }
            if (data.logs && Array.isArray(data.logs)) {
                for (const line of data.logs) {
                    this.handleIncomingData(line);
                }
            }
            if (typeof data.line === 'string') this.processConsoleLine(data.line);
            if (typeof data.message === 'string') this.processConsoleLine(data.message);
            if (typeof data.text === 'string') this.processConsoleLine(data.text);
            if (typeof data.data === 'string') this.processConsoleLine(data.data);
        }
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
                const parsed = JSON.parse(data);
                console.log(`[TelemetryProcessor] Persistent terrain cache loaded from disk. Cached rooms: ${Object.keys(parsed).join(', ') || 'none'}`);
                return parsed;
            }
        } catch (err) {
            console.error('[TelemetryProcessor] Failed to read terrain cache from disk:', err.message);
        }
        return {};
    }

    /**
     * Writes updated terrain cache to disk.
     */
    saveCacheToDisk() {
        try {
            if (!fs.existsSync(this.dataDir)) {
                fs.mkdirSync(this.dataDir, { recursive: true });
            }
            fs.writeFileSync(this.cacheFilePath, JSON.stringify(this.terrainCache, null, 2), 'utf8');
            console.log('[TelemetryProcessor] Terrain cache successfully saved to disk.');
        } catch (err) {
            console.error('[TelemetryProcessor] Failed to write terrain cache to disk:', err.message);
        }
    }

    /**
     * Ingests single console log line and reassembles chunked telemetry payloads.
     */
    processConsoleLine(line) {
        if (!line || typeof line !== 'string' || !line.includes('_OT_B64_CHUNK_:')) return null;

        this.latestState.status = 'CONNECTED';

        // Extract tick, idx, total, and base64 payload cleanly via regex capture groups
        const match = line.match(/_OT_B64_CHUNK_:(\d+):(\d+):(\d+):([A-Za-z0-9+/=]+)/);
        if (!match) {
            console.warn(`[TelemetryProcessor] Chunk delimiter found but regex pattern failed for line: ${line.slice(0, 100)}...`);
            return null;
        }

        const tick = parseInt(match[1], 10);
        const idx = parseInt(match[2], 10);
        const total = parseInt(match[3], 10);
        const slice = match[4];

        console.log(`[TelemetryProcessor] Processing chunk [${idx + 1}/${total}] for tick ${tick} (${slice.length} base64 chars)`);

        if (!this.chunkBuffers.has(tick)) {
            this.chunkBuffers.set(tick, new Map());
            for (const oldTick of this.chunkBuffers.keys()) {
                if (oldTick < tick - 5) this.chunkBuffers.delete(oldTick);
            }
        }

        const tickMap = this.chunkBuffers.get(tick);
        tickMap.set(idx, slice);

        if (tickMap.size === total) {
            console.log(`[TelemetryProcessor] All ${total} chunks received for tick ${tick}. Reassembling...`);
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
            console.log(`[TelemetryProcessor] Decoding Base64 payload (${b64String.length} chars)...`);
            const jsonStr = Buffer.from(b64String, 'base64').toString('utf8');
            const payload = JSON.parse(jsonStr);

            console.log(`[TelemetryProcessor] Telemetry payload parsed successfully! Tick: ${payload.tick}, Type: ${payload.type}`);

            let terrainCacheUpdated = false;

            this.latestState.status = 'CONNECTED';
            this.latestState.lastTick = payload.tick;
            this.latestState.system = payload.system || {};

            for (const roomName in payload.rooms) {
                const incomingRoom = payload.rooms[roomName];

                if (!this.latestState.rooms[roomName]) {
                    this.latestState.rooms[roomName] = {};
                }

                // If full frame included new static terrain, save to disk cache
                if (incomingRoom.terrain) {
                    console.log(`[TelemetryProcessor] New static terrain received for room ${roomName}.`);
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
            console.error('[TelemetryProcessor] Error decoding or parsing telemetry payload:', err.message);
            return null;
        }
    }

    getLatestStats() {
        return this.latestState;
    }

    getMergedState() {
        return this.latestState;
    }
}

module.exports = { TelemetryProcessor };