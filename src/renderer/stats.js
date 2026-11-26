/* PawDesk - statistics window
 * SPDX-License-Identifier: GPL-3.0-only */
(async function () {
  async function load() {
    const d = await window.paw.invoke('get-stats');
    const L = window.PawI18n.t(d.lang);
    document.title = L.statsTitle;
    document.getElementById('title').textContent = L.statsTitle;
    document.getElementById('weekTitle').textContent = L.statWeek;
    document.getElementById('note').textContent = L.privacyNote;
    const fmt = (n) => Math.round(n).toLocaleString();
    const cards = [
      [fmt(d.today.keys), L.statToday], [fmt(d.today.clicks), L.statClicks],
      [fmt(d.today.bestKpm), L.statBest], [fmt(d.today.activeSec / 60) + ' ' + L.minutes, L.statActive],
      [fmt(d.totalKeys), L.statTotal], [fmt(d.totalClicks), L.statTotalClicks],
    ];
    const box = document.getElementById('cards');
    box.textContent = '';
    for (const [v, k] of cards) {
      const c = document.createElement('div'); c.className = 'card';
      const a = document.createElement('div'); a.className = 'v'; a.textContent = v;
      const b = document.createElement('div'); b.className = 'k'; b.textContent = k;
      c.append(a, b); box.append(c);
    }
    drawChart(d.week);
  }

  function drawChart(week) {
    const cv = document.getElementById('chart');
    const dpr = window.devicePixelRatio || 1;
    const w = cv.clientWidth, h = cv.clientHeight;
    cv.width = w * dpr; cv.height = h * dpr;
    const ctx = cv.getContext('2d'); ctx.scale(dpr, dpr);
    const max = Math.max(1, ...week.map((x) => x.keys));
    const pad = 18, bw = (w - pad * 2) / week.length;
    ctx.font = '11px "Segoe UI", sans-serif'; ctx.textAlign = 'center';
    week.forEach((x, i) => {
      const bh = (h - 52) * (x.keys / max);
      const bx = pad + i * bw + bw * 0.2, by = h - 24 - bh;
      ctx.fillStyle = i === week.length - 1 ? '#e58aa0' : '#e9cbb4';
      ctx.beginPath(); ctx.roundRect(bx, by, bw * 0.6, Math.max(2, bh), 5); ctx.fill();
      ctx.fillStyle = '#a08474'; ctx.fillText(x.day, bx + bw * 0.3, h - 8);
      if (x.keys) { ctx.fillStyle = '#6b4636'; ctx.fillText(x.keys.toLocaleString(), bx + bw * 0.3, by - 5); }
    });
  }

  await load();
  setInterval(load, 5000);
})();
