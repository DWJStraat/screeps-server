window.RadarRenderer = {
  renderRadar(r) {
    const canvas = document.getElementById('radar-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const scale = 6;

    ctx.fillStyle = '#0c1017';
    ctx.fillRect(0, 0, 300, 300);

    ctx.strokeStyle = '#18202c';
    ctx.lineWidth = 1;
    for (let i = 10; i < 50; i += 10) {
      ctx.beginPath();
      ctx.moveTo(i * scale, 0);
      ctx.lineTo(i * scale, 300);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(0, i * scale);
      ctx.lineTo(300, i * scale);
      ctx.stroke();
    }

    const topo = (r && r.topology) || {};

    const drawSquare = (x, y, color, size) => {
      if (typeof x !== 'number' || typeof y !== 'number') return;
      ctx.fillStyle = color;
      ctx.fillRect(x * scale - size / 2, y * scale - size / 2, size, size);
    };

    const drawCircle = (x, y, color, radius) => {
      if (typeof x !== 'number' || typeof y !== 'number') return;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x * scale, y * scale, radius, 0, Math.PI * 2);
      ctx.fill();
    };

    (topo.sources || []).forEach(s => drawSquare(s.x, s.y, '#ffab00', 8));
    (topo.containers || []).forEach(c => drawSquare(c.x, c.y, '#9c27b0', 6));
    if (r && r.storage) drawSquare(r.storage.x, r.storage.y, '#ffab00', 9);
    if (r && r.controllerPos) drawSquare(r.controllerPos.x, r.controllerPos.y, '#00e5ff', 7);
    (topo.spawns || []).forEach(sp => drawSquare(sp.x, sp.y, '#ff3d57', 8));
    (topo.towers || []).forEach(tw => drawSquare(tw.x, tw.y, '#ff3d57', 6));
    (topo.drops || []).forEach(d => drawCircle(d.x, d.y, '#ffee58', 2.5));

    const roleColors = {
      static_miner: '#e040fb',
      carrier: '#00e676',
      harvester: '#00e5ff',
      upgrader: '#ffffff',
      builder: '#90caf9',
      conquer: '#ff3d57'
    };

    (topo.creeps || []).forEach(c => {
      drawCircle(c.x, c.y, roleColors[c.role] || '#cccccc', 3.5);
    });

    if (!canvas.dataset.bound) {
      canvas.dataset.bound = 'true';
      canvas.addEventListener('mousemove', (e) => {
        const rect = canvas.getBoundingClientRect();
        const gx = Math.floor(((e.clientX - rect.left) / rect.width) * 50);
        const gy = Math.floor(((e.clientY - rect.top) / rect.height) * 50);
        const label = document.getElementById('radar-coords');
        if (label) label.textContent = `POS [${gx}, ${gy}]`;
      });
    }
  },

  renderUnitTable(r) {
    const creeps = (r && r.topology && r.topology.creeps) || [];
    const countEl = document.getElementById('unit-count');
    const tbodyEl = document.getElementById('unit-tbody');
    if (countEl) countEl.textContent = `${creeps.length} UNITS`;
    if (tbodyEl) {
      tbodyEl.innerHTML = creeps.map(c => {
        const displayRole = c.role === 'harvester' ? 'backup_logistics' : c.role;
        return `
          <tr>
            <td>${c.name}</td>
            <td><span class="pill">${displayRole}</span></td>
            <td style="color:var(--cyan)">${c.flag}</td>
            <td>${c.energy}/${c.capacity}</td>
          </tr>
        `;
      }).join('');
    }
  }
};
