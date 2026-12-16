window.CollabRenderer = {
  escape(value) {
    return String(value === undefined || value === null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  },

  render(data) {
    const grid = document.getElementById('collab-ops-grid');
    const status = document.getElementById('collab-ops-status');
    if (!grid) return;

    const logistics = (data && data.serverLogistics) || {};
    const reassignments = (data && data.creepReassignments) || {};
    const rooms = (data && data.rooms) || {};
    const cards = [];

    const addCard = (type, origin, destination, detail, state) => {
      cards.push(`
        <article class="shard-intel-card">
          <div class="shard-room-card-head">
            <div><span class="shard-node-label">${this.escape(type)}</span><h3>${this.escape(origin)} → ${this.escape(destination)}</h3></div>
            <span class="shard-led led-live">${this.escape(state)}</span>
          </div>
          <div class="shard-intel-foot"><span>${this.escape(detail)}</span></div>
        </article>`);
    };

    for (const originRoom of Object.keys(logistics)) {
      const entry = logistics[originRoom] || {};
      for (const route of Array.isArray(entry.haulRoutes) ? entry.haulRoutes : []) {
        const destination = route.targetRoom || '—';
        const destinationStorage = rooms[destination]
          ? Number(rooms[destination].storage || 0).toLocaleString()
          : '?';
        addCard(
          'ENERGY HAUL',
          originRoom,
          destination,
          `${Number(route.count) || 1} inter-hauler(s) · recipient storage ${destinationStorage} E`,
          'ROUTED'
        );
      }
      for (const dispatch of Array.isArray(entry.defenseDispatches) ? entry.defenseDispatches : []) {
        addCard(
          'DEFENSE REINFORCEMENT',
          originRoom,
          dispatch.targetRoom || '—',
          `${Number(dispatch.count) || 1} guard reinforcement(s)`,
          'MOBILIZING'
        );
      }
    }

    const seenCreeps = new Set();
    for (const creepName of Object.keys(reassignments)) {
      seenCreeps.add(creepName);
      addCard('WORKFORCE REALLOCATION', 'QUEUED', reassignments[creepName], creepName, 'DISPATCHING');
    }
    for (const roomName of Object.keys(rooms)) {
      const creeps = (rooms[roomName].topology && rooms[roomName].topology.creeps) || [];
      for (const creep of creeps) {
        if (seenCreeps.has(creep.name)) continue;
        if (creep.role === 'inter_hauler' || (creep.targetRoom && creep.targetRoom !== roomName)) {
          addCard(
            `IN TRANSIT // ${(creep.role || 'UNIT').toUpperCase()}`,
            roomName,
            creep.targetRoom || '—',
            `${creep.name} · TTL ${creep.ttl || '?'}`,
            'EN ROUTE'
          );
        }
      }
    }

    if (status) {
      status.textContent = `${cards.length} ACTIVE ROUTE${cards.length === 1 ? '' : 'S'}`;
      status.className = `shard-panel-note ${cards.length ? 'status-live' : ''}`;
    }
    grid.innerHTML = cards.length
      ? cards.join('')
      : '<div class="shard-empty">All colonies balanced — no active energy routes or workforce transfers.</div>';
  }
};
