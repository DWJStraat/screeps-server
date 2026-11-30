window.PidPrimitives = {
  drawGrid(ctx, width, height, step = 20) {
    ctx.fillStyle = '#0c1017';
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = '#141b26';
    ctx.lineWidth = 1;
    for (let x = step; x < width; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let y = step; y < height; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
  },

  drawStageHeaders(ctx) {
    ctx.fillStyle = '#64748b';
    ctx.font = 'bold 10px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('1. RAW GENERATION', 85, 22);
    ctx.fillText('2. EXTRACTION & BUFFERS', 275, 22);
    ctx.fillText('3. LOGISTICS BUS', 475, 22);
    ctx.fillText('4. WORKER / RESERVE', 675, 22);
    ctx.fillText('5. FINAL SINKS', 870, 22);
  },

  drawTank(ctx, x, y, w, h, label, sublabel, pct, color) {
    ctx.fillStyle = '#131a24';
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    if (ctx.roundRect) {
      ctx.roundRect(x, y, w, h, 4);
    } else {
      ctx.rect(x, y, w, h);
    }
    ctx.fill();
    ctx.stroke();

    const clamped = Math.max(0, Math.min(100, pct || 0));
    const fillH = ((h - 24) * clamped) / 100;
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.25;
    ctx.fillRect(x + 4, y + h - 4 - fillH, w - 8, fillH);
    ctx.globalAlpha = 1.0;

    ctx.fillStyle = '#e6edf3';
    ctx.font = 'bold 10px Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(label, x + 7, y + 14);

    ctx.fillStyle = color;
    ctx.font = 'bold 13px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(clamped.toFixed(0) + '%', x + w / 2, y + h / 2 + 7);

    ctx.fillStyle = '#8b949e';
    ctx.font = '9.5px Consolas, monospace';
    ctx.fillText(sublabel, x + w / 2, y + h - 6);
  },

  drawArrowhead(ctx, fromPt, toPt, color) {
    const dx = toPt.x - fromPt.x;
    const dy = toPt.y - fromPt.y;
    const len = Math.hypot(dx, dy);
    if (len === 0) return;

    const ux = dx / len;
    const uy = dy / len;
    const px = -uy;
    const py = ux;

    const headLen = 8;
    const headHalfW = 4.5;
    const baseX = toPt.x - ux * headLen;
    const baseY = toPt.y - uy * headLen;

    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(toPt.x, toPt.y);
    ctx.lineTo(baseX + px * headHalfW, baseY + py * headHalfW);
    ctx.lineTo(baseX - px * headHalfW, baseY - py * headHalfW);
    ctx.closePath();
    ctx.fill();
  },

  drawPipe(ctx, coordStr, active, color, dashOffset, valveClosed = false) {
    const pts = coordStr.trim().split(/\s+/).map(pair => {
      const parts = pair.split(',');
      return { x: Number(parts.at(0)), y: Number(parts.at(1)) };
    });
    if (pts.length < 2) return;

    const tracePath = () => {
      ctx.beginPath();
      pts.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
      ctx.stroke();
    };

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Outer pipe casing
    ctx.strokeStyle = '#1d2636';
    ctx.lineWidth = 5;
    ctx.setLineDash(new Array(0));
    tracePath();

    if (valveClosed) {
      ctx.strokeStyle = '#ff3d57';
      ctx.lineWidth = 2;
      ctx.setLineDash(new Array(3, 4));
      ctx.lineDashOffset = 0;
      tracePath();
      ctx.setLineDash(new Array(0));
      return;
    }

    if (active) {
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.setLineDash(new Array(8, 6));
      ctx.lineDashOffset = -dashOffset;
      tracePath();
      ctx.setLineDash(new Array(0));
      this.drawArrowhead(ctx, pts.at(pts.length - 2), pts.at(pts.length - 1), color);
    } else {
      ctx.strokeStyle = '#2d3a4f';
      ctx.lineWidth = 1.5;
      ctx.setLineDash(new Array(4, 6));
      ctx.lineDashOffset = 0;
      tracePath();
      ctx.setLineDash(new Array(0));
    }
  }
};
