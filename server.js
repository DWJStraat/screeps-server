const express = require('express');
const http = require('http');
const https = require('https');
const path = require('path');
const { computeServerQuotas } = require('./quotaEngine');

require('dotenv').config();

const app = express();
const server = http.createServer(app);
const PORT = Number(process.env.PORT) || 3000;
const SHARD = (process.env.SCREEPS_SHARD || 'shard1').trim();
const TOKEN = (process.env.SCREEPS_TOKEN || '').trim();
const PUBLIC_DIR = path.join(__dirname, 'public');

app.use(express.json());
app.use(express.static(PUBLIC_DIR));

let latestStats = {
  error: 'Waiting for first __OT_B64__ telemetry packet from Screeps...',
  logs: []
};

const recentConsoleLogs = [];
const MAX_CONSOLE_LOGS = 80;
let lastPushedDirectivesJson = '';

function appendLog(msg) {
  const ts = new Date().toLocaleTimeString();
  recentConsoleLogs.push(`[${ts}] ${msg}`);
  if (recentConsoleLogs.length > MAX_CONSOLE_LOGS) {
    recentConsoleLogs.shift();
  }
}

const { computeAllBlueprints } = require('./blueprintEngine');

let lastPushedBlueprintsJson = '';

async function computeAndSyncBlueprints(telemetry) {
  const blueprints = computeAllBlueprints(telemetry);
  if (!blueprints) return;

  const serialized = JSON.stringify(blueprints);
  if (serialized !== lastPushedBlueprintsJson) {
    lastPushedBlueprintsJson = serialized;
    try {
      await executeScreepsCommand(`Memory.buildQueue = ${serialized};`);
      appendLog('[BLUEPRINT] Synced server-computed road & base blueprints.');
    } catch (err) {
      appendLog(`[BLUEPRINT ERR] ${err.message}`);
    }
  }
}


function parseRoomCoords(roomName) {
  const m = /^([WE])(\d+)([NS])(\d+)$/.exec(String(roomName || ''));
  if (!m) return { x: 0, y: 0 };
  return {
    x: (m[1] === 'W' ? -1 : 1) * Number(m[2]),
    y: (m[3] === 'N' ? -1 : 1) * Number(m[4])
  };
}

function screepsRequest(method, apiPath, bodyObj = null) {
  return new Promise((resolve, reject) => {
    if (!TOKEN) {
      return reject(new Error('SCREEPS_TOKEN is missing in .env'));
    }

    const payload = bodyObj ? JSON.stringify(bodyObj) : null;
    const headers = { 'X-Token': TOKEN };
    if (payload) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(payload);
    }

    const req = https.request(
      {
        hostname: 'screeps.com',
        port: 443,
        path: apiPath,
        method,
        headers
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          try {
            const parsed = JSON.parse(data);
            if (res.statusCode >= 200 && res.statusCode < 300) {
              resolve(parsed);
            } else {
              reject(new Error(parsed.error || `HTTP ${res.statusCode}`));
            }
          } catch (e) {
            if (res.statusCode >= 200 && res.statusCode < 300) {
              resolve(data);
            } else {
              reject(new Error(`HTTP ${res.statusCode}: ${data}`));
            }
          }
        });
      }
    );

    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function executeScreepsCommand(expression) {
  return screepsRequest('POST', '/api/user/console', {
    expression,
    shard: SHARD
  });
}

let lastPushedQuotasJson = '';

async function computeAndSyncQuotas(telemetry) {
  const quotas = computeServerQuotas(telemetry);
  if (!quotas) return;

  const serialized = JSON.stringify(quotas);
  if (serialized !== lastPushedQuotasJson) {
    lastPushedQuotasJson = serialized;
    try {
      await executeScreepsCommand(`Memory.serverQuotas = ${serialized};`);
      appendLog('[QUOTAS] Synced server workforce quotas to Screeps Memory.');
    } catch (err) {
      appendLog(`[QUOTAS ERR] ${err.message}`);
    }
  }
}


async function computeAndSyncDirectives(telemetry) {
  if (!telemetry || !telemetry.rooms || !TOKEN) return;

  const rooms = telemetry.rooms;
  const roomNames = Object.keys(rooms);
  if (roomNames.length === 0) return;

  const pioneerTargets = [];
  const emergencyDowngradeRooms = {};

  for (const rn of roomNames) {
    const r = rooms[rn];
    const hasSpawn = r.topology && Array.isArray(r.topology.spawns) && r.topology.spawns.length > 0;
    if (r.downgradeRisk) {
      emergencyDowngradeRooms[rn] = true;
    }

    if (!hasSpawn) {
      pioneerTargets.push({ roomName: rn, desiredPioneers: 4, priority: 1 });
    } else if ((r.rcl || 1) <= 2 && (r.constructionSites || 0) > 0) {
      pioneerTargets.push({ roomName: rn, desiredPioneers: 2, priority: 2 });
    }
  }

  const donorRooms = roomNames.filter((rn) => {
    const r = rooms[rn];
    const hasSpawn = r.topology && Array.isArray(r.topology.spawns) && r.topology.spawns.length > 0;
    return hasSpawn && (r.rcl || 1) >= 3 && (r.energyCapacity || 0) >= 550;
  });

  const directives = {};
  for (const rn of roomNames) {
    directives[rn] = {
      emergencyHarvester: Boolean(emergencyDowngradeRooms[rn]),
      pioneerDispatches: []
    };
  }

  for (const target of pioneerTargets) {
    if (donorRooms.length === 0) break;

    const tPos = parseRoomCoords(target.roomName);
    const sortedDonors = donorRooms
      .filter((d) => d !== target.roomName)
      .sort((a, b) => {
        const pa = parseRoomCoords(a);
        const pb = parseRoomCoords(b);
        const distA = Math.abs(pa.x - tPos.x) + Math.abs(pa.y - tPos.y);
        const distB = Math.abs(pb.x - tPos.x) + Math.abs(pb.y - tPos.y);
        return distA - distB;
      });

    const chosenDonor = sortedDonors[0];
    if (chosenDonor && directives[chosenDonor]) {
      directives[chosenDonor].pioneerDispatches.push({
        targetRoom: target.roomName,
        count: target.desiredPioneers
      });
    }
  }

  const serialized = JSON.stringify(directives);
  if (serialized !== lastPushedDirectivesJson) {
    lastPushedDirectivesJson = serialized;
    try {
      await executeScreepsCommand(`Memory.serverDirectives = ${serialized};`);
      appendLog('[DIRECTIVES] Synced pioneer & downgrade directives to Screeps Memory.');
    } catch (err) {
      appendLog(`[DIRECTIVES ERR] ${err.message}`);
    }
  }
}

async function initScreepsSocket() {
  if (!TOKEN) {
    console.error('SCREEPS_TOKEN is missing in .env');
    latestStats.error = 'SCREEPS_TOKEN missing in .env';
    return;
  }

  try {
    const me = await screepsRequest('GET', '/api/auth/me');
    const userId = me._id;
    if (!userId) {
      throw new Error('Could not resolve Screeps user ID from token');
    }

    const socketEndpoint = ['wss://', 'screeps.com', '/socket/websocket'].join('');
    const ws = new globalThis.WebSocket(socketEndpoint);

    ws.addEventListener('open', () => {
      ws.send(`auth ${TOKEN}`);
    });

    ws.addEventListener('message', (event) => {
      const msg = String(event.data || '');
      if (msg.startsWith('auth ok')) {
        ws.send(`subscribe user:${userId}/console`);
        console.log(`Connected to Screeps console stream on ${SHARD} (user: ${me.username})`);
        appendLog(`Connected to Screeps console stream on ${SHARD}`);
        return;
      }

      if (msg.startsWith('[')) {
        try {
          const [channel, data] = JSON.parse(msg);
          if (!channel || !channel.endsWith('/console') || !data) return;
          if (data.shard && data.shard !== SHARD) return;

          if (data.error) {
            appendLog(`[RUNTIME ERROR] ${data.error}`);
            latestStats.logs = recentConsoleLogs.slice();
          }

          const logs = (data.messages && data.messages.log) || [];
          for (const line of logs) {
            if (typeof line === 'string' && line.startsWith('__OT_B64__:')) {
              const b64 = line.slice('__OT_B64__:'.length).trim();
              const decoded = Buffer.from(b64, 'base64').toString('utf8');
              const parsed = JSON.parse(decoded);
              parsed.fetchedAt = new Date().toLocaleTimeString();
              parsed.logs = recentConsoleLogs.slice();
              latestStats = parsed;

              computeAndSyncQuotas(parsed);
              computeAndSyncBlueprints(parsed);
            } else {
              appendLog(String(line));
              latestStats.logs = recentConsoleLogs.slice();
            }
          }
        } catch (err) {
          // Ignore non-JSON heartbeat frames
        }
      }
    });

    ws.addEventListener('close', () => {
      appendLog('[SOCKET] Disconnected — reconnecting in 5s...');
      setTimeout(initScreepsSocket, 5000);
    });

    ws.addEventListener('error', (err) => {
      appendLog(`[SOCKET ERR] ${err.message || 'WebSocket error'}`);
    });
  } catch (err) {
    console.error('Screeps API connection failed:', err);
    latestStats.error = `Screeps API error: ${err.message}`;
    appendLog(`[API ERROR] ${err.message}`);
  }
}

app.get('/api/stats', (req, res) => {
  res.json(latestStats);
});

app.post('/api/command', async (req, res) => {
  const { expression } = req.body || {};
  if (!expression || typeof expression !== 'string') {
    return res.status(400).json({ ok: false, error: 'Missing expression' });
  }

  try {
    await executeScreepsCommand(expression);
    appendLog(`[CMD] ${expression}`);
    res.json({ ok: true });
  } catch (err) {
    appendLog(`[CMD ERR] ${err.message}`);
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.get('/{*splat}', (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

const HOST = process.env.HOST || '0.0.0.0';

server.listen(PORT, HOST, () => {
  console.log(`Screeps Telemetry HMI running on http://${HOST}:${PORT}`);
  initScreepsSocket();
});

