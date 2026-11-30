const screepsHttp = require('./screepsHttp');
const { openRawWebSocket } = require('./screepsWsFrame');

const TELEMETRY_PREFIX = '__OT_B64__:';

class ScreepsWsClient {
    constructor(onStatsPayload, onStatusError, onDebugLog) {
        this.onStatsPayload = onStatsPayload;
        this.onStatusError = onStatusError;
        this.onDebugLog = onDebugLog;
        this.activeSocket = null;
        this.connected = false;
        this.reconnectTimer = null;
    }

    logDebug(level, msg) {
        if (typeof this.onDebugLog === 'function') {
            this.onDebugLog(level, msg);
        }
    }

    isConnected() {
        return this.connected;
    }

    scheduleReconnect(delayMs = 5000) {
        if (this.reconnectTimer) return;
        this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = null;
            this.connect();
        }, delayMs);
    }

    sendSockJs(ws, text) {
        if (!ws) return;
        ws.send(JSON.stringify(Array.of(text)));
    }

    extractTelemetryFromLogs(logLines, shardName) {
        if (!Array.isArray(logLines)) return;
        for (const line of logLines) {
            if (typeof line !== 'string') continue;
            const idx = line.indexOf(TELEMETRY_PREFIX);
            if (idx !== -1) {
                const rest = line.slice(idx + TELEMETRY_PREFIX.length);
                const match = rest.match(/^[A-Za-z0-9+/=]+/);
                if (match && match.at(0)) {
                    this.onStatsPayload(match.at(0), shardName);
                }
            } else if (line.trim().length > 0) {
                this.logDebug('GAME', `[${shardName || 'shard'}] ${line}`);
            }
        }
    }

    handleMessage(ws, rawMsg, userId, consoleChannel) {
        if (!rawMsg) return;

        if (rawMsg === 'o') {
            this.logDebug('WS', 'SockJS session opened — sending auth token...');
            this.sendSockJs(ws, `auth ${screepsHttp.config.token}`);
            return;
        }

        if (rawMsg === 'h') {
            return;
        }

        if (rawMsg.startsWith('c[')) {
            this.connected = false;
            this.logDebug('ERR', `SockJS closed by server: ${rawMsg}`);
            this.onStatusError(`SockJS closed: ${rawMsg}`);
            ws.close();
            return;
        }

        let messages = new Array(0);
        if (rawMsg.startsWith('a[')) {
            try {
                const parsed = JSON.parse(rawMsg.slice(1));
                if (Array.isArray(parsed)) messages = parsed;
            } catch (_) {}
        } else {
            messages = Array.of(rawMsg);
        }

        for (const msg of messages) {
            if (typeof msg !== 'string') continue;

            if (msg === 'ping') {
                this.sendSockJs(ws, 'pong');
                continue;
            }

            if (msg.startsWith('auth ok')) {
                this.connected = true;
                this.logDebug('WS', `Authenticated! Subscribing to ${consoleChannel}`);
                this.sendSockJs(ws, `subscribe ${consoleChannel}`);
                continue;
            }

            if (msg.startsWith('auth failed')) {
                this.connected = false;
                this.logDebug('ERR', 'WebSocket auth failed — check SCREEPS_TOKEN');
                this.onStatusError('WebSocket auth failed — check SCREEPS_TOKEN');
                continue;
            }

            if (msg.startsWith('[')) {
                try {
                    const packet = JSON.parse(msg);
                    if (Array.isArray(packet) && packet.length >= 2) {
                        const channel = packet.at(0);
                        const payload = packet.at(1);

                        if (channel === consoleChannel && payload && payload.messages) {
                            const incomingShard = payload.shard || screepsHttp.config.shard;
                            if (Array.isArray(payload.messages.results)) {
                                payload.messages.results.forEach((r) => this.logDebug('CMD', `[${incomingShard}] ${r}`));
                            }
                            if (payload.error) {
                                this.logDebug('ERR', `[${incomingShard}] ${payload.error}`);
                            }
                            this.extractTelemetryFromLogs(payload.messages.log, incomingShard);
                        }
                    }
                } catch (err) {
                    this.logDebug('ERR', `Console packet parse error: ${err.message}`);
                }
            }
        }
    }

    async connect() {
        try {
            const userId = await screepsHttp.fetchUserId();
            if (this.activeSocket) {
                this.activeSocket.close();
            }

            const { host, port, useHttp } = screepsHttp.config;
            const consoleChannel = `user:${userId}/console`;

            const ws = openRawWebSocket(
                { host, port, useHttp },
                () => {
                    this.logDebug('WS', 'TCP/TLS connected — awaiting SockJS "o" frame...');
                },
                (rawMsg) => this.handleMessage(ws, rawMsg, userId, consoleChannel),
                () => {
                    this.connected = false;
                    this.logDebug('WARN', 'Disconnected from Screeps stream — reconnecting in 5s...');
                    this.scheduleReconnect(5000);
                },
                (err) => {
                    this.connected = false;
                    this.logDebug('ERR', `Socket error: ${err.message}`);
                    this.onStatusError(`WebSocket error: ${err.message}`);
                }
            );

            this.activeSocket = ws;
        } catch (err) {
            this.connected = false;
            this.logDebug('ERR', `Setup error: ${err.message}`);
            this.onStatusError(err.message);
            this.scheduleReconnect(15000);
        }
    }
}

module.exports = ScreepsWsClient;
