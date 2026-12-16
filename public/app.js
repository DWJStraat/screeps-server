window.ScreepsApp = {
  selectedRoom: null,
  latestData: null,
  latestRoomsData: {},
  prevSample: null,
  tabPaths: {
    'tab-pid': '/pipeline',
    'tab-spawner': '/spawner',
    'tab-units': '/units',
    'tab-budgets': '/budgets',
    'tab-controls': '/controls',
    'tab-shard': '/shard',
    'tab-debug': '/debug'
  },
  routes: {
    '/pipeline': { tabId: 'tab-pid' },
    '/spawner': { tabId: 'tab-spawner' },
    '/units': { tabId: 'tab-units' },
    '/budgets': { tabId: 'tab-budgets' },
    '/controls': { tabId: 'tab-controls' },
    '/shard': { tabId: 'tab-shard', shardView: 'colonies' },
    '/shard/colonies': { tabId: 'tab-shard', shardView: 'colonies' },
    '/shard/outposts': { tabId: 'tab-shard', shardView: 'outposts' },
    '/shard/prospects': { tabId: 'tab-shard', shardView: 'prospects' },
    '/shard/hostiles': { tabId: 'tab-shard', shardView: 'hostiles' },
    '/debug': { tabId: 'tab-debug' }
  },

  getSelectedRoomData() {
    return this.latestRoomsData[this.selectedRoom] || null;
  },

  switchTab(tabId) {
    const path = this.tabPaths[tabId];
    if (path) this.navigate(path);
  },

  switchShardView(viewName) {
    const path = `/shard/${viewName}`;
    if (this.routes[path]) this.navigate(path);
  },

  navigate(path, replace = false) {
    if (!Object.prototype.hasOwnProperty.call(this.routes, path)) path = '/shard';
    const route = this.routes[path];
    if (window.location.pathname !== path) {
      const method = replace ? 'replaceState' : 'pushState';
      window.history[method]({}, '', path);
    }

    document.querySelectorAll('.tab-pane').forEach((pane) => pane.classList.remove('active'));
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === route.tabId);
    });
    const target = document.getElementById(route.tabId);
    if (target) target.classList.add('active');

    if (route.tabId === 'tab-shard' && window.ShardRenderer) {
      window.ShardRenderer.switchView(route.shardView || 'colonies', false);
    }
    if (route.tabId === 'tab-budgets' && window.BudgetsRenderer) {
      window.BudgetsRenderer.render(this.latestData || {}, this.getSelectedRoomData());
    }
  },

  restoreRoute() {
    let path = window.location.pathname;
    if (path === '/') path = '/shard';
    this.navigate(path, true);
  },

  formatDuration(seconds) {
    if (!isFinite(seconds) || seconds <= 0) return '0s';
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = Math.floor(seconds % 60);
    if (hrs > 0) return `${hrs}h ${mins}m`;
    if (mins > 0) return `${mins}m ${secs}s`;
    return `${secs}s`;
  },

  updateEtas(tick, r, flows) {
    const now = Date.now();
    let secPerTick = 3.2;

    let measuredUpgradeRate = null;
    let measuredBuildRate = null;

    if (this.prevSample && this.prevSample.room === this.selectedRoom && tick > this.prevSample.tick) {
      const dtTicks = tick - this.prevSample.tick;
      const dtSec = (now - this.prevSample.timestampMs) / 1000;
      if (dtSec > 0 && dtSec < 60) {
        secPerTick = dtSec / dtTicks;
      }

      const dUpgrade = r.rclProgress - this.prevSample.rclProgress;
      if (dUpgrade > 0) {
        measuredUpgradeRate = dUpgrade / dtTicks;
      }

      const dBuild = this.prevSample.buildRemaining - r.buildProgressRemaining;
      if (dBuild > 0) {
        measuredBuildRate = dBuild / dtTicks;
      }
    }

    this.prevSample = {
      room: this.selectedRoom,
      tick,
      timestampMs: now,
      rclProgress: r.rclProgress || 0,
      buildRemaining: r.buildProgressRemaining || 0
    };

    const upgWork = r.upgraderWorkParts || 0;
    const upgEnabled = !flows || flows.upgrading !== false;
    const upgRemaining = Math.max(0, (r.rclProgressTotal || 0) - (r.rclProgress || 0));
    const effectiveUpgRate = upgEnabled ? (measuredUpgradeRate || (upgWork * 1)) : 0;

    const upgTimeEl = document.getElementById('eta-upgrade-time');
    const upgDetailEl = document.getElementById('eta-upgrade-detail');
    if (upgTimeEl && upgDetailEl) {
      if (r.rcl >= 8 || !r.rclProgressTotal) {
        upgTimeEl.textContent = 'MAX RCL 8';
        upgDetailEl.textContent = 'Controller at maximum level';
      } else if (!upgEnabled) {
        upgTimeEl.textContent = 'PAUSED (VALVE OFF)';
        upgDetailEl.textContent = `${upgRemaining.toLocaleString()} pts remaining`;
      } else if (effectiveUpgRate > 0) {
        const ticksLeft = Math.ceil(upgRemaining / effectiveUpgRate);
        upgTimeEl.textContent = `~${this.formatDuration(ticksLeft * secPerTick)} (${ticksLeft.toLocaleString()}t)`;
        upgDetailEl.textContent = `${upgRemaining.toLocaleString()} pts @ ${effectiveUpgRate.toFixed(1)}/tick`;
      } else {
        upgTimeEl.textContent = 'STALLED (0 WORK)';
        upgDetailEl.textContent = `${upgRemaining.toLocaleString()} pts remaining`;
      }
    }

    const bldWork = r.builderWorkParts || 0;
    const bldEnabled = !flows || flows.building !== false;
    const bldRemaining = r.buildProgressRemaining || 0;
    const effectiveBldRate = bldEnabled ? (measuredBuildRate || (bldWork * 5)) : 0;

    const bldTimeEl = document.getElementById('eta-build-time');
    const bldDetailEl = document.getElementById('eta-build-detail');
    if (bldTimeEl && bldDetailEl) {
      if ((r.constructionSites || 0) === 0 || bldRemaining === 0) {
        bldTimeEl.textContent = 'NO ACTIVE SITES';
        bldDetailEl.textContent = 'All queued structures completed';
      } else if (!bldEnabled) {
        bldTimeEl.textContent = 'PAUSED (VALVE OFF)';
        bldDetailEl.textContent = `${bldRemaining.toLocaleString()} pts across ${r.constructionSites} site(s)`;
      } else if (effectiveBldRate > 0) {
        const ticksLeft = Math.ceil(bldRemaining / effectiveBldRate);
        bldTimeEl.textContent = `~${this.formatDuration(ticksLeft * secPerTick)} (${ticksLeft.toLocaleString()}t)`;
        bldDetailEl.textContent = `${bldRemaining.toLocaleString()} pts @ ${effectiveBldRate.toFixed(1)}/tick (${r.constructionSites} sites)`;
      } else {
        bldTimeEl.textContent = 'QUEUED (NO BUILDER)';
        bldDetailEl.textContent = `${bldRemaining.toLocaleString()} pts across ${r.constructionSites} site(s)`;
      }
    }

    const rateEl = document.getElementById('eta-work-rate');
    const rateDetailEl = document.getElementById('eta-work-detail');
    if (rateEl && rateDetailEl) {
      rateEl.textContent = `${upgWork} UPG-WORK // ${bldWork} BLD-WORK`;
      rateDetailEl.textContent = `Max theoretical: ${upgWork} upg/t | ${bldWork * 5} bld/t`;
    }
  },

  renderAlarms(data, roomName, r) {
    const bar = document.getElementById('alarm-bar');
    if (!bar) return;
    const alarms = new Array(0);

    if (data.error) {
      alarms.push({ cls: 'alarm-crit', text: data.error });
    }
    if (r) {
      if (r.hostiles > 0) {
        alarms.push({ cls: 'alarm-crit', text: `EMERGENCY OVERRIDE: ${r.hostiles} HOSTILES IN ${roomName} (DEFENSE ACTIVE)` });
      }
      if (data.attackRoom) {
        alarms.push({ cls: 'alarm-crit', text: `STRIKE / RAID OP ACTIVE: ${data.attackRoom}` });
      }
      if (data.conquerRoom) {
        alarms.push({ cls: 'alarm-ok', text: `EXPANSION OP ACTIVE: ${data.conquerRoom}` });
      }
      if (data.cpuBucket < 1000) {
        alarms.push({ cls: 'alarm-crit', text: `LOW CPU BUCKET: ${data.cpuBucket}` });
      }

      const carrierCount = (r.creepsCount && r.creepsCount.carrier) ? r.creepsCount.carrier : 0;
      const backupCount = (r.creepsCount && r.creepsCount.harvester) ? r.creepsCount.harvester : 0;

      if (carrierCount === 0 && backupCount > 0) {
        alarms.push({ cls: 'alarm-warn', text: `FAILOVER: BACKUP LOGISTICS ACTIVE (${backupCount} UNITS)` });
      } else if (carrierCount === 0) {
        alarms.push({ cls: 'alarm-warn', text: 'LOGISTICS: 0 ACTIVE CARRIERS' });
      }

      if (r.droppedEnergy > 400) {
        alarms.push({ cls: 'alarm-warn', text: `SPILLAGE: ${r.droppedEnergy} ENERGY ON GROUND` });
      }

      const spawns = (r.topology && r.topology.spawns) || new Array(0);
      const activeSpawn = spawns.find((s) => s.spawning);
      if (activeSpawn) {
        const spawnRole = activeSpawn.spawning.role === 'harvester'
          ? 'BACKUP LOGISTICS'
          : activeSpawn.spawning.role.toUpperCase();
        alarms.push({ cls: 'alarm-ok', text: `FABRICATING: ${spawnRole} (${activeSpawn.spawning.remaining}t)` });
      }
      if (alarms.length === 0 && !data.error) {
        alarms.push({ cls: 'alarm-ok', text: 'ALL SYSTEMS NOMINAL // PIPELINE BALANCED' });
      }
    }

    bar.innerHTML = '<span style="color:var(--muted); font-size:11px;">ALARMS:</span>' +
      alarms.map((a) => `<span class="alarm-tag ${a.cls}">${a.text}</span>`).join('');
  },

  async refresh() {
    try {
      const res = await fetch('/api/stats');
      const data = await res.json();
      this.latestData = data;

      if (window.DebugRenderer) {
        window.DebugRenderer.render(data);
      }
      if (window.BudgetsRenderer) {
        window.BudgetsRenderer.render(data, this.getSelectedRoomData());
      }
      if (window.OperationsRenderer) {
        window.OperationsRenderer.render(data);
      }

      if (data.error && !data.rooms) {
        this.renderAlarms(data, '', null);
        return;
      }

      const tickEl = document.getElementById('kpi-tick');
      if (tickEl) tickEl.textContent = (data.tick || 0).toLocaleString();
      const cpuEl = document.getElementById('kpi-cpu');
      if (cpuEl) cpuEl.textContent = `${data.cpuUsed} / ${data.cpuLimit}`;
      const bucketEl = document.getElementById('kpi-bucket');
      if (bucketEl) bucketEl.textContent = (data.cpuBucket || 0).toLocaleString();
      const gclEl = document.getElementById('kpi-gcl');
      if (gclEl) gclEl.textContent = `GCL ${data.gcl}`;
      const syncEl = document.getElementById('kpi-sync');
      if (syncEl) syncEl.textContent = data.fetchedAt || '';

      this.latestRoomsData = data.rooms || {};
      const roomNames = Object.keys(this.latestRoomsData);
      const select = document.getElementById('room-select');

      if (roomNames.length > 0 && select) {
        if (!this.selectedRoom || !this.latestRoomsData[this.selectedRoom]) {
          this.selectedRoom = roomNames.at(0);
        }

        select.innerHTML = roomNames.map((rn) =>
          `<option value="${rn}" ${rn === this.selectedRoom ? 'selected' : ''}>${rn}</option>`
        ).join('');
        select.onchange = (e) => {
          this.selectedRoom = e.target.value;
          this.prevSample = null;
          if (window.ScreepsControls) {
            window.ScreepsControls.populaceSyncedForRoom = null;
          }
          this.refresh();
        };

        const r = this.latestRoomsData[this.selectedRoom];
        if (!r) return;

        const metaEl = document.getElementById('pid-room-meta');
        if (metaEl) metaEl.textContent = `SECTOR ${this.selectedRoom} // RCL ${r.rcl}`;

        if (window.ScreepsControls) {
          window.ScreepsControls.syncFromTelemetry(data, r, this.selectedRoom);
          window.ScreepsControls.syncSliderMax(r);
        }

        this.updateEtas(data.tick, r, data.flows);
        this.renderAlarms(data, this.selectedRoom, r);

        if (window.PidRenderer) {
          window.PidRenderer.render(r, data.flows);
        }
if (window.SpawnerRenderer) {
window.SpawnerRenderer.render(r);
const badgeEl = document.getElementById('tab-queue-badge');
if (badgeEl) {
const mCount = Array.isArray(r.manualSpawnQueue) ? r.manualSpawnQueue.length : 0;
const aCount = Array.isArray(r.autoSpawnQueue) ? r.autoSpawnQueue.length : 0;
const total = mCount + aCount;
badgeEl.textContent = total > 0 ? `(${total})` : '';
}
}
if (window.UnitTelemetry) {
window.UnitTelemetry.renderUnitTable(r);
}
if (window.BudgetsRenderer) {
window.BudgetsRenderer.render(data, r);
}
if (window.ExpansionRenderer) {
window.ExpansionRenderer.render(data);
}
}
if (window.ShardRenderer) {
window.ShardRenderer.render(data);
}
} catch (err) {
console.error('Dashboard refresh error:', err);
}
},
async start() {
if (window.ViewLoader) {
await window.ViewLoader.loadAll();
}
window.addEventListener('popstate', () => this.restoreRoute());
this.restoreRoute();
if (window.BudgetsRenderer) {
window.BudgetsRenderer.render({}, null);
}
this.refresh();
setInterval(() => this.refresh(), 2500);
}
};
window.addEventListener('DOMContentLoaded', () => {
window.ScreepsApp.start();
});