/* PawDesk - illustrated desk props: the wireless mouse and its pad (sprites from art/props).
 * The mouse faces the viewer (buttons toward us); the cat's paw rests on its back hump.
 * SPDX-License-Identifier: GPL-3.0-only */
(function (root) {
  const imgs = {};
  function img(name, base) {
    if (!imgs[name]) { const i = new Image(); i.src = `${base}assets/props/${name}.webp`; imgs[name] = i; }
    return imgs[name];
  }
  // every keyboard theme has its own matching mouse + pad; fall back to the latte set while loading
  const THEMED = ['latte', 'breathe', 'rgb', 'reactive', 'retro', 'sakura'];
  function themed(kind, th, base) {
    const id = th && THEMED.includes(th.id) ? th.id : 'latte';
    const i = img(`${kind}_${id}`, base);
    return ok(i) ? i : img(`${kind}_latte`, base);
  }
  const ok = (i) => i && i.complete && i.naturalWidth > 0;
  const MOUSE_H = 46;  // on-screen height of the mouse, logical px
  const PAD_W = 90;    // on-screen width of the pad
  const PAD_H = PAD_W * 118 / 260; // all themed pad sprites share these proportions
  const PAD_SHIFT = 8, PAD_DROP = 12; // pad centre sits a bit left of and in front of the mouse's resting spot

  function nearPad(home, x, y, margin) {
    return Math.abs(x - (home.x - PAD_SHIFT)) <= PAD_W / 2 + margin &&
      Math.abs(y - (home.y + PAD_DROP)) <= PAD_H / 2 + margin;
  }

  // pad: lies flat under the mouse's resting spot
  function drawPad(ctx, home, base, th) {
    const pad = themed('pad', th, base);
    if (!ok(pad)) return false;
    home = { x: home.x - PAD_SHIFT, y: home.y + PAD_DROP };
    const w = PAD_W, h = w * pad.naturalHeight / pad.naturalWidth;
    ctx.save();
    const g = ctx.createRadialGradient(home.x, home.y + 1, 4, home.x, home.y + 1, w * 0.6);
    g.addColorStop(0, 'rgba(40,28,20,0.18)'); g.addColorStop(1, 'rgba(40,28,20,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(home.x, home.y + 2, w * 0.58, h * 0.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.drawImage(pad, home.x - w / 2, home.y - h / 2, w, h);
    ctx.restore();
    return true;
  }

  // mouse: m = current position (moves a little with the real mouse), st.mouse.{l,r,wheel} = button/wheel state
  function drawMouse(ctx, st, m, th, base) {
    const im = themed('mouse', th, base);
    if (!ok(im)) return false;
    const h = MOUSE_H, w = h * im.naturalWidth / im.naturalHeight;
    const press = Math.max(st.mouse.l, st.mouse.r);
    const rot = st.mouse.ox * 0.01 + (st.mouse.yaw || 0); // turns with the forearm, tilts as the paw pushes it sideways
    ctx.save();
    // contact shadow
    ctx.fillStyle = 'rgba(40,28,20,0.22)';
    ctx.beginPath(); ctx.ellipse(m.x + 1, m.y + h * 0.36, w * 0.42, h * 0.13, 0, 0, Math.PI * 2); ctx.fill();
    ctx.translate(m.x, m.y + h * 0.42); ctx.rotate(rot);
    ctx.scale(1 + press * 0.015, 1 - press * 0.035);   // the shell gives a little on a click
    ctx.drawImage(im, -w / 2, -h, w, h);
    // pressed button glow (buttons are on the front half, toward the viewer)
    const glow = (side, a) => {
      if (a < 0.02) return;
      ctx.save(); ctx.globalAlpha = a * 0.55; ctx.globalCompositeOperation = 'lighter';
      const gx = side * w * 0.2, gy = -h * 0.28;
      const g = ctx.createRadialGradient(gx, gy, 1, gx, gy, w * 0.3);
      g.addColorStop(0, (th && th.glow) || '#ffe1a1'); g.addColorStop(1, 'rgba(255,225,161,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(gx, gy, w * 0.26, h * 0.2, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    };
    glow(1, st.mouse.l);   // the cat's left button is on the viewer's right
    glow(-1, st.mouse.r);
    const sa = st.mouse.scrollA || 0;
    if (sa > 0.02) {
      const dir = st.mouse.wheelDir > 0 ? 1 : -1, ph = (st.mouse.wheelPh || 0) * 3;
      // the wheel itself rolls: light ridges slide across it in the scroll direction
      const wx = w * 0.006, wy = -h * 0.242, ww = w * 0.055, wh = h * 0.08;
      ctx.save(); ctx.beginPath(); ctx.ellipse(wx, wy, ww, wh, 0, 0, Math.PI * 2); ctx.clip();
      ctx.globalAlpha = sa * 0.85; ctx.strokeStyle = '#fff6e8'; ctx.lineWidth = Math.max(0.7, h * 0.022);
      for (let k = -2; k <= 2; k++) {
        const yy = wy + (k + ((ph * dir) % 1 + 1) % 1) * wh * 0.62;
        ctx.beginPath(); ctx.moveTo(wx - ww, yy); ctx.lineTo(wx + ww, yy); ctx.stroke();
      }
      ctx.restore();
    }
    ctx.restore();
    return true;
  }

  root.PawProps = { drawPad, drawMouse, nearPad, MOUSE_H, PAD_W };
})(typeof window !== 'undefined' ? window : globalThis);
