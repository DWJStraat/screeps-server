// productionBroker.js — Global order book outsourcing non-roombound & expensive creeps to high-capacity colonies

function parseRoomCoords(roomName) {
  const m = /^([WE])(\d+)([NS])(\d+)$/.exec(String(roomName || ''));
  if (!m) return { x: 0, y: 0 };
  return {
    x: (m[1] === 'W' ? -1 : 1) * Number(m[2]),
    y: (m[3] === 'N' ? -1 : 1) * Number(m[4])
  };
}

function getLinearDist(roomA, roomB) {
  const a = parseRoomCoords(roomA);
  const b = parseRoomCoords(roomB);
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

function countLiveGlobalRole(rooms, role, targetRoom = null) {
  let count = 0;
  for (const rn of Object.keys(rooms)) {
    const creeps = (rooms[rn].topology && rooms[rn].topology.creeps) || [];
    for (const c of creeps) {
      if (c.role !== role) continue;
      if (targetRoom && c.targetRoom !== targetRoom && rn !== targetRoom) continue;
      if (
        (role === 'static_miner' || role === 'remote_miner') &&
        c.workParts !== undefined &&
        Number(c.workParts) <= 0
      ) continue;
      if ((c.ttl || 1500) > 60) count += 1;
    }
  }
  return count;
}

function computeGlobalOrders(telemetry) {
  if (!telemetry || !telemetry.rooms) return [];

  const rooms = telemetry.rooms;
  const roomNames = Object.keys(rooms);
  if (roomNames.length === 0) return [];

  const caps = telemetry.roleEnergyCaps || {};
  const roomCaps = telemetry.roomRoleEnergyCaps || {};
  const remoteMines = telemetry.remoteMines || {};
  const roomIntel = telemetry.roomIntel || {};
  const flows = telemetry.flows || {};
  const orders = [];

  const getRoleEnergyCap = (role, roomName) => {
    const localCaps = roomCaps[roomName];
    if (localCaps && Object.prototype.hasOwnProperty.call(localCaps, role)) {
      const localCap = Number(localCaps[role]);
      return Number.isFinite(localCap) && localCap > 0 ? localCap : 0;
    }

    const sharedCap = Number(caps[role]);
    return Number.isFinite(sharedCap) && sharedCap > 0 ? sharedCap : 0;
  };

  // Identify capable producer colonies (must have a Spawn and >= 550 energy capacity)
  const producers = roomNames
    .map((rn) => {
      const r = rooms[rn];
      const spawns = (r.topology && r.topology.spawns) || [];
      const busySpawns = spawns.filter((s) => s.spawning).length;
      return {
        roomName: rn,
        rcl: Number(r.rcl) || 1,
        energyAvailable: Number(r.energyAvailable) || 0,
        energyCapacity: Number(r.energyCapacity) || 0,
        hasFreeSpawn: spawns.length > busySpawns,
        hostiles: Number(r.hostiles) || 0
      };
    })
    .filter((p) => p.energyCapacity >= 550 && p.hostiles === 0);

  if (producers.length === 0) return [];

  const pickBestProducer = (targetRoom, minEnergy, maxDist = 8, role) => {
    const eligible = producers
      .filter((p) =>
        p.energyCapacity >= (getRoleEnergyCap(role, p.roomName) || minEnergy) &&
        (!targetRoom || getLinearDist(p.roomName, targetRoom) <= maxDist)
      )
      .sort((a, b) => {
        // 1. Prefer idle spawns
        if (a.hasFreeSpawn !== b.hasFreeSpawn) return a.hasFreeSpawn ? -1 : 1;
        // 2. Prefer higher energy capacity for larger bodies
        if (Math.abs(a.energyCapacity - b.energyCapacity) >= 250) {
          return b.energyCapacity - a.energyCapacity;
        }
        // 3. Prefer closer distance to targetRoom
        if (targetRoom) {
          return getLinearDist(a.roomName, targetRoom) - getLinearDist(b.roomName, targetRoom);
        }
        return b.energyAvailable - a.energyAvailable;
      });
    return eligible[0] || null;
  };

  const enqueue = (role, targetRoom, minEnergy, priority, maxDist = 8) => {
    const producer = pickBestProducer(targetRoom, minEnergy, maxDist, role);
    if (!producer) return;
    const roleCap = getRoleEnergyCap(role, producer.roomName);
    orders.push({
      id: `${role}:${targetRoom || 'GLOBAL'}:${orders.length}`,
      role,
      targetRoom: targetRoom || '',
      minEnergy: roleCap || minEnergy,
      assignedRoom: producer.roomName,
      priority
    });
  };

  // 1. Colonization & Pioneer Orders (non-roombound)
  if (telemetry.conquerRoom) {
    const targetObj = rooms[telemetry.conquerRoom];
    const hasSpawn = Boolean(targetObj && targetObj.topology && targetObj.topology.spawns && targetObj.topology.spawns.length > 0);
    if (!hasSpawn) {
      const liveConquer = countLiveGlobalRole(rooms, 'conquer', telemetry.conquerRoom);
      for (let i = liveConquer; i < 2; i++) {
        enqueue('conquer', telemetry.conquerRoom, 650, 1, 10);
      }
    }
  }

  for (const rn of roomNames) {
    const r = rooms[rn];
    const hasSpawn = Boolean(r.topology && r.topology.spawns && r.topology.spawns.length > 0);
    const sites = Number(r.constructionSites) || 0;
    const desiredPioneers = !hasSpawn ? 4 : ((r.rcl || 1) <= 2 && sites > 0 ? 2 : 0);
    if (desiredPioneers > 0) {
      const livePioneers = countLiveGlobalRole(rooms, 'harvester', rn);
      for (let i = livePioneers; i < desiredPioneers; i++) {
        enqueue('harvester', rn, 600, 2, 8);
      }
    }
  }

  // 2. Military & Raid Orders (outsourced to highest-capacity military foundries)
  const militarySpecs = [
    { role: 'tank', target: telemetry.drainRoom || telemetry.attackRoom, count: telemetry.drainRoom ? 2 : 0, minE: 750 },
    { role: 'attacker', target: telemetry.attackRoom, count: telemetry.attackRoom ? 3 : 0, minE: 550 },
    { role: 'hunter', target: telemetry.attackRoom, count: 0, minE: 400 },
    { role: 'thief', target: telemetry.stealRoom, count: telemetry.stealRoom ? 2 : 0, minE: 400 }
  ];

  for (const spec of militarySpecs) {
    if (!spec.target || spec.count <= 0) continue;
    const live = countLiveGlobalRole(rooms, spec.role, spec.target);
    for (let i = live; i < spec.count; i++) {
      enqueue(spec.role, spec.target, spec.minE, 3, 12);
    }
  }

  // 3. Outsource Heavy Economic Creeps for Low-Capacity Rooms (< 700 max energy)
  for (const rn of roomNames) {
    const r = rooms[rn];
    const cap = Number(r.energyCapacity) || 0;
    const hasSpawn = Boolean(r.topology && r.topology.spawns && r.topology.spawns.length > 0);
    if (!hasSpawn || cap >= 700 || flows.mining === false) continue;

    const sources = (r.topology && r.topology.sources && r.topology.sources.length) || 2;
    const customMinerCount = telemetry.goalPopulace &&
      telemetry.goalPopulace[rn] &&
      telemetry.goalPopulace[rn].static_miner;
    const requestedMinerCount = customMinerCount === undefined
      ? sources
      : Number(customMinerCount);
    const targetMinerCount = Math.max(
      0,
      Math.min(
        sources,
        Number.isFinite(requestedMinerCount)
          ? Math.floor(requestedMinerCount)
          : sources
      )
    );
    const liveMiners = countLiveGlobalRole(rooms, 'static_miner', rn);
    for (let i = liveMiners; i < targetMinerCount; i++) {
      enqueue('static_miner', rn, 550, 4, 5);
    }
  }

  // 4. Outsource Remote Mining Creeps to Nearest High-Capacity Colony
  for (const remoteRoom of Object.keys(remoteMines)) {
    const cfg = remoteMines[remoteRoom];
    if (!cfg) continue;
    if (rooms[remoteRoom] && rooms[remoteRoom].topology && rooms[remoteRoom].topology.spawns && rooms[remoteRoom].topology.spawns.length > 0) {
      continue;
    }
    const rSources = Math.max(
      0,
      Math.floor(Number((roomIntel[remoteRoom] && roomIntel[remoteRoom].sources) || 2))
    );
    const liveRMiners = countLiveGlobalRole(rooms, 'remote_miner', remoteRoom);
    const liveRCarriers = countLiveGlobalRole(rooms, 'remote_carrier', remoteRoom);
    const liveReservers = countLiveGlobalRole(rooms, 'reserver', remoteRoom);

    for (let i = liveRMiners; flows.mining !== false && i < rSources; i++) {
      enqueue('remote_miner', remoteRoom, 700, 5, 6);
    }
    for (let i = liveRCarriers; i < rSources * 2; i++) {
      enqueue('remote_carrier', remoteRoom, 800, 5, 6);
    }
    if (cfg.reserve !== false && liveReservers < 1) {
      enqueue('reserver', remoteRoom, 650, 6, 6);
    }
  }

  // 5. Recon Scouts (lowest priority, outsourced to any idle spawn)
  if (Array.isArray(telemetry.scoutQueue) && telemetry.scoutQueue.length > 0) {
    if (countLiveGlobalRole(rooms, 'scout') === 0) {
      enqueue('scout', '', 50, 7, 15);
    }
  }

  orders.sort((a, b) => a.priority - b.priority);
  return orders;
}

module.exports = { computeGlobalOrders };
