window.PidRenderer = {
  dashOffset: 0,
  lastRoomData: null,
  lastFlows: {},
  animStarted: false,
  recentRoutes: new Map(),

  recordRecentTransfers(liveTransfers) {
    const now = Date.now();
    if (Array.isArray(liveTransfers)) {
      liveTransfers.forEach((tr) => {
        const key = tr.from + '->' + tr.to;
        this.recentRoutes.set(key, {
          expiresAt: now + 6500,
          amount: tr.amount || 0,
          count: tr.count || 1
        });
      });
    }
    for (const [key, info] of this.recentRoutes.entries()) {
      if (info.expiresAt < now) {
        this.recentRoutes.delete(key);
      }
    }
  },

  isRouteActive(fromTag, toTag) {
    return this.recentRoutes.has(fromTag + '->' + toTag);
  },

  drawFrame() {
    const canvas = document.getElementById('pid-canvas');
    const r = this.lastRoomData;
    if (!canvas || !r) return;

    const ctx = canvas.getContext('2d');

    if (window.PidPrimitives) {
      window.PidPrimitives.drawGrid(ctx, 960, 540, 20);
      window.PidPrimitives.drawStageHeaders(ctx);
    }

    if (window.PidPipes) {
      window.PidPipes.renderAll(
        ctx,
        this.lastFlows,
        (fromTag, toTag) => this.isRouteActive(fromTag, toTag),
        this.dashOffset
      );
    }

    if (window.PidNodes) {
      window.PidNodes.renderAll(ctx, r, this.lastFlows);
    }
  },

  render(r, flows) {
    this.lastRoomData = r;
    this.lastFlows = flows || {};
    this.recordRecentTransfers(r && r.liveTransfers);
    this.drawFrame();

    if (!this.animStarted) {
      this.animStarted = true;
      setInterval(() => {
        this.dashOffset = (this.dashOffset + 2) % 14;
        this.drawFrame();
      }, 110);
    }
  }
};
