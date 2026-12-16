window.ExpansionRenderer = {
  escape(value) {
    return String(value === undefined || value === null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  },

  validRoom(roomName) {
    return /^[WE]\d+[NS]\d+$/.test(String(roomName || '').toUpperCase());
  },

  setStatus(message, isError = false) {
    const status = document.getElementById('shard-command-status');
    if (status) {
      status.textContent = message;
      status.style.color = isError ? 'var(--danger)' : 'var(--ok)';
    }
  },

  dispatchCustomScout() {
    const roomInput = document.getElementById('scout-room-input');
    const xInput = document.getElementById('scout-x-input');
    const yInput = document.getElementById('scout-y-input');
    if (!roomInput) return;

    const roomName = roomInput.value.trim().toUpperCase();
    if (!this.validRoom(roomName)) {
      this.setStatus('Enter a valid scout room coordinate', true);
      return;
    }

    const x = Math.min(48, Math.max(1, Math.floor(Number(xInput && xInput.value) || 25)));
    const y = Math.min(48, Math.max(1, Math.floor(Number(yInput && yInput.value) || 25)));
    if (!window.ScreepsControls) {
      this.setStatus('Control channel is unavailable', true);
      return;
    }
    window.ScreepsControls.sendCmd(
      `Memory.scoutQueue = Memory.scoutQueue || new Array(0); Memory.scoutQueue.push({roomName:'${roomName}', x:${x}, y:${y}});`
    );
    roomInput.value = '';
  },

  clearScoutQueue() {
    if (!window.ScreepsControls) {
      this.setStatus('Control channel is unavailable', true);
      return;
    }
    window.ScreepsControls.sendCmd('Memory.scoutQueue = new Array(0);');
  },

  enableRemoteMine(remoteRoom, reserve = true) {
    const roomName = String(remoteRoom || '').toUpperCase();
    const homeRoom = window.ScreepsApp ? window.ScreepsApp.selectedRoom : '';
    if (!this.validRoom(roomName) || roomName === homeRoom) {
      this.setStatus('Enter a valid outpost room different from the selected home colony', true);
      return false;
    }
    if (!this.validRoom(homeRoom) || !window.ScreepsControls) {
      this.setStatus('Select a home colony and confirm the control channel is available', true);
      return false;
    }

    window.ScreepsControls.sendCmd(
      `Memory.remoteMines = Memory.remoteMines || {}; Memory.remoteMines['${roomName}'] = { homeRoom: '${homeRoom}', reserve: ${Boolean(reserve)} };`
    );
    return true;
  },

  addRemoteMineFromInput(reserve = true) {
    const input = document.getElementById('remote-room-input');
    if (!input) return;
    const remoteRoom = input.value.trim().toUpperCase();
    if (!this.validRoom(remoteRoom)) {
      this.setStatus('Enter a valid remote room coordinate', true);
      return;
    }
    if (this.enableRemoteMine(remoteRoom, reserve)) input.value = '';
  },

  removeRemoteMine(remoteRoom) {
    if (!this.validRoom(remoteRoom) || !window.ScreepsControls) return;
    window.ScreepsControls.sendCmd(
      `if (Memory.remoteMines) { delete Memory.remoteMines['${remoteRoom}']; }`
    );
  },

  claimRoom(roomName) {
    if (!this.validRoom(roomName)) return;
    const input = document.getElementById('conquer-input');
    if (input) input.value = roomName;
    if (window.ScreepsControls) window.ScreepsControls.setConquerRoom();
  },

  formatScoutEntry(entry) {
    if (typeof entry === 'string') return entry;
    if (entry && entry.roomName) {
      return `${entry.roomName} (${entry.x || 25},${entry.y || 25})`;
    }
    return '';
  },

  render(data) {
    if (!data) return;

    const intelMap = data.roomIntel || {};
    const remoteMap = data.remoteMines || {};
    const ownedRooms = data.rooms || {};
    const ownedNames = Object.keys(ownedRooms);
    const remoteNames = Object.keys(remoteMap)
      .filter((roomName) => this.validRoom(roomName))
      .sort((a, b) => a.localeCompare(b));
    const scoutQueue = Array.isArray(data.scoutQueue) ? data.scoutQueue : [];
    const queuedEl = document.getElementById('exp-scout-queue');
    const queueDetailEl = document.getElementById('exp-scout-detail');
    if (queuedEl) queuedEl.textContent = `${scoutQueue.length} QUEUED`;
    if (queueDetailEl) {
      queueDetailEl.textContent = scoutQueue.map((entry) => this.formatScoutEntry(entry))
        .filter(Boolean).join(', ') || 'All neighboring sectors up to date';
    }

    const gclLevel = Number(data.gcl) || 1;
    const freeSlots = Math.max(0, gclLevel - ownedNames.length);
    const slotsEl = document.getElementById('exp-gcl-slots');
    const slotsDetailEl = document.getElementById('exp-gcl-detail');
    if (slotsEl) {
      slotsEl.textContent = `${ownedNames.length} / ${gclLevel} (${freeSlots} FREE)`;
      slotsEl.style.color = freeSlots > 0 ? 'var(--ok)' : 'var(--cyan)';
    }
    if (slotsDetailEl) {
      slotsDetailEl.textContent = freeSlots > 0
        ? 'Colony slot available'
        : 'Upgrade GCL to unlock another colony';
    }

    const activeTarget = data.conquerRoom || '';
    const activeTargetEl = document.getElementById('exp-active-conquer');
    if (activeTargetEl) {
      activeTargetEl.textContent = activeTarget || 'IDLE // NONE';
      activeTargetEl.style.color = activeTarget ? 'var(--ok)' : 'var(--muted)';
    }
    const conquerInput = document.getElementById('conquer-input');
    if (conquerInput && activeTarget && !conquerInput.value) conquerInput.value = activeTarget;

    const prospectNames = Object.keys(intelMap).filter((roomName) => {
      const intel = intelMap[roomName] || {};
      return this.validRoom(roomName) &&
        !ownedRooms[roomName] &&
        !remoteMap[roomName] &&
        !intel.owner &&
        !intel.reservation &&
        intel.hasController;
    }).sort((a, b) => {
      const first = intelMap[a] || {};
      const second = intelMap[b] || {};
      if ((Number(second.sources) || 0) !== (Number(first.sources) || 0)) {
        return (Number(second.sources) || 0) - (Number(first.sources) || 0);
      }
      return (Number(second.scannedAt) || 0) - (Number(first.scannedAt) || 0);
    });

    const prospectCount = document.getElementById('intel-room-count');
    if (prospectCount) prospectCount.textContent = `${prospectNames.length} CANDIDATES`;
    const prospectGrid = document.getElementById('shard-prospect-grid');
    if (prospectGrid) {
      prospectGrid.innerHTML = prospectNames.length
        ? prospectNames.map((roomName) => {
          const intel = intelMap[roomName] || {};
          const age = Math.max(0, (Number(data.tick) || 0) - (Number(intel.scannedAt) || 0));
          const hostiles = Number(intel.hostiles) || 0;
          const isStale = age > 5000;
          const claimAction = hostiles
            ? '<span class="shard-warning">HOSTILES PRESENT · CLAIM NOT ADVISED</span>'
            : `<button class="btn btn-cyan" onclick="ExpansionRenderer.claimRoom('${roomName}')">SET CLAIM TARGET</button>`;
          return `
            <article class="shard-intel-card">
              <div class="shard-room-card-head">
                <div><span class="shard-node-label">NEUTRAL CONTROLLER</span><h3>${this.escape(roomName)}</h3></div>
                <span class="shard-led ${isStale ? 'led-stale' : 'led-live'}">${isStale ? 'STALE' : 'SCOUTED'}</span>
              </div>
              <div class="shard-metric-grid">
                <div><span>SOURCES</span><b>${Number(intel.sources) || 0}</b></div>
                <div><span>HOSTILES</span><b class="${hostiles ? 'shard-danger' : 'shard-ok'}">${hostiles}</b></div>
                <div><span>SWAMP</span><b>${Number(intel.swampTiles) || 0}</b></div>
              </div>
              <div class="shard-intel-foot"><span>SCANNED ${age.toLocaleString()}T AGO</span>${claimAction}</div>
            </article>`;
        }).join('')
        : '<div class="shard-empty">No neutral controller rooms available in current intel.</div>';
    }

    const outpostStatus = document.getElementById('remote-ops-status');
    if (outpostStatus) outpostStatus.textContent = `${remoteNames.length} ACTIVE OUTPOST${remoteNames.length === 1 ? '' : 'S'}`;
    const outpostGrid = document.getElementById('shard-outpost-grid');
    if (outpostGrid) {
      outpostGrid.innerHTML = remoteNames.length
        ? remoteNames.map((roomName) => {
          const config = remoteMap[roomName] || {};
          const intel = intelMap[roomName] || {};
          const hostiles = Number(intel.hostiles) || 0;
          const age = Math.max(0, (Number(data.tick) || 0) - (Number(intel.scannedAt) || 0));
          return `
            <article class="shard-intel-card">
              <div class="shard-room-card-head">
                <div><span class="shard-node-label">REMOTE MINE // ${config.reserve === false ? 'MINE ONLY' : 'RESERVE ON'}</span><h3>${this.escape(roomName)}</h3></div>
                <span class="shard-led ${hostiles ? 'led-alert' : 'led-live'}">${hostiles ? 'THREAT' : 'ACTIVE'}</span>
              </div>
              <div class="shard-metric-grid">
                <div><span>HOME ANCHOR</span><b>${this.escape(config.homeRoom || '—')}</b></div>
                <div><span>SOURCES</span><b>${Number(intel.sources) || 0}</b></div>
                <div><span>HOSTILES</span><b class="${hostiles ? 'shard-danger' : 'shard-ok'}">${hostiles}</b></div>
              </div>
              <div class="shard-intel-foot"><span>INTEL ${intel.scannedAt ? `${age.toLocaleString()}T OLD` : 'PENDING'}</span><button class="btn btn-danger" onclick="ExpansionRenderer.removeRemoteMine('${roomName}')">STOP OUTPOST</button></div>
            </article>`;
        }).join('')
        : '<div class="shard-empty">No mining outposts configured. Add a remote room above to dispatch mining and hauling units.</div>';
    }

    const hostileNames = Object.keys(intelMap).filter((roomName) => {
      const intel = intelMap[roomName] || {};
      return this.validRoom(roomName) &&
        !ownedRooms[roomName] &&
        (Boolean(intel.owner) || (Number(intel.hostiles) || 0) > 0);
    }).sort((a, b) => {
      const first = intelMap[a] || {};
      const second = intelMap[b] || {};
      const threatDelta = (Number(second.hostiles) || 0) - (Number(first.hostiles) || 0);
      if (threatDelta) return threatDelta;
      return a.localeCompare(b);
    });
    const hostileCount = document.getElementById('shard-hostile-count');
    if (hostileCount) hostileCount.textContent = `${hostileNames.length} TARGET${hostileNames.length === 1 ? '' : 'S'}`;
    const hostileGrid = document.getElementById('shard-hostile-grid');
    if (hostileGrid) {
      hostileGrid.innerHTML = hostileNames.length
        ? hostileNames.map((roomName) => {
          const intel = intelMap[roomName] || {};
          const hostiles = Number(intel.hostiles) || 0;
          const age = Math.max(0, (Number(data.tick) || 0) - (Number(intel.scannedAt) || 0));
          return `
            <article class="shard-intel-card shard-hostile-card">
              <div class="shard-room-card-head">
                <div><span class="shard-node-label">HOSTILE CONTACT // ${this.escape(intel.owner || 'UNCLAIMED')}</span><h3>${this.escape(roomName)}</h3></div>
                <span class="shard-led led-alert">${hostiles} HOSTILE${hostiles === 1 ? '' : 'S'}</span>
              </div>
              <div class="shard-metric-grid">
                <div><span>OWNER</span><b>${this.escape(intel.owner || 'NONE')}</b></div>
                <div><span>SOURCES</span><b>${Number(intel.sources) || 0}</b></div>
                <div><span>SAFE MODE</span><b>${Number(intel.safeMode) > age ? `${(Number(intel.safeMode) - age).toLocaleString()}T` : 'OFF'}</b></div>
              </div>
              <div class="shard-intel-foot">
                <span>INTEL ${age.toLocaleString()}T OLD</span>
                <div class="shard-action-strip">
                  <button class="btn btn-danger" onclick="ExpansionRenderer.setStrikeTarget('${roomName}')">SET STRIKE</button>
                  <button class="btn btn-cyan" onclick="ScreepsControls.raidRoom('${roomName}')">THIEF RAID</button>
                  <button class="btn btn-cyan" onclick="ScreepsControls.hunterRaidRoom('${roomName}')">HUNTER</button>
                  ${intel.owner ? `<button class="btn btn-amber" onclick="ScreepsControls.tankDrainRoom('${roomName}')">TANK DRAIN</button>` : ''}
                </div>
              </div>
            </article>`;
        }).join('')
        : '<div class="shard-empty">No hostile rooms or hostile creeps in current scout intel.</div>';
    }
  },

  setStrikeTarget(roomName) {
    if (!this.validRoom(roomName)) return;
    const input = document.getElementById('attack-input');
    if (input) input.value = roomName;
    if (window.ScreepsControls) window.ScreepsControls.setAttackRoom();
  }
};
