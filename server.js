const express = require('express');
const http = require('http');
const path = require('path');
require('dotenv').config({ quiet: true });

const { ScreepsClient } = require('./backend/screepsClient');
const { TelemetryProcessor } = require('./backend/telemetryProcessor');

const app = express();
const server = http.createServer(app);
const HOST = process.env.HOST || '0.0.0.0';
const PORT = Number(process.env.PORT) || 3000;
const SHARD = (process.env.SCREEPS_SHARD || 'shard1').trim();
const TOKEN = (process.env.SCREEPS_TOKEN || '').trim();
const TELEMETRY_SEGMENT = Number(process.env.SCREEPS_TELEMETRY_SEGMENT) || 1;
const SEGMENT_POLL_INTERVAL_MS = 4000;
const PUBLIC_DIR = path.join(__dirname, 'public');

const client = new ScreepsClient(TOKEN, SHARD);
const processor = new TelemetryProcessor(client);

app.use(express.json());
app.use(express.static(PUBLIC_DIR));

let pingTimer = null;
let segmentPollTimer = null;
let reconnectTimer = null;
let reconnectDelayMs = 5000;
const MAX_RECONNECT_DELAY_MS = 60000;

function startSegmentPolling() {
  if (segmentPollTimer) return;
  processor.pollSegment(TELEMETRY_SEGMENT);
  segmentPollTimer = setInterval(() => {
    processor.pollSegment(TELEMETRY_SEGMENT);
  }, SEGMENT_POLL_INTERVAL_MS);
}

function scheduleReconnect(reason) {
  if (reconnectTimer) return;

  const delay = reconnectDelayMs;
  reconnectDelayMs = Math.min(reconnectDelayMs * 2, MAX_RECONNECT_DELAY_MS);
  processor.latestStats.connected = false;
  processor.latestStats.status = 'RECONNECTING';
  client.appendLog(`[SOCKET] ${reason} Reconnecting in ${Math.ceil(delay / 1000)}s...`);

  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    initScreepsSocket();
  }, delay);
}

async function initScreepsSocket() {
  if (!TOKEN) {
    console.log('[FATAL] SCREEPS_TOKEN is missing! Check your .env file.');
    processor.latestStats.status = 'CONFIG_ERROR';
    processor.latestStats.connected = false;
    processor.latestStats.error = 'SCREEPS_TOKEN missing in .env';
    return;
  }

  try {
    const me = await client.request('GET', '/api/auth/me');
    const userId = me._id;
    if (!userId) {
      throw new Error('Could not resolve Screeps user ID from token');
    }

    const socketEndpoint = ['wss://', 'screeps.com', '/socket/websocket'].join('');
    const ws = new globalThis.WebSocket(socketEndpoint);

    ws.addEventListener('open', () => {
      console.log('[SOCKET] Connected to Screeps WebSocket, authenticating...');
      ws.send(`auth ${TOKEN}`);

      if (pingTimer) clearInterval(pingTimer);
      pingTimer = setInterval(() => {
        if (ws.readyState === globalThis.WebSocket.OPEN) {
          ws.send('ping');
        }
      }, 20000);
    });

    ws.addEventListener('message', (event) => {
      const msg = String(event.data || '');
      if (!msg || msg === 'pong') return;

      if (msg.startsWith('auth ok')) {
        const subCmd = `subscribe user:${userId}/console`;
        ws.send(subCmd);
        processor.latestStats.connected = true;
        processor.latestStats.status = 'CONNECTED';
        if (processor.latestStats.tick) {
          processor.latestStats.error = null;
        }
        reconnectDelayMs = 5000;
        console.log(`Connected to Screeps console stream on ${SHARD} (user: ${me.username}, sub: ${subCmd})`);
        client.appendLog(`Connected to Screeps console stream on ${SHARD}`);
        return;
      }

      if (msg.startsWith('auth failed')) {
        console.log('[SOCKET] Authentication failed — verify SCREEPS_TOKEN');
        processor.latestStats.connected = false;
        processor.latestStats.status = 'AUTH_FAILED';
        processor.latestStats.error = 'Screeps auth failed — invalid SCREEPS_TOKEN';
        return;
      }

      if (!msg.startsWith('[')) {
        console.log('[SOCKET FRAME]', msg.slice(0, 120));
        return;
      }

      try {
        const [channel, data] = JSON.parse(msg);
        if (!channel || !channel.endsWith('/console') || !data) return;

        if (data.error) {
          console.log('[SCREEPS RUNTIME ERROR]', data.error);
          client.appendLog(`[RUNTIME ERROR] ${data.error}`);
        }

        const logs = (data.messages && data.messages.log) || [];
        for (const line of logs) {
          processor.handleIncomingData(line);

          if (typeof line === 'string' && !line.includes('_OT_B64') && line !== 'undefined' && line !== '[object Object]') {
            client.appendLog(line);
          }
        }
      } catch (err) {
        console.log('[SOCKET PARSE ERR]', err.message);
      }
    });

    ws.addEventListener('close', () => {
      if (pingTimer) clearInterval(pingTimer);
      scheduleReconnect('Disconnected.');
    });

    ws.addEventListener('error', (err) => {
      client.appendLog(`[SOCKET ERR] ${err.message || 'WebSocket error'}`);
    });
  } catch (err) {
    console.log('Screeps API connection failed:', err.message);
    processor.latestStats.error = `Screeps API error: ${err.message}`;
    scheduleReconnect(`API connection failed: ${err.message}`);
  }
}

app.get('/api/stats', (req, res) => {
  res.json(processor.getLatestStats());
});

app.post('/api/command', async (req, res) => {
  const { expression } = req.body || {};
  if (!expression || typeof expression !== 'string') {
    return res.status(400).json({ ok: false, error: 'Missing expression' });
  }

  try {
    await client.executeCommand(expression);
    client.appendLog(`[CMD] ${expression}`);
    res.json({ ok: true });
  } catch (err) {
    client.appendLog(`[CMD ERR] ${err.message}`);
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.get('/{*splat}', (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

server.listen(PORT, HOST, () => {
  console.log(`Screeps Telemetry HMI running on http://${HOST}:${PORT}`);
  initScreepsSocket();
  startSegmentPolling();
});
