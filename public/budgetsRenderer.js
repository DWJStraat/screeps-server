window.BudgetsRenderer = {
  activeRoom: null,
  localCaps: {},
  roomOverrides: {},
  sharedCaps: {},
  lastServerSignature: null,
  hasPendingEdits: false,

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

  render(data, roomData, roomName) {
    const roomMaxCap = (roomData && roomData.energyCapacity) || 550;

    const roomCapEl = document.getElementById('budget-room-cap');
    if (roomCapEl) {
      roomCapEl.textContent = `${roomMaxCap.toLocaleString()} ENERGY`;
    }

    const roomNameEl = document.getElementById('budget-room-name');
    if (roomNameEl) {
      roomNameEl.textContent = roomName || 'SELECT A ROOM';
    }

    const sharedCaps = Object.assign({}, (data && data.roleEnergyCaps) || {});
    const roomOverrides = Object.assign(
      {},
      ((data && data.roomRoleEnergyCaps) || {})[roomName] || {}
    );
    const serverSignature = JSON.stringify({ sharedCaps, roomOverrides });
    const serverMatchesLocal = (
      JSON.stringify(roomOverrides) === JSON.stringify(this.roomOverrides) &&
      JSON.stringify(sharedCaps) === JSON.stringify(this.sharedCaps)
    );
    const roomChanged = roomName !== this.activeRoom;
    if (roomChanged || (!this.hasPendingEdits && serverSignature !== this.lastServerSignature) ||
        (this.hasPendingEdits && serverMatchesLocal)) {
      this.activeRoom = roomName || null;
      this.sharedCaps = sharedCaps;
      this.roomOverrides = roomOverrides;
      this.localCaps = {};
      this.ROLES.forEach((role) => {
        const hasRoomOverride = Object.prototype.hasOwnProperty.call(this.roomOverrides, role.key);
        this.localCaps[role.key] = Number(
          hasRoomOverride ? this.roomOverrides[role.key] : this.sharedCaps[role.key]
        ) || 0;
      });
      this.buildGrid(roomMaxCap);
      this.hasPendingEdits = false;
    }
    this.lastServerSignature = serverSignature;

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

    const largestCap = Object.values(this.localCaps).reduce((max, value) => {
      const cap = Number(value);
      return Number.isFinite(cap) ? Math.max(max, cap) : max;
    }, 0);
    const sliderCeiling = Math.max(1500, roomMaxCap, largestCap);

    grid.innerHTML = this.ROLES.map((r) => {
      const currentVal = Number(this.localCaps[r.key]) || 0;
      const hasRoomOverride = Object.prototype.hasOwnProperty.call(this.roomOverrides, r.key);
      const displayVal = hasRoomOverride
        ? (currentVal > 0 ? `ROOM: ${currentVal} E` : 'ROOM: AUTO')
        : (currentVal > 0 ? `SHARED: ${currentVal} E` : 'AUTO');
      const accentColor = hasRoomOverride ? 'var(--amber)' : 'var(--cyan)';
      const preview = this.previewBodySummary(r, currentVal, roomMaxCap);

      return `
        <div class="control-box" style="border-left: 3px solid ${accentColor};">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
            <strong style="color:var(--text)">${r.label}</strong>
            <span id="budget-label-${r.key}" style="color:${accentColor}; font-weight:bold; font-size:12px;">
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
            <button class="btn btn-ok" onclick="BudgetsRenderer.applySingle('${r.key}')">SET ROOM CAP</button>
            <button class="btn btn-cyan" onclick="BudgetsRenderer.clearSingle('${r.key}', ${roomMaxCap})">INHERIT</button>
          </div>
          <div id="budget-preview-${r.key}" style="margin-top:8px; font-size:11px; color:var(--cyan);">
            Body Preview: ${preview}
          </div>
        </div>
      `;
    }).join('');
  },

  onInputChange(roleKey, rawVal, roomMaxCap) {
    const val = Math.min(15000, Math.max(0, Math.floor(Number(rawVal) || 0)));
    this.localCaps[roleKey] = val;
    this.roomOverrides[roleKey] = val;
    this.hasPendingEdits = true;

    const slider = document.getElementById('budget-slider-' + roleKey);
    const num = document.getElementById('budget-num-' + roleKey);
    const label = document.getElementById('budget-label-' + roleKey);
    const previewEl = document.getElementById('budget-preview-' + roleKey);

    if (slider && Number(slider.value) !== val) slider.value = Math.min(Number(slider.max), val);
    if (num && Number(num.value) !== val) num.value = val;

    const isCapped = val > 0;
    if (label) {
      label.textContent = isCapped ? `ROOM: ${val} E` : 'ROOM: AUTO';
      label.style.color = 'var(--amber)';
    }

    const roleObj = this.ROLES.find((r) => r.key === roleKey);
    if (roleObj && previewEl) {
      previewEl.textContent = 'Body Preview: ' + this.previewBodySummary(roleObj, val, roomMaxCap);
    }
  },

  applySingle(roleKey) {
    const val = Math.min(15000, Math.max(0, Math.floor(Number(this.localCaps[roleKey]) || 0)));
    const roomName = this.activeRoom;
    if (!window.ScreepsControls || !roomName) return;
    this.roomOverrides[roleKey] = val;
    this.hasPendingEdits = true;
    window.ScreepsControls.sendCmd(
      `Memory.roomRoleEnergyCaps = Memory.roomRoleEnergyCaps || {}; ` +
      `Memory.roomRoleEnergyCaps[${JSON.stringify(roomName)}] = Memory.roomRoleEnergyCaps[${JSON.stringify(roomName)}] || {}; ` +
      `Memory.roomRoleEnergyCaps[${JSON.stringify(roomName)}][${JSON.stringify(roleKey)}] = ${val};`
    );
  },

  clearSingle(roleKey, roomMaxCap) {
    const roomName = this.activeRoom;
    if (!roomName) return;
    delete this.roomOverrides[roleKey];
    this.localCaps[roleKey] = Number(this.sharedCaps[roleKey]) || 0;
    this.hasPendingEdits = true;
    this.buildGrid(roomMaxCap);
    if (window.ScreepsControls) {
      window.ScreepsControls.sendCmd(
        `if (Memory.roomRoleEnergyCaps && Memory.roomRoleEnergyCaps[${JSON.stringify(roomName)}]) { ` +
        `delete Memory.roomRoleEnergyCaps[${JSON.stringify(roomName)}][${JSON.stringify(roleKey)}]; ` +
        `if (Object.keys(Memory.roomRoleEnergyCaps[${JSON.stringify(roomName)}]).length === 0) ` +
        `delete Memory.roomRoleEnergyCaps[${JSON.stringify(roomName)}]; }`
      );
    }
  },

  applyAll() {
    const cleanCaps = {};
    this.ROLES.forEach(({ key: k }) => {
      const val = Math.min(15000, Math.max(0, Math.floor(Number(this.localCaps[k]) || 0)));
      cleanCaps[k] = val;
    });
    const roomName = this.activeRoom;
    if (!window.ScreepsControls || !roomName) return;
    this.roomOverrides = cleanCaps;
    this.hasPendingEdits = true;
    window.ScreepsControls.sendCmd(
      `Memory.roomRoleEnergyCaps = Memory.roomRoleEnergyCaps || {}; ` +
      `Memory.roomRoleEnergyCaps[${JSON.stringify(roomName)}] = ${JSON.stringify(cleanCaps)};`
    );
  },

  resetAll() {
    this.roomOverrides = {};
    this.localCaps = Object.assign({}, this.sharedCaps);
    this.hasPendingEdits = true;
    const roomData = window.ScreepsApp ? window.ScreepsApp.getSelectedRoomData() : null;
    this.buildGrid((roomData && roomData.energyCapacity) || 550);
    const roomName = this.activeRoom;
    if (window.ScreepsControls && roomName) {
      window.ScreepsControls.sendCmd(
        `if (Memory.roomRoleEnergyCaps) { delete Memory.roomRoleEnergyCaps[${JSON.stringify(roomName)}]; ` +
        `if (Object.keys(Memory.roomRoleEnergyCaps).length === 0) delete Memory.roomRoleEnergyCaps; }`
      );
    }
  }
};