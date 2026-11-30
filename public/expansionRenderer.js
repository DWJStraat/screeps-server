

window.ExpansionRenderer = {
  dispatchCustomScout() {
    const roomInput = document.getElementById('scout-room-input');
    const xInput = document.getElementById('scout-x-input');
    const yInput = document.getElementById('scout-y-input');
    if (!roomInput) return;

    const roomName = roomInput.value.trim().toUpperCase();
    if (!roomName) return;

    const x = Math.min(48, Math.max(1, Math.floor(Number(xInput && xInput.value) || 25)));
    const y = Math.min(48, Math.max(1, Math.floor(Number(yInput && yInput.value) || 25)));

    if (window.ScreepsControls) {
      window.ScreepsControls.sendCmd(
        `Memory.scoutQueue = Memory.scoutQueue || new Array(0); Memory.scoutQueue.push({roomName:'${roomName}', x:${x}, y:${y}});`
      );
    }
    roomInput.value = '';
  },

  clearScoutQueue() {
    if (window.ScreepsControls) {
      window.ScreepsControls.sendCmd('Memory.scoutQueue = new Array(0);');
    }
  },

  enableRemoteMine(remoteRoom, reserve = true) {
    if (!remoteRoom) return;
    const homeRoom = window.ScreepsApp ? window.ScreepsApp.selectedRoom : '';
    if (!homeRoom || !window.ScreepsControls) return;

    window.ScreepsControls.sendCmd(
      `Memory.remoteMines = Memory.remoteMines || {}; Memory.remoteMines['${remoteRoom}'] = { homeRoom: '${homeRoom}', reserve: ${Boolean(reserve)} };`
    );
  },

  addRemoteMineFromInput(reserve = true) {
    const inp = document.getElementById('remote-room-input');
    if (!inp) return;
    const remoteRoom = inp.value.trim().toUpperCase();
    if (!remoteRoom) return;
    this.enableRemoteMine(remoteRoom, reserve);
    inp.value = '';
  },

  removeRemoteMine(remoteRoom) {
    if (!remoteRoom || !window.ScreepsControls) return;
    window.ScreepsControls.sendCmd(
      `if (Memory.remoteMines) { delete Memory.remoteMines['${remoteRoom}']; }`
    );
  },

  formatScoutEntry(entry) {
    if (typeof entry === 'string') return entry;
    if (entry && entry.roomName) {
      return `${entry.roomName} (${entry.x || 25},${entry.y || 25})`;
    }
    return '';
  },

  formatTicksEta(ticks) {
    const totalSec = Math.round(ticks * 3.2);
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    if (hrs > 0) return `~${hrs}h ${mins}m`;
    return `~${mins}m`;
  },

  render(data) {
    if (!data) return;
        if (window.CollabRenderer) {
      window.CollabRenderer.render(data);
    }

    const myRoomCount = Object.keys(data.rooms || {}).length;
    const gclLevel = data.gcl || 1;
    const freeSlots = Math.max(0, gclLevel - myRoomCount);

    const slotsEl = document.getElementById('exp-gcl-slots');
    const slotsDetailEl = document.getElementById('exp-gcl-detail');
    if (slotsEl) {
      slotsEl.textContent = `${myRoomCount} / ${gclLevel} ROOMS (${freeSlots} FREE)`;
      slotsEl.style.color = freeSlots > 0 ? 'var(--ok)' : 'var(--cyan)';
    }
    if (slotsDetailEl) {
      slotsDetailEl.textContent = freeSlots > 0
        ? 'Expansion slot available — auto-claiming best 2-source sector'
        : 'Upgrade GCL to unlock next colony slot';
    }

    const activeConquerEl = document.getElementById('exp-active-conquer');
    if (activeConquerEl) {
      activeConquerEl.textContent = data.conquerRoom || 'IDLE // NONE';
      activeConquerEl.style.color = data.conquerRoom ? 'var(--ok)' : 'var(--muted)';
    }

    const remoteMap = data.remoteMines || {};
    const remoteRooms = Object.keys(remoteMap);
    const remoteCountEl = document.getElementById('exp-remote-count');
    const remoteListEl = document.getElementById('exp-remote-list');
    if (remoteCountEl) remoteCountEl.textContent = `${remoteRooms.length} SECTORS`;
    if (remoteListEl) {
      remoteListEl.textContent = remoteRooms.length > 0
        ? remoteRooms.join(', ')
        : 'No active remote mining rooms';
    }

    const scoutQueue = Array.isArray(data.scoutQueue) ? data.scoutQueue : new Array(0);
    const scoutEl = document.getElementById('exp-scout-queue');
    const scoutDetailEl = document.getElementById('exp-scout-detail');
    if (scoutEl) scoutEl.textContent = `${scoutQueue.length} QUEUED`;
    if (scoutDetailEl) {
      const formatted = scoutQueue.map((e) => this.formatScoutEntry(e)).filter(Boolean);
      scoutDetailEl.textContent = formatted.length > 0
        ? `Next: ${formatted.join(', ')}`
        : 'All neighboring sectors up to date';
    }

    const intelMap = data.roomIntel || {};

    // Render Active Remote Mines table
    const remoteTbody = document.getElementById('remote-mines-tbody');
    if (remoteTbody) {
      if (remoteRooms.length === 0) {
        remoteTbody.innerHTML = '<tr><td colspan="6" style="color:var(--muted); text-align:center;">No remote mining sectors active. Click REMOTE MINE on any neutral room below.</td></tr>';
      } else {
        remoteTbody.innerHTML = remoteRooms.map((rr) => {
          const cfg = remoteMap[rr] || {};
          const intel = intelMap[rr] || {};
          const hostiles = intel.hostiles || 0;
          return `
            <tr>
              <td><strong style="color:var(--cyan)">${rr}</strong></td>
              <td>${cfg.homeRoom || '—'}</td>
              <td style="color:${cfg.reserve !== false ? 'var(--ok)' : 'var(--muted)'}">${cfg.reserve !== false ? 'ENABLED (2x CAPACITY)' : 'DISABLED'}</td>
              <td>${intel.sources || '?'} SRC</td>
              <td style="color:${hostiles > 0 ? 'var(--danger)' : 'var(--ok)'}">${hostiles}</td>
              <td>
                <button class="btn btn-danger" style="padding:3px 8px;" onclick="ExpansionRenderer.removeRemoteMine('${rr}')">STOP REMOTE</button>
              </td>
            </tr>
          `;
        }).join('');
      }
    }

    // Render Scouted Sectors table
    const roomNames = Object.keys(intelMap);
    const countEl = document.getElementById('intel-room-count');
    const tbody = document.getElementById('intel-tbody');
    if (countEl) countEl.textContent = `${roomNames.length} SECTORS SCANNED`;
    if (!tbody) return;

    if (roomNames.length === 0) {
      tbody.innerHTML = '<tr><td colspan="8" style="color:var(--muted); text-align:center;">No scout intel recorded yet.</td></tr>';
      return;
    }

    roomNames.sort((a, b) => {
      const ia = intelMap[a];
      const ib = intelMap[b];
      if ((ib.sources || 0) !== (ia.sources || 0)) return (ib.sources || 0) - (ia.sources || 0);
      return (ib.scannedAt || 0) - (ia.scannedAt || 0);
    });

    tbody.innerHTML = roomNames.map((rn) => {
      const info = intelMap[rn];
      const isOwnedByMe = Boolean(data.rooms && data.rooms[rn]);
      const isRemoteActive = Boolean(remoteMap[rn]);
      const hasEnemyPresence = Boolean(info.owner) || Boolean(info.reservation) || (info.hostiles || 0) > 0;

      const ownerText = isOwnedByMe
        ? '<span style="color:var(--ok); font-weight:bold;">MY COLONY</span>'
        : isRemoteActive
          ? '<span style="color:var(--ok); font-weight:bold;">REMOTE MINE ACTIVE</span>'
          : info.owner
            ? `<span style="color:var(--danger); font-weight:bold;">HOSTILE: ${info.owner}</span>`
            : info.reservation
              ? `<span style="color:var(--amber)">RESERVED: ${info.reservation}</span>`
              : info.hasController
                ? '<span style="color:var(--cyan)">NEUTRAL // CLAIMABLE</span>'
                : '<span style="color:var(--muted)">HIGHWAY / SOURCE KEEPER</span>';

      const ageTicks = Math.max(0, (data.tick || 0) - (info.scannedAt || 0));
      const hostileColor = (info.hostiles || 0) > 0 ? 'var(--danger)' : 'var(--ok)';

      // Compute remaining Safe Mode duration adjusted for elapsed ticks since last scan
      const rawSafeMode = Number(info.safeMode) || 0;
      const safeModeLeft = Math.max(0, rawSafeMode - ageTicks);
      const safeModeHtml = safeModeLeft > 0
        ? `<span style="color:${isOwnedByMe ? 'var(--cyan)' : 'var(--amber)'}; font-weight:bold;">${safeModeLeft.toLocaleString()}t (${this.formatTicksEta(safeModeLeft)})</span>`
        : '<span style="color:var(--muted)">INACTIVE</span>';

      let actionButtons = '';
      if (!isOwnedByMe && !info.owner) {
        if (!isRemoteActive) {
          actionButtons += `<button class="btn btn-ok" style="padding:3px 8px; margin-right:6px;" onclick="ExpansionRenderer.enableRemoteMine('${rn}', ${Boolean(info.hasController)})">REMOTE MINE</button>`;
        }
        if (info.hasController) {
          actionButtons += `<button class="btn btn-cyan" style="padding:3px 8px; margin-right:6px;" onclick="ScreepsControls.sendCmd(\`Memory.conquerRoom = '${rn}'\`)">CLAIM</button>`;
        }
      }
      if (!isOwnedByMe) {
        if (hasEnemyPresence) {
          actionButtons += `<button class="btn btn-cyan" style="padding:3px 8px; margin-right:6px;" onclick="ScreepsControls.tankDrainRoom('${rn}')">TANK DRAIN</button>`;
        }
        actionButtons += `<button class="btn btn-amber" style="padding:3px 8px; margin-right:6px;" onclick="ScreepsControls.raidRoom('${rn}')">THIEF RAID</button>`;
        actionButtons += `<button class="btn btn-cyan" style="padding:3px 8px; margin-right:6px;" onclick="ScreepsControls.hunterRaidRoom('${rn}')">HUNTER RAID</button>`;
        actionButtons += `<button class="btn btn-danger" style="padding:3px 8px;" onclick="ScreepsControls.sendCmd(\`Memory.attackRoom = '${rn}'\`)">STRIKE</button>`;
      }

      return `
        <tr>
          <td><strong>${rn}</strong></td>
          <td style="color:${info.sources >= 2 ? 'var(--ok)' : 'var(--amber)'}; font-weight:bold;">${info.sources || 0} SRC</td>
          <td>${ownerText}</td>
          <td>${safeModeHtml}</td>
          <td style="color:${hostileColor}">${info.hostiles || 0}</td>
          <td>${info.swampTiles || 0}</td>
          <td style="color:var(--muted)">${ageTicks}t ago</td>
          <td>${actionButtons || '—'}</td>
        </tr>
      `;
    }).join('');
  }
};
