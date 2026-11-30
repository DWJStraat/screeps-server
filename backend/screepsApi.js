const screepsHttp = require('./screepsHttp');
const ScreepsWsClient = require('./screepsWsClient');

let latestStats = { error: 'Awaiting __OT_B64__ packet from Screeps console stream...' };
let detectedShard = screepsHttp.config.shard;
const debugLogs = new Array(0);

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
    (b64Payload, incomingShard) => {
        try {
            if (incomingShard) {
                detectedShard = incomingShard;
            }
            const jsonStr = Buffer.from(b64Payload, 'base64').toString('utf8');
            const statsData = JSON.parse(jsonStr);
            if (statsData && statsData.tick) {
                latestStats = Object.assign({}, statsData, {
                    shard: detectedShard,
                    transport: 'WS-CONSOLE',
                    fetchedAt: `${new Date().toLocaleTimeString()} [${detectedShard} // WS]`,
                    error: null
                });
            }
        } catch (err) {
            pushDebugLog('ERR', `Failed to decode Base64 telemetry: ${err.message}`);
        }
    },
    (errorMsg) => {
        latestStats = Object.assign({}, latestStats, { error: errorMsg });
    },
    (level, msg) => {
        pushDebugLog(level, msg);
    }
);

async function sendConsoleCommand(expression) {
    const targetShard = detectedShard || screepsHttp.config.shard;
    pushDebugLog('TX', `[${targetShard}] ${expression}`);
    return screepsHttp.makeRequest('/api/user/console', 'POST', {
        expression,
        shard: targetShard
    });
}

function startPolling() {
    pushDebugLog('SYS', 'Starting Screeps OT SCADA Telemetry Bridge...');
    wsClient.connect();
}

module.exports = {
    getStats: () => Object.assign({}, latestStats, {
        wsConnected: wsClient.isConnected(),
        debugLogs: debugLogs.slice(-80)
    }),
    sendConsoleCommand,
    startPolling
};
