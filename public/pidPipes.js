window.PidPipes = {
  renderAll(ctx, flows, isRouteActive, dashOffset) {
    const prim = window.PidPrimitives;
    if (!prim) return;

    const miningOpen = flows.mining !== false;
    const carriersOpen = flows.carriers !== false;
    const towersOpen = flows.towers !== false;
    const upgOpen = flows.upgrading !== false;
    const bldOpen = flows.building !== false;

    const draw = (coords, active, color, closed = false) => {
      prim.drawPipe(ctx, coords, active, color, dashOffset, closed);
    };

    // Stage 1 -> Stage 2: Sources to Miners & Backup Logistics
    draw('155,85 200,85', isRouteActive('source', 'static_miner'), '#ffab00', !miningOpen);
    draw('155,215 180,215 180,105 200,105', isRouteActive('source', 'static_miner'), '#ffab00', !miningOpen);
    draw('155,235 180,235 180,365 200,365', isRouteActive('source', 'harvester'), '#00e5ff', !miningOpen);

    // Stage 2: Static Miner to Source Container, Carrier Bus & Backup Logistics
    draw('275,130 275,180', isRouteActive('static_miner', 'source_container'), '#e040fb', false);
    draw('350,85 415,85 415,230', isRouteActive('static_miner', 'carrier'), '#00e676', !carriersOpen);
    draw('350,105 375,105 375,355 350,355', isRouteActive('static_miner', 'harvester'), '#00e5ff', false);

    // Stage 2 -> Stage 3: Source Containers, Ground Drops & Backup Logistics to Carrier Bus
    draw('350,225 415,225', isRouteActive('source_container', 'carrier'), '#e040fb', !carriersOpen);
    draw('155,365 200,365', isRouteActive('drop', 'harvester'), '#ffee58', false);
    draw('155,385 385,385 385,270 415,270', isRouteActive('drop', 'carrier'), '#ffee58', !carriersOpen);
    draw('350,365 400,365 400,290 415,290', isRouteActive('harvester', 'carrier'), '#00e5ff', !carriersOpen);

    // Stage 3 -> Stage 4: Carrier Bus to Upgraders, Builders & Storage/Buffers
    const carrierToUpg = isRouteActive('carrier', 'upgrader');
    const carrierToBld = isRouteActive('carrier', 'builder');
    const carrierToStorage = isRouteActive('carrier', 'storage') || isRouteActive('carrier', 'buffer_container');
    const storageToCarrier = isRouteActive('storage', 'carrier') || isRouteActive('buffer_container', 'carrier');

    draw('535,230 570,230 570,215 600,215', carrierToUpg, '#00e5ff', !upgOpen);
    draw('535,250 570,250 570,335 600,335', carrierToBld, '#90caf9', !bldOpen);
    draw('535,275 560,275 560,445 600,445', carrierToStorage, '#ffab00', false);
    draw('600,465 545,465 545,305 535,305', storageToCarrier, '#ffab00', false);

    // Stage 3/2 -> Stage 5: Primary Sinks (Spawn/Extensions & Towers)
    const toSpawn =
      isRouteActive('carrier', 'spawn') ||
      isRouteActive('carrier', 'extension') ||
      isRouteActive('harvester', 'spawn') ||
      isRouteActive('harvester', 'extension') ||
      isRouteActive('static_miner', 'spawn') ||
      isRouteActive('static_miner', 'extension');

    const toTower =
      isRouteActive('carrier', 'tower') ||
      isRouteActive('harvester', 'tower') ||
      isRouteActive('static_miner', 'tower');

    draw('535,210 555,210 555,75 795,75', toSpawn, '#00e676', !carriersOpen);
    draw('535,220 580,220 580,155 795,155', toTower, '#ff3d57', !towersOpen);

    // Stage 4 -> Stage 5: Workers & Buffers to Controller & Construction Sites
    const upgToCtrl = isRouteActive('upgrader', 'controller') || isRouteActive('harvester', 'controller');
    const bldToSite = isRouteActive('builder', 'construction') || isRouteActive('harvester', 'construction');
    const storeToUpg = isRouteActive('storage', 'upgrader') || isRouteActive('buffer_container', 'upgrader');
    const storeToBld = isRouteActive('storage', 'builder') || isRouteActive('buffer_container', 'builder');

    draw('750,215 775,215 775,255 795,255', upgToCtrl, '#00e5ff', !upgOpen);
    draw('750,335 775,335 775,375 795,375', bldToSite, '#90caf9', !bldOpen);
    draw('675,415 675,380', storeToBld, '#ff00ff', false);
    draw('750,435 765,435 765,235 750,235', storeToUpg, '#ff00ff', false);
  }
};
