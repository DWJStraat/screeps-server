window.OperationsRenderer = {
  currentOps: {
    attackerTargetMode: 'creeps_first',
    theftDoctrine: 'hit_and_run',
    defensePosture: 'standard',
    economyFocus: 'balanced',
    autoExpand: true
  },

  COMBAT_LABELS: {
    armed_creeps_first: 'ARMED SCREEPS FIRST',
    creeps_first: 'ALL NEARBY CREEPS FIRST',
    economy_cripple: 'ECONOMY CRIPPLE (WORKERS FIRST)',
    spawns_towers_first: 'STRUCTURE BREACH (SPAWNS/TOWERS)'
  },

  THEFT_LABELS: {
    hit_and_run: 'HIT & RUN (EVASIVE)',
    opportunistic: 'OPPORTUNISTIC RAID',
    scorched_earth: 'SCORCHED EARTH (DRAIN TOWERS)'
  },

  render(data) {
    if (data && data.opsPriorities) {
      this.currentOps = Object.assign({}, this.currentOps, data.opsPriorities);
    }

    const combatSummary = document.getElementById('ops-summary-combat');
    if (combatSummary) {
      combatSummary.textContent = this.COMBAT_LABELS[this.currentOps.attackerTargetMode] || 'ALL NEARBY CREEPS FIRST';
    }

    const theftSummary = document.getElementById('ops-summary-theft');
    if (theftSummary) {
      theftSummary.textContent = this.THEFT_LABELS[this.currentOps.theftDoctrine] || 'HIT & RUN (EVASIVE)';
    }

    const stolenSub = document.getElementById('ops-stolen-total');
    if (stolenSub && data) {
      const totalLoot = Number(data.totalStolenEnergy || 0);
      stolenSub.textContent = `Total loot hauled home: ${totalLoot.toLocaleString()} E`;
    }

    const defSummary = document.getElementById('ops-summary-defense');
    if (defSummary) {
      defSummary.textContent = String(this.currentOps.defensePosture || 'standard').toUpperCase();
    }

    const ecoSummary = document.getElementById('ops-summary-economy');
    if (ecoSummary) {
      ecoSummary.textContent = String(this.currentOps.economyFocus || 'balanced').toUpperCase().replace('_', ' ');
    }

    // Highlight active combat doctrine button
    Array.of('armed_creeps_first', 'creeps_first', 'economy_cripple', 'spawns_towers_first').forEach((mode) => {
      const btn = document.getElementById('ops-combat-' + mode);
      if (btn) {
        btn.className = this.currentOps.attackerTargetMode === mode ? 'btn btn-ok' : 'btn btn-cyan';
      }
    });

    // Highlight active theft doctrine button
    Array.of('hit_and_run', 'opportunistic', 'scorched_earth').forEach((mode) => {
      const btn = document.getElementById('ops-theft-' + mode);
      if (btn) {
        btn.className = this.currentOps.theftDoctrine === mode ? 'btn btn-ok' : 'btn btn-cyan';
      }
    });

    // Highlight active defense posture button
    Array.of('standard', 'fortress', 'turtle').forEach((posture) => {
      const btn = document.getElementById('ops-def-' + posture);
      if (btn) {
        btn.className = this.currentOps.defensePosture === posture ? 'btn btn-ok' : 'btn btn-cyan';
      }
    });

    // Highlight active economy focus button
    Array.of('balanced', 'rcl_rush', 'rapid_build').forEach((focus) => {
      const btn = document.getElementById('ops-eco-' + focus);
      if (btn) {
        btn.className = this.currentOps.economyFocus === focus ? 'btn btn-ok' : 'btn btn-cyan';
      }
    });

    // Highlight auto-expand buttons
    const expTrueBtn = document.getElementById('ops-exp-true');
    const expFalseBtn = document.getElementById('ops-exp-false');
    const isAuto = this.currentOps.autoExpand !== false;
    if (expTrueBtn) expTrueBtn.className = isAuto ? 'btn btn-ok' : 'btn btn-cyan';
    if (expFalseBtn) expFalseBtn.className = !isAuto ? 'btn btn-amber' : 'btn btn-cyan';
  },

  resetLootCounter() {
    const stolenSub = document.getElementById('ops-stolen-total');
    if (stolenSub) {
      stolenSub.textContent = 'Total loot hauled home: 0 E';
    }
    if (window.ScreepsControls) {
      window.ScreepsControls.sendCmd('Memory.totalStolenEnergy = 0;');
    }
  },

  setPriority(key, value) {
    this.currentOps[key] = value;
    this.render({ opsPriorities: this.currentOps });
    const serialized = JSON.stringify(value);
    if (window.ScreepsControls) {
      window.ScreepsControls.sendCmd(`Memory.opsPriorities = Memory.opsPriorities || {}; Memory.opsPriorities.${key} = ${serialized};`);
    }
  },

  setDefensePosture(posture) {
    const roomName = window.ScreepsApp ? window.ScreepsApp.selectedRoom : '';
    this.currentOps.defensePosture = posture;
    this.render({ opsPriorities: this.currentOps });

    if (!window.ScreepsControls) return;

    if (posture === 'fortress') {
      window.ScreepsControls.sendCmd(
        `Memory.opsPriorities = Memory.opsPriorities || {}; Memory.opsPriorities.defensePosture = 'fortress'; Memory.flows = Memory.flows || {}; Memory.flows.towers = true; Memory.goalPopulace = Memory.goalPopulace || {}; Memory.goalPopulace['${roomName}'] = Object.assign({}, Memory.goalPopulace['${roomName}'], { guard: 2 });`
      );
    } else if (posture === 'turtle') {
      window.ScreepsControls.sendCmd(
        `Memory.opsPriorities = Memory.opsPriorities || {}; Memory.opsPriorities.defensePosture = 'turtle'; Memory.flows = Memory.flows || {}; Memory.flows.towers = true; Memory.flows.upgrading = false; Memory.goalPopulace = Memory.goalPopulace || {}; Memory.goalPopulace['${roomName}'] = Object.assign({}, Memory.goalPopulace['${roomName}'], { guard: 3, builder: 2 });`
      );
    } else {
      window.ScreepsControls.sendCmd(
        `Memory.opsPriorities = Memory.opsPriorities || {}; Memory.opsPriorities.defensePosture = 'standard'; Memory.flows = Memory.flows || {}; Memory.flows.upgrading = true; if (Memory.goalPopulace && Memory.goalPopulace['${roomName}']) { delete Memory.goalPopulace['${roomName}'].guard; }`
      );
    }
  },

  setEconomyFocus(focus) {
    const roomName = window.ScreepsApp ? window.ScreepsApp.selectedRoom : '';
    this.currentOps.economyFocus = focus;
    this.render({ opsPriorities: this.currentOps });

    if (!window.ScreepsControls || !roomName) return;

    if (focus === 'rcl_rush') {
      window.ScreepsControls.sendCmd(
        `Memory.opsPriorities = Memory.opsPriorities || {}; Memory.opsPriorities.economyFocus = 'rcl_rush'; Memory.flows = Memory.flows || {}; Memory.flows.upgrading = true; Memory.goalPopulace = Memory.goalPopulace || {}; Memory.goalPopulace['${roomName}'] = Object.assign({}, Memory.goalPopulace['${roomName}'], { upgrader: 3, builder: 1 });`
      );
    } else if (focus === 'rapid_build') {
      window.ScreepsControls.sendCmd(
        `Memory.opsPriorities = Memory.opsPriorities || {}; Memory.opsPriorities.economyFocus = 'rapid_build'; Memory.flows = Memory.flows || {}; Memory.flows.building = true; Memory.goalPopulace = Memory.goalPopulace || {}; Memory.goalPopulace['${roomName}'] = Object.assign({}, Memory.goalPopulace['${roomName}'], { builder: 3, upgrader: 1 });`
      );
    } else {
      window.ScreepsControls.sendCmd(
        `Memory.opsPriorities = Memory.opsPriorities || {}; Memory.opsPriorities.economyFocus = 'balanced'; Memory.goalPopulace = Memory.goalPopulace || {}; Memory.goalPopulace['${roomName}'] = Object.assign({}, Memory.goalPopulace['${roomName}'], { upgrader: 1, builder: 1 });`
      );
    }
  }
};
