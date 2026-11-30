window.SpawnerTelemetry = {
  ROLE_LABELS: {
    static_miner: 'static_miner',
    carrier: 'carrier',
    harvester: 'backup_logistics',
    upgrader: 'upgrader',
    builder: 'builder',
    conquer: 'conquer',
    guard: 'guard'
  },

  render(data, roomName, r) {
    if (!r) return;

    const sectorEl = document.getElementById('spawner-sector-label');
    if (sectorEl) sectorEl.textContent = `SECTOR ${roomName}`;

    const spawns = (r.topology && r.topology.spawns) || new Array(0);
    const fullQueue = Array.isArray(data && data.spawnQueue) ? data.spawnQueue : new Array(0);
    const backlog = Array.isArray(r.autoBacklog) ? r.autoBacklog : new Array(0);

    // Update top tab badge
    const badgeEl = document.getElementById('tab-queue-badge');
    const totalPending = fullQueue.length + backlog.reduce((sum, b) => sum + (b.deficit || 0), 0);
    if (badgeEl) {
      badgeEl.textContent = totalPending > 0 ? `(${totalPending})` : '';
    }

    // 1. Summary KPI Cards
    const activeCount = spawns.filter(s => s.spawning).length;
    const activeSummaryEl = document.getElementById('spawner-active-summary');
    if (activeSummaryEl) {
      activeSummaryEl.textContent = `${activeCount} / ${spawns.length} FABRICATING`;
      activeSummaryEl.style.color = activeCount > 0 ? 'var(--ok)' : 'var(--cyan)';
    }

    const energyDetailEl = document.getElementById('spawner-energy-detail');
    if (energyDetailEl) {
      energyDetailEl.textContent = `Available: ${r.energyAvailable || 0} / ${r.energyCapacity || 0} energy`;
    }

    const manualCountEl = document.getElementById('spawner-manual-count');
    if (manualCountEl) {
      manualCountEl.textContent = `${fullQueue.length} ORDER${fullQueue.length === 1 ? '' : 'S'}`;
    }

    const autoDeficitSum = backlog.reduce((sum, b) => sum + (b.deficit || 0), 0);
    const autoCountEl = document.getElementById('spawner-auto-count');
    if (autoCountEl) {
      autoCountEl.textContent = `${autoDeficitSum} DEFICIT${autoDeficitSum === 1 ? '' : 'S'}`;
      autoCountEl.style.color = autoDeficitSum > 0 ? 'var(--amber)' : 'var(--ok)';
    }

    // 2. Active Spawner Bay Table
    const spawnsTbody = document.getElementById('active-spawns-tbody');
    if (spawnsTbody) {
      if (spawns.length === 0) {
        spawnsTbody.innerHTML = '<tr><td colspan="4" style="color:var(--muted)">No spawners in this sector</td></tr>';
      } else {
        spawnsTbody.innerHTML = spawns.map(sp => {
          if (!sp.spawning) {
            return `
              <tr>
                <td><strong>${sp.name}</strong></td>
                <td style="color:var(--muted)">IDLE / READY</td>
                <td>—</td>
                <td>${sp.energy}/${sp.capacity} E</td>
              </tr>
            `;
          }
          const total = sp.spawning.total || 1;
          const done = Math.max(0, total - sp.spawning.remaining);
          const pct = Math.round((done / total) * 100);
          const roleName = this.ROLE_LABELS[sp.spawning.role] || sp.spawning.role;
          return `
            <tr>
              <td><strong>${sp.name}</strong></td>
              <td style="color:var(--ok); font-weight:bold;">SPAWNING</td>
              <td style="color:var(--cyan)">${roleName} <span style="color:var(--muted)">(${sp.spawning.name || ''})</span></td>
              <td><strong>${pct}%</strong> (${sp.spawning.remaining}t left)</td>
            </tr>
          `;
        }).join('');
      }
    }

    // 3. Manual Priority Queue Table (Memory.spawnQueue)
    const manualTbody = document.getElementById('manual-queue-tbody');
    if (manualTbody) {
      if (fullQueue.length === 0) {
        manualTbody.innerHTML = '<tr><td colspan="5" style="color:var(--muted)">Manual queue is empty</td></tr>';
      } else {
        manualTbody.innerHTML = fullQueue.map((item, idx) => {
          const roleLabel = this.ROLE_LABELS[item.role] || item.role;
          const targetRoom = item.roomName || 'ANY';
          const isOtherRoom = item.roomName && item.roomName !== roomName;
          return `
            <tr style="${isOtherRoom ? 'opacity:0.55;' : ''}">
              <td>#${idx + 1}</td>
              <td style="color:var(--cyan); font-weight:bold;">${roleLabel}</td>
              <td>${item.energy || 'MAX'} E</td>
              <td>${targetRoom}</td>
              <td>
                <button class="btn btn-danger" style="padding:3px 8px;" onclick="ScreepsControls.removeQueueItem(${idx})">CANCEL</button>
              </td>
            </tr>
          `;
        }).join('');
      }
    }

    // 4. Automatic Replenishment Backlog Table
    const autoTbody = document.getElementById('auto-backlog-tbody');
    if (autoTbody) {
      if (backlog.length === 0) {
        autoTbody.innerHTML = '<tr><td colspan="5" style="color:var(--ok)">All role populace targets satisfied</td></tr>';
      } else {
        autoTbody.innerHTML = backlog.map(b => {
          const roleLabel = this.ROLE_LABELS[b.role] || b.role;
          const minRequired = b.role === 'harvester' ? 200 : b.role === 'static_miner' ? 550 : b.role === 'carrier' ? 600 : (r.energyCapacity || 550);
          const hasEnergy = (r.energyAvailable || 0) >= Math.min(r.energyCapacity || 550, minRequired);
          const statusHtml = hasEnergy
            ? '<span style="color:var(--ok)">READY TO SPAWN</span>'
            : `<span style="color:var(--amber)">WAIT ENERGY (${r.energyAvailable}/${Math.min(r.energyCapacity || 550, minRequired)})</span>`;

          return `
            <tr>
              <td><strong>${roleLabel}</strong></td>
              <td>${b.current} / ${b.target}</td>
              <td style="color:var(--danger); font-weight:bold;">+${b.deficit}</td>
              <td>${statusHtml}</td>
              <td>
                <button class="btn btn-cyan" style="padding:3px 8px;" onclick="ScreepsControls.spawnPreset('${b.role}')">+ QUEUE</button>
              </td>
            </tr>
          `;
        }).join('');
      }
    }
  }
};
