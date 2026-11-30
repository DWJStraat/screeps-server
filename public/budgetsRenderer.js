window.BudgetsRenderer = {
  syncedOnce: false,
  localCaps: {},

  ROLES: Array.of(
    { key: 'static_miner', label: 'STATIC MINER', desc: 'Default cap: 600E (5W 1C 1M saturates 3000E source)', pattern: Array.of('work', 'work', 'carry', 'move'), defaultCap: 600 },
    { key: 'carrier', label: 'CARRIER (LOGISTICS)', desc: '2:1 CARRY/MOVE ratio for road/plains hauling', pattern: Array.of('carry', 'carry', 'move'), defaultCap: 0 },
    { key: 'harvester', label: 'BACKUP LOGISTICS', desc: 'Generalist WORK/CARRY/MOVE failover worker', pattern: Array.of('work', 'carry', 'move'), defaultCap: 0 },
    { key: 'upgrader', label: 'UPGRADER', desc: 'Controller RCL upgrading specialist', pattern: Array.of('work', 'carry', 'move'), defaultCap: 0 },
    { key: 'builder', label: 'BUILDER / REPAIRER', desc: 'Construction & rampart/wall fortification', pattern: Array.of('work', 'carry', 'move'), defaultCap: 0 },
    { key: 'remote_miner', label: 'REMOTE MINER', desc: 'Out-of-sector miner + container builder (default max 750E)', pattern: Array.of('work', 'work', 'carry', 'move', 'move'), defaultCap: 0 },
    { key: 'remote_carrier', label: 'REMOTE CARRIER', desc: 'Long-haul 2:1 CARRY/MOVE cross-room energy hauler', pattern: Array.of('carry', 'carry', 'move'), defaultCap: 0 },
    { key: 'reserver', label: 'RESERVER (REMOTE)', desc: 'CLAIM + MOVE controller reserver (650E per CLAIM pair)', pattern: Array.of('claim', 'move'), defaultCap: 0 },
    { key: 'guard', label: 'GUARD (HOME DEFENSE)', desc: 'TOUGH/ATTACK/RANGED/HEAL perimeter defender', pattern: Array.of('tough', 'attack', 'move', 'move', 'ranged_attack', 'move', 'heal', 'move'), defaultCap: 0 },
    { key: 'tank', label: 'TANK (TOWER DRAIN)', desc: 'TOUGH/HEAL/MOVE armored border-bounce tower drainer', pattern: Array.of('tough', 'tough', 'move', 'move', 'heal', 'move'), defaultCap: 0 },
    { key: 'attacker', label: 'ATTACKER (OFFENSIVE)', desc: 'Heavy strike squad unit for remote assaults', pattern: Array.of('tough', 'attack', 'move', 'move', 'attack', 'move', 'heal', 'move'), defaultCap: 0 },
    { key: 'hunter', label: 'HUNTER (RANGED KITE)', desc: '1:1 RANGED_ATTACK/MOVE logistics assassin (no TOUGH)', pattern: Array.of('ranged_attack', 'move'), defaultCap: 0 },
    { key: 'thief', label: 'THIEF (ENERGY RAID)', desc: '1:1 CARRY/MOVE high-speed enemy storage raider', pattern: Array.of('carry', 'move'), defaultCap: 0 },
    { key: 'conquer', label: 'CONQUER (EXPANSION)', desc: 'CLAIM + pioneer builder (min 650E for CLAIM)', pattern: Array.of('claim', 'work', 'carry', 'move', 'move'), defaultCap: 0 }
  ),

  PART_COSTS: {
    move: 50,
    work: 100,
    carry: 50,
    attack: 80,
    ranged_attack: 150,
    heal: 250,
    claim: 600,
    tough: 10
  },

  previewBodySummary(roleObj, capValue, roomMaxCap) {
    const budget = (capValue && capValue > 0) ? capValue : roomMaxCap;
    if (roleObj.key === 'conquer' && budget >= 850) {
      return '1CLM 1W 1C 3M (850E)';
    }
    if (roleObj.key === 'conquer' && budget >= 650) {
      return '1CLM 1M (650E)';
    }

    let maxParts = 50;
    let effective = budget;
    if (roleObj.key === 'static_miner') {
      maxParts = 7;
      effective = Math.min(budget, 600);
    } else if (roleObj.key === 'remote_miner') {
      maxParts = 9;
      effective = Math.min(budget, 750);
    } else if (roleObj.key === 'reserver') {
      maxParts = 4;
      effective = Math.min(budget, 1300);
    }

    const counts = {};
    let spent = 0;
    let totalParts = 0;
    let idx = 0;

    while (totalParts < maxParts) {
      const part = roleObj.pattern.at(idx % roleObj.pattern.length);
      const cost = this.PART_COSTS[part] || 50;
      if (spent + cost > effective) break;
      counts[part] = (counts[part] || 0) + 1;
      spent += cost;
      totalParts += 1;
      idx += 1;
    }

    if (totalParts === 0) return 'Insufficient budget';
    const tokens = new Array(0);
    if (counts.tough) tokens.push(`${counts.tough}T`);
    if (counts.work) tokens.push(`${counts.work}W`);
    if (counts.carry) tokens.push(`${counts.carry}C`);
    if (counts.claim) tokens.push(`${counts.claim}CLM`);
    if (counts.move) tokens.push(`${counts.move}M`);
    if (counts.attack) tokens.push(`${counts.attack}A`);
    if (counts.ranged_attack) tokens.push(`${counts.ranged_attack}R`);
    if (counts.heal) tokens.push(`${counts.heal}H`);

    return `${tokens.join(' ')} (${spent}E)`;
  },

  render(data, roomData) {
    const roomMaxCap = (roomData && roomData.energyCapacity) || 550;

    const roomCapEl = document.getElementById('budget-room-cap');
    if (roomCapEl) {
      roomCapEl.textContent = `${roomMaxCap.toLocaleString()} ENERGY`;
    }

    if (data && data.roleEnergyCaps && !this.syncedOnce) {
      this.syncedOnce = true;
      this.localCaps = Object.assign({}, data.roleEnergyCaps);
      this.buildGrid(roomMaxCap);
    }

    const activeCount = Object.values(this.localCaps).filter((v) => Number(v) > 0).length;
    const activeEl = document.getElementById('budget-active-count');
    if (activeEl) {
      activeEl.textContent = `${activeCount} ROLE${activeCount === 1 ? '' : 'S'} CAPPED`;
    }

    const grid = document.getElementById('role-budgets-grid');
    if (grid && grid.children.length === 0) {
      this.buildGrid(roomMaxCap);
    }
  },

  buildGrid(roomMaxCap) {
    const grid = document.getElementById('role-budgets-grid');
    if (!grid) return;

    const sliderCeiling = Math.max(1500, roomMaxCap);

    grid.innerHTML = this.ROLES.map((r) => {
      const currentVal = Number(this.localCaps[r.key]) || 0;
      const isCapped = currentVal > 0;
      const displayVal = isCapped ? `${currentVal} E` : 'UNCAPPED (AUTO)';
      const preview = this.previewBodySummary(r, currentVal, roomMaxCap);

      return `
        <div class="control-box" style="border-left: 3px solid ${isCapped ? 'var(--amber)' : 'var(--cyan)'};">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
            <strong style="color:var(--text)">${r.label}</strong>
            <span id="budget-label-${r.key}" style="color:${isCapped ? 'var(--amber)' : 'var(--ok)'}; font-weight:bold; font-size:12px;">
              ${displayVal}
            </span>
          </div>
          <div style="font-size:10.5px; color:var(--muted); margin-bottom:8px;">${r.desc}</div>
          <input type="range" id="budget-slider-${r.key}" min="0" max="${sliderCeiling}" step="50" value="${currentVal}"
                 oninput="BudgetsRenderer.onInputChange('${r.key}', this.value, ${roomMaxCap})" />
          <div class="input-row" style="align-items:center;">
            <input type="number" id="budget-num-${r.key}" min="0" max="15000" step="50" value="${currentVal}"
                   oninput="BudgetsRenderer.onInputChange('${r.key}', this.value, ${roomMaxCap})"
                   style="max-width:110px;" />
            <button class="btn btn-ok" onclick="BudgetsRenderer.applySingle('${r.key}')">SET CAP</button>
            <button class="btn btn-cyan" onclick="BudgetsRenderer.clearSingle('${r.key}', ${roomMaxCap})">UNCAP</button>
          </div>
          <div id="budget-preview-${r.key}" style="margin-top:8px; font-size:11px; color:var(--cyan);">
            Body Preview: ${preview}
          </div>
        </div>
      `;
    }).join('');
  },

  onInputChange(roleKey, rawVal, roomMaxCap) {
    const val = Math.max(0, Math.floor(Number(rawVal) || 0));
    this.localCaps[roleKey] = val;

    const slider = document.getElementById('budget-slider-' + roleKey);
    const num = document.getElementById('budget-num-' + roleKey);
    const label = document.getElementById('budget-label-' + roleKey);
    const previewEl = document.getElementById('budget-preview-' + roleKey);

    if (slider && Number(slider.value) !== val) slider.value = Math.min(Number(slider.max), val);
    if (num && Number(num.value) !== val) num.value = val;

    const isCapped = val > 0;
    if (label) {
      label.textContent = isCapped ? `${val} E` : 'UNCAPPED (AUTO)';
      label.style.color = isCapped ? 'var(--amber)' : 'var(--ok)';
    }

    const roleObj = this.ROLES.find((r) => r.key === roleKey);
    if (roleObj && previewEl) {
      previewEl.textContent = 'Body Preview: ' + this.previewBodySummary(roleObj, val, roomMaxCap);
    }
  },

  applySingle(roleKey) {
    const val = Math.max(0, Math.floor(Number(this.localCaps[roleKey]) || 0));
    if (!window.ScreepsControls) return;

    if (val > 0) {
      window.ScreepsControls.sendCmd(`Memory.roleEnergyCaps = Memory.roleEnergyCaps || {}; Memory.roleEnergyCaps['${roleKey}'] = ${val};`);
    } else {
      window.ScreepsControls.sendCmd(`if (Memory.roleEnergyCaps) { delete Memory.roleEnergyCaps['${roleKey}']; }`);
    }
  },

  clearSingle(roleKey, roomMaxCap) {
    this.onInputChange(roleKey, 0, roomMaxCap);
    if (window.ScreepsControls) {
      window.ScreepsControls.sendCmd(`if (Memory.roleEnergyCaps) { delete Memory.roleEnergyCaps['${roleKey}']; }`);
    }
  },

  applyAll() {
    const cleanCaps = {};
    Object.keys(this.localCaps).forEach((k) => {
      const val = Math.max(0, Math.floor(Number(this.localCaps[k]) || 0));
      if (val > 0) cleanCaps[k] = val;
    });
    if (window.ScreepsControls) {
      window.ScreepsControls.sendCmd(`Memory.roleEnergyCaps = ${JSON.stringify(cleanCaps)};`);
    }
  },

  resetAll() {
    this.localCaps = {};
    this.syncedOnce = false;
    const roomData = window.ScreepsApp ? window.ScreepsApp.getSelectedRoomData() : null;
    this.buildGrid((roomData && roomData.energyCapacity) || 550);
    if (window.ScreepsControls) {
      window.ScreepsControls.sendCmd('delete Memory.roleEnergyCaps;');
    }
  }
};