window.PidNodes = {
  renderAll(ctx, r, flows) {
    const prim = window.PidPrimitives;
    if (!prim || !r) return;

    const topo = r.topology || {};
    const sources = topo.sources || [];
    const containers = topo.containers || [];
    const sourceContainers = containers.filter(c => c.isSourceBuffer);
    const bufferContainers = containers.filter(c => !c.isSourceBuffer);
    const creeps = topo.creeps || [];
    const spawns = topo.spawns || [];
    const towers = topo.towers || [];

    const miners = creeps.filter(c => c.role === 'static_miner');
    const carriers = creeps.filter(c => c.role === 'carrier');
    const harvesters = creeps.filter(c => c.role === 'harvester');
    const upgraders = creeps.filter(c => c.role === 'upgrader');
    const builders = creeps.filter(c => c.role === 'builder');

    const miningOpen = flows.mining !== false;
    const carriersOpen = flows.carriers !== false;
    const towersOpen = flows.towers !== false;
    const upgOpen = flows.upgrading !== false;
    const bldOpen = flows.building !== false;

    // Column 1: Raw Sources & Ground Drops
    sources.slice(0, 2).forEach((src, idx) => {
      const y = idx === 0 ? 45 : 175;
      const pct = src.energyCapacity ? (src.energy / src.energyCapacity) * 100 : 0;
      prim.drawTank(ctx, 15, y, 140, 85,
        `SRC-0${idx + 1} [${src.x},${src.y}]`,
        `${src.energy}/${src.energyCapacity} (R:${src.ticksToRegeneration}t)`,
        pct, '#ffab00');
    });

    const droppedEnergy = r.droppedEnergy || 0;
    prim.drawTank(ctx, 15, 325, 140, 85,
      'GROUND DROPS', `${droppedEnergy} ENERGY`,
      Math.min(100, (droppedEnergy / 1000) * 100), droppedEnergy > 300 ? '#ff3d57' : '#64748b');

    // Column 2: Static Miners, Source Containers & Backup Logistics
    const totalMinerEnergy = miners.reduce((s, m) => s + m.energy, 0);
    const totalMinerCap = miners.reduce((s, m) => s + m.capacity, 0) || 50;
    prim.drawTank(ctx, 200, 45, 150, 85,
      `STATIC MINERS (${miners.length})`,
      miningOpen ? `BUF: ${totalMinerEnergy}/${totalMinerCap}` : 'VALVE CLOSED',
      (totalMinerEnergy / totalMinerCap) * 100, miningOpen ? '#e040fb' : '#ff3d57');

    const srcContEnergy = sourceContainers.reduce((s, c) => s + c.energy, 0);
    const srcContCap = sourceContainers.reduce((s, c) => s + c.capacity, 0) || 2000;
    prim.drawTank(ctx, 200, 180, 150, 85,
      `SRC CONTAINERS (${sourceContainers.length})`, `${srcContEnergy} / ${srcContCap}`,
      sourceContainers.length ? (srcContEnergy / srcContCap) * 100 : 0, '#e040fb');

    const harvEnergy = harvesters.reduce((s, h) => s + h.energy, 0);
    const harvCap = Math.max(1, harvesters.reduce((s, h) => s + h.capacity, 0));
    prim.drawTank(ctx, 200, 325, 150, 85,
      `BACKUP LOGISTICS (${harvesters.length})`,
      harvesters.length ? `LOAD: ${harvEnergy}/${harvCap}` : 'STANDBY // TOW',
      harvesters.length ? (harvEnergy / harvCap) * 100 : 0, '#00e5ff');

    // Column 3: Carrier Logistics Bus
    const carrierEnergy = carriers.reduce((s, c) => s + c.energy, 0);
    const carrierCap = carriers.reduce((s, c) => s + c.capacity, 0) || 1;
    prim.drawTank(ctx, 415, 195, 120, 125,
      `CARRIER BUS (${carriers.length})`,
      carriersOpen ? `${carrierEnergy} / ${carrierCap}` : 'VALVE CLOSED',
      carriers.length ? (carrierEnergy / carrierCap) * 100 : 0, carriersOpen ? '#00e676' : '#ff3d57');

    // Column 4: Upgraders, Builders & Storage/Buffers
    const upgEnergy = upgraders.reduce((s, u) => s + u.energy, 0);
    const upgCap = upgraders.reduce((s, u) => s + u.capacity, 0) || 1;
    prim.drawTank(ctx, 600, 175, 150, 80,
      `UPGRADERS (${upgraders.length})`,
      upgOpen ? `${upgEnergy}/${upgCap} (${r.upgraderWorkParts || 0}W)` : 'VALVE CLOSED',
      upgraders.length ? (upgEnergy / upgCap) * 100 : 0, upgOpen ? '#00e5ff' : '#ff3d57');

    const bldEnergy = builders.reduce((s, b) => s + b.energy, 0);
    const bldCap = builders.reduce((s, b) => s + b.capacity, 0) || 1;
    prim.drawTank(ctx, 600, 295, 150, 80,
      `BUILDERS (${builders.length})`,
      bldOpen ? `${bldEnergy}/${bldCap} (${r.builderWorkParts || 0}W)` : 'VALVE CLOSED',
      builders.length ? (bldEnergy / bldCap) * 100 : 0, bldOpen ? '#90caf9' : '#ff3d57');

    const storeEnergy = r.storage ? r.storage.energy : bufferContainers.reduce((s, c) => s + c.energy, 0);
    const storeCap = r.storage ? r.storage.capacity : (bufferContainers.reduce((s, c) => s + c.capacity, 0) || 2000);
    prim.drawTank(ctx, 600, 415, 150, 85,
      r.storage ? 'MAIN STORAGE' : `BUFFER TANKS (${bufferContainers.length})`,
      `${storeEnergy.toLocaleString()} / ${storeCap.toLocaleString()}`,
      storeCap ? (storeEnergy / storeCap) * 100 : 0, '#ffab00');

    // Column 5: Final Sinks (Spawns/Ext, Towers, Controller, Construction Sites)
    const spawnPct = r.energyCapacity ? (r.energyAvailable / r.energyCapacity) * 100 : 0;
    const activeSpawn = spawns.find(s => s.spawning);
    prim.drawTank(ctx, 795, 35, 150, 75,
      'SPAWN & EXT',
      activeSpawn ? `${activeSpawn.spawning.role} (${activeSpawn.spawning.remaining}t)` : `${r.energyAvailable}/${r.energyCapacity}`,
      spawnPct, '#00e676');

    const towerEnergy = towers.reduce((s, t) => s + t.energy, 0);
    const towerCap = towers.reduce((s, t) => s + t.capacity, 0) || 1000;
    prim.drawTank(ctx, 795, 125, 150, 75,
      `TOWERS (${towers.length})`,
      towersOpen ? `${towerEnergy} / ${towerCap}` : 'REFILL PAUSED',
      towers.length ? (towerEnergy / towerCap) * 100 : 0, towersOpen ? '#ff3d57' : '#64748b');

    const rclPct = r.rclProgressTotal ? (r.rclProgress / r.rclProgressTotal) * 100 : 100;
    prim.drawTank(ctx, 795, 220, 150, 85,
      `CONTROLLER RCL-${r.rcl}`,
      `PROGRESS: ${rclPct.toFixed(1)}%`,
      rclPct, '#00e5ff');

    const sitePct = r.buildProgressTotal ? (r.buildProgress / r.buildProgressTotal) * 100 : 0;
    prim.drawTank(ctx, 795, 330, 150, 85,
      `BUILD SITES (${r.constructionSites || 0})`,
      r.constructionSites ? `${r.buildProgressRemaining.toLocaleString()} REM` : 'NO SITES',
      sitePct, '#90caf9');
  }
};
