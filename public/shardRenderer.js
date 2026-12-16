window.ShardRenderer = {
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

  switchView(viewName, updateUrl = true) {
    document.querySelectorAll('.shard-subview').forEach((view) => {
      const active = view.id === `shard-view-${viewName}`;
      view.classList.toggle('active', active);
      view.hidden = !active;
    });
    document.querySelectorAll('.shard-subtab-btn').forEach((button) => {
      const active = button.dataset.view === viewName;
      button.classList.toggle('active', active);
      button.setAttribute('aria-selected', String(active));
    });
    if (updateUrl && window.ScreepsApp) window.ScreepsApp.switchShardView(viewName);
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
    if (!data) return;

    const ownedRooms = data.rooms || {};
    const shardRooms = data.shardRooms || {};
    const telemetryRooms = Object.keys(shardRooms).length > 0
      ? shardRooms
      : Object.fromEntries(Object.entries(ownedRooms).map(([roomName, room]) => {
        const topology = room.topology || {};
        const sumEnergy = (structures) => Array.isArray(structures)
          ? structures.reduce((sum, structure) => sum + (Number(structure.energy) || 0), 0)
          : 0;
        const storageEnergy = Number(room.storage && room.storage.energy) || 0;
        const terminalEnergy = Number(room.terminal && room.terminal.energy) || 0;
        const linkEnergy = sumEnergy(topology.links);
        const storedEnergy = storageEnergy + terminalEnergy + linkEnergy +
          sumEnergy(topology.containers) + sumEnergy(topology.spawns) + sumEnergy(topology.towers);

        return [roomName, Object.assign({}, room, {
          owned: true,
          visible: true,
          storageEnergy,
          terminalEnergy,
          linkEnergy,
          storedEnergy,
          creepsByRole: room.creepsCount || {},
          structureCounts: Object.assign({}, room.structureCounts, {
            terminal: room.terminal ? 1 : 0
          }),
          sources: (topology.sources || []).length
        })];
      }));

    const roomNames = Object.keys(telemetryRooms)
      .filter((roomName) => (telemetryRooms[roomName] || {}).owned || ownedRooms[roomName])
      .sort((a, b) => a.localeCompare(b));

    let totalEnergy = 0;
    let totalCreeps = 0;
    let liveCount = 0;
    const cards = roomNames.map((roomName) => {
      const room = telemetryRooms[roomName] || {};
      const safeName = this.escape(roomName);
      const energyCapacity = Number(room.energyCapacity) || 0;
      const energyAvailable = Number(room.energyAvailable) || 0;
      const energyPercent = energyCapacity > 0
        ? Math.min(100, Math.round((energyAvailable / energyCapacity) * 100))
        : 0;
      const creepCount = Object.values(room.creepsByRole || {})
        .reduce((sum, count) => sum + (Number(count) || 0), 0);
      const hostileCount = Array.isArray(room.hostiles)
        ? room.hostiles.length
        : Number(room.hostiles) || 0;
      const roles = Object.entries(room.creepsByRole || {})
        .filter(([, count]) => Number(count) > 0)
        .map(([role, count]) => `<span>${this.escape(role)} <b>${Number(count)}</b></span>`)
        .join('') || '<span class="shard-muted">NO CREEP TELEMETRY</span>';
      const freshness = room.visible ? 'LIVE' : 'STALE';
      const routeCount = [
        ...(data.serverLogistics && data.serverLogistics[roomName] &&
          Array.isArray(data.serverLogistics[roomName].haulRoutes)
          ? data.serverLogistics[roomName].haulRoutes
          : []),
        ...(data.manualEnergyRoutes && Array.isArray(data.manualEnergyRoutes[roomName])
          ? data.manualEnergyRoutes[roomName]
          : [])
      ].length;
      const orderCount = (data.manualTerminalOrders || []).filter(
        (order) => order && order.fromRoom === roomName
      ).length;
      totalEnergy += Number(room.storedEnergy) || 0;
      totalCreeps += creepCount;
      if (room.visible) liveCount += 1;

      const sourceButton = `<button class="btn btn-cyan" onclick="ShardRenderer.selectRoomRoute('${safeName}', 'source')">SOURCE</button>`;
      const destinationButton = `<button class="btn btn-amber" onclick="ShardRenderer.selectRoomRoute('${safeName}', 'destination')">DESTINATION</button>`;
      return `
        <article class="shard-room-card ${room.visible ? '' : 'is-stale'}">
          <div class="shard-room-card-head">
            <div>
              <span class="shard-node-label">COLONY NODE // RCL ${Number(room.rcl) || '?'}</span>
              <h3>${safeName}</h3>
            </div>
            <span class="shard-led ${room.visible ? 'led-live' : 'led-stale'}" title="${freshness}">${freshness}</span>
          </div>
          <div class="shard-energy-readout">
            <div><span>SPAWN ENERGY</span><strong>${energyAvailable.toLocaleString()} <small>/ ${energyCapacity.toLocaleString()}</small></strong></div>
            <span class="shard-energy-percent">${energyPercent}%</span>
          </div>
          <div class="shard-energy-track"><span style="width:${energyPercent}%"></span></div>
          <div class="shard-metric-grid">
            <div><span>STORED</span><b>${(Number(room.storedEnergy) || 0).toLocaleString()}</b><small>Storage ${ (Number(room.storageEnergy) || 0).toLocaleString() } · Term ${ (Number(room.terminalEnergy) || 0).toLocaleString() } · Link ${ (Number(room.linkEnergy) || 0).toLocaleString() }</small></div>
            <div><span>WORKFORCE</span><b>${creepCount}</b><small>${room.sources || 0} sources · ${room.constructionSites || 0} sites</small></div>
            <div><span>THREATS</span><b class="${hostileCount ? 'shard-danger' : 'shard-ok'}">${hostileCount}</b><small>${routeCount} energy routes · ${orderCount} terminal orders</small></div>
          </div>
          <div class="shard-role-strip">${roles}</div>
          <div class="shard-room-card-foot">
            <span>${room.ticksToDowngrade ? `DOWNGRADE ${Number(room.ticksToDowngrade).toLocaleString()}T` : 'CONTROLLER STABLE'}</span>
            <div>${sourceButton}${destinationButton}</div>
          </div>
        </article>`;
    });

    const grid = document.getElementById('shard-colony-grid');
    if (grid) {
      grid.innerHTML = cards.length
        ? cards.join('')
        : '<div class="shard-empty">No colonized rooms are present in the current shard telemetry.</div>';
    }

    const status = document.getElementById('shard-room-status');
    if (status) {
      status.textContent = `${liveCount} LIVE / ${roomNames.length} COLONIES · TICK ${Number(data.tick || 0).toLocaleString()}`;
      status.className = `shard-live-status ${liveCount ? 'status-live' : 'status-warn'}`;
    }
    const ownedEl = document.getElementById('shard-owned-count');
    if (ownedEl) ownedEl.textContent = roomNames.length.toLocaleString();
    const energyEl = document.getElementById('shard-energy-total');
    if (energyEl) energyEl.textContent = totalEnergy.toLocaleString();
    const creepEl = document.getElementById('shard-creep-total');
    if (creepEl) creepEl.textContent = totalCreeps.toLocaleString();
    const hostileEl = document.getElementById('shard-hostile-total');
    const intel = data.roomIntel || {};
    const hostileTargets = Object.keys(intel).filter((roomName) => {
      const entry = intel[roomName] || {};
      return !ownedRooms[roomName] && (entry.owner || Number(entry.hostiles) > 0);
    }).length;
    if (hostileEl) hostileEl.textContent = hostileTargets.toLocaleString();

    if (window.CollabRenderer) window.CollabRenderer.render(data);

    const selectedRoom = window.ScreepsApp && window.ScreepsApp.selectedRoom;
    for (const id of ['shard-energy-from', 'shard-creep-from', 'shard-resource-from']) {
      const input = document.getElementById(id);
      if (input && !input.value && selectedRoom) input.value = selectedRoom;
    }
  },

  selectRoomRoute(roomName, direction) {
    if (!this.validRoom(roomName)) return;
    const side = direction === 'source' ? 'from' : 'to';
    for (const type of ['energy', 'creep', 'resource']) {
      const input = document.getElementById(`shard-${type}-${side}`);
      if (input) input.value = roomName;
    }
    const panel = document.getElementById('shard-command-status');
    if (panel) {
      panel.textContent = `${roomName} selected as ${direction}`;
      panel.style.color = 'var(--cyan)';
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
    const data = window.ScreepsApp && window.ScreepsApp.latestData
      ? window.ScreepsApp.latestData
      : {};
    const shardRooms = data.shardRooms || {};
    const ownedRooms = data.rooms || {};
    const hasOwnedTerminal = (roomName) => {
      const room = shardRooms[roomName] || ownedRooms[roomName];
      return Boolean(
        room &&
        (room.owned || ownedRooms[roomName]) &&
        ((room.structureCounts && room.structureCounts.terminal) || room.terminal)
      );
    };

    if (!this.validRoom(from) || !this.validRoom(to) || from === to ||
        !/^[A-Za-z][A-Za-z0-9_]{0,20}$/.test(resource) ||
        !Number.isSafeInteger(amount) || amount <= 0) {
      this.setStatus('Enter valid rooms, a resource type, and a positive whole amount', true);
      return;
    }
    if (!hasOwnedTerminal(from) || !hasOwnedTerminal(to)) {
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
