window.SpawnerRenderer = {
  ROLE_LABELS: {
    static_miner: 'static_miner',
    carrier: 'carrier',
    harvester: 'backup_logistics',
    upgrader: 'upgrader',
    builder: 'builder',
    remote_miner: 'remote_miner',
    remote_carrier: 'remote_carrier',
    reserver: 'reserver',
    conquer: 'conquer',
    guard: 'guard (def)',
    tank: 'tank (drain)',
    attacker: 'attacker (off)',
    hunter: 'hunter (ranged)',
    thief: 'thief (raid)',
    scout: 'scout'
  },

  render(r) {
    if (!r) return;

    const energyAvail = r.energyAvailable || 0;
    const energyCap = r.energyCapacity || 0;
    const statusEl = document.getElementById('spawn-energy-status');
    if (statusEl) {
      statusEl.textContent = `ROOM ENERGY: ${energyAvail} / ${energyCap}`;
    }

    const spawns = (r.topology && r.topology.spawns) || new Array(0);
    const spawnsGrid = document.getElementById('active-spawns-grid');
    if (spawnsGrid) {
      if (spawns.length === 0) {
        spawnsGrid.innerHTML = '<div class="control-box" style="color:var(--muted)">No spawns detected in this sector.</div>';
      } else {
        spawnsGrid.innerHTML = spawns.map((sp) => {
          if (sp.spawning) {
            const total = sp.spawning.total || 1;
            const done = Math.max(0, total - sp.spawning.remaining);
            const pct = Math.min(100, Math.round((done / total) * 100));
            const label = this.ROLE_LABELS[sp.spawning.role] || sp.spawning.role;

            return `
              <div class="control-box" style="border-left: 3px solid var(--ok);">
                <div style="display:flex; justify-content:space-between; margin-bottom:6px;">
                  <strong style="color:var(--ok)">${sp.name} [${sp.x}, ${sp.y}]</strong>
                  <span style="color:var(--cyan); font-weight:bold;">FABRICATING: ${label.toUpperCase()}</span>
                </div>
                <div style="font-size:11px; color:var(--muted); margin-bottom:6px;">
                  Unit: <span style="color:var(--text)">${sp.spawning.name}</span> | Remaining: <strong>${sp.spawning.remaining}t</strong> / ${total}t (${pct}%)
                </div>
                <div style="width:100%; height:8px; background:#0a0d12; border:1px solid #222d3d; border-radius:2px; overflow:hidden;">
                  <div style="width:${pct}%; height:100%; background:var(--ok); transition:width 0.3s;"></div>
                </div>
              </div>
            `;
          }

          return `
            <div class="control-box" style="border-left: 3px solid var(--muted);">
              <div style="display:flex; justify-content:space-between; margin-bottom:4px;">
                <strong>${sp.name} [${sp.x}, ${sp.y}]</strong>
                <span style="color:var(--muted);">IDLE // STANDBY</span>
              </div>
              <div style="font-size:11px; color:var(--muted);">
                Local Store: ${sp.energy} / ${sp.capacity} energy
              </div>
            </div>
          `;
        }).join('');
      }
    }

    const manualQueue = Array.isArray(r.manualSpawnQueue) ? r.manualSpawnQueue : new Array(0);
    const manualCountEl = document.getElementById('manual-queue-count');
    const manualTbody = document.getElementById('manual-queue-tbody');
    if (manualCountEl) manualCountEl.textContent = `${manualQueue.length} QUEUED`;
    if (manualTbody) {
      if (manualQueue.length === 0) {
        manualTbody.innerHTML = '<tr><td colspan="6" style="color:var(--muted); text-align:center;">No manual orders queued. Use PLC Actuator Controls to add presets.</td></tr>';
      } else {
        manualTbody.innerHTML = manualQueue.map((item, idx) => {
          const budget = item.energy || energyCap;
          const ready = energyAvail >= Math.min(energyCap, budget);
          const roleLabel = this.ROLE_LABELS[item.role] || item.role;

          return `
            <tr>
              <td><strong>#${idx + 1}</strong></td>
              <td style="color:var(--cyan); font-weight:bold;">${roleLabel}</td>
              <td>${budget} E</td>
              <td>${item.roomName || 'ANY'}</td>
              <td style="color:${ready ? 'var(--ok)' : 'var(--amber)'}">
                ${ready ? 'READY TO SPAWN' : `WAITING ENERGY (${energyAvail}/${Math.min(energyCap, budget)})`}
              </td>
              <td>
                <button class="btn btn-danger" onclick="ScreepsControls.removeQueueItem(${item.queueIndex})">CANCEL</button>
              </td>
            </tr>
          `;
        }).join('');
      }
    }

    const autoQueue = Array.isArray(r.autoSpawnQueue) ? r.autoSpawnQueue : new Array(0);
    const autoCountEl = document.getElementById('auto-queue-count');
    const autoTbody = document.getElementById('auto-queue-tbody');
    if (autoCountEl) autoCountEl.textContent = `${autoQueue.length} PENDING`;
    if (autoTbody) {
      if (autoQueue.length === 0) {
        autoTbody.innerHTML = '<tr><td colspan="5" style="color:var(--ok); text-align:center;">All colony role quotas satisfied — automatic spawner idle.</td></tr>';
      } else {
        autoTbody.innerHTML = autoQueue.map((item) => {
          const ready = energyAvail >= item.minEnergy;
          const roleLabel = this.ROLE_LABELS[item.role] || item.role;

          return `
            <tr>
              <td><strong>P${item.priority}</strong></td>
              <td style="color:var(--cyan); font-weight:bold;">${roleLabel}</td>
              <td>${item.reason}</td>
              <td>${item.minEnergy} E</td>
              <td style="color:${ready ? 'var(--ok)' : 'var(--amber)'}">
                ${ready ? 'NEXT IN LINE' : `ACCUMULATING (${energyAvail}/${item.minEnergy})`}
              </td>
            </tr>
          `;
        }).join('');
      }
    }
  }
};
