const fs = require('fs');
const path = require('path');

let computeServerQuotas = null;
let computeInterRoomCollaboration = null;
let computeGlobalOrders = null;
let computeAllBlueprints = null;

try { ({ computeServerQuotas } = require('./quotaEngine')); } catch (_) {}
try { ({ computeInterRoomCollaboration } = require('./logisticsEngine')); } catch (_) {}
try { ({ computeGlobalOrders } = require('./productionBroker')); } catch (_) {}
try { ({ computeAllBlueprints } = require('./blueprintEngine')); } catch (_) {}

class TelemetryProcessor {
    constructor(client = null) {
        this.client = client;
        this.chunkBuffers = new Map();
        this.bodyPartsCache = {};
        this.dataDir = path.join(__dirname, 'data');
        this.cacheFilePath = path.join(this.dataDir, 'terrainCache.json');
        this.terrainCache = this.loadCacheFromDisk();

        this.lastPushedQuotasJson = '';
        this.lastPushedLogisticsJson = '';
        this.lastPushedReassignJson = '';
        this.lastPushedOrdersJson = '';
        this.lastPushedBlueprintsJson = '';
        this.lastPushedPlanExpiry = 0;
        this.isPollingSegment = false;

        this.latestStats = {
            status: client ? 'CONNECTED' : 'DISCONNECTED',
            connected: Boolean(client),
            error: 'Waiting for first Segment 1 telemetry packet from Screeps...',
            logs: []
        };
    }

    getLatestStats() {
        if (this.client && typeof this.client.getLogs === 'function') {
            this.latestStats.logs = this.client.getLogs();
        }
        return this.latestStats;
    }

    loadCacheFromDisk() {
        try {
            if (!fs.existsSync(this.dataDir)) fs.mkdirSync(this.dataDir, { recursive: true });
            if (fs.existsSync(this.cacheFilePath)) {
                return JSON.parse(fs.readFileSync(this.cacheFilePath, 'utf8'));
            }
        } catch (err) {
            console.log('[TelemetryProcessor] Cache read error:', err.message);
        }
        return {};
    }

    saveCacheToDisk() {
        try {
            if (!fs.existsSync(this.dataDir)) fs.mkdirSync(this.dataDir, { recursive: true });
            fs.writeFileSync(this.cacheFilePath, JSON.stringify(this.terrainCache, null, 2), 'utf8');
        } catch (err) {
            console.log('[TelemetryProcessor] Cache write error:', err.message);
        }
    }

    async pollSegment(segmentId = 1) {
        if (!this.client || this.isPollingSegment) return;
        this.isPollingSegment = true;

        try {
            const shardParam = this.client.shard ? `&shard=${encodeURIComponent(this.client.shard)}` : '';
            const res = await this.client.request('GET', `/api/user/memory-segment?segment=${segmentId}${shardParam}`);
            if (!res || res.ok !== 1) {
                const errMsg = (res && res.error) || `Segment ${segmentId} HTTP fetch failed`;
                this.latestStats.error = errMsg;
                return;
            }

            const rawSegment = typeof res.data === 'string'
                ? res.data
                : (res.data && res.data[String(segmentId)]);

            if (!rawSegment) {
                this.latestStats.error = `Segment ${segmentId} is empty (waiting for Stats.run() to write)...`;
                return;
            }

            this.commitJsonPayload(rawSegment, `SEG-${segmentId}`);
        } catch (err) {
            this.latestStats.error = `Segment ${segmentId} poll error: ${err.message}`;
            if (this.client && typeof this.client.appendLog === 'function') {
                this.client.appendLog(`[SEG ERR] ${err.message}`);
            }
        } finally {
            this.isPollingSegment = false;
        }
    }

    handleIncomingData(data) {
        if (!data) return;
        if (typeof data === 'string') {
            this.processConsoleLine(data);
        } else if (Array.isArray(data)) {
            for (const item of data) this.handleIncomingData(item);
        } else if (typeof data === 'object' && data.messages && Array.isArray(data.messages.log)) {
            for (const line of data.messages.log) this.processConsoleLine(line);
        }
    }

    processConsoleLine(line) {
        if (!line || typeof line !== 'string') return;

        if (line.includes('__OT_B64__:')) {
            const m = line.match(/__OT_B64__:([A-Za-z0-9+/=]+)/);
            if (m && m[1]) this.decodeAndCommit(m[1]);
            return;
        }

        if (!line.includes('__OT_B64_CHUNK__:')) return;

        const match = line.match(/__OT_B64_CHUNK__:(\d+):(\d+):(\d+):([A-Za-z0-9+/=]+)/);
        if (!match) return;

        const [, tickStr, idxStr, totalStr, slice] = match;
        const tick = parseInt(tickStr, 10);
        const idx = parseInt(idxStr, 10);
        const total = parseInt(totalStr, 10);
        if (isNaN(tick) || isNaN(idx) || isNaN(total)) return;

        if (!this.chunkBuffers.has(tick)) {
            this.chunkBuffers.set(tick, new Map());
            for (const oldTick of this.chunkBuffers.keys()) {
                if (oldTick < tick - 8) this.chunkBuffers.delete(oldTick);
            }
        }

        const tickMap = this.chunkBuffers.get(tick);
        tickMap.set(idx, slice);

        if (tickMap.size === total) {
            const ordered = [];
            for (let i = 0; i < total; i++) ordered.push(tickMap.get(i) || '');
            this.chunkBuffers.delete(tick);
            this.decodeAndCommit(ordered.join(''));
        }
    }

    mergeWithCachedState(parsed) {
        const prev = this.latestStats && !this.latestStats.error ? this.latestStats : {};

        const shardRooms = {};
        for (const roomName of Object.keys(prev.shardRooms || {})) {
            shardRooms[roomName] = Object.assign({}, prev.shardRooms[roomName]);
        }
        if (parsed.shardRooms) {
            for (const roomName of Object.keys(shardRooms)) {
                shardRooms[roomName].visible = false;
            }
            for (const roomName of Object.keys(parsed.shardRooms)) {
                shardRooms[roomName] = Object.assign({}, parsed.shardRooms[roomName], {
                    visible: true
                });
            }
        }
        parsed.shardRooms = shardRooms;

        if (!parsed.fullSync) {
            if (!parsed.roomIntel && prev.roomIntel) parsed.roomIntel = prev.roomIntel;
            if (!parsed.opsPriorities && prev.opsPriorities) parsed.opsPriorities = prev.opsPriorities;
            if (!parsed.roleEnergyCaps && prev.roleEnergyCaps) parsed.roleEnergyCaps = prev.roleEnergyCaps;
            if (!parsed.roomRoleEnergyCaps && prev.roomRoleEnergyCaps) parsed.roomRoleEnergyCaps = prev.roomRoleEnergyCaps;
            if (!parsed.goalPopulace && prev.goalPopulace) parsed.goalPopulace = prev.goalPopulace;
        }

        let terrainUpdated = false;
        if (parsed.rooms) {
            for (const rn of Object.keys(parsed.rooms)) {
                const roomObj = parsed.rooms[rn];
                const prevRoom = prev.rooms && prev.rooms[rn];

                if (roomObj.terrain && roomObj.terrain.length === 2500) {
                    if (this.terrainCache[rn] !== roomObj.terrain) {
                        this.terrainCache[rn] = roomObj.terrain;
                        terrainUpdated = true;
                    }
                } else if (this.terrainCache[rn]) {
                    roomObj.terrain = this.terrainCache[rn];
                }

                if (!roomObj.goalPopulace && prevRoom && prevRoom.goalPopulace) {
                    roomObj.goalPopulace = prevRoom.goalPopulace;
                }

                const creeps = roomObj.topology && roomObj.topology.creeps;
                if (Array.isArray(creeps)) {
                    for (const c of creeps) {
                        if (Array.isArray(c.bodyParts)) {
                            this.bodyPartsCache[c.name] = c.bodyParts;
                        } else if (this.bodyPartsCache[c.name]) {
                            c.bodyParts = this.bodyPartsCache[c.name];
                        }
                    }
                }
            }
        }
        if (terrainUpdated) this.saveCacheToDisk();

        return parsed;
    }

    commitJsonPayload(jsonString, transport = 'SEG-1') {
        if (!jsonString || typeof jsonString !== 'string') return;
        try {
            const parsed = JSON.parse(jsonString);
            if (!parsed || !parsed.tick) return;

            const isNewTick = parsed.tick !== this.latestStats.tick;
            const merged = this.mergeWithCachedState(parsed);

            merged.status = 'CONNECTED';
            merged.connected = true;
            merged.error = null;
            merged.transport = transport;
            merged.shard = (this.client && this.client.shard) || merged.shard;
            merged.fetchedAt = new Date().toLocaleTimeString();
            merged.logs = this.client ? this.client.getLogs() : [];
            this.latestStats = merged;

            if (isNewTick) {
                this.runServerEngines(merged);
            }
        } catch (err) {
            console.log('[TelemetryProcessor] JSON parse error:', err.message);
            this.latestStats.error = `Telemetry JSON parse error: ${err.message}`;
        }
    }

    decodeAndCommit(b64String) {
        if (!b64String || typeof b64String !== 'string') return;
        try {
            const decoded = Buffer.from(b64String, 'base64').toString('utf8');
            if (!decoded) return;
            this.commitJsonPayload(decoded, 'WS-CONSOLE');
        } catch (err) {
            console.log('[TelemetryProcessor] Decode error:', err.message);
        }
    }

    async runServerEngines(telemetry) {
        if (!this.client) return;

        const planExpiry = (Number(telemetry.tick) || 0) + 600;
        if (planExpiry !== this.lastPushedPlanExpiry) {
            this.lastPushedPlanExpiry = planExpiry;
            this.client.executeCommand(`Memory.serverPlanExpires = ${planExpiry};`).catch(() => {});
        }

        let quotas = null;
        if (typeof computeServerQuotas === 'function') {
            quotas = computeServerQuotas(telemetry);
            const qJson = JSON.stringify(quotas || {});
            if (quotas && qJson !== this.lastPushedQuotasJson) {
                this.lastPushedQuotasJson = qJson;
                this.client.executeCommand(`Memory.serverQuotas = ${qJson};`).catch(() => {});
            }
        }

        if (typeof computeInterRoomCollaboration === 'function') {
            const collab = computeInterRoomCollaboration(telemetry, quotas);
            if (collab && collab.plan) {
                const lJson = JSON.stringify(collab.plan);
                if (lJson !== this.lastPushedLogisticsJson) {
                    this.lastPushedLogisticsJson = lJson;
                    this.client.executeCommand(`Memory.serverLogistics = ${lJson};`).catch(() => {});
                }
            }
            if (collab && collab.reassignments && Object.keys(collab.reassignments).length > 0) {
                const rJson = JSON.stringify(collab.reassignments);
                if (rJson !== this.lastPushedReassignJson) {
                    this.lastPushedReassignJson = rJson;
                    this.client.executeCommand(`Memory.creepReassignments = ${rJson};`).catch(() => {});
                }
            } else if (this.lastPushedReassignJson !== '{}') {
                this.lastPushedReassignJson = '{}';
                this.client.executeCommand(`Memory.creepReassignments = {};`).catch(() => {});
            }
        }

        if (typeof computeGlobalOrders === 'function') {
            const orders = computeGlobalOrders(telemetry) || [];
            const oJson = JSON.stringify(orders);
            if (oJson !== this.lastPushedOrdersJson) {
                this.lastPushedOrdersJson = oJson;
                this.client.executeCommand(`Memory.globalOrders = ${oJson};`).catch(() => {});
            }
        }

        if (telemetry.fullSync && typeof computeAllBlueprints === 'function') {
            const bps = computeAllBlueprints(telemetry);
            if (bps) {
                const bJson = JSON.stringify(bps);
                if (bJson !== this.lastPushedBlueprintsJson) {
                    this.lastPushedBlueprintsJson = bJson;
                    this.client.executeCommand(`Memory.buildQueue = ${bJson};`).catch(() => {});
                }
            }
        }
    }
}

module.exports = { TelemetryProcessor };
