window.ScreepsControls = {
  flowState: {
    mining: true,
    carriers: true,
    upgrading: true,
    building: true,
    towers: true
  },
  reserveState: true,
  populaceSyncedForRoom: null,
  cmdBuffer: new Array(0),
  cmdTimer: null,

  updateTargetBadges(conquerRoom, attackRoom) {
    const conquerBadge = document.getElementById('badge-conquer-room');
    if (conquerBadge) {
      if (conquerRoom) {
        conquerBadge.textContent = `EXPANDING: ${conquerRoom}`;
        conquerBadge.style.background = 'rgba(0, 229, 255, 0.16)';
        conquerBadge.style.color = 'var(--cyan)';
        conquerBadge.style.border = '1px solid var(--cyan)';
      } else {
        conquerBadge.textContent = 'IDLE // NONE';
        conquerBadge.style.background = '#1c2533';
        conquerBadge.style.color = 'var(--muted)';
        conquerBadge.style.border = '1px solid #303f56';
      }
    }

    const attackBadge = document.getElementById('badge-attack-room');
    if (attackBadge) {
      if (attackRoom) {
        attackBadge.textContent = `STRIKING / RAIDING: ${attackRoom}`;
        attackBadge.style.background = 'rgba(255, 61, 87, 0.2)';
        attackBadge.style.color = 'var(--danger)';
        attackBadge.style.border = '1px solid var(--danger)';
      } else {
        attackBadge.textContent = 'STAND DOWN';
        attackBadge.style.background = '#1c2533';
        attackBadge.style.color = 'var(--muted)';
        attackBadge.style.border = '1px solid #303f56';
      }
    }
  },

  syncFromTelemetry(data, roomData, roomName) {
    const donorLabel = document.getElementById('energy-route-donor');
    if (donorLabel) donorLabel.textContent = roomName || 'SELECT A ROOM';

    if (data && data.flows) {
      this.flowState = Object.assign({}, this.flowState, data.flows);
    }
    if (data && typeof data.reserveEnergy === 'boolean') {
      this.reserveState = data.reserveEnergy;
    }

    const labels = {
      mining: 'MINING',
      carriers: 'CARRIERS',
      upgrading: 'UPGRADING',
      building: 'BUILDING',
      towers: 'TOWER REFILL'
    };

    Object.keys(labels).forEach((key) => {
      const btn = document.getElementById('valve-' + key);
      if (!btn) return;
      const isOn = this.flowState[key] !== false;
      btn.textContent = `${labels[key]}: ${isOn ? 'ON' : 'OFF'}`;
      btn.className = `btn ${isOn ? 'btn-ok' : 'btn-danger'}`;
    });

    const resBtn = document.getElementById('valve-reserve');
    if (resBtn) {
      resBtn.textContent = `RESERVE LOCK: ${this.reserveState ? 'ON' : 'OFF'}`;
      resBtn.className = `btn ${this.reserveState ? 'btn-ok' : 'btn-amber'}`;
    }

    if (data) {
      this.updateTargetBadges(data.conquerRoom || '', data.attackRoom || '');
    }

    if (roomData && roomData.goalPopulace && this.populaceSyncedForRoom !== roomName) {
      this.populaceSyncedForRoom = roomName;
      const roles = Array.of('static_miner', 'carrier', 'harvester', 'upgrader', 'builder', 'conquer', 'guard', 'tank', 'attacker', 'hunter', 'thief');
      roles.forEach((role) => {
        const inp = document.getElementById('goal-' + role);
        if (inp && roomData.goalPopulace[role] !== undefined) {
          inp.value = roomData.goalPopulace[role];
        }
      });
    }
  },

  async sendCmd(expression) {
    const statusEls = [
      document.getElementById('cmd-status'),
      document.getElementById('shard-command-status')
    ].filter(Boolean);
    const updateStatus = (color, message) => statusEls.forEach((element) => {
      element.style.color = color;
      element.textContent = message;
    });
    updateStatus('var(--amber)', 'QUEUING BATCH...');

    this.cmdBuffer.push(expression);
    if (this.cmdTimer) {
      clearTimeout(this.cmdTimer);
    }

    this.cmdTimer = setTimeout(async () => {
      const batch = this.cmdBuffer.splice(0, this.cmdBuffer.length);
      const combinedExpr = batch.join(' ');
      updateStatus('var(--amber)', `TRANSMITTING (${batch.length} CMD)...`);

      try {
        const res = await fetch('/api/command', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ expression: combinedExpr })
        });
        const data = await res.json();
        if (data.ok) {
          updateStatus('var(--ok)', `ACK (${batch.length}): ` + combinedExpr);
        } else {
          updateStatus('var(--danger)', 'ERR: ' + (data.error || 'Failed'));
        }
      } catch (err) {
        updateStatus('var(--danger)', 'LINK ERR: ' + err.message);
      }
    }, 350);
  },

  toggleFlow(flowKey) {
    const nextVal = !(this.flowState[flowKey] !== false);
    this.flowState[flowKey] = nextVal;
    this.syncFromTelemetry({ flows: this.flowState, reserveEnergy: this.reserveState }, null, null);
    this.sendCmd(`Memory.flows = Memory.flows || {}; Memory.flows.${flowKey} = ${nextVal};`);
  },

  toggleReserve() {
    const nextVal = !this.reserveState;
    this.reserveState = nextVal;
    this.syncFromTelemetry({ flows: this.flowState, reserveEnergy: this.reserveState }, null, null);
    this.sendCmd(`Memory.reserveEnergy = ${nextVal};`);
  },

  changeCreepRole(creepName, newRole) {
    if (!creepName || !newRole) return;
    const safeName = creepName.replace(/'/g, "\\'");
    const cmd = `if (Game.creeps['${safeName}']) { Game.creeps['${safeName}'].memory.role = '${newRole}'; delete Game.creeps['${safeName}'].memory.scavengeId; delete Game.creeps['${safeName}'].memory.refuelTargetId; delete Game.creeps['${safeName}'].memory.stealTargetId; delete Game.creeps['${safeName}'].memory.recovering; }`;
    this.sendCmd(cmd);
  },

  applyPopulaceGoals() {
    const roomName = window.ScreepsApp ? window.ScreepsApp.selectedRoom : '';
    if (!roomName) return;

    const roles = Array.of('static_miner', 'carrier', 'harvester', 'upgrader', 'builder', 'conquer', 'guard', 'tank', 'attacker', 'hunter', 'thief');
    const goals = {};
    roles.forEach((role) => {
      const inp = document.getElementById('goal-' + role);
      const val = inp ? Math.max(0, Math.floor(Number(inp.value) || 0)) : 0;
      goals[role] = val;
    });

    const jsonStr = JSON.stringify(goals);
    const cmd = `Memory.goalPopulace = Memory.goalPopulace || {}; Memory.goalPopulace['${roomName}'] = ${jsonStr};`;
    this.sendCmd(cmd);
  },

  resetPopulaceGoals() {
    const roomName = window.ScreepsApp ? window.ScreepsApp.selectedRoom : '';
    if (!roomName) return;
    this.populaceSyncedForRoom = null;
    this.sendCmd(`if (Memory.goalPopulace) { delete Memory.goalPopulace['${roomName}']; }`);
  },

  removeQueueItem(index) {
    const idx = Number(index);
    if (!Number.isInteger(idx) || idx < 0) return;
    this.sendCmd(`if (Array.isArray(Memory.spawnQueue)) { Memory.spawnQueue.splice(${idx}, 1); }`);
  },

  clearSpawnQueue() {
    this.sendCmd('Memory.spawnQueue = new Array(0);');
  },

  updateBudgetLabel(val) {
    const label = document.getElementById('spawn-budget-val');
    if (label) label.textContent = val;
  },

  syncSliderMax(roomData) {
    const slider = document.getElementById('spawn-budget-slider');
    const maxLabel = document.getElementById('spawn-budget-max');
    if (!slider || !roomData) return;

    const maxCap = Math.max(300, roomData.energyCapacity || 550);
    slider.max = maxCap;
    if (Number(slider.value) > maxCap) {
      slider.value = maxCap;
      this.updateBudgetLabel(maxCap);
    }
    if (maxLabel) {
      maxLabel.textContent = `MAX: ${maxCap}`;
    }
  },

  spawnPreset(role) {
    const slider = document.getElementById('spawn-budget-slider');
    const budget = slider ? Number(slider.value) : 550;
    const roomName = window.ScreepsApp ? window.ScreepsApp.selectedRoom : '';
    const cmd = `Memory.spawnQueue = Memory.spawnQueue || new Array(0); Memory.spawnQueue.push({role:'${role}', energy:${budget}, roomName:'${roomName}'});`;
    this.sendCmd(cmd);
  },

  setManualEnergyRoute() {
    const donorRoom = window.ScreepsApp ? window.ScreepsApp.selectedRoom : '';
    const targetInput = document.getElementById('energy-route-target');
    const countInput = document.getElementById('energy-route-count');
    const targetRoom = targetInput ? targetInput.value.trim().toUpperCase() : '';
    const count = countInput ? Math.max(1, Math.min(5, Math.floor(Number(countInput.value) || 1))) : 1;

    if (!donorRoom || !/^[WE]\d+[NS]\d+$/.test(donorRoom)) {
      const status = document.getElementById('cmd-status');
      if (status) {
        status.style.color = 'var(--danger)';
        status.textContent = 'Select a donor room first';
      }
      return;
    }
    if (!/^[WE]\d+[NS]\d+$/.test(targetRoom) || targetRoom === donorRoom) {
      const status = document.getElementById('cmd-status');
      if (status) {
        status.style.color = 'var(--danger)';
        status.textContent = 'Enter a different valid recipient room';
      }
      return;
    }

    this.sendCmd(
      `Memory.manualEnergyRoutes = Memory.manualEnergyRoutes || {}; Memory.manualEnergyRoutes['${donorRoom}'] = (Memory.manualEnergyRoutes['${donorRoom}'] || []).filter(r => r.targetRoom !== '${targetRoom}'); Memory.manualEnergyRoutes['${donorRoom}'].push({ targetRoom: '${targetRoom}', count: ${count} });`
    );
  },

  clearManualEnergyRoute() {
    const donorRoom = window.ScreepsApp ? window.ScreepsApp.selectedRoom : '';
    const targetInput = document.getElementById('energy-route-target');
    const targetRoom = targetInput ? targetInput.value.trim().toUpperCase() : '';
    if (!donorRoom || !/^[WE]\d+[NS]\d+$/.test(donorRoom)) return;
    if (targetRoom && !/^[WE]\d+[NS]\d+$/.test(targetRoom)) return;

    const targetFilter = targetRoom
      ? `route.targetRoom !== '${targetRoom}'`
      : 'false';
    const cancelAssignments = targetRoom
      ? `for (const name in Game.creeps) { const creep = Game.creeps[name]; if (creep.memory.role === 'inter_hauler' && creep.memory.manualEnergyRoute && creep.memory.homeRoom === '${donorRoom}' && creep.memory.targetRoom === '${targetRoom}') { delete creep.memory.targetRoom; delete creep.memory.manualEnergyRoute; } }`
      : `for (const name in Game.creeps) { const creep = Game.creeps[name]; if (creep.memory.role === 'inter_hauler' && creep.memory.manualEnergyRoute && creep.memory.homeRoom === '${donorRoom}') { delete creep.memory.targetRoom; delete creep.memory.manualEnergyRoute; } }`;
    this.sendCmd(
      `if (Memory.manualEnergyRoutes && Memory.manualEnergyRoutes['${donorRoom}']) { Memory.manualEnergyRoutes['${donorRoom}'] = Memory.manualEnergyRoutes['${donorRoom}'].filter(route => ${targetFilter}); } ${cancelAssignments}`
    );
  },

  tankDrainRoom(targetRoom) {
    if (!targetRoom) return;
    const slider = document.getElementById('spawn-budget-slider');
    const budget = slider ? Number(slider.value) : 750;
    const homeRoom = window.ScreepsApp ? window.ScreepsApp.selectedRoom : '';
    const cmd = `Memory.drainRoom = '${targetRoom}'; Memory.spawnQueue = Memory.spawnQueue || new Array(0); Memory.spawnQueue.push({role:'tank', energy:${budget}, roomName:'${homeRoom}'});`;
    this.sendCmd(cmd);
  },


  raidRoom(targetRoom) {
    if (!targetRoom) return;
    const slider = document.getElementById('spawn-budget-slider');
    const budget = slider ? Number(slider.value) : 550;
    const homeRoom = window.ScreepsApp ? window.ScreepsApp.selectedRoom : '';
    const currentConquer = (window.ScreepsApp && window.ScreepsApp.latestData && window.ScreepsApp.latestData.conquerRoom) || '';
    this.updateTargetBadges(currentConquer, targetRoom);
    const cmd = `Memory.attackRoom = '${targetRoom}'; Memory.spawnQueue = Memory.spawnQueue || new Array(0); Memory.spawnQueue.push({role:'thief', energy:${budget}, roomName:'${homeRoom}'});`;
    this.sendCmd(cmd);
  },

  hunterRaidRoom(targetRoom) {
    if (!targetRoom) return;
    const slider = document.getElementById('spawn-budget-slider');
    const budget = slider ? Number(slider.value) : 550;
    const homeRoom = window.ScreepsApp ? window.ScreepsApp.selectedRoom : '';
    const currentConquer = (window.ScreepsApp && window.ScreepsApp.latestData && window.ScreepsApp.latestData.conquerRoom) || '';
    this.updateTargetBadges(currentConquer, targetRoom);
    const cmd = `Memory.attackRoom = '${targetRoom}'; Memory.spawnQueue = Memory.spawnQueue || new Array(0); Memory.spawnQueue.push({role:'hunter', energy:${budget}, roomName:'${homeRoom}'});`;
    this.sendCmd(cmd);
  },

  setConquerRoom() {
    const input = document.getElementById('conquer-input');
    const room = input ? input.value.trim().toUpperCase() : '';
    if (!/^[WE]\d+[NS]\d+$/.test(room)) {
      const status = document.getElementById('shard-command-status');
      if (status) {
        status.style.color = 'var(--danger)';
        status.textContent = 'Enter a valid colonization target room';
      }
      return;
    }
    const currentAttack = (window.ScreepsApp && window.ScreepsApp.latestData && window.ScreepsApp.latestData.attackRoom) || '';
    this.updateTargetBadges(room, currentAttack);
    this.sendCmd(`Memory.conquerRoom = '${room}';`);
  },
  clearConquerRoom() {
    const input = document.getElementById('conquer-input');
    if (input) input.value = '';
    const currentAttack = (window.ScreepsApp && window.ScreepsApp.latestData && window.ScreepsApp.latestData.attackRoom) || '';
    this.updateTargetBadges('', currentAttack);
    this.sendCmd('delete Memory.conquerRoom');
  },
  setAttackRoom() {
    const input = document.getElementById('attack-input');
    const room = input ? input.value.trim().toUpperCase() : '';
    if (!/^[WE]\d+[NS]\d+$/.test(room)) {
      const status = document.getElementById('shard-command-status');
      if (status) {
        status.style.color = 'var(--danger)';
        status.textContent = 'Enter a valid hostile target room';
      }
      return;
    }
    const currentConquer = (window.ScreepsApp && window.ScreepsApp.latestData && window.ScreepsApp.latestData.conquerRoom) || '';
    this.updateTargetBadges(currentConquer, room);
    this.sendCmd(`Memory.attackRoom = '${room}';`);
  },
  clearAttackRoom() {
    document.getElementById('attack-input').value = '';
    const currentConquer = (window.ScreepsApp && window.ScreepsApp.latestData && window.ScreepsApp.latestData.conquerRoom) || '';
    this.updateTargetBadges(currentConquer, '');
    this.sendCmd('delete Memory.attackRoom; delete Memory.stealRoom; delete Memory.drainRoom;');
  },

sendRawCmd() {
const input = document.getElementById('raw-cmd-input');
const expr = input.value.trim();
if (!expr) return;
this.sendCmd(expr);
input.value = '';
}
};