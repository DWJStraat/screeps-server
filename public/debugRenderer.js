window.DebugRenderer = {
  clearedBeforeIndex: 0,
  lastLogs: new Array(0),

  LEVEL_COLORS: {
    SYS: '#00e5ff',
    WS: '#00e676',
    GAME: '#d8e2ee',
    CMD: '#ffab00',
    TX: '#e040fb',
    WARN: '#ffab00',
    ERR: '#ff3d57'
  },

  clearLocalView() {
    this.clearedBeforeIndex = this.lastLogs.length;
    const box = document.getElementById('dbg-log-console');
    if (box) box.innerHTML = '<div style="color:var(--muted)">Console view cleared.</div>';
  },

  copyLogs() {
    const text = this.lastLogs.map((l) => `[${l.time}] [${l.level}] ${l.message}`).join('\n');
    if (navigator.clipboard && text) {
      navigator.clipboard.writeText(text);
    }
  },

  render(data) {
    if (!data) return;

    const wsEl = document.getElementById('dbg-ws-status');
    const shardEl = document.getElementById('dbg-shard-info');
    if (wsEl) {
      wsEl.textContent = data.wsConnected ? 'CONNECTED (WS-LIVE)' : 'DISCONNECTED / CONNECTING';
      wsEl.style.color = data.wsConnected ? 'var(--ok)' : 'var(--danger)';
    }
    if (shardEl) {
      shardEl.textContent = `Shard: ${data.shard || 'unknown'} | Transport: ${data.transport || 'pending'}`;
    }

    const tickEl = document.getElementById('dbg-last-tick');
    const syncEl = document.getElementById('dbg-last-sync');
    if (tickEl) {
      tickEl.textContent = data.tick ? `TICK ${data.tick.toLocaleString()}` : 'NO DATA';
    }
    if (syncEl) {
      syncEl.textContent = data.error ? `Error: ${data.error}` : `Synced: ${data.fetchedAt || '—'}`;
    }

    const logs = Array.isArray(data.debugLogs) ? data.debugLogs : new Array(0);
    this.lastLogs = logs;

    const countEl = document.getElementById('dbg-log-count');
    if (countEl) countEl.textContent = `${logs.length} ENTRIES`;

    const consoleBox = document.getElementById('dbg-log-console');
    if (consoleBox) {
      const visible = logs.slice(this.clearedBeforeIndex);
      if (visible.length === 0) {
        consoleBox.innerHTML = '<div style="color:var(--muted)">No debug log entries yet...</div>';
      } else {
        const wasAtBottom = consoleBox.scrollTop + consoleBox.clientHeight >= consoleBox.scrollHeight - 25;
        consoleBox.innerHTML = visible.map((entry) => {
          const color = this.LEVEL_COLORS[entry.level] || '#d8e2ee';
          const escaped = String(entry.message)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
          return `<div><span style="color:var(--muted)">[${entry.time}]</span> <strong style="color:${color}">[${entry.level}]</strong> <span>${escaped}</span></div>`;
        }).join('');
        if (wasAtBottom) {
          consoleBox.scrollTop = consoleBox.scrollHeight;
        }
      }
    }

    const rawPre = document.getElementById('dbg-raw-json');
    if (rawPre) {
      const summaryCopy = Object.assign({}, data);
      delete summaryCopy.debugLogs;
      rawPre.textContent = JSON.stringify(summaryCopy, null, 2);
    }
  }
};
