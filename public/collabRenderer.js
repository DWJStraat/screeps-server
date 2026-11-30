window.CollabRenderer = {
  render(data) {
    const tbody = document.getElementById('collab-ops-tbody');
    const statusEl = document.getElementById('collab-ops-status');
    if (!tbody) return;

    const logistics = (data && data.serverLogistics) || {};
    const reassignments = (data && data.creepReassignments) || {};
    const rooms = (data && data.rooms) || {};
    const rows = [];

    // 1. Inter-room energy haul routes & defense reinforcements from Memory.serverLogistics
    for (const originRoom of Object.keys(logistics)) {
      const entry = logistics[originRoom] || {};
      const haulRoutes = Array.isArray(entry.haulRoutes) ? entry.haulRoutes : [];
      const defenseDispatches = Array.isArray(entry.defenseDispatches) ? entry.defenseDispatches : [];

      for (const route of haulRoutes) {
        const dest = route.targetRoom;
        const destStorage = rooms[dest] ? Number(rooms[dest].storage || 0).toLocaleString() : '?';
        rows.push(`
          <tr>
            <td><span style="color:var(--ok); font-weight:bold;">ENERGY HAUL</span></td>
            <td><strong>${originRoom}</strong></td>
            <td><strong style="color:var(--cyan)">${dest}</strong></td>
            <td>${route.count || 1} INTER-HAULER(S)</td>
            <td style="color:var(--muted)">Dest Storage: ${destStorage} E</td>
          </tr>
        `);
      }

      for (const def of defenseDispatches) {
        rows.push(`
          <tr>
            <td><span style="color:var(--danger); font-weight:bold;">DEFENSE ASSIST</span></td>
            <td><strong>${originRoom}</strong></td>
            <td><strong style="color:var(--amber)">${def.targetRoom}</strong></td>
            <td>${def.count || 1} GUARD REINFORCEMENT(S)</td>
            <td style="color:var(--danger)">HOSTILE RESPONSE</td>
          </tr>
        `);
      }
    }

    // 2. Active in-transit creep reassignments (either queued in Memory.creepReassignments or en route with targetRoom)
    const seenCreeps = new Set();

    for (const creepName of Object.keys(reassignments)) {
      const destRoom = reassignments[creepName];
      seenCreeps.add(creepName);
      rows.push(`
        <tr>
          <td><span style="color:var(--amber); font-weight:bold;">SURPLUS MIGRATION</span></td>
          <td>QUEUED</td>
          <td><strong style="color:var(--cyan)">${destRoom}</strong></td>
          <td>${creepName}</td>
          <td style="color:var(--amber)">DISPATCHING</td>
        </tr>
      `);
    }

    for (const rn of Object.keys(rooms)) {
      const creeps = (rooms[rn].topology && rooms[rn].topology.creeps) || [];
      for (const c of creeps) {
        if (seenCreeps.has(c.name)) continue;
        if (c.role === 'inter_hauler' || (c.targetRoom && c.targetRoom !== rn)) {
          rows.push(`
            <tr>
              <td><span style="color:var(--cyan); font-weight:bold;">IN TRANSIT (${c.role.toUpperCase()})</span></td>
              <td><strong>${rn}</strong></td>
              <td><strong style="color:var(--cyan)">${c.targetRoom || '—'}</strong></td>
              <td>${c.name} (TTL ${c.ttl || '?'})</td>
              <td style="color:var(--ok)">EN ROUTE</td>
            </tr>
          `);
        }
      }
    }

    if (statusEl) {
      statusEl.textContent = `${rows.length} ACTIVE ROUTES`;
      statusEl.style.color = rows.length > 0 ? 'var(--ok)' : 'var(--muted)';
    }

    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" style="color:var(--muted); text-align:center;">All colonies balanced — no active inter-room energy transfers or creep migrations.</td></tr>';
    } else {
      tbody.innerHTML = rows.join('');
    }
  }
};
