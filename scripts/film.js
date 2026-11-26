/* Test-only helper for src/renderer/preview.html: runs the pet on a virtual clock and lays out
 * snapshots in a contact sheet, so animations can be checked frame by frame even when the browser
 * tab is in the background. Load with: import('/scripts/film.js') */
(function () {
  const real = performance.now.bind(performance);
  let vt = real();
  performance.now = () => vt;
  const stage = document.getElementById('stage');
  Object.assign(stage.style, { position: 'fixed', left: '0px', top: '0px', width: '840px', height: '792px', zIndex: 5 });
  window.dispatchEvent(new Event('resize'));
  const c = document.getElementById('c');
  const P = window.__paw;
  const step = (ms) => { const n = Math.ceil(ms / 16); for (let i = 0; i < n; i++) { vt += ms / n; P.tick(ms / n / 1000); } };
  // fn: action to start; times: ms after start to snapshot; crop: logical rect
  window.__film = (fn, times, crop = [0, 0, 420, 396], cols = 4, cell = 200, label = '') => {
    let g = document.getElementById('film');
    if (!g) { g = document.createElement('canvas'); g.id = 'film'; Object.assign(g.style, { position: 'fixed', left: 0, top: 0, zIndex: 99 }); document.body.appendChild(g); }
    const k = c.width / 420, ch = Math.round(cell * crop[3] / crop[2]), rows = Math.ceil(times.length / cols);
    g.width = cols * cell; g.height = rows * ch + (label ? 18 : 0);
    const gx = g.getContext('2d'); gx.fillStyle = '#8a9bb3'; gx.fillRect(0, 0, g.width, g.height);
    step(300);
    fn && fn();
    let t = 0;
    times.forEach((tm, i) => {
      step(tm - t); t = tm;
      const x = (i % cols) * cell, y = Math.floor(i / cols) * ch;
      gx.drawImage(c, crop[0] * k, crop[1] * k, crop[2] * k, crop[3] * k, x, y, cell, ch);
      gx.fillStyle = '#000'; gx.font = '12px sans-serif'; gx.fillText(tm + 'ms', x + 4, y + 14);
    });
    if (label) { gx.fillStyle = '#000'; gx.font = '13px sans-serif'; gx.fillText(label, 6, g.height - 4); }
    g.style.display = 'block';
    return g.toDataURL('image/png').length;
  };
  window.__step = step;
  window.__hide = () => { const g = document.getElementById('film'); if (g) g.style.display = 'none'; };
})();
