window.ShardRenderer = {
  roomNames: new Set(),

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

  setRoom(field, roomName) {
    if (!this.validRoom(roomName)) return;
    const input = document.getElementById(`shard-${field}`);
    if (input) input.value = roomName.toUpperCase();
  },

  setStatus(message, isError = false) {
    const status = document.getElementById('shard-command-status');
    if (status) {
      status.textContent = message;
      status.style.color = isError ? 'var(--danger)' : 'var(--ok)';
    }
  },

  roomInput(id) {
    const input = document.getElementById(id);
    return input ? input.value.trim().toUpperCase() : '';
  },

  inputCount(id) {
    const input = document.getElementById(id);
    return input ? Math.max(1, Math.min(5, Math.floor(Number(input.value) || 1))) : 1;
  },

  send(expression, message) {
    if (!window.ScreepsControls) {
      this.setStatus('Control channel is unavailable', true);
      return;
    }
    window.ScreepsControls.sendCmd(expression);
    this.setStatus(message);
  },

  render(data) {
    const tbody = document.getElementById('shard-room-tbody');
    if (!tbody) return;

    const rooms = Object.assign({}, data && data.shardRooms || {});
    const intel = data && data.roomIntel || {};
    for (const roomName of Object.keys(intel)) {
      if (rooms[roomName]) continue;
      const entry = intel[roomName] || {};
      rooms[roomName] = {
        visible: false,
        lastSeen: entry.scannedAt,
        owner: entry.owner,
        reservation: entry.reservation,
        rcl: null,
        hostiles: new Array(Number(entry.hostiles) || 0),
        sources: entry.sources,
        constructionSites: null,
        structureCounts: {},
        creepsByRole: {},
        resources: {},
        minerals: []
      };
    }

    const roomNames = Object.keys(rooms).sort((a, b) => {
      const roomA = rooms[a] || {};
      const roomB = rooms[b] || {};
      if (Boolean(roomA.visible) !== Boolean(roomB.visible)) return roomA.visible ? -1 : 1;
      if (Boolean(roomA.owned) !== Boolean(roomB.owned)) return roomA.owned ? -1 : 1;
      return a.localeCompare(b);
    });
    this.roomNames = new Set(roomNames);

    const rows = roomNames.map((roomName) => {
      const room = rooms[roomName] || {};
      const roleSummary = Object.entries(room.creepsByRole || {})
        .filter(([, count]) => Number(count) > 0)
        .map(([role, count]) => `${this.escape(role)} ${Number(count)}`)
        .join(', ') || '—';
      const creepDetails = (room.creeps || [])
        .filter((creep) => creep.my)
        .map((creep) => `${creep.name} (${creep.role}, TTL ${creep.ttl || '?'})`)
        .join('\n');
      const hostileCount = Array.isArray(room.hostiles)
        ? room.hostiles.length
        : Number(room.hostiles) || 0;
      const hostileDetails = Array.isArray(room.hostiles)
        ? room.hostiles.map((creep) => `${creep.name} (${creep.owner || 'unknown'})`).join('\n')
        : '';
      const resources = Object.entries(room.resources || {})
        .filter(([resource, amount]) => resource !== 'energy' && Number(amount) > 0)
        .sort((a, b) => Number(b[1]) - Number(a[1]))
        .slice(0, 3)
        .map(([resource, amount]) => `${this.escape(resource)} ${Number(amount).toLocaleString()}`)
        .join('<br>') || '—';
      const structureSummary = Object.entries(room.structureCounts || {})
        .filter(([, count]) => Number(count) > 0)
        .sort((a, b) => Number(b[1]) - Number(a[1]))
        .slice(0, 4)
        .map(([type, count]) => `${this.escape(type)} ${Number(count)}`)
        .join(', ') || '—';
      const routes = [];
      const autoEnergyRoutes = data.serverLogistics && data.serverLogistics[roomName]
        ? data.serverLogistics[roomName].haulRoutes
        : [];
      const energyRoutes = [
        ...(Array.isArray(autoEnergyRoutes) ? autoEnergyRoutes : []),
        ...(data.manualEnergyRoutes && Array.isArray(data.manualEnergyRoutes[roomName])
          ? data.manualEnergyRoutes[roomName]
          : [])
      ];
      for (const route of energyRoutes) {
        routes.push(`E→${this.escape(route.targetRoom)} (${Number(route.count) || 1})`);
      }
      const terminalOrders = (data.manualTerminalOrders || []).filter(
        (order) => order && order.fromRoom === roomName
      );
      if (terminalOrders.length) routes.push(`${terminalOrders.length} terminal order(s)`);
      const travelling = (room.creeps || []).filter(
        (creep) => creep.homeRoom === roomName && creep.targetRoom && creep.targetRoom !== roomName
      );
      if (travelling.length) routes.push(`${travelling.length} creep(s) en route`);
      const minerals = (room.minerals || [])
        .map((mineral) => `${this.escape(mineral.resourceType)} ${Number(mineral.amount || 0).toLocaleString()}`)
        .join(', ');
      const terminalResources = Object.entries(room.terminalResources || {})
        .filter(([resource, amount]) => resource !== 'energy' && Number(amount) > 0)
        .map(([resource, amount]) => `${this.escape(resource)} ${Number(amount).toLocaleString()}`)
        .join(', ');
      const freshness = room.visible
        ? 'LIVE'
        : Number.isFinite(Number(room.lastSeen))
          ? `${Math.max(0, (Number(data.tick) || 0) - Number(room.lastSeen))}t stale`
          : 'SCOUT INTEL';
      const energyAvailable = room.visible
        ? `${Number(room.energyAvailable || 0).toLocaleString()} / ${Number(room.energyCapacity || 0).toLocaleString()}`
        : '—';
      const destinationButton = this.validRoom(roomName)
        ? `<button class="btn btn-cyan" style="padding:3px 6px" onclick="ShardRenderer.setRoom('energy-from','${roomName}'); ShardRenderer.setRoom('creep-from','${roomName}'); ShardRenderer.setRoom('resource-from','${roomName}')">FROM</button> <button class="btn btn-amber" style="padding:3px 6px" onclick="ShardRenderer.setRoom('energy-to','${roomName}'); ShardRenderer.setRoom('creep-to','${roomName}'); ShardRenderer.setRoom('resource-to','${roomName}')">TO</button>`
        : '';

      return `<tr>
        <td><strong>${this.escape(roomName)}</strong>${room.owned ? ' <span style="color:var(--ok)">OWN</span>' : ''}</td>
        <td>${this.escape(room.owner || (room.reservation ? `Reserved: ${room.reservation}` : 'Unowned'))}${room.rcl ? ` / RCL ${Number(room.rcl)}` : ''}${room.ticksToDowngrade ? `<br><span style="color:var(--muted)">Downgrade ${Number(room.ticksToDowngrade).toLocaleString()}t</span>` : ''}</td>
        <td>${energyAvailable}</td>
        <td>${room.visible ? `${Number(room.storedEnergy || 0).toLocaleString()}<br><span style="color:var(--muted)">Storage ${Number(room.storageEnergy || 0).toLocaleString()} · Terminal ${Number(room.terminalEnergy || 0).toLocaleString()} · Links ${Number(room.linkEnergy || 0).toLocaleString()}</span>` : '—'}</td>
        <td title="${this.escape(creepDetails)}">${roleSummary}</td>
        <td title="${this.escape(hostileDetails)}" style="color:${hostileCount ? 'var(--danger)' : 'var(--muted)'}">${hostileCount}</td>
        <td>${room.visible ? Number(room.constructionSites || 0) : '—'} / ${Number(room.sources || 0)}</td>
        <td>${structureSummary}<br><span style="color:var(--muted)">${resources}${minerals ? `<br>Minerals: ${minerals}` : ''}${terminalResources ? `<br>Terminal: ${terminalResources}` : ''}</span></td>
        <td style="color:${room.visible ? 'var(--ok)' : 'var(--amber)'}">${freshness}</td>
        <td style="white-space:nowrap">${routes.join('<br>') || '—'}<br>${destinationButton}</td>
      </tr>`;
    });

    tbody.innerHTML = rows.length
      ? rows.join('')
      : '<tr><td colspan="10" style="color:var(--muted); text-align:center;">No visible rooms or scouting intel yet.</td></tr>';

    const status = document.getElementById('shard-room-status');
    if (status) {
      const liveCount = roomNames.filter((roomName) => rooms[roomName].visible).length;
      status.textContent = `${liveCount} LIVE / ${roomNames.length} KNOWN ROOMS · TICK ${Number(data.tick || 0).toLocaleString()}`;
      status.style.color = liveCount ? 'var(--ok)' : 'var(--amber)';
    }

    const selectedRoom = window.ScreepsApp && window.ScreepsApp.selectedRoom;
    for (const id of ['shard-energy-from', 'shard-creep-from', 'shard-resource-from']) {
      const input = document.getElementById(id);
      if (input && !input.value && selectedRoom) input.value = selectedRoom;
    }
  },

  dispatchEnergy() {
    const from = this.roomInput('shard-energy-from');
    const to = this.roomInput('shard-energy-to');
    const count = this.inputCount('shard-energy-count');
    if (!this.validRoom(from) || !this.validRoom(to) || from === to) {
      this.setStatus('Choose different valid donor and recipient rooms', true);
      return;
    }
    this.send(
      `Memory.manualEnergyRoutes = Memory.manualEnergyRoutes || {}; Memory.manualEnergyRoutes['${from}'] = (Memory.manualEnergyRoutes['${from}'] || []).filter(route => route.targetRoom !== '${to}'); Memory.manualEnergyRoutes['${from}'].push({ targetRoom: '${to}', count: ${count} });`,
      `Queued ${count} energy hauler(s): ${from} → ${to}`
    );
  },

  cancelEnergy() {
    const from = this.roomInput('shard-energy-from');
    const to = this.roomInput('shard-energy-to');
    if (!this.validRoom(from)) {
      this.setStatus('Choose a valid donor room', true);
      return;
    }
    const filter = this.validRoom(to)
      ? `route.targetRoom !== '${to}'`
      : 'false';
    const clearCreeps = this.validRoom(to)
      ? `for (const name in Game.creeps) { const creep = Game.creeps[name]; if (creep.memory.role === 'inter_hauler' && creep.memory.manualEnergyRoute && creep.memory.homeRoom === '${from}' && creep.memory.targetRoom === '${to}') { delete creep.memory.targetRoom; delete creep.memory.manualEnergyRoute; } }`
      : '';
    this.send(
      `if (Memory.manualEnergyRoutes && Memory.manualEnergyRoutes['${from}']) { Memory.manualEnergyRoutes['${from}'] = Memory.manualEnergyRoutes['${from}'].filter(route => ${filter}); } ${clearCreeps}`,
      `Cancelled manual energy route${this.validRoom(to) ? ` to ${to}` : `s from ${from}`}`
    );
  },

  dispatchCreeps() {
    const from = this.roomInput('shard-creep-from');
    const to = this.roomInput('shard-creep-to');
    const roleInput = document.getElementById('shard-creep-role');
    const role = roleInput ? roleInput.value : '';
    const allowedRoles = ['harvester', 'carrier', 'builder', 'upgrader', 'guard'];
    const count = this.inputCount('shard-creep-count');
    if (!this.validRoom(from) || !this.validRoom(to) || from === to || !allowedRoles.includes(role)) {
      this.setStatus('Choose valid source/destination rooms and a supported role', true);
      return;
    }
    this.send(
      `Memory.manualCreepReassignments = Memory.manualCreepReassignments || {}; const candidates = Object.values(Game.creeps).filter(creep => creep.room.name === '${from}' && creep.memory.role === '${role}' && !creep.spawning && !creep.memory.serverAssignedTarget && !creep.memory.manualAssignedTarget && (creep.ticksToLive || 1500) > 200).sort((a, b) => (b.ticksToLive || 1500) - (a.ticksToLive || 1500)).slice(0, ${count}); for (const creep of candidates) { creep.memory.manualOriginalHomeRoom = '${from}'; creep.memory.manualAssignedTarget = '${to}'; Memory.manualCreepReassignments[creep.name] = '${to}'; }`,
      `Queued up to ${count} ${role} reassignment(s): ${from} → ${to}`
    );
  },

  cancelCreeps() {
    const from = this.roomInput('shard-creep-from');
    const to = this.roomInput('shard-creep-to');
    if (!this.validRoom(from)) {
      this.setStatus('Choose a valid source room', true);
      return;
    }
    const condition = this.validRoom(to)
      ? `creep.memory.manualAssignedTarget === '${to}'`
      : 'true';
    this.send(
      `Memory.manualCreepReassignments = Memory.manualCreepReassignments || {}; for (const name in Game.creeps) { const creep = Game.creeps[name]; if (creep.memory.manualOriginalHomeRoom === '${from}' && ${condition}) { delete Memory.manualCreepReassignments[name]; delete creep.memory.manualAssignedTarget; delete creep.memory.manualOriginalHomeRoom; } }`,
      `Cancelled manual creep reassignment${this.validRoom(to) ? ` to ${to}` : `s from ${from}`}`
    );
  },

  dispatchResource() {
    const from = this.roomInput('shard-resource-from');
    const to = this.roomInput('shard-resource-to');
    const resourceInput = document.getElementById('shard-resource-type');
    const amountInput = document.getElementById('shard-resource-amount');
    const resource = resourceInput ? resourceInput.value.trim() : '';
    const amount = amountInput ? Math.floor(Number(amountInput.value)) : 0;
    const rooms = window.ScreepsApp && window.ScreepsApp.latestData
      ? window.ScreepsApp.latestData.shardRooms || {}
      : {};

    if (!this.validRoom(from) || !this.validRoom(to) || from === to ||
        !/^[A-Za-z][A-Za-z0-9_]{0,20}$/.test(resource) ||
        !Number.isSafeInteger(amount) || amount <= 0) {
      this.setStatus('Enter valid rooms, a resource type, and a positive whole amount', true);
      return;
    }
    if (!rooms[from] || !rooms[from].owned || !(rooms[from].structureCounts || {}).terminal ||
        !rooms[to] || !rooms[to].owned || !(rooms[to].structureCounts || {}).terminal) {
      this.setStatus('Both rooms must be owned and have a visible terminal', true);
      return;
    }

    this.send(
      `Memory.manualTerminalOrders = Memory.manualTerminalOrders || []; Memory.manualTerminalOrders.push({ fromRoom: '${from}', toRoom: '${to}', resourceType: '${resource}', amount: ${amount}, createdAt: Game.time });`,
      `Queued ${amount.toLocaleString()} ${resource}: ${from} → ${to}`
    );
  },

  cancelResource() {
    const from = this.roomInput('shard-resource-from');
    const to = this.roomInput('shard-resource-to');
    const resourceInput = document.getElementById('shard-resource-type');
    const resource = resourceInput ? resourceInput.value.trim() : '';
    if (!this.validRoom(from)) {
      this.setStatus('Choose a valid donor room', true);
      return;
    }
    const conditions = [`order.fromRoom !== '${from}'`];
    if (this.validRoom(to)) conditions.push(`order.toRoom !== '${to}'`);
    if (/^[A-Za-z][A-Za-z0-9_]{0,20}$/.test(resource)) {
      conditions.push(`order.resourceType !== '${resource}'`);
    }
    this.send(
      `if (Array.isArray(Memory.manualTerminalOrders)) { Memory.manualTerminalOrders = Memory.manualTerminalOrders.filter(order => ${conditions.join(' || ')}); }`,
      `Cancelled matching queued terminal transfer(s) from ${from}`
    );
  }
};
