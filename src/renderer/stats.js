/* PawDesk - statistics window
 * SPDX-License-Identifier: GPL-3.0-only */
(function () {
  const labels = document.querySelectorAll('[data-i18n]');
  const cards = document.querySelectorAll('#cards .v');
  const fmt = (n) => Math.round(n).toLocaleString();
  let lang, loading = false;

  function formatActive(seconds, strings) {
    const minutes = Math.floor(seconds / 60);
    if (seconds > 0 && minutes === 0) return '<1 ' + strings.minutes;
    if (minutes < 60) return fmt(minutes) + ' ' + strings.minutes;
    return strings.statHoursMinutes.replace('{h}', fmt(Math.floor(minutes / 60))).replace('{m}', fmt(minutes % 60));
  }

  async function load() {
    if (document.hidden || loading) return;
    loading = true;
    try {
      const d = await window.paw.invoke('get-stats');
      if (document.hidden) return;
      const strings = window.PawI18n.t(d.lang);
      if (lang !== d.lang) {
        lang = d.lang;
        document.documentElement.lang = lang === 'en' ? 'en' : 'zh-CN';
        document.title = strings.statsTitle;
        for (const label of labels) label.textContent = strings[label.dataset.i18n];
      }
      const values = [
        fmt(d.today.keys), fmt(d.today.clicks), fmt(d.today.bestKpm),
        formatActive(d.today.activeSec, strings), fmt(d.totalKeys), fmt(d.totalClicks),
      ];
      for (let i = 0; i < values.length; i++) {
        if (cards[i].textContent !== values[i]) cards[i].textContent = values[i];
      }
      drawChart(d.week);
    } catch (err) {
      console.error('[stats]', err);
    } finally {
      loading = false;
    }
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
      const bh = Math.max(2, (h - 52) * (x.keys / max));
      const bx = pad + i * bw + bw * 0.2, by = h - 24 - bh;
      ctx.fillStyle = i === week.length - 1 ? '#e58aa0' : '#e9cbb4';
      ctx.beginPath(); ctx.roundRect(bx, by, bw * 0.6, bh, 5); ctx.fill();
      ctx.fillStyle = '#a08474'; ctx.fillText(x.day, bx + bw * 0.3, h - 8);
      if (x.keys) { ctx.fillStyle = '#6b4636'; ctx.fillText(x.keys.toLocaleString(), bx + bw * 0.3, by - 5); }
    });
  }

  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') window.close(); });
  document.addEventListener('visibilitychange', load);
  load();
  setInterval(load, 5000);
})();
