// quotaEngine.js — Computes optimal per-room & remote workforce quotas off-game

function parseRoomCoords(roomName) {
  const m = /^([WE])(\d+)([NS])(\d+)$/.exec(String(roomName || ''));
  if (!m) return { x: 0, y: 0 };
  return {
    x: (m[1] === 'W' ? -1 : 1) * Number(m[2]),
    y: (m[3] === 'N' ? -1 : 1) * Number(m[4])
  };
}

function capMinerCount(requestedCount, sourceCount) {
  const parsedCount = Number(requestedCount);
  const count = Number.isFinite(parsedCount) ? Math.floor(parsedCount) : sourceCount;
  return Math.max(0, Math.min(sourceCount, count));
}

function computeServerQuotas(telemetry) {
  if (!telemetry || !telemetry.rooms) return null;

  const rooms = telemetry.rooms;
  const roomNames = Object.keys(rooms);
  if (roomNames.length === 0) return null;

  const flows = telemetry.flows || {};
  const remoteMines = telemetry.remoteMines || {};
  const roomIntel = telemetry.roomIntel || {};
  const goalPopulace = telemetry.goalPopulace || {};

  const quotas = {};
  const pioneerTargets = [];

  for (const rn of roomNames) {
    const r = rooms[rn];
    const custom = goalPopulace[rn] || {};
    const topo = r.topology || {};
    const spawns = Array.isArray(topo.spawns) ? topo.spawns : [];
    const sources = Array.isArray(topo.sources) ? topo.sources : [];
    const creeps = Array.isArray(topo.creeps) ? topo.creeps : [];

    const hasSpawn = spawns.length > 0;
    const sourceCount = sources.length || 2;
    const siteCount = Number(r.constructionSites) || 0;
    const hostilesCount = Number(r.hostiles) || 0;
    const downgradeRisk = Boolean(r.downgradeRisk);

    // Track rooms needing pioneer harvesters from mature donor colonies
    if (!hasSpawn) {
      pioneerTargets.push({ roomName: rn, desiredPioneers: 4 });
    } else if ((r.rcl || 1) <= 2 && siteCount > 0) {
      pioneerTargets.push({ roomName: rn, desiredPioneers: 2 });
    }

    const activeCarriers = creeps.filter((c) => c.role === 'carrier').length;
    const activeMiners = creeps.filter(
      (c) => c.role === 'static_miner' && (c.workParts === undefined || Number(c.workParts) > 0)
    ).length;

    // Compute exact role headcounts on the server
    const guard = custom.guard !== undefined
      ? custom.guard
      : (hostilesCount > 0 ? Math.min(5, hostilesCount + 1) : 0);

    const static_miner = flows.mining === false
      ? 0
      : capMinerCount(custom.static_miner, sourceCount);

    const carrier = flows.carriers === false
      ? 0
      : (custom.carrier !== undefined
          ? custom.carrier
          : (activeMiners > 0 ? sourceCount * 2 : 0));

    const harvester = custom.harvester !== undefined
      ? custom.harvester
      : (downgradeRisk ? Math.max(1, activeCarriers === 0 ? 2 : 1) : (activeCarriers === 0 ? 2 : 0));

    const upgrader = flows.upgrading === false
      ? 0
      : (custom.upgrader !== undefined ? custom.upgrader : 1);

    const builder = flows.building === false
      ? 0
      : (custom.builder !== undefined
          ? custom.builder
          : (siteCount > 0 ? (activeCarriers > 0 ? 1 : 2) : 0));

    const tank = custom.tank !== undefined ? custom.tank : 0;
    const attacker = custom.attacker !== undefined
      ? custom.attacker
      : (telemetry.attackRoom ? 3 : 0);
    const hunter = custom.hunter !== undefined ? custom.hunter : 0;
    const thief = custom.thief !== undefined ? custom.thief : 0;

    const conquerTargetObj = telemetry.conquerRoom ? rooms[telemetry.conquerRoom] : null;
    const conquerTargetHasSpawn = Boolean(
      conquerTargetObj &&
      conquerTargetObj.topology &&
      Array.isArray(conquerTargetObj.topology.spawns) &&
      conquerTargetObj.topology.spawns.length > 0
    );
    const conquer = custom.conquer !== undefined
      ? custom.conquer
      : (telemetry.conquerRoom && !conquerTargetHasSpawn ? 2 : 0);

    // Collect remote mining quotas anchored to this room
    const remotes = [];
    for (const remoteRoom of Object.keys(remoteMines)) {
      const cfg = remoteMines[remoteRoom];
      if (!cfg || cfg.homeRoom !== rn) continue;

      const ownedRemote = rooms[remoteRoom];
      if (ownedRemote && ownedRemote.topology && Array.isArray(ownedRemote.topology.spawns) && ownedRemote.topology.spawns.length > 0) {
        continue; // Already settled into a full colony
      }

      const intel = roomIntel[remoteRoom] || {};
      const rSources = Math.max(0, Math.floor(Number(intel.sources) || 2));
      remotes.push({
        targetRoom: remoteRoom,
        miners: rSources,
        carriers: rSources * 2,
        reservers: cfg.reserve !== false && (r.energyCapacity || 0) >= 650 ? 1 : 0
      });
    }

    quotas[rn] = {
      roles: {
        guard,
        harvester,
        static_miner,
        carrier,
        upgrader,
        builder,
        thief,
        tank,
        attacker,
        hunter,
        conquer
      },
      remotes,
      pioneers: []
    };
  }

  // Assign pioneer dispatches to the nearest mature donor room (RCL >= 3, >= 550 energy capacity)
  const donorRooms = roomNames.filter((rn) => {
    const r = rooms[rn];
    const hasSpawn = r.topology && Array.isArray(r.topology.spawns) && r.topology.spawns.length > 0;
    return hasSpawn && (r.rcl || 1) >= 3 && (r.energyCapacity || 0) >= 550;
  });

  for (const target of pioneerTargets) {
    if (donorRooms.length === 0) break;
    const tPos = parseRoomCoords(target.roomName);
    const sortedDonors = donorRooms
      .filter((d) => d !== target.roomName)
      .sort((a, b) => {
        const pa = parseRoomCoords(a);
        const pb = parseRoomCoords(b);
        return (Math.abs(pa.x - tPos.x) + Math.abs(pa.y - tPos.y)) -
               (Math.abs(pb.x - tPos.x) + Math.abs(pb.y - tPos.y));
      });

    const chosen = sortedDonors[0];
    if (chosen && quotas[chosen]) {
      quotas[chosen].pioneers.push({
        targetRoom: target.roomName,
        count: target.desiredPioneers
      });
    }
  }

  return quotas;
}

module.exports = { computeServerQuotas };
