// logisticsEngine.js — Computes inter-room energy transfers, defense reinforcements & mobile creep redistribution

const MOBILE_ROLES = ['harvester', 'carrier', 'builder', 'upgrader', 'guard'];

function parseRoomCoords(roomName) {
  const m = /^([WE])(\d+)([NS])(\d+)$/.exec(String(roomName || ''));
  if (!m) return { x: 0, y: 0 };
  return {
    x: (m === 'W' ? -1 : 1) * Number(m),
    y: (m === 'N' ? -1 : 1) * Number(m)
  };
}

function getLinearDist(roomA, roomB) {
  const a = parseRoomCoords(roomA);
  const b = parseRoomCoords(roomB);
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

function computeMobileRedistribution(rooms, quotas) {
  const reassignments = {};
  const roomNames = Object.keys(rooms);
  if (roomNames.length <= 1) return reassignments;

  for (const role of MOBILE_ROLES) {
    const surplusCreeps = [];
    const deficitRooms = [];

    for (const rn of roomNames) {
      const r = rooms[rn];
      const topo = r.topology || {};
      const allCreeps = Array.isArray(topo.creeps) ? topo.creeps : [];
      const roleCreeps = allCreeps.filter((c) => c.role === role);

      const qRoles = (quotas && quotas[rn] && quotas[rn].roles) || {};
      const hasSpawn = Array.isArray(topo.spawns) && topo.spawns.length > 0;
      const hostiles = Number(r.hostiles) || 0;
      const activeCarriers = allCreeps.filter((c) => c.role === 'carrier').length;
      const activeMiners = allCreeps.filter((c) => c.role === 'static_miner').length;

      let desired = Number(qRoles[role] !== undefined ? qRoles[role] : 0);
      let safeKeep = desired;

      if (role === 'harvester') {
        // Strict harvester caps:
        // - Unspawned room: needs up to 3 pioneers
        // - Spawned room with >= 2 carriers & >= 1 miner (and no downgrade risk): keep 0-1 max
        // - Spawned room with 1 carrier: keep at most 1
        // - Spawned room with 0 carriers: keep 2
        if (!hasSpawn) {
          desired = Math.max(desired, 3);
          safeKeep = 3;
        } else if (activeCarriers >= 2 && activeMiners >= 1 && !r.downgradeRisk) {
          desired = 0;
          safeKeep = 1;
        } else if (activeCarriers >= 1) {
          desired = r.downgradeRisk ? 1 : 0;
          safeKeep = 1;
        } else {
          desired = Math.max(desired, 2);
          safeKeep = 2;
        }
      } else if (role === 'guard' && hostiles > 0) {
        safeKeep = Math.max(desired, hostiles + 1);
      }

      if (roleCreeps.length > safeKeep) {
        const sorted = roleCreeps
          .slice()
          .sort((a, b) => (b.ttl || 0) - (a.ttl || 0));
        const excess = sorted.slice(0, roleCreeps.length - safeKeep);
        for (const c of excess) {
          if ((c.ttl || 1500) > 200) {
            surplusCreeps.push({ name: c.name, fromRoom: rn });
          }
        }
      } else if (roleCreeps.length < desired) {
        if (role === 'harvester' || hasSpawn || (r.constructionSites || 0) > 0) {
          deficitRooms.push({
            roomName: rn,
            needed: desired - roleCreeps.length,
            priority: !hasSpawn ? 1 : 2
          });
        }
      }
    }

    if (surplusCreeps.length === 0 || deficitRooms.length === 0) continue;

    deficitRooms.sort((a, b) => a.priority - b.priority);

    for (const def of deficitRooms) {
      while (def.needed > 0 && surplusCreeps.length > 0) {
        surplusCreeps.sort(
          (a, b) => getLinearDist(a.fromRoom, def.roomName) - getLinearDist(b.fromRoom, def.roomName)
        );
        const candidate = surplusCreeps.at(0);
        if (!candidate || getLinearDist(candidate.fromRoom, def.roomName) > 8) break;

        surplusCreeps.shift();
        reassignments[candidate.name] = def.roomName;
        def.needed -= 1;
      }
    }
  }

  return reassignments;
}

function computeInterRoomCollaboration(telemetry, quotas = null) {
  if (!telemetry || !telemetry.rooms) return null;

  const rooms = telemetry.rooms;
  const roomNames = Object.keys(rooms);
  if (roomNames.length <= 1) return null;

  const donors = [];
  const recipients = [];
  const threatenedRooms = [];
  const safeGuardianRooms = [];

  const getRoomEnergy = (room) => {
    const storageEnergy = room.storage && typeof room.storage === 'object'
      ? Number(room.storage.energy) || 0
      : Number(room.storage) || 0;
    const terminalEnergy = room.terminal && typeof room.terminal === 'object'
      ? Number(room.terminal.energy) || 0
      : 0;
    const containers = (room.topology && Array.isArray(room.topology.containers))
      ? room.topology.containers
      : [];
    const containerEnergy = containers.reduce(
      (sum, container) => sum + (Number(container.energy) || 0),
      0
    );
    return storageEnergy + terminalEnergy + containerEnergy;
  };

  for (const rn of roomNames) {
    const r = rooms[rn];
    const topo = r.topology || {};
    const hasSpawn = Array.isArray(topo.spawns) && topo.spawns.length > 0;
    const storageEnergy = getRoomEnergy(r);
    const hostiles = Number(r.hostiles) || 0;
    const rcl = Number(r.rcl) || 1;
    const sites = Number(r.constructionSites) || 0;

    if (hasSpawn && storageEnergy >= 30000 && hostiles === 0) {
      donors.push({ roomName: rn, storageEnergy });
    } else if (
      (!hasSpawn || rcl <= 2 || storageEnergy < 8000) &&
      hostiles === 0
    ) {
      const priority = !hasSpawn ? 1 : (r.downgradeRisk ? 2 : 3);
      const haulersNeeded = !hasSpawn || rcl <= 2 ? 2 : 1;
      recipients.push({ roomName: rn, priority, haulersNeeded });
    }

    const activeGuards = (r.creepsCount && r.creepsCount.guard) || 0;
    if (hostiles > 0 && activeGuards < hostiles + 1) {
      threatenedRooms.push({ roomName: rn, needed: Math.min(3, hostiles + 1 - activeGuards) });
    } else if (hasSpawn && hostiles === 0 && rcl >= 3 && (r.energyCapacity || 0) >= 550) {
      safeGuardianRooms.push(rn);
    }
  }

  const plan = {};
  for (const rn of roomNames) {
    plan[rn] = {
      haulRoutes: [],
      defenseDispatches: []
    };
  }

  recipients.sort((a, b) => a.priority - b.priority);
  for (const rec of recipients) {
    if (donors.length === 0) break;
    const eligibleDonors = donors
      .filter((d) => d.roomName !== rec.roomName && getLinearDist(d.roomName, rec.roomName) <= 4)
      .sort((a, b) => {
        const distDiff = getLinearDist(a.roomName, rec.roomName) - getLinearDist(b.roomName, rec.roomName);
        if (distDiff !== 0) return distDiff;
        return b.storageEnergy - a.storageEnergy;
      });

    const bestDonor = eligibleDonors.at(0);
    if (bestDonor && plan[bestDonor.roomName]) {
      plan[bestDonor.roomName].haulRoutes.push({
        targetRoom: rec.roomName,
        count: rec.haulersNeeded
      });
    }
  }

  for (const threat of threatenedRooms) {
    if (safeGuardianRooms.length === 0) break;
    const sortedHelpers = safeGuardianRooms
      .filter((g) => g !== threat.roomName && getLinearDist(g, threat.roomName) <= 4)
      .sort((a, b) => getLinearDist(a, threat.roomName) - getLinearDist(b, threat.roomName));

    const helper = sortedHelpers.at(0);
    if (helper && plan[helper]) {
      plan[helper].defenseDispatches.push({
        targetRoom: threat.roomName,
        count: threat.needed
      });
    }
  }

  const reassignments = computeMobileRedistribution(rooms, quotas);

  return { plan, reassignments };
}

module.exports = { computeInterRoomCollaboration };
