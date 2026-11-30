window.UnitTelemetry = {
  PART_COLORS: {
    work: '#ffab00',
    carry: '#00e676',
    move: '#00e5ff',
    attack: '#ff3d57',
    ranged_attack: '#ff3d57',
    heal: '#90caf9',
    claim: '#e040fb',
    tough: '#64748b'
  },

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

  getPartCounts(bodyParts) {
    const counts = {
      work: 0,
      carry: 0,
      move: 0,
      attack: 0,
      ranged_attack: 0,
      heal: 0,
      claim: 0,
      tough: 0
    };
    if (Array.isArray(bodyParts)) {
      bodyParts.forEach((p) => {
        const key = String(p).toLowerCase();
        if (counts[key] !== undefined) {
          counts[key] += 1;
        }
      });
    }
    return counts;
  },

  getAllowedRoles(creep) {
    const counts = this.getPartCounts(creep.bodyParts);
    const hasWork = counts.work > 0 || (creep.workParts || 0) > 0;
    const hasCarry = counts.carry > 0 || (creep.capacity || 0) > 0;
    const hasMove = counts.move > 0;
    const hasClaim = counts.claim > 0;
    const hasRanged = counts.ranged_attack > 0;
    const hasHeal = counts.heal > 0;
    const hasCombat = counts.attack > 0 || hasRanged || hasHeal;

    const allowed = new Array(0);

    if (creep.role) {
      allowed.push(creep.role);
    }

    if (hasWork && !allowed.includes('static_miner')) {
      allowed.push('static_miner');
    }
    if (hasWork && hasMove && !allowed.includes('remote_miner')) {
      allowed.push('remote_miner');
    }
    if (hasCarry && hasMove) {
      if (!allowed.includes('carrier')) allowed.push('carrier');
      if (!allowed.includes('remote_carrier')) allowed.push('remote_carrier');
      if (!allowed.includes('thief')) allowed.push('thief');
    }
    if (hasWork && hasCarry && hasMove) {
      if (!allowed.includes('harvester')) allowed.push('harvester');
      if (!allowed.includes('upgrader')) allowed.push('upgrader');
      if (!allowed.includes('builder')) allowed.push('builder');
    }
    if (hasClaim && hasMove) {
      if (!allowed.includes('reserver')) allowed.push('reserver');
      if (!allowed.includes('conquer')) allowed.push('conquer');
    }
    if (hasHeal && hasMove && !allowed.includes('tank')) {
      allowed.push('tank');
    }
    if (hasRanged && hasMove && !allowed.includes('hunter')) {
      allowed.push('hunter');
    }
    if (hasCombat && hasMove) {
      if (!allowed.includes('guard')) allowed.push('guard');
      if (!allowed.includes('attacker')) allowed.push('attacker');
    }
    if (hasMove && !allowed.includes('scout')) {
      allowed.push('scout');
    }

    return allowed;
  },

  buildBodyHtml(creep) {
    const parts = Array.isArray(creep.bodyParts) ? creep.bodyParts : new Array(0);
    if (parts.length === 0) {
      return '<span class="body-summary">No part telemetry</span>';
    }

    const counts = this.getPartCounts(parts);
    const segmentsHtml = parts.map((p) => {
      const key = String(p).toLowerCase();
      const color = this.PART_COLORS[key] || '#8b949e';
      return `<span class="body-seg" style="background:${color}" title="${key.toUpperCase()}"></span>`;
    }).join('');

    const summaryTokens = new Array(0);
    if (counts.work) summaryTokens.push(`${counts.work}W`);
    if (counts.carry) summaryTokens.push(`${counts.carry}C`);
    if (counts.move) summaryTokens.push(`${counts.move}M`);
    if (counts.attack) summaryTokens.push(`${counts.attack}A`);
    if (counts.ranged_attack) summaryTokens.push(`${counts.ranged_attack}R`);
    if (counts.heal) summaryTokens.push(`${counts.heal}H`);
    if (counts.claim) summaryTokens.push(`${counts.claim}CLM`);
    if (counts.tough) summaryTokens.push(`${counts.tough}T`);

    return `
      <div class="body-vis">
        <div class="body-bar">${segmentsHtml}</div>
        <div class="body-summary">${parts.length} parts: ${summaryTokens.join(' ')}</div>
      </div>
    `;
  },

  renderUnitTable(r) {
    const creeps = (r && r.topology && r.topology.creeps) || new Array(0);
    const countEl = document.getElementById('unit-count');
    const tbodyEl = document.getElementById('unit-tbody');
    if (countEl) countEl.textContent = `${creeps.length} UNITS`;
    if (!tbodyEl) return;

    tbodyEl.innerHTML = creeps.map((c) => {
      const allowedRoles = this.getAllowedRoles(c);
      const optionsHtml = allowedRoles.map((roleKey) => {
        const label = this.ROLE_LABELS[roleKey] || roleKey;
        const selected = roleKey === c.role ? 'selected' : '';
        return `<option value="${roleKey}" ${selected}>${label}</option>`;
      }).join('');

      const ttlColor = c.ttl < 60 ? 'var(--danger)' : c.ttl < 150 ? 'var(--amber)' : 'var(--muted)';
      const safeName = String(c.name).replace(/'/g, "\\'");

      return `
        <tr>
          <td><strong>${c.name}</strong></td>
          <td style="color:var(--cyan)">${c.flag}</td>
          <td>${c.energy}/${c.capacity}</td>
          <td style="color:${ttlColor}">${c.ttl}t</td>
          <td>${this.buildBodyHtml(c)}</td>
          <td>
            <select class="role-select" onchange="ScreepsControls.changeCreepRole('${safeName}', this.value)">
              ${optionsHtml}
            </select>
          </td>
        </tr>
      `;
    }).join('');
  }
};
