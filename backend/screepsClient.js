const https = require('https');

const MAX_CONSOLE_LOGS = 80;

class ScreepsClient {
  constructor(token, shard) {
    this.token = (token || '').trim();
    this.shard = (shard || 'shard1').trim();
    this.logs = [];
  }

  appendLog(msg) {
    const ts = new Date().toLocaleTimeString();
    this.logs.push(`[${ts}] ${msg}`);
    if (this.logs.length > MAX_CONSOLE_LOGS) {
      this.logs.shift();
    }
  }

  getLogs() {
    return this.logs.slice();
  }

  request(method, apiPath, bodyObj = null) {
    return new Promise((resolve, reject) => {
      if (!this.token) {
        return reject(new Error('SCREEPS_TOKEN is missing in .env'));
      }

      const payload = bodyObj ? JSON.stringify(bodyObj) : null;
      const headers = { 'X-Token': this.token };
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
            const statusCode = res.statusCode || 0;
            let parsed;
            try {
              parsed = JSON.parse(data);
            } catch (_) {}

            if (statusCode >= 200 && statusCode < 300) {
              resolve(parsed === undefined ? data : parsed);
              return;
            }

            if (parsed && parsed.error) {
              reject(new Error(`HTTP ${statusCode}: ${parsed.error}`));
              return;
            }

            const isHtmlResponse = /^\s*</.test(data);
            const detail = isHtmlResponse
              ? 'gateway returned an HTML error page'
              : data.trim().replace(/\s+/g, ' ').slice(0, 200);
            reject(new Error(`HTTP ${statusCode}${detail ? `: ${detail}` : ''}`));
          });
        }
      );

      req.on('error', reject);
      if (payload) req.write(payload);
      req.end();
    });
  }

  executeCommand(expression) {
    return this.request('POST', '/api/user/console', {
      expression,
      shard: this.shard
    });
  }
}

module.exports = { ScreepsClient };
