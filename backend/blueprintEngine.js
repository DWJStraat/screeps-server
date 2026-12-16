// blueprintEngine.js — Server-side A* road & base blueprint planner (zero Screeps CPU)

const EXTENSION_CAPS = { 1: 0, 2: 5, 3: 10, 4: 20, 5: 30, 6: 40, 7: 50, 8: 60 };
const TOWER_CAPS = { 1: 0, 2: 0, 3: 1, 4: 1, 5: 2, 6: 2, 7: 3, 8: 6 };

const terrainCache = {};

function getTile(terrainStr, x, y) {
  if (x < 0 || x > 49 || y < 0 || y > 49) return 1;
  return Number(terrainStr[y * 50 + x] || 1);
}

function isWalkable(terrainStr, x, y, blockedSet) {
  if (x <= 1 || x >= 48 || y <= 1 || y >= 48) return false;
  if (getTile(terrainStr, x, y) === 1) return false;
  if (blockedSet && blockedSet.has(`${x},${y}`)) return false;
  return true;
}

/**
 * Lightweight A* pathfinder running on the Node.js server
 */
function findServerRoadPath(terrainStr, start, goal, range, roadSet, blockedSet) {
  const open = [{ x: start.x, y: start.y, g: 0, f: Math.max(Math.abs(start.x - goal.x), Math.abs(start.y - goal.y)), parent: null }];
  const closed = new Set();

  while (open.length > 0) {
    open.sort((a, b) => a.f - b.f);
    const curr = open.shift();
    const key = `${curr.x},${curr.y}`;
    if (closed.has(key)) continue;
    closed.add(key);

    const dist = Math.max(Math.abs(curr.x - goal.x), Math.abs(curr.y - goal.y));
    if (dist <= range) {
      const path = [];
      let node = curr;
      while (node) {
        path.unshift({ x: node.x, y: node.y });
        node = node.parent;
      }
      return path;
    }

    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        if (dx === 0 && dy === 0) continue;
        const nx = curr.x + dx;
        const ny = curr.y + dy;
        const nKey = `${nx},${ny}`;
        if (closed.has(nKey)) continue;
        if (!isWalkable(terrainStr, nx, ny, blockedSet)) continue;

        const t = getTile(terrainStr, nx, ny);
        const stepCost = roadSet.has(nKey) ? 1 : (t === 2 ? 4 : 2);
        const g = curr.g + stepCost;
        const h = Math.max(Math.abs(nx - goal.x), Math.abs(ny - goal.y)) * 1.5;
        open.push({ x: nx, y: ny, g, f: g + h, parent: curr });
      }
    }
  }
  return [];
}

function findBestAdjacentTile(terrainStr, targetPos, anchorPos, blockedSet) {
  let best = null;
  let bestScore = Infinity;
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      if (dx === 0 && dy === 0) continue;
      const x = targetPos.x + dx;
      const y = targetPos.y + dy;
      if (!isWalkable(terrainStr, x, y, blockedSet)) continue;
      const dist = Math.abs(x - anchorPos.x) + Math.abs(y - anchorPos.y);
      const swampPenalty = getTile(terrainStr, x, y) === 2 ? 3 : 0;
      if (dist + swampPenalty < bestScore) {
        bestScore = dist + swampPenalty;
        best = { x, y };
      }
    }
  }
  return best;
}

function computeRoomBlueprint(roomName, roomData) {
  if (roomData.terrain && roomData.terrain.length === 2500) {
    terrainCache[roomName] = roomData.terrain;
  }
  const terrainStr = terrainCache[roomName];
  if (!terrainStr) return null;

  const topo = roomData.topology || {};
  const spawns = Array.isArray(topo.spawns) ? topo.spawns : [];
  const sources = Array.isArray(topo.sources) ? topo.sources : [];
  const controller = topo.controller;
  const rcl = Number(roomData.rcl) || 1;

  if (spawns.length === 0 || !controller) return null;
  const anchor = spawns[0];

  const blockedSet = new Set();
  const roadSet = new Set();
  const plan = [];

  const addBuild = (x, y, structureType) => {
    const key = `${x},${y}`;
    if (structureType === 'road') {
      if (blockedSet.has(key) || roadSet.has(key)) return;
      roadSet.add(key);
      plan.push({ x, y, type: 'road' });
    } else {
      if (blockedSet.has(key)) return;
      blockedSet.add(key);
      plan.push({ x, y, type: structureType });
    }
  };

  for (const sp of spawns) {
    blockedSet.add(`${sp.x},${sp.y}`);
  }
  blockedSet.add(`${controller.x},${controller.y}`);
  for (const src of sources) {
    blockedSet.add(`${src.x},${src.y}`);
  }

  // 1. Source Containers & Roads from Spawn to each Source Container
  const sourceContainers = [];
  for (const src of sources) {
    const spot = findBestAdjacentTile(terrainStr, src, anchor, blockedSet);
    if (spot) {
      addBuild(spot.x, spot.y, 'container');
      sourceContainers.push(spot);
      const roadPath = findServerRoadPath(terrainStr, anchor, spot, 1, roadSet, blockedSet);
      for (const step of roadPath) {
        addBuild(step.x, step.y, 'road');
      }
    }
  }

  // 2. Controller Container (at range 2-3) & Road from Spawn to Controller
  const ctrlRoad = findServerRoadPath(terrainStr, anchor, controller, 2, roadSet, blockedSet);
  if (ctrlRoad.length > 0) {
    const ctrlDrop = ctrlRoad[ctrlRoad.length - 1];
    addBuild(ctrlDrop.x, ctrlDrop.y, 'container');
    for (let i = 0; i < ctrlRoad.length - 1; i++) {
      addBuild(ctrlRoad[i].x, ctrlRoad[i].y, 'road');
    }
  }

  // 3. Towers (RCL 3+) placed near Spawn
  const maxTowers = TOWER_CAPS[rcl] || 0;
  let placedTowers = 0;
  for (let r = 2; r <= 6 && placedTowers < maxTowers; r++) {
    for (let dx = -r; dx <= r && placedTowers < maxTowers; dx++) {
      for (let dy = -r; dy <= r && placedTowers < maxTowers; dy++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = anchor.x + dx;
        const y = anchor.y + dy;
        if (!isWalkable(terrainStr, x, y, blockedSet) || roadSet.has(`${x},${y}`)) continue;
        addBuild(x, y, 'tower');
        placedTowers += 1;
      }
    }
  }

  // 4. Storage (RCL 4+) adjacent to Spawn hub
  if (rcl >= 4) {
    for (let r = 2; r <= 5; r++) {
      let placedStorage = false;
      for (let dx = -r; dx <= r && !placedStorage; dx++) {
        for (let dy = -r; dy <= r && !placedStorage; dy++) {
          const x = anchor.x + dx;
          const y = anchor.y + dy;
          if (!isWalkable(terrainStr, x, y, blockedSet) || roadSet.has(`${x},${y}`)) continue;
          addBuild(x, y, 'storage');
          placedStorage = true;
        }
      }
      if (placedStorage) break;
    }
  }

  // 5. Checkerboard Extension Grid (keeps diagonal lanes open so creeps never get trapped)
  const maxExtensions = EXTENSION_CAPS[rcl] || 0;
  let placedExts = 0;
  for (let r = 2; r <= 12 && placedExts < maxExtensions; r++) {
    for (let dx = -r; dx <= r && placedExts < maxExtensions; dx++) {
      for (let dy = -r; dy <= r && placedExts < maxExtensions; dy++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        // Checkerboard parity: even tiles = extensions, odd tiles = access roads
        if ((Math.abs(dx) + Math.abs(dy)) % 2 !== 0) continue;
        const x = anchor.x + dx;
        const y = anchor.y + dy;
        if (!isWalkable(terrainStr, x, y, blockedSet) || roadSet.has(`${x},${y}`)) continue;
        addBuild(x, y, 'extension');
        placedExts += 1;
      }
    }
  }

  // 6. Protective Ramparts over Spawns, Towers & Storage (RCL 3+)
  if (rcl >= 3) {
    for (const item of plan.slice()) {
      if (item.type === 'tower' || item.type === 'storage') {
        plan.push({ x: item.x, y: item.y, type: 'rampart' });
      }
    }
    for (const sp of spawns) {
      plan.push({ x: sp.x, y: sp.y, type: 'rampart' });
    }
  }

  // 7. Energy Links (RCL 5+): source, storage and controller links
  if (rcl >= 5) {
    for (const src of sources) {
      const linkSpot = findBestAdjacentTile(
        terrainStr,
        src,
        anchor,
        blockedSet
      );
      if (linkSpot) addBuild(linkSpot.x, linkSpot.y, 'link');
    }

    const ctrlLink = findBestAdjacentTile(
      terrainStr,
      controller,
      anchor,
      blockedSet
    );
    if (ctrlLink) addBuild(ctrlLink.x, ctrlLink.y, 'link');

    const storageItem = plan.find((item) => item.type === 'storage');
    if (storageItem) {
      const storageLink = findBestAdjacentTile(
        terrainStr,
        storageItem,
        anchor,
        blockedSet
      );
      if (storageLink) addBuild(storageLink.x, storageLink.y, 'link');
    }
  }

  // 8. Terminal (RCL 6+) adjacent to the room hub
  if (rcl >= 6) {
    for (let r = 2; r <= 5; r++) {
      let placedTerminal = false;
      for (let dx = -r; dx <= r && !placedTerminal; dx++) {
        for (let dy = -r; dy <= r && !placedTerminal; dy++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const x = anchor.x + dx;
          const y = anchor.y + dy;
          if (!isWalkable(terrainStr, x, y, blockedSet) || roadSet.has(`${x},${y}`)) continue;
          addBuild(x, y, 'terminal');
          placedTerminal = true;
        }
      }
      if (placedTerminal) break;
    }

    const minerals = Array.isArray(topo.minerals) ? topo.minerals : [];
    for (const mineral of minerals) {
      if (!blockedSet.has(`${mineral.x},${mineral.y}`)) {
        addBuild(mineral.x, mineral.y, 'extractor');
      }
    }
  }

  return plan;
}

function computeAllBlueprints(telemetry) {
  if (!telemetry || !telemetry.rooms) return null;
  const result = {};
  let hasAny = false;

  for (const rn of Object.keys(telemetry.rooms)) {
    const bp = computeRoomBlueprint(rn, telemetry.rooms[rn]);
    if (bp) {
      result[rn] = bp;
      hasAny = true;
    }
  }
  return hasAny ? result : null;
}

module.exports = { computeAllBlueprints };
