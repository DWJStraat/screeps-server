const express = require('express');
const http = require('http');
const path = require('path');
require('dotenv').config();

const { ScreepsClient } = require('./backend/screepsClient');
const { TelemetryProcessor } = require('./backend/telemetryProcessor');

const app = express();
const server = http.createServer(app);
const HOST = process.env.HOST || '0.0.0.0';
const PORT = Number(process.env.PORT) || 3000;
const SHARD = (process.env.SCREEPS_SHARD || 'shard1').trim();
const TOKEN = (process.env.SCREEPS_TOKEN || '').trim();
const PUBLIC_DIR = path.join(__dirname, 'public');

const client = new ScreepsClient(TOKEN, SHARD);
const processor = new TelemetryProcessor(client);

app.use(express.json());
app.use(express.static(PUBLIC_DIR));

async function initScreepsSocket() {
  if (!TOKEN) {
    console.error('SCREEPS_TOKEN is missing in .env');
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
      ws.send(`auth ${TOKEN}`);
    });

    ws.addEventListener('message', (event) => {
      const msg = String(event.data || '');
      if (msg.startsWith('auth ok')) {
        ws.send(`subscribe user:${userId}/console`);
        console.log(`Connected to Screeps console stream on ${SHARD} (user: ${me.username})`);
        client.appendLog(`Connected to Screeps console stream on ${SHARD}`);
        return;
      }

      if (!msg.startsWith('[')) return;
      try {
        const [channel, data] = JSON.parse(msg);
        if (!channel || !channel.endsWith('/console') || !data) return;
        if (data.shard && data.shard !== SHARD) return;

        if (data.error) {
          client.appendLog(`[RUNTIME ERROR] ${data.error}`);
        }

        const logs = (data.messages && data.messages.log) || [];
        for (const line of logs) {
          processor.processLine(line);
        }
      } catch (_) {
        // Ignore non-JSON heartbeat frames
      }
    });

    ws.addEventListener('close', () => {
      client.appendLog('[SOCKET] Disconnected — reconnecting in 5s...');
      setTimeout(initScreepsSocket, 5000);
    });

    ws.addEventListener('error', (err) => {
      client.appendLog(`[SOCKET ERR] ${err.message || 'WebSocket error'}`);
    });
  } catch (err) {
    console.error('Screeps API connection failed:', err.message);
    processor.latestStats.error = `Screeps API error: ${err.message}`;
    client.appendLog(`[API ERROR] ${err.message}`);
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
});
