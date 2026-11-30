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
      const desired = Number(qRoles[role] !== undefined ? qRoles[role] : 0);

      // Keep at least 1 harvester if room has 0 carriers; never strip guards while hostiles are present
      const hostiles = Number(r.hostiles) || 0;
      const activeCarriers = allCreeps.filter((c) => c.role === 'carrier').length;
      const minFloor =
        (role === 'harvester' && activeCarriers === 0) ? 1 :
        (role === 'guard' && hostiles > 0) ? hostiles + 1 : 0;

      const safeKeep = Math.max(desired, minFloor);

      if (roleCreeps.length > safeKeep) {
        // Sort youngest/highest-TTL creeps first so they survive the cross-room trip
        const sorted = roleCreeps
          .slice()
          .sort((a, b) => (b.ttl || 0) - (a.ttl || 0));
        const excess = sorted.slice(0, roleCreeps.length - safeKeep);
        for (const c of excess) {
          if ((c.ttl || 1500) > 250) {
            surplusCreeps.push({ name: c.name, fromRoom: rn });
          }
        }
      } else if (roleCreeps.length < desired) {
        const hasSpawn = Array.isArray(topo.spawns) && topo.spawns.length > 0;
        // Harvesters can go to unspawned rooms; other roles go to rooms with a Spawn or active sites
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
        // Pick closest surplus creep within 6 rooms
        surplusCreeps.sort(
          (a, b) => getLinearDist(a.fromRoom, def.roomName) - getLinearDist(b.fromRoom, def.roomName)
        );
        const candidate = surplusCreeps;
        if (!candidate || getLinearDist(candidate.fromRoom, def.roomName) > 6) break;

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

  for (const rn of roomNames) {
    const r = rooms[rn];
    const topo = r.topology || {};
    const hasSpawn = Array.isArray(topo.spawns) && topo.spawns.length > 0;
    const storageEnergy = Number(r.storage) || 0;
    const hostiles = Number(r.hostiles) || 0;
    const rcl = Number(r.rcl) || 1;
    const sites = Number(r.constructionSites) || 0;

    if (hasSpawn && storageEnergy >= 30000 && hostiles === 0) {
      donors.push({ roomName: rn, storageEnergy });
    } else if (
      (!hasSpawn || rcl <= 2 || (storageEnergy < 8000 && (sites > 0 || r.downgradeRisk))) &&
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

    const bestDonor = eligibleDonors;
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

    const helper = sortedHelpers;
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
