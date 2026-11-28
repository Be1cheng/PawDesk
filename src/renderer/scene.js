/* PawDesk - scene: layout, keyboard, mouse, hit testing.
 * The cat itself is illustrated art rendered by sprite.js; this file draws everything around it.
 * SPDX-License-Identifier: GPL-3.0-only */
(function (root) {
  const KB = root.PawKeyboard;
  const W = 420, H = 396; // extra headroom above the cat for the petting hand, hearts and Z's
  // keyboard as a perspective quad in front of the cat (top edge farther away -> narrower)
  // the keyboard sits under the cat's left paw side; the mouse is on the cat's right (the viewer's left)
  const KQ = { tl: { x: 152, y: 320 }, tr: { x: 316, y: 320 }, br: { x: 330, y: 382 }, bl: { x: 138, y: 382 } };
  const KB_DEPTH = 9;
  const MOUSE = { x: 104, y: 348 }; // right under the cat's right paw: it can rest there naturally
  const CX = 216; // the cat sits between the mouse and the keyboard, a little toward the keyboard
  const DESK = { x: 222, y: 390, rx: 175, ry: 8 };
  const BODY = { rx: 72, ry: 58, drop: 40 };

  /* ---------------- helpers */
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  function ell(ctx, x, y, rx, ry, rot = 0) { ctx.beginPath(); ctx.ellipse(x, y, Math.max(0.01, rx), Math.max(0.01, ry), rot, 0, Math.PI * 2); }
  function ink(ctx, color, w = 2) { ctx.lineWidth = w; ctx.strokeStyle = color; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke(); }
  function mix(a, b, t) {
    const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
    const r = Math.round(lerp(pa >> 16, pb >> 16, t)), g = Math.round(lerp((pa >> 8) & 255, (pb >> 8) & 255, t)), bl = Math.round(lerp(pa & 255, pb & 255, t));
    return `rgb(${r},${g},${bl})`;
  }
  function mixHex(a, b, t) {
    const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
    const r = Math.round(lerp(pa >> 16, pb >> 16, t)), g = Math.round(lerp((pa >> 8) & 255, (pb >> 8) & 255, t)), bl = Math.round(lerp(pa & 255, pb & 255, t));
    return '#' + ((r << 16) | (g << 8) | bl).toString(16).padStart(6, '0');
  }
  function star(ctx, x, y, r) {
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 - Math.PI / 2, rr = i % 2 === 0 ? r : r * 0.38;
      const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr;
      i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
    }
    ctx.closePath();
  }
  function heart(ctx, x, y, s) {
    ctx.beginPath();
    ctx.moveTo(x, y + s * 0.35);
    ctx.bezierCurveTo(x, y, x - s * 0.5, y - s * 0.1, x - s * 0.5, y + s * 0.3);
    ctx.bezierCurveTo(x - s * 0.5, y + s * 0.6, x - s * 0.1, y + s * 0.75, x, y + s);
    ctx.bezierCurveTo(x + s * 0.1, y + s * 0.75, x + s * 0.5, y + s * 0.6, x + s * 0.5, y + s * 0.3);
    ctx.bezierCurveTo(x + s * 0.5, y - s * 0.1, x, y, x, y + s * 0.35);
    ctx.closePath();
  }

  /* ---------------- keyboard coordinates */
  function kbPoint(u, v) {
    const top = { x: lerp(KQ.tl.x, KQ.tr.x, u), y: lerp(KQ.tl.y, KQ.tr.y, u) };
    const bot = { x: lerp(KQ.bl.x, KQ.br.x, u), y: lerp(KQ.bl.y, KQ.br.y, u) };
    return { x: lerp(top.x, bot.x, v), y: lerp(top.y, bot.y, v) };
  }
  const KU0 = 0.04, KU1 = 0.96, KV0 = 0.11, KV1 = 0.92;
  function keyPoint(u, v) { return kbPoint(lerp(KU0, KU1, u), lerp(KV0, KV1, v)); }

  /* ---------------- rig: where the cat's head/body are, derived from state + the sprite rig */
  let cat = 'siamese';
  function setCat(c) { cat = c; }
  function rig(st) {
    const jy = st.jump + (st.lift || 0);
    const breathe = Math.sin(st.t * (st.sleeping ? 1.5 : 2.4)) * (st.sleeping ? 1.4 : 0.7);
    const bx = CX;
    const SP = root.PawSprite;
    const h = SP && SP.headCenter(cat, { bx, jy }) || { x: CX - 12, y: 126 + jy, rx: 84, ry: 72 };
    return { jy, bx, breathe, hx: h.x + (st.headShake || 0), hy: h.y + (st.headDrop || 0) * 0.6 + 8,
      hrx: Math.min(h.rx, 82), hry: Math.min(h.ry, 66), headRx: h.rx, headRy: h.ry };
  }

  /* ---------------- soft contact shadow under the keyboard */
  function drawShadow(ctx) {
    const { x, y, rx, ry } = DESK;
    const g = ctx.createRadialGradient(x, y - 2, 6, x, y - 2, rx);
    g.addColorStop(0, 'rgba(40,28,20,0.22)'); g.addColorStop(1, 'rgba(40,28,20,0)');
    ctx.fillStyle = g; ell(ctx, x, y, rx, ry); ctx.fill();
  }

  /* ---------------- keyboard: molded case, dished caps and switch lighting */
  const FONT = '"Arial Rounded MT Bold", "Trebuchet MS", "Segoe UI", sans-serif';
  const GU = 0.0058, GV = 0.050;
  const LIFT = 3.6, PRESS = 2, HELD_GLOW = 0.48;
  const KB_BOUNDS = { left: KQ.bl.x - 13, top: KQ.tl.y - 12, right: KQ.br.x + 13, bottom: KQ.bl.y + KB_DEPTH + 5 };
  const PAW_TOES = [[-2.6, -0.75], [-0.92, -2.05], [0.92, -2.05], [2.6, -0.75]];

  function quadPoints(point, u0, v0, u1, v1) {
    return [point(u0, v0), point(u1, v0), point(u1, v1), point(u0, v1)];
  }

  function offsetQuad(points, dy) {
    return points.map((p) => ({ x: p.x, y: p.y + dy }));
  }

  function roundedQuad(points, rx, ry) {
    const path = new Path2D();
    const cuts = points.map((p, i) => {
      const next = points[(i + 1) % 4];
      return Math.min(0.5, (i % 2 ? ry : rx) / Math.hypot(next.x - p.x, next.y - p.y));
    });
    points.forEach((p, i) => {
      const prev = (i + 3) % 4, next = (i + 1) % 4;
      const x = lerp(p.x, points[prev].x, cuts[prev]), y = lerp(p.y, points[prev].y, cuts[prev]);
      if (i === 0) path.moveTo(x, y);
      else path.lineTo(x, y);
      path.quadraticCurveTo(p.x, p.y, lerp(p.x, points[next].x, cuts[i]), lerp(p.y, points[next].y, cuts[i]));
    });
    path.closePath();
    return path;
  }

  function shade(ctx, y0, y1, top, bottom) {
    const g = ctx.createLinearGradient(0, y0, 0, y1);
    g.addColorStop(0, top);
    g.addColorStop(1, bottom);
    return g;
  }

  let pawMark;
  function makePawMark() {
    const path = new Path2D();
    path.moveTo(0, -0.65);
    path.bezierCurveTo(-1.1, -0.65, -1.35, 0.22, -2.05, 0.88);
    path.bezierCurveTo(-3.04, 1.96, -1.95, 2.96, -0.85, 2.43);
    path.quadraticCurveTo(0, 2.03, 0.85, 2.43);
    path.bezierCurveTo(1.95, 2.96, 3.04, 1.96, 2.05, 0.88);
    path.bezierCurveTo(1.35, 0.22, 1.1, -0.65, 0, -0.65);
    path.closePath();
    for (const [x, y] of PAW_TOES) {
      path.moveTo(x + 0.74, y);
      path.ellipse(x, y, 0.74, 0.95, 0, 0, Math.PI * 2);
      path.closePath();
    }
    return path;
  }

  function caseShell([tl, tr, br, bl]) {
    const rear = tl.y, front = bl.y;
    const shell = new Path2D();
    // plain rounded case (no ears): soft corners all around
    shell.moveTo(tl.x + 16, rear);
    shell.lineTo(tr.x - 16, rear);
    shell.quadraticCurveTo(tr.x, rear, tr.x + 0.6, rear + 8);
    shell.lineTo(br.x - 1.7, front - 8);
    shell.quadraticCurveTo(br.x, front, br.x - 17, front);
    shell.lineTo(bl.x + 17, front);
    shell.quadraticCurveTo(bl.x, front, bl.x + 1.7, front - 8);
    shell.lineTo(tl.x - 0.6, rear + 8);
    shell.quadraticCurveTo(tl.x, rear, tl.x + 16, rear);
    shell.closePath();
    return shell;
  }

  // The nameplate's finish follows today's key count (app.js sets st.plate): theme default, silver, warm gold, pearl.
  // Only the pearl also shimmers, and that is drawn per frame by the loop that is already running.
  const PLATE_FINISH = [
    null,
    { top: '#f4f6f9', bottom: '#aeb6c1', edge: '#7c8591', paw: '#59636f' },
    { top: '#ffe9a8', bottom: '#d6a13e', edge: '#98692a', paw: '#7a4d16' },
    { top: '#fff1f7', bottom: '#d9e4fb', edge: '#a99ac4', paw: '#7e6a9e' },
  ];
  const PLATE_BLEND = 0.74, PLATE_W = 15.4, PLATE_H = 5.3;
  const reducedMotion = root.matchMedia ? root.matchMedia('(prefers-reduced-motion: reduce)') : null;

  function drawCase(ctx, th, tier = 0) {
    const top = quadPoints(kbPoint, -0.026, -0.067, 1.026, 1.052);
    const [tl, tr, br, bl] = top;
    const rear = tl.y, front = bl.y;
    const wall = roundedQuad(offsetQuad(top, KB_DEPTH), 17, 10);
    const shell = caseShell(top);

    const wallFinish = shade(ctx, front - 10, front + KB_DEPTH, th.case, mix(th.side, th.line, 0.35));
    wallFinish.addColorStop(0.58, mix(th.side, th.case, 0.42));
    wallFinish.addColorStop(0.84, th.side);
    ctx.fillStyle = wallFinish;
    ctx.fill(wall);
    ctx.lineWidth = 0.8;
    ctx.strokeStyle = mix(th.side, th.line, 0.45);
    ctx.stroke(wall);

    const enamel = shade(ctx, rear - 13, front, th.caseTop, th.case);
    enamel.addColorStop(0.42, mix(th.caseTop, th.case, 0.38));
    enamel.addColorStop(0.92, mix(th.caseTop, th.case, 0.88));
    ctx.fillStyle = enamel;
    ctx.fill(shell);

    const sheen = ctx.createLinearGradient(tl.x, rear - 6, tr.x - 16, front + 4);
    sheen.addColorStop(0, 'rgba(255,255,255,0.30)');
    sheen.addColorStop(0.38, 'rgba(255,255,255,0.12)');
    sheen.addColorStop(0.82, 'rgba(255,255,255,0)');
    ctx.fillStyle = sheen;
    ctx.fill(shell);

    ctx.save();
    ctx.clip(shell);
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = shade(ctx, rear - 10, front, 'rgba(255,255,255,0.70)', 'rgba(255,255,255,0.28)');
    ctx.stroke(shell);
    ctx.restore();
    ctx.lineWidth = 0.85;
    ctx.strokeStyle = mix(th.case, th.line, 0.37);
    ctx.stroke(shell);


    const bed = quadPoints(kbPoint, 0.021, 0.061, 0.979, 0.952);
    const well = roundedQuad(bed, 10, 5.5);
    const recess = shade(ctx, bed[0].y, bed[2].y, mix(th.deck, th.line, 0.54), mix(th.deck, th.line, 0.24));
    recess.addColorStop(0.18, th.deck);
    recess.addColorStop(0.76, th.deck);
    ctx.fillStyle = recess;
    ctx.fill(well);
    ctx.lineWidth = 0.95;
    ctx.strokeStyle = shade(ctx, bed[0].y, bed[2].y, mix(th.deck, th.line, 0.62), mix(th.case, th.caseTop, 0.37));
    ctx.stroke(well);

    const badgeX = (br.x + bl.x) / 2;
    const badgeY = front + KB_DEPTH * 0.52;
    const fin = PLATE_FINISH[tier];
    ctx.beginPath();
    ctx.roundRect(badgeX - PLATE_W / 2, badgeY - PLATE_H / 2, PLATE_W, PLATE_H, 2.5);
    ctx.fillStyle = fin
      ? shade(ctx, badgeY - 2.65, badgeY + 2.65, mix(th.caseTop, fin.top, PLATE_BLEND), mix(th.caseTop, fin.bottom, PLATE_BLEND))
      : shade(ctx, badgeY - 2.65, badgeY + 2.65, mix(th.caseTop, th.accent, 0.24), mix(th.caseTop, th.accent, 0.66));
    ctx.fill();
    ink(ctx, fin ? mix(th.side, fin.edge, PLATE_BLEND) : mix(th.side, th.line, 0.35), 0.65);
    if (fin) { // a hairline of light along the top edge
      ctx.beginPath();
      ctx.moveTo(badgeX - 5.6, badgeY - 1.85);
      ctx.lineTo(badgeX + 5.6, badgeY - 1.85);
      ink(ctx, 'rgba(255,255,255,0.55)', 0.5);
    }
    ctx.save();
    ctx.translate(badgeX, badgeY);
    ctx.scale(0.56, 0.53);
    ctx.fillStyle = fin ? mix(th.accentLegend, fin.paw, PLATE_BLEND) : th.accentLegend;
    ctx.fill(pawMark);
    ctx.restore();

    const plate = new Path2D();
    plate.roundRect(-PLATE_W / 2, -PLATE_H / 2, PLATE_W, PLATE_H, 2.5);
    return { well, wellTop: bed[0].y, wellBottom: bed[2].y, plate: { x: badgeX, y: badgeY, path: plate } };
  }

  // soft pastel strip (two copies, so one moving sample wraps seamlessly) for the pearl nameplate
  function plateShimmerStrip() {
    const canvas = document.createElement('canvas');
    canvas.width = 120;
    canvas.height = 4;
    const ctx = canvas.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, canvas.width, 0);
    const colors = ['#ffc6e0', '#ffe3b8', '#d6f5c9', '#b8ecf6', '#cdc4ff'];
    for (let i = 0; i <= colors.length * 2; i++) g.addColorStop(i / (colors.length * 2), colors[i % colors.length]);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    return canvas;
  }

  function drawPlateShimmer(ctx, st, cache) {
    const { plate, plateStrip, plateGlint } = cache;
    const alpha = ctx.globalAlpha, t = reducedMotion?.matches ? 0 : st.t;
    const cycle = plateStrip.width / 2;
    ctx.save();
    ctx.translate(plate.x, plate.y);
    ctx.clip(plate.path);
    ctx.globalAlpha = alpha * 0.36;
    ctx.drawImage(plateStrip, (t * cycle / 7) % cycle, 0, cycle, plateStrip.height, -PLATE_W / 2, -PLATE_H / 2, PLATE_W, PLATE_H);
    const sweep = (t % 5) / 1.4; // a soft glint slides across, then rests
    if (sweep < 1) {
      ctx.globalAlpha = alpha * Math.sin(sweep * Math.PI) * 0.62;
      ctx.drawImage(plateGlint, lerp(-9, 9, sweep) - 3.6, -3.6, 7.2, 7.2);
    }
    ctx.restore();
  }

  function keyPose(ctx, foot, color, side, th, lift, pressed) {
    const top = foot.map((p, i) => ({
      x: p.x + (i === 0 || i === 3 ? 0.85 : -0.85),
      y: p.y - lift,
    }));
    const dish = top.map((p, i) => ({
      x: p.x + (i === 0 || i === 3 ? 0.88 : -0.88),
      y: p.y + (i < 2 ? 0.88 : -0.76),
    }));
    const y0 = top[0].y, y1 = top[2].y;
    const ry = (y1 - y0) * 0.48;
    const rx = Math.min(6.4, 3.9 + (top[1].x - top[0].x) * 0.045);
    const plastic = pressed ? mix(color, side, 0.32) : color;
    const wall = shade(ctx, y1 - 1, y1 + lift, mix(side, color, 0.33), mix(side, th.line, 0.43));
    wall.addColorStop(0.50, side);
    const rim = shade(ctx, y0, y1, mix(color, '#ffffff', pressed ? 0.28 : 0.58), mix(color, side, pressed ? 0.70 : 0.52));
    const surface = shade(ctx, dish[0].y, dish[2].y, mix(color, side, pressed ? 0.49 : 0.28), mix(color, '#ffffff', pressed ? 0.04 : 0.19));
    surface.addColorStop(0.52, plastic);
    const glow = shade(ctx, y0, y1, th.glow, th.glow + '57');
    glow.addColorStop(0.25, th.glow + '43');
    glow.addColorStop(0.60, th.glow + '16');
    return {
      skirt: roundedQuad([top[0], top[1], foot[2], foot[3]], rx + 0.6, ry + lift * 0.32),
      face: roundedQuad(top, rx, ry),
      dish: roundedQuad(dish, rx - 0.95, ry - 0.75),
      wall, rim, surface, glow,
    };
  }

  function makeKey(ctx, th, k) {
    const color = k.accent ? th.accent : k.mod ? th.mod : th.key;
    const side = k.accent ? th.accentSide : k.mod ? th.modSide : th.keySide;
    const legendColor = k.accent ? th.accentLegend : k.mod ? th.modLegend : th.legend;
    const foot = quadPoints(keyPoint, k.u0 + GU, k.v0 + GV, k.u1 - GU, k.v1 - GV);
    const cell = quadPoints(keyPoint, k.u0, k.v0, k.u1, k.v1);
    const { x, y } = keyPoint(k.u, k.v);
    const shadow = foot.map((p, i) => ({
      x: p.x + (i === 0 || i === 3 ? -0.48 : 0.48),
      y: p.y + (i < 2 ? -0.25 : 0.85),
    }));
    const size = k.legend.length > 1 ? 6.2 : 8.2;
    return {
      name: k.name, legend: k.legend, x, y, legendColor,
      font: '700 ' + size + 'px ' + FONT,
      textWidth: foot[1].x - foot[0].x - 3.1,
      shadow: roundedQuad(shadow, 4.8, 3.8),
      // This slot covers both poses and leaves the caps of neighboring rows intact.
      slot: offsetQuad(cell, -LIFT / 2),
      rest: keyPose(ctx, foot, color, side, th, LIFT, false),
      pressed: keyPose(ctx, foot, color, side, th, LIFT - PRESS, true),
    };
  }

  function drawKey(ctx, k, heat, down, flow = 0) {
    const pose = down ? k.pressed : k.rest;
    ctx.fillStyle = pose.wall;
    ctx.fill(pose.skirt);
    ctx.fillStyle = pose.rim;
    ctx.fill(pose.face);
    ctx.fillStyle = pose.surface;
    ctx.fill(pose.dish);

    const glow = down ? Math.max(heat, HELD_GLOW) : heat;
    if (glow > 0) {
      const alpha = ctx.globalAlpha;
      ctx.globalAlpha = Math.min(1, alpha * glow * (down ? 0.31 : 0.37) * (1 + flow * 0.32));
      ctx.fillStyle = pose.glow;
      ctx.fill(pose.face);
      ctx.globalAlpha = alpha;
    }

    // Legends face the cat.
    ctx.save();
    ctx.translate(k.x, k.y - LIFT + (down ? PRESS : 0));
    ctx.rotate(Math.PI);
    ctx.fillStyle = k.legendColor;
    if (k.name === 'Space') {
      ctx.fill(pawMark);
    } else {
      ctx.font = k.font;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(k.legend, 0, 0, k.textWidth);
    }
    ctx.restore();
  }

  function keyboardLayer(w, h, m, x, y) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(m.a, m.b, m.c, m.d, m.e - x, m.f - y);
    return ctx;
  }

  function switchLight(color, ring = false) {
    const canvas = document.createElement('canvas');
    const r = 48;
    canvas.width = canvas.height = r * 2;
    const ctx = canvas.getContext('2d');
    const clear = color + '00';
    const g = ctx.createRadialGradient(r, r, 0, r, r, r);
    g.addColorStop(0, ring ? clear : color);
    g.addColorStop(0.28, ring ? clear : color + 'c0');
    g.addColorStop(0.64, ring ? color : color + '50');
    g.addColorStop(1, clear);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    return canvas;
  }

  function rainbowLight() {
    const canvas = document.createElement('canvas');
    canvas.width = 768;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    const wave = ctx.createLinearGradient(0, 0, canvas.width, 0);
    const colors = ['#ff91bb', '#ffc37e', '#f4e887', '#77edbb', '#77ccff', '#af95ff'];
    // Two copies let a single moving sample wrap seamlessly.
    for (let i = 0; i <= colors.length * 2; i++) {
      wave.addColorStop(i / (colors.length * 2), colors[i % colors.length]);
    }
    ctx.fillStyle = wave;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const falloff = shade(ctx, 0, canvas.height, '#fff0', '#fff0');
    falloff.addColorStop(0.12, '#fffa');
    falloff.addColorStop(0.26, '#ffff');
    falloff.addColorStop(0.84, '#fffd');
    falloff.addColorStop(0.94, '#fff7');
    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = falloff;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    return canvas;
  }

  function cacheKeyboard(th, m, tier) {
    const { left, top, right, bottom } = KB_BOUNDS;
    const corners = quadPoints((x, y) => m.transformPoint({ x, y }), left, top, right, bottom);
    const x = Math.floor(Math.min(...corners.map((p) => p.x)));
    const y = Math.floor(Math.min(...corners.map((p) => p.y)));
    const w = Math.ceil(Math.max(...corners.map((p) => p.x))) - x;
    const h = Math.ceil(Math.max(...corners.map((p) => p.y))) - y;
    const board = keyboardLayer(w, h, m, x, y);
    const caps = keyboardLayer(w, h, m, x, y);
    pawMark ??= makePawMark();
    const { well, wellTop, wellBottom, plate } = drawCase(board, th, tier);
    const keys = KB.LIST.map((k) => makeKey(caps, th, k));

    board.save();
    board.clip(well);
    board.globalAlpha = 0.44;
    board.fillStyle = mix(th.deck, th.line, 0.72);
    for (const k of keys) {
      board.fill(k.shadow);
      drawKey(caps, k, 0, false);
    }
    board.restore();

    let light;
    if (th.effect === 'breathe') {
      const mid = kbPoint(0.5, 0.5);
      light = board.createRadialGradient(mid.x, mid.y, 7, mid.x, mid.y, 126);
      light.addColorStop(0, th.light);
      light.addColorStop(0.6, th.light + 'f2');
      light.addColorStop(1, th.light + 'c8');
    } else if (th.effect === 'rgb') {
      light = rainbowLight();
    } else if (th.effect === 'reactive') {
      light = switchLight(th.light, true);
    }
    let outerGlow;
    if (th.effect === 'breathe' || th.effect === 'rgb') {
      const spread = 10;
      const pad = Math.ceil(spread * Math.max(Math.hypot(m.a, m.b), Math.hypot(m.c, m.d)));
      const glowX = x - pad, glowY = y - pad;
      const edge = keyboardLayer(w + 2 * pad, h + 2 * pad, m, glowX, glowY);
      // Blur the cached case silhouette, then cut it out to leave only the spill.
      edge.save();
      edge.resetTransform();
      edge.shadowColor = th.light || '#fff';
      edge.shadowBlur = pad;
      edge.drawImage(board.canvas, pad, pad);
      edge.shadowColor = 'transparent';
      edge.globalCompositeOperation = 'destination-out';
      edge.drawImage(board.canvas, pad, pad);
      edge.restore();

      const tintX = left - spread, tintY = top - spread;
      const tintW = right - left + 2 * spread, tintH = bottom - top + 2 * spread;
      if (th.effect === 'rgb') {
        edge.globalCompositeOperation = 'source-in';
        edge.drawImage(light, 0, 0, light.width / 2, light.height, tintX, tintY, tintW, tintH);
      }
      // The case sits close to the bottom of the window.
      edge.globalCompositeOperation = 'destination-in';
      edge.fillStyle = shade(edge, bottom - 7, H, '#ffff', '#fff0');
      edge.fillRect(tintX, tintY, tintW, tintH);
      outerGlow = { canvas: edge.canvas, x: glowX, y: glowY };
    }
    const mid = kbPoint(0.5, 0.5);
    const waveCol = th.light || th.accent;
    const warmCol = mixHex(th.glow, '#ffd878', 0.65);
    const flowCol = th.light || th.glow;
    const flowGrad = board.createRadialGradient(mid.x, mid.y, 8, mid.x, mid.y, 128);
    flowGrad.addColorStop(0, flowCol);
    flowGrad.addColorStop(0.65, flowCol + 'b0');
    flowGrad.addColorStop(1, flowCol + '40');
    const warmGrad = board.createRadialGradient(mid.x, mid.y, 8, mid.x, mid.y, 132);
    warmGrad.addColorStop(0, warmCol);
    warmGrad.addColorStop(0.65, warmCol + 'b8');
    warmGrad.addColorStop(1, warmCol + '44');
    return {
      th, m, x, y, board: board.canvas, caps: caps.canvas, well, wellTop, wellBottom, light,
      halo: switchLight(th.glow), accentHalo: switchLight(waveCol), warmHalo: switchLight(warmCol),
      ringLight: th.effect === 'reactive' ? light : switchLight(waveCol, true),
      flowGrad, warmGrad, outerGlow, keys, active: [], tier, plate,
      plateStrip: tier === 3 ? plateShimmerStrip() : null, plateGlint: tier === 3 ? switchLight('#ffffff') : null,
    };
  }

  function drawWavePass(ctx, waves, cache, alpha, over) {
    const { th, well, halo, accentHalo, warmHalo, ringLight, warmGrad } = cache;
    const scale = over ? 0.42 : 1;
    for (const w of waves) {
      const p = clamp(w.age / w.dur, 0, 1);
      if (p <= 0 || p >= 1) continue;
      const e = 1 - (1 - p) * (1 - p);
      const env = Math.sin(p * Math.PI);
      if (w.kind === 'enter') {
        const pt = keyPoint(lerp(-0.06, 1.06, e), 0.625);
        const rx = over ? 36 : 48, ry = over ? 10 : 16;
        ctx.globalAlpha = alpha * env * 0.72 * scale;
        ctx.drawImage(over ? halo : accentHalo, pt.x - rx, pt.y - ry, rx * 2, ry * 2);
      } else if (w.kind === 'space') {
        const fade = env * (1 - p * 0.3);
        const c = keyPoint(0.4417, 0.125), rx = 18 + 62 * e, ry = over ? 9 : 13;
        ctx.globalAlpha = alpha * fade * 0.64 * scale;
        ctx.drawImage(halo, c.x - rx, c.y - ry, rx * 2, ry * 2);
        const l = keyPoint(0.4417 - 0.25 * e, 0.125), r = keyPoint(0.4417 + 0.25 * e, 0.125);
        ctx.globalAlpha = alpha * fade * 0.56 * scale;
        ctx.drawImage(accentHalo, l.x - 20, l.y - 9, 40, 18);
        ctx.drawImage(accentHalo, r.x - 20, r.y - 9, 40, 18);
      } else if (w.kind === 'undo') {
        const arcPt = (k) => keyPoint(lerp(0.98, 0.02, k), 0.54 - Math.sin(k * Math.PI) * 0.28);
        const pt = arcPt(e);
        ctx.globalAlpha = alpha * env * 0.7 * scale;
        ctx.drawImage(accentHalo, pt.x - 28, pt.y - 16, 56, 32);
        if (over) {
          const e0 = Math.max(0, e - 0.38), p0 = arcPt(e0), pm = arcPt((e0 + e) * 0.5);
          ctx.globalAlpha = alpha * env * 0.52;
          ctx.strokeStyle = th.light || th.glow;
          ctx.lineWidth = 2.2;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.quadraticCurveTo(pm.x, pm.y - 4, pt.x, pt.y);
          ctx.stroke();
        } else {
          const tr = arcPt(Math.max(0, e - 0.18));
          ctx.globalAlpha = alpha * env * 0.36;
          ctx.drawImage(halo, tr.x - 20, tr.y - 12, 40, 24);
        }
      } else if (w.kind === 'save') {
        const b = Math.pow(env, 1.25);
        ctx.globalAlpha = alpha * b * (over ? 0.24 : 0.58);
        ctx.fillStyle = warmGrad;
        ctx.fill(well);
        if (over) {
          const c = kbPoint(0.5, 0.48);
          ctx.globalAlpha = alpha * b * 0.22;
          ctx.drawImage(warmHalo, c.x - 74, c.y - 28, 148, 56);
        }
      } else if (w.kind === 'paste') {
        const r = 8 + e * 30;
        ctx.globalAlpha = alpha * (1 - p) * (over ? 0.34 : 0.72);
        ctx.drawImage(ringLight, w.x - r, w.y - r * 0.68, r * 2, r * 1.36);
      } else if (w.kind === 'bksp') {
        const r = lerp(24, 8, e);
        ctx.globalAlpha = alpha * (1 - p) * 0.5 * scale;
        ctx.drawImage(accentHalo, w.x - r, w.y - r * 0.75, r * 2, r * 1.5);
      } else if (w.kind === 'tab') {
        const u = w.dir > 0 ? lerp(0.12, 0.94, e) : lerp(0.94, 0.12, e);
        const pt = keyPoint(u, 0.52);
        ctx.globalAlpha = alpha * env * 0.5 * scale;
        ctx.drawImage(halo, pt.x - 28, pt.y - 8, 56, 16);
      } else if (w.kind === 'arrow') {
        const r = 15 + env * 5;
        ctx.globalAlpha = alpha * env * 0.55 * scale;
        ctx.drawImage(accentHalo, w.x + w.dx * 5 - r, w.y + w.dy * 3 - r * 0.75, r * 2, r * 1.5);
      }
    }
  }

  function drawKeyboardLight(ctx, st, cache, transform) {
    const { th, well, light, halo, outerGlow, active, flowGrad } = cache;
    const waves = st.kbWaves || [];
    const flow = st.flow || 0;
    if (th.effect === 'none' && !active.length && !waves.length && flow <= 0.01) return;
    const alpha = ctx.globalAlpha;
    const pulse = th.effect === 'breathe' ? (1 - Math.cos(st.t * (2 * Math.PI / 3.5))) / 2 : 0;
    ctx.save();
    if (outerGlow) {
      ctx.resetTransform();
      ctx.globalAlpha = Math.min(1, alpha * ((th.effect === 'rgb' ? 0.47 : 0.025 + 0.35 * pulse) + flow * 0.16));
      ctx.drawImage(outerGlow.canvas, outerGlow.x + transform.e, outerGlow.y + transform.f);
      ctx.setTransform(transform);
    }
    ctx.clip(well);
    if (th.effect === 'breathe') {
      ctx.globalAlpha = Math.min(1, alpha * (0.10 + 0.75 * pulse + flow * 0.12));
      ctx.fillStyle = light;
      ctx.fill(well);
    } else if (th.effect === 'rgb') {
      const { left, right } = KB_BOUNDS;
      const { wellTop, wellBottom } = cache;
      const cycle = light.width / 2;
      ctx.globalAlpha = Math.min(1, alpha * (0.78 + flow * 0.14));
      ctx.drawImage(light, (st.t * cycle / 5) % cycle, 0, cycle, light.height, left, wellTop, right - left, wellBottom - wellTop);
    }
    if (flow > 0.22) {
      const fg = clamp((flow - 0.22) / 0.78, 0, 1);
      ctx.globalAlpha = alpha * fg * 0.34 * (0.88 + 0.12 * Math.sin(st.t * 3.2));
      ctx.fillStyle = flowGrad;
      ctx.fill(well);
    }

    for (const k of active) {
      const heat = st.keyHeat[k.name] || 0;
      if (th.effect === 'reactive' && heat > 0) {
        const radius = 12 + (1 - heat) * 51;
        ctx.globalAlpha = alpha * heat * 0.87;
        ctx.drawImage(light, k.x - radius, k.y - radius, radius * 2, radius * 2);
      }
      const intensity = st.keysDown[k.name] ? Math.max(heat, HELD_GLOW) : heat;
      const radius = 13;
      ctx.globalAlpha = Math.min(1, alpha * intensity * (0.70 + flow * 0.22));
      ctx.drawImage(halo, k.x - radius, k.y - radius, radius * 2, radius * 2);
    }
    if (waves.length) drawWavePass(ctx, waves, cache, alpha, false);
    ctx.restore();
  }

  let kbCache;
  function drawKeyboard(ctx, st, th) {
    const m = ctx.getTransform();
    const tier = PLATE_FINISH[st.plate] ? st.plate : 0;
    if (!kbCache || kbCache.th !== th || kbCache.tier !== tier || kbCache.m.a !== m.a || kbCache.m.d !== m.d) {
      kbCache = cacheKeyboard(th, new DOMMatrix([m.a, 0, 0, m.d, 0, 0]), tier);
    }
    const { board, caps, x, y, keys, active } = kbCache;
    active.length = 0;
    for (const k of keys) {
      if (st.keysDown[k.name] || st.keyHeat[k.name] > 0) active.push(k);
    }

    ctx.save();
    ctx.resetTransform();
    ctx.drawImage(board, x + m.e, y + m.f);
    ctx.setTransform(m);
    if (tier === 3) drawPlateShimmer(ctx, st, kbCache);
    drawKeyboardLight(ctx, st, kbCache, m);

    // Exclude active slots when blitting the resting caps to keep the well exposed around pressed keys.
    ctx.save();
    if (active.length) {
      const { left, top, right, bottom } = KB_BOUNDS;
      ctx.beginPath();
      ctx.rect(left, top, right - left, bottom - top);
      for (const k of active) {
        const [tl, tr, br, bl] = k.slot;
        ctx.moveTo(tl.x, tl.y);
        ctx.lineTo(tr.x, tr.y);
        ctx.lineTo(br.x, br.y);
        ctx.lineTo(bl.x, bl.y);
        ctx.closePath();
      }
      ctx.clip('evenodd');
    }
    ctx.resetTransform();
    ctx.drawImage(caps, x + m.e, y + m.f);
    ctx.restore();

    const flow = st.flow || 0;
    for (const k of active) drawKey(ctx, k, st.keyHeat[k.name] || 0, st.keysDown[k.name], flow);
    if (st.kbWaves?.length) {
      ctx.save();
      ctx.clip(kbCache.well);
      drawWavePass(ctx, st.kbWaves, kbCache, ctx.globalAlpha, true);
      ctx.restore();
    }
    ctx.restore();
  }

  /* ---------------- mouse on a contrasting pad */
  function mousePos(st) { return { x: st.mouse.x ?? MOUSE.x + st.mouse.ox, y: st.mouse.y ?? MOUSE.y + st.mouse.oy }; }
  // a sleek wireless mouse on a soft rounded pad (no cable)
  function drawMouse(ctx, st, th, base = '../../') {
    // illustrated sprites first (props.js); the procedural mouse below is the fallback while they load
    const P = root.PawProps;
    if (P && P.drawPad(ctx, MOUSE, base, th) && P.drawMouse(ctx, st, mousePos(st), th, base)) return;
    const line = th.line || '#6b503e';
    const padCol = th.pad, padEdge = th.padSide;
    // pad: soft rounded rectangle in perspective, with a stitched rim and a little contact shadow
    ctx.save(); ctx.translate(MOUSE.x, MOUSE.y + 8); ctx.scale(1, 0.44);
    ctx.fillStyle = 'rgba(40,28,20,0.16)'; ctx.beginPath(); ctx.roundRect(-32, -24, 64, 60, 16); ctx.fill();
    ctx.fillStyle = padEdge; ctx.beginPath(); ctx.roundRect(-32, -28, 64, 60, 16); ctx.fill();
    ctx.fillStyle = padCol; ctx.beginPath(); ctx.roundRect(-32, -33, 64, 60, 16); ctx.fill();
    ctx.setLineDash([2.2, 2.2]); ctx.lineWidth = 1.1; ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath(); ctx.roundRect(-28.5, -29.5, 57, 53, 13); ctx.stroke(); ctx.setLineDash([]);
    ctx.restore();
    const m = mousePos(st);
    const rot = 0.08 + st.mouse.ox * 0.008;
    ctx.save(); ctx.translate(m.x, m.y); ctx.rotate(rot + Math.PI); ctx.scale(1.18, 1.18); // buttons point at the viewer
    // shadow
    ctx.fillStyle = 'rgba(40,28,20,0.22)'; ell(ctx, 1.5, 7, 12, 13.5); ctx.fill();
    // shell: a smooth teardrop, buttons facing the cat (away from the viewer)
    const shell = (dy = 0) => { ctx.beginPath(); ctx.moveTo(0, -16 + dy); ctx.bezierCurveTo(10, -16 + dy, 12.5, -6 + dy, 12.5, 3 + dy); ctx.bezierCurveTo(12.5, 12 + dy, 6.5, 16 + dy, 0, 16 + dy); ctx.bezierCurveTo(-6.5, 16 + dy, -12.5, 12 + dy, -12.5, 3 + dy); ctx.bezierCurveTo(-12.5, -6 + dy, -10, -16 + dy, 0, -16 + dy); ctx.closePath(); };
    shell(2.4); ctx.fillStyle = th.mouseSide; ctx.fill();
    shell();
    const g = ctx.createRadialGradient(-4, -6, 2, 0, 0, 18);
    g.addColorStop(0, mix(th.mouse, '#ffffff', 0.55)); g.addColorStop(0.6, th.mouse); g.addColorStop(1, mix(th.mouse, '#000000', 0.08));
    ctx.fillStyle = g; ctx.fill();
    ctx.lineWidth = 0.9; ctx.strokeStyle = line; ctx.globalAlpha = 0.5; ctx.stroke(); ctx.globalAlpha = 1;
    // pressed-button glow
    ctx.save(); shell(); ctx.clip();
    if (st.mouse.l > 0.01) { ctx.fillStyle = th.glow; ctx.globalAlpha = st.mouse.l * 0.7; ctx.fillRect(-13, -17, 13, 13); }
    if (st.mouse.r > 0.01) { ctx.fillStyle = th.glow; ctx.globalAlpha = st.mouse.r * 0.7; ctx.fillRect(0, -17, 13, 13); }
    ctx.restore();
    // coffee accent stripe down the middle + button seam + palm curve
    ctx.save(); shell(); ctx.clip();
    ctx.fillStyle = th.mod || '#cfae8d'; ctx.globalAlpha = 0.55; ctx.fillRect(-1.2, -16, 2.4, 11);
    ctx.globalAlpha = 0.12; ctx.fillStyle = '#000'; ctx.fillRect(-13, 6, 26, 12);
    ctx.restore();
    ctx.beginPath(); ctx.moveTo(0, -16); ctx.lineTo(0, -5); ctx.moveTo(-11.5, -4.5); ctx.quadraticCurveTo(0, -1.8, 11.5, -4.5);
    ctx.lineWidth = 0.8; ctx.strokeStyle = line; ctx.globalAlpha = 0.4; ctx.stroke(); ctx.globalAlpha = 1;
    // metal scroll wheel with rolling ridges
    const wg = ctx.createLinearGradient(-2, 0, 2, 0); wg.addColorStop(0, '#9aa0a8'); wg.addColorStop(0.5, '#eef1f4'); wg.addColorStop(1, '#8a9098');
    ctx.fillStyle = wg; ctx.beginPath(); ctx.roundRect(-2, -13.5, 4, 7.5, 2); ctx.fill();
    ctx.fillStyle = 'rgba(60,64,70,0.55)';
    const wo = ((st.mouse.wheel % 3) + 3) % 3;
    for (let i = 0; i < 3; i++) ctx.fillRect(-1.6, -12.8 + ((wo * 0.8 + i * 2.2) % 6.6), 3.2, 0.6);
    // wireless status LED (breathes softly) + glossy highlight
    const led = 0.55 + Math.sin(st.t * 2.2) * 0.3;
    ctx.fillStyle = `rgba(120,220,170,${led})`; ell(ctx, 0, 11, 1.4, 0.9); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.55)'; ell(ctx, -5, -4, 2.2, 5.5, -0.3); ctx.fill();
    ctx.restore();
  }




  /* ---------------- whole scene: shadow, mouse, cat body, keyboard, cat front legs */
  function drawDeskBack(ctx, st, th, opts) {
    drawShadow(ctx);
    if (opts.showMouse) drawMouse(ctx, st, th, opts.base);
  }

  function drawCatBody(ctx, st, R, base) {
    const SP = root.PawSprite;
    if (st.spin > 0) { // OIIA spin: the cat turns like a sticker on a spindle
      ctx.save(); const k = Math.cos(st.spinPhase);
      ctx.translate(R.bx, 0); ctx.scale(Math.abs(k) < 0.06 ? 0.06 * Math.sign(k || 1) : k, 1); ctx.translate(-R.bx, 0);
      SP.drawBody(ctx, st, cat, R, base); SP.drawLegs(ctx, st, cat, R, base);
      ctx.restore();
    } else {
      SP.drawBody(ctx, st, cat, R, base);
    }
  }

  function drawFrontLegs(ctx, st, R, base) {
    if (!(st.spin > 0)) root.PawSprite.drawLegs(ctx, st, cat, R, base);
  }

  function drawWorld(ctx, st, th, opts) {
    const R = rig(st);
    drawDeskBack(ctx, st, th, opts);
    drawCatBody(ctx, st, R, opts.base);
    drawKeyboard(ctx, st, th);
    drawFrontLegs(ctx, st, R, opts.base);
    return R;
  }

  let deskLayer;
  function drawFadedWorld(ctx, st, th, opts, fx, deskAlpha, showProp) {
    const R = rig(st);
    const { width, height } = ctx.canvas;
    deskLayer ??= document.createElement('canvas').getContext('2d');
    if (deskLayer.canvas.width !== width) deskLayer.canvas.width = width;
    if (deskLayer.canvas.height !== height) deskLayer.canvas.height = height;

    const m = ctx.getTransform();
    deskLayer.resetTransform();
    deskLayer.clearRect(0, 0, width, height);
    deskLayer.setTransform(m);
    drawDeskBack(deskLayer, st, th, opts);

    // The keyboard covers the body, and the flying caps can cover the paws and effects.
    // Blend the scene with and without the desk as complete layers to preserve that order
    // and give all overlapping desk pixels a single opacity.
    drawCatBody(ctx, st, R, opts.base);
    deskLayer.resetTransform();
    deskLayer.drawImage(ctx.canvas, 0, 0);
    deskLayer.setTransform(m);
    drawKeyboard(deskLayer, st, th);

    const hasCaps = fx.caps.length > 0;
    if (hasCaps) {
      drawFrontLegs(ctx, st, R, opts.base);
      drawFrontLegs(deskLayer, st, R, opts.base);
      if (showProp) fx.drawProp(ctx, st);
      fx.drawParts(ctx, st, R);
      fx.draw(deskLayer, st, R, showProp);
    }

    ctx.save();
    ctx.resetTransform();
    ctx.globalCompositeOperation = 'destination-in';
    ctx.globalAlpha = 1 - deskAlpha;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, width, height);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = deskAlpha;
    ctx.drawImage(deskLayer.canvas, 0, 0);
    ctx.restore();

    // These layers are on top of both variants when no keycaps are flying. Draw them once.
    if (!hasCaps) {
      drawFrontLegs(ctx, st, R, opts.base);
      fx.draw(ctx, st, R, showProp);
    }
    return R;
  }

  /* ---------------- hit regions (logical coords) */
  function hitTest(st, x, y) {
    const R = rig(st);
    const inEll = (cx, cy, rx, ry) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
    if (inEll(R.hx, R.hy, R.hrx * 0.9, R.hry * 0.85)) return 'head';
    if (y >= KQ.tl.y - 5 && y <= KQ.bl.y + KB_DEPTH + 3) {
      const v = clamp((y - KQ.tl.y) / (KQ.bl.y - KQ.tl.y), 0, 1);
      const xl = lerp(KQ.tl.x, KQ.bl.x, v) - 4, xr = lerp(KQ.tr.x, KQ.br.x, v) + 4;
      if (x >= xl && x <= xr) return 'keyboard';
    }
    if (inEll(R.bx, R.hy + R.hry + BODY.drop, BODY.rx, BODY.ry)) return 'body';
    if (st.showMouse && inEll(MOUSE.x, MOUSE.y + 2, 40, 26)) return 'mouse';
    return null;
  }
  function nearPet(st, x, y, margin) {
    if (x < -margin || x > W + margin || y < -margin || y > H + margin) return false;
    if (y >= KQ.tl.y - 5 - margin && y <= KQ.bl.y + KB_DEPTH + 4 + margin) {
      const v = clamp((y - KQ.tl.y) / (KQ.bl.y - KQ.tl.y), 0, 1);
      if (x >= lerp(KQ.tl.x, KQ.bl.x, v) - 6 - margin && x <= lerp(KQ.tr.x, KQ.br.x, v) + 6 + margin) return true;
    }
    const inEllipse = (cx, cy, rx, ry) => ((x - cx) / (rx + margin)) ** 2 + ((y - cy) / (ry + margin)) ** 2 <= 1;
    if (inEllipse(DESK.x, DESK.y, DESK.rx, DESK.ry)) return true;
    if (st.showMouse && root.PawProps?.nearPad(MOUSE, x, y, margin)) return true;
    const R = rig(st);
    return inEllipse(R.hx, R.hy - 8, R.headRx, R.headRy * (y < R.hy - 8 ? 1.4 : 1)) ||
      inEllipse(R.bx, R.hy + R.hry + BODY.drop, BODY.rx, BODY.ry);
  }
  function keyAt(x, y) {
    const v = clamp((y - KQ.tl.y) / (KQ.bl.y - KQ.tl.y), 0, 1);
    const xl = lerp(KQ.tl.x, KQ.bl.x, v), xr = lerp(KQ.tr.x, KQ.br.x, v);
    const u = (x - xl) / (xr - xl);
    const ku = (u - KU0) / (KU1 - KU0), kv = (v - KV0) / (KV1 - KV0);
    return KB.LIST.find((k) => ku >= k.u0 && ku <= k.u1 && kv >= k.v0 && kv <= k.v1) || null;
  }

  root.PawScene = { W, H, CX, KQ, MOUSE, kbPoint, keyPoint, mousePos, rig, setCat, drawWorld, drawFadedWorld, hitTest, nearPet, keyAt, heart, star, ell, clamp, lerp };
})(typeof window !== 'undefined' ? window : globalThis);
