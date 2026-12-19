const screepsHttp = require('./screepsHttp');
const ScreepsWsClient = require('./screepsWsClient');

const TELEMETRY_SEGMENT = 1;
const POLL_INTERVAL_MS = 4000;

let latestStats = { error: 'Awaiting telemetry packet from Screeps Segment 1...' };
let detectedShard = screepsHttp.config.shard;
let pollTimer = null;
let isFetching = false;
const debugLogs = [];

function pushDebugLog(level, message) {
    debugLogs.push({
        time: new Date().toLocaleTimeString(),
        level,
        message
    });
    if (debugLogs.length > 150) {
        debugLogs.shift();
    }
}

const wsClient = new ScreepsWsClient(
    (incomingShard) => {
        if (incomingShard && incomingShard !== detectedShard) {
            detectedShard = incomingShard;
            pushDebugLog('SYS', `Detected active shard: ${detectedShard}`);
        }
    },
    (errorMsg) => {
        pushDebugLog('ERR', errorMsg);
    },
    (level, msg) => {
        pushDebugLog(level, msg);
    }
);

async function fetchSegmentTelemetry() {
    if (isFetching) {
        return;
    }
    isFetching = true;

    const targetShard = detectedShard || screepsHttp.config.shard;
    const query = `segment=${TELEMETRY_SEGMENT}${targetShard ? `&shard=${encodeURIComponent(targetShard)}` : ''}`;

    try {
        const res = await screepsHttp.makeRequest(`/api/user/memory-segment?${query}`, 'GET');
        if (!res || res.ok !== 1) {
            const errMsg = (res && res.error) || 'Invalid response from /api/user/memory-segment';
            latestStats = Object.assign({}, latestStats, { error: errMsg });
            pushDebugLog('ERR', `Segment ${TELEMETRY_SEGMENT} fetch failed: ${errMsg}`);
            return;
        }

        const rawSegment = typeof res.data === 'string'
            ? res.data
            : (res.data && res.data[String(TELEMETRY_SEGMENT)]);

        if (!rawSegment) {
            latestStats = Object.assign({}, latestStats, {
                error: `Segment ${TELEMETRY_SEGMENT} is empty (waiting for Stats.run() to write)...`
            });
            return;
        }

        const statsData = JSON.parse(rawSegment);
        if (statsData && statsData.tick) {
            const isNewTick = statsData.tick !== latestStats.tick;
            latestStats = Object.assign({}, statsData, {
                shard: targetShard,
                transport: `HTTP-SEG-${TELEMETRY_SEGMENT}`,
                fetchedAt: `${new Date().toLocaleTimeString()} [${targetShard} // SEG ${TELEMETRY_SEGMENT}]`,
                error: null
            });

            if (isNewTick) {
                pushDebugLog('RX', `[${targetShard}] Segment ${TELEMETRY_SEGMENT} tick ${statsData.tick} (${rawSegment.length} chars)`);
            }
        }
    } catch (err) {
        latestStats = Object.assign({}, latestStats, { error: err.message });
        pushDebugLog('ERR', `Failed to read/parse Segment ${TELEMETRY_SEGMENT}: ${err.message}`);
    } finally {
        isFetching = false;
    }
}

async function sendConsoleCommand(expression) {
    const targetShard = detectedShard || screepsHttp.config.shard;
    pushDebugLog('TX', `[${targetShard}] ${expression}`);
    return screepsHttp.makeRequest('/api/user/console', 'POST', {
        expression,
        shard: targetShard
    });
}

function startPolling() {
    pushDebugLog('SYS', `Starting Screeps OT SCADA Telemetry Bridge (Segment ${TELEMETRY_SEGMENT} + WS Console)...`);
    wsClient.connect();
    if (!pollTimer) {
        fetchSegmentTelemetry();
        pollTimer = setInterval(fetchSegmentTelemetry, POLL_INTERVAL_MS);
    }
}

function stopPolling() {
    if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
    }
}

module.exports = {
    getStats: () => Object.assign({}, latestStats, {
        wsConnected: wsClient.isConnected(),
        segmentConnected: Boolean(pollTimer && !latestStats.error),
        debugLogs: debugLogs.slice(-80)
    }),
    sendConsoleCommand,
    startPolling,
    stopPolling
};
