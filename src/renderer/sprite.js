/* PawDesk - illustrated cat renderer (layered sprites + a light rig).
 * Back to front: tail (sways around its base) -> body incl. head -> expression overlay
 * (cross-faded) -> procedural eyes that follow a gaze target -> [keyboard, drawn by scene.js]
 * -> front legs as two-bone IK chains (shoulder, elbow, paw) so the paws really land on keys.
 * The whole upper body leans around the seat; shoulders follow the lean, so legs stay attached.
 * SPDX-License-Identifier: GPL-3.0-only */
(function (root) {
  const S = root.PawScene;
  const CAT_H = 290;              // on-screen size of the 1024px source art, in logical px
  const K0 = CAT_H / 1024;
  const cache = {};

  function img(src) { const i = new Image(); i.src = src; return i; }
  const ok = (i) => i && i.complete && i.naturalWidth > 0;
  function load(cat, base = '../../') {
    if (cache[cat]) return cache[cat];
    const dir = `${base}assets/cats/${cat}/`;
    const entry = { ready: false, faces: {}, poses: {}, rig: null };
    cache[cat] = entry;
    const rigP = root.PawRigs && root.PawRigs[cat] ? Promise.resolve(root.PawRigs[cat]) : fetch(dir + 'rig.json').then((r) => r.json());
    rigP.then(async (rig) => {
      entry.rig = rig;
      entry.K = K0 * (rig.scale || 1);
      entry.body = img(dir + 'body.webp');
      entry.tail = rig.tail ? img(dir + 'tail.webp') : null;
      entry.legL = img(dir + 'leg_l.webp');
      entry.legR = img(dir + 'leg_r.webp');
      for (const f of rig.faces) entry.faces[f.name] = { img: img(dir + `face_${f.name}.webp`), box: f.box };
      entry.ready = true;
      const poses = {};
      await Promise.all((rig.poses || []).map(async (p) => {
        const layer = img(dir + `pose_${p.name}.webp`);
        await layer.decode();
        poses[p.name] = { img: layer, box: p.box };
      }));
      entry.poses = poses;
    }).catch((e) => console.error('sprite load failed', cat, e));
    return entry;
  }

  /* ---------------- placement + body transform */
  // the art is placed so the paws' natural position lands on the keyboard's back rows
  function origin(R, e) {
    const K = e.K;
    const rowY = S.keyPoint(0.5, 0.16).y;
    const px = (e.rig.legs.l.paw[0] + e.rig.legs.r.paw[0]) / 2;
    const py = (e.rig.legs.l.paw[1] + e.rig.legs.r.paw[1]) / 2;
    return { x: R.bx - px * K, y: rowY - py * K + R.jy };
  }
  // the body transform as plain math, so shoulder points can be moved exactly like the drawing
  function bodyXform(st, R, e) {
    const o = origin(R, e), K = e.K;
    const pivot = { x: R.bx, y: o.y + 960 * K };                    // the seat
    const settle = st.coverSettle || 0;
    // While the paws cover the eyes the cat sits still: no typing sway, bob, lean or wiggle.
    const still = st.coverPose ? 0 : 1;
    const flick = ((st.earTwitch?.[1] || 0) - (st.earTwitch?.[0] || 0)) * 0.022;
    const earSum = (st.earTwitch?.[0] || 0) + (st.earTwitch?.[1] || 0);
    const perk = (st.earPerk || 0) * 0.032 - (st.shrink || 0) * 0.036;
    const lean = ((st.lean || 0) + (st.sway || 0) + (st.poseTilt || 0) + flick) * still;
    const dx = ((st.leanX || 0) + (st.headShake || 0) + Math.sin(st.t * 28) * (st.wiggle || 0) * 2.5) * still;
    const peek = st.peek || 0;
    const dy = ((st.bob || 0) * 0.9 + ((st.crouch || 0) + peek * 0.32) * 7 + (st.reach || 0) * 9 + (st.shrink || 0) * 3.8 - (st.earPerk || 0) * 2.2 + (st.posePitch || 0) * 3.2) * still - (st.coverDrift || 0);
    const sx = 1 + R.breathe * 0.004 + (st.squash || 0) * 0.05 + settle * 0.012 + ((st.shrink || 0) * 0.024 - (st.earPerk || 0) * 0.012) * still;
    // The ears are part of the body art. Compress from the seat so the tips settle more than the eyes.
    const sy = 1 - R.breathe * 0.006 - (st.squash || 0) * 0.07 - peek * 0.014 - settle * 0.03 + (perk + earSum * 0.012 - (st.posePitch || 0) * 0.014) * still;
    const c = Math.cos(lean), s = Math.sin(lean);
    return {
      o, K, pivot, lean, dx, dy, sx, sy,
      apply(ctx) { ctx.translate(pivot.x + dx, pivot.y + dy); ctx.rotate(lean); ctx.scale(sx, sy); ctx.translate(-pivot.x, -pivot.y); },
      pt(src) { // source px -> screen, through the body transform
        const x = (o.x + src[0] * K - pivot.x) * sx, y = (o.y + src[1] * K - pivot.y) * sy;
        return { x: pivot.x + dx + x * c - y * s, y: pivot.y + dy + x * s + y * c };
      },
    };
  }

  /* ---------------- expressions */
  const OPEN_EYES = new Set(['base', 'meow', 'blep', 'catch']); // faces whose eyes are the neutral open eyes
  function pickFace(st, has) {
    if (st.hiss > 0.5) return has('hiss') ? 'hiss' : has('pout') ? 'pout' : 'base';
    if ((st.catching || st.popping) && has('catch')) return 'catch';
    if (st.squish && has('squish')) return 'squish';
    if (st.yawning && has('yawn')) return 'yawn';
    if (st.sleeping) return has('sleep') ? 'sleep' : 'blink';
    if (st.chewing && has('meow')) return Math.sin(st.t * 22) > 0 ? 'meow' : 'base';
    if (st.meowing && has('meow')) return 'meow';
    if (st.happy > 0.5 && has('happy')) return 'happy';
    if ((st.lid > 0.92 || Math.max(st.blink || 0, st.coverBlink || 0) > 0.55) && has('blink')) return 'blink';
    if (st.blepping && has('blep')) return 'blep';
    return 'base';
  }
  const fade = { cur: 'base', prev: null, t: 1 };
  function drawFace(ctx, e, o, st, want) {
    const K = e.K;
    // The soft face cut can include a sliver of the stationary tail beside the whiskers.
    if (e.rig.tailEdge) {
      ctx.beginPath(); ctx.moveTo(o.x, o.y); ctx.lineTo(o.x + e.rig.size * K, o.y);
      for (const [x, y] of e.rig.tailEdge) ctx.lineTo(o.x + x * K, o.y + y * K);
      ctx.lineTo(o.x, o.y + e.rig.size * K); ctx.closePath(); ctx.clip();
    }
    const blink = Math.max(st.blink || 0, st.coverBlink || 0);
    if (want !== fade.cur) {
      fade.prev = fade.cur; fade.cur = want; fade.t = 0;
      if ((st.coverBlink > 0 || (st.blink || 0) > 0.2) && (want === 'blink' || fade.prev === 'blink')) { fade.prev = null; fade.t = 1; } // blinks snap: no ghosting
    }
    fade.t = Math.min(1, fade.t + Math.max(0, Math.min(0.1, st.t - (fade.last ?? st.t))) / 0.12); fade.last = st.t; // ~0.12s, frame-rate independent
    const one = (name, a) => {
      const f = e.faces[name]; if (!f || !ok(f.img) || a <= 0) return;
      const [x0, y0, x1, y1] = f.box;
      ctx.globalAlpha = a;
      ctx.drawImage(f.img, o.x + x0 * K, o.y + y0 * K, (x1 - x0) * K, (y1 - y0) * K);
    };
    if (fade.prev && fade.t < 1) one(fade.prev, 1);
    one(fade.cur, fade.prev ? fade.t : 1);
    ctx.globalAlpha = 1;
    // open eyes are redrawn procedurally so they can look around
    const curOpen = OPEN_EYES.has(fade.cur), prevOpen = fade.prev ? OPEN_EYES.has(fade.prev) : curOpen;
    const eyesOpen = fade.t >= 1 || curOpen === prevOpen ? (curOpen ? 1 : 0) : (curOpen ? fade.t : 1 - fade.t);
    if (eyesOpen > 0.35 && e.rig.eyes) drawEyes(ctx, e, o, st, Math.min(1, (eyesOpen - 0.35) / 0.5), Math.min(0.85, Math.max(Math.min(0.5, blink / 0.55 * 0.5), (st.lid || 0) * 0.55 + Math.max(0, (st.lid || 0) - 0.6) * 1.1)));
  }

  /* ---------------- procedural eyes (match the art: dark ring, big pupil, blue iris, two highlights) */
  function drawEyes(ctx, e, o, st, alpha, lid = 0) {
    const K = e.K, E = e.rig.eyes;
    const gx = Math.max(-1, Math.min(1, st.eye.x || 0)), gy = Math.max(-1, Math.min(1, st.eye.y || 0));
    const dil = 0.94 + Math.max(0, Math.min(1, st.dilate || 0)) * 0.12;
    const bright = Math.max(0, Math.min(1, st.eyeBright || 0));
    ctx.save(); ctx.globalAlpha = alpha;
    for (const ey of E.list) {
      const cx = o.x + ey.cx * K, cy = o.y + ey.cy * K, rx = ey.rx * K, ry = ey.ry * K;
      ctx.save();
      ctx.beginPath(); ctx.ellipse(cx, cy, rx * 0.9, ry * 0.9, 0, 0, Math.PI * 2); ctx.clip();
      const g = ctx.createLinearGradient(0, cy - ry, 0, cy + ry);
      g.addColorStop(0, E.irisTop); g.addColorStop(0.55, E.irisMid); g.addColorStop(1, E.irisBottom);
      ctx.fillStyle = g; ctx.fillRect(cx - rx, cy - ry, rx * 2, ry * 2);
      // pupil follows the gaze; it is big, like the art
      const px = cx + gx * rx * 0.24, py = cy - ry * 0.06 + gy * ry * 0.22;
      const shocked = Math.max(st.shock || 0, st.surprise || 0, st.huh || 0);
      const pr = (E.pupilR || 0.66) * dil * (1 - shocked * 0.18); // a startled cat's pupils narrow a little (never pinpoints)
      const pg = ctx.createRadialGradient(px, py - ry * 0.1, rx * 0.1, px, py, rx * pr * 1.08);
      pg.addColorStop(0, E.pupil); pg.addColorStop(0.85, E.pupil); pg.addColorStop(1, E.pupilEdge);
      ctx.fillStyle = pg; ctx.beginPath(); ctx.ellipse(px, py, rx * pr, ry * pr * 1.03, 0, 0, Math.PI * 2); ctx.fill();
      if (bright > 0.02) {
        const bg = ctx.createRadialGradient(cx, cy + ry * 0.36, rx * 0.04, cx, cy + ry * 0.26, rx * 0.78);
        bg.addColorStop(0, `rgba(225,248,255,${(bright * 0.44).toFixed(3)})`);
        bg.addColorStop(1, 'rgba(225,248,255,0)');
        ctx.fillStyle = bg; ctx.fillRect(cx - rx, cy - ry, rx * 2, ry * 2);
      }
      // soft top shading under the lid line
      const tg = ctx.createLinearGradient(0, cy - ry, 0, cy - ry * 0.3);
      tg.addColorStop(0, 'rgba(10,15,30,0.35)'); tg.addColorStop(1, 'rgba(10,15,30,0)');
      ctx.fillStyle = tg; ctx.fillRect(cx - rx, cy - ry, rx * 2, ry);
      // highlights ride along with the pupil a little
      const hi = 1 + bright * 0.3;
      ctx.fillStyle = 'rgba(255,255,255,0.96)';
      ctx.beginPath(); ctx.ellipse(px + rx * pr * 0.32, py - ry * pr * 0.5, rx * 0.15 * hi, ry * 0.15 * hi, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(px - rx * pr * 0.45, py + ry * pr * 0.45, rx * 0.065, ry * 0.065, 0, 0, Math.PI * 2); ctx.fill();
      if (bright > 0.1) {
        ctx.fillStyle = `rgba(255,255,255,${(bright * 0.85).toFixed(3)})`;
        ctx.beginPath(); ctx.ellipse(px - rx * pr * 0.14, py - ry * pr * 0.62, rx * 0.055, ry * 0.055, 0, 0, Math.PI * 2); ctx.fill();
      }
      if (lid > 0.02) drawLid(ctx, e, ey, cx, cy, rx, ry, lid);
      ctx.restore();
    }
    ctx.restore();
  }

  // an eyelid of fur slides down over the eye (clip = the eye); its lower edge is a soft curved lash line
  function lidColor(e, ey) {
    if (ey.lidCol) return ey.lidCol;
    try {
      const c = document.createElement('canvas'); c.width = c.height = 3;
      const k = e.body.naturalWidth / 1024, g = c.getContext('2d');
      g.drawImage(e.body, (ey.cx - 1) * k, (ey.cy - ey.ry * 1.38) * k, 3 * k, 3 * k, 0, 0, 3, 3);
      const d = g.getImageData(1, 1, 1, 1).data;
      ey.lidCol = `rgb(${d[0]},${d[1]},${d[2]})`;
    } catch (_) { ey.lidCol = '#6e4836'; }
    return ey.lidCol;
  }
  function drawLid(ctx, e, ey, cx, cy, rx, ry, lid) {
    const L = Math.min(1, lid);
    const top = cy - ry, edge = cy - ry * 0.95 + ry * 1.9 * L;        // where the lid's edge is
    const sag = ry * 0.28 * (1 - L * 0.4);                              // the edge bows down a little
    const col = lidColor(e, ey);
    ctx.save();
    // soft shadow the lid casts on the eye
    ctx.fillStyle = 'rgba(20,12,10,0.28)';
    ctx.beginPath(); ctx.moveTo(cx - rx, top); ctx.lineTo(cx + rx, top); ctx.lineTo(cx + rx, edge - sag * 0.3 + ry * 0.12);
    ctx.quadraticCurveTo(cx, edge + sag + ry * 0.12, cx - rx, edge - sag * 0.3 + ry * 0.12); ctx.closePath(); ctx.fill();
    // the lid itself
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.moveTo(cx - rx, top); ctx.lineTo(cx + rx, top); ctx.lineTo(cx + rx, edge - sag * 0.3);
    ctx.quadraticCurveTo(cx, edge + sag, cx - rx, edge - sag * 0.3); ctx.closePath(); ctx.fill();
    // lash line
    ctx.strokeStyle = '#2a1a13'; ctx.lineWidth = Math.max(1, rx * 0.09); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(cx - rx * 0.92, edge - sag * 0.25); ctx.quadraticCurveTo(cx, edge + sag, cx + rx * 0.92, edge - sag * 0.25); ctx.stroke();
    ctx.restore();
  }

  /* ---------------- body (tail behind, then body + face + eyes) */
  function paintedPose(e, st) {
    const pose = e.poses[st.coverPose];
    return pose && ok(pose.img) ? pose : null;
  }
  function drawBody(ctx, st, cat, R, base) {
    const e = load(cat, base);
    if (!e.ready || !ok(e.body)) return false;
    const X = bodyXform(st, R, e), o = X.o, K = X.K;
    ctx.save();
    X.apply(ctx);
    if (e.tail && ok(e.tail)) { // the tail sways around its base, faster when excited
      const T = e.rig.tail, bx = o.x + T.base[0] * K, by = o.y + T.base[1] * K;
      const ph = st.tailPhase || 0;
      const sw = Math.sin(ph) * 0.075 + Math.sin(ph * 0.41 + 1.3) * 0.035;
      ctx.save(); ctx.translate(bx, by); ctx.rotate(sw); ctx.translate(-bx, -by);
      const [x0, y0, x1, y1] = T.box;
      ctx.drawImage(e.tail, o.x + x0 * K, o.y + y0 * K, (x1 - x0) * K, (y1 - y0) * K);
      ctx.restore();
    }
    const pose = paintedPose(e, st);
    if (pose) {
      // The body includes the neutral head. Start under the painted chest so only one silhouette is drawn.
      const top = e.rig.poseBodyFrom, sy = top * e.body.naturalHeight / e.rig.size;
      ctx.drawImage(e.body, 0, sy, e.body.naturalWidth, e.body.naturalHeight - sy,
        o.x, o.y + top * K, e.rig.size * K, (e.rig.size - top) * K);
      const [x0, y0, x1, y1] = pose.box;
      ctx.drawImage(pose.img, o.x + x0 * K, o.y + y0 * K, (x1 - x0) * K, (y1 - y0) * K);
      fade.cur = 'blink'; fade.prev = null; fade.t = 1; fade.last = st.t;
    } else {
      ctx.drawImage(e.body, o.x, o.y, 1024 * K, 1024 * K);
      drawFace(ctx, e, o, st, pickFace(st, (name) => !!e.faces[name]));
    }
    ctx.restore();
    return true;
  }

  /* ---------------- front legs: a straight foreleg that foreshortens, like a real cat tapping
   * A cat taps with a nearly straight foreleg: the leg pivots at the shoulder and, as the paw comes up
   * toward the viewer, it looks shorter (foreshortening) - it never bows out sideways. The leg image is
   * drawn as one piece from the shoulder to the wrist, rotated toward the paw and scaled along its
   * length; the paw is drawn rigid at the end with a softer wrist angle, a touch bigger when lifted
   * (closer to the viewer) and squashed a little when it presses a key. */
  /* ---------------- toes: the paw's four toes are drawn one by one, so each can curl or reach out like a finger.
   * top = source row where the toes start, cuts = the creases between them (source x). */
  const TOES = { l: { top: 922, cuts: [340, 377, 419] }, r: { top: 923, cuts: [505, 547, 586] } };
  function toeKit(e, side, im) {
    const key = 'toes_' + side;
    if (e[key] !== undefined) return e[key];
    const L = e.rig.legs[side], T = L.toes || TOES[side];
    if (!ok(im) || !T || typeof document === 'undefined') return null;
    const [x0, y0, x1, y1] = L.box, sxp = im.naturalWidth / (x1 - x0);
    const xs = [x0, ...T.cuts, x1], toes = [];
    for (let i = 0; i < xs.length - 1; i++) {
      const a = xs[i] - (i ? 1.5 : 0), b = xs[i + 1] + (i < xs.length - 2 ? 1.5 : 0); // overlap neighbours: no hairline gaps
      const r = { a, b, sx: (a - x0) * sxp, sy: (T.top - y0) * sxp, sw: (b - a) * sxp, sh: (y1 - T.top) * sxp };
      // each toe is cut out with a round-bottomed "U" so a toe that sticks out past its neighbours has round
      // sides, not the straight edges of the slice; plus a pre-shaded copy for the curled pose
      // (the knuckle catches the light, the tucked tip falls into soft shadow)
      const mk = (shade) => {
        const cv = document.createElement('canvas'), w = Math.ceil(r.sw), h = Math.ceil(r.sh);
        cv.width = w; cv.height = h;
        const g = cv.getContext('2d');
        g.drawImage(im, r.sx, r.sy, r.sw, r.sh, 0, 0, r.sw, r.sh);
        g.globalCompositeOperation = 'destination-in';
        const my = h * 0.4, rl = i === 0 ? Math.min(w * 0.6, my) : 0, rrt = i === xs.length - 2 ? Math.min(w * 0.6, my) : 0;
        // the outermost toes get a round outer shoulder, so a splayed toe never shows a straight cut edge
        g.beginPath(); g.moveTo(0, rl); if (rl) g.quadraticCurveTo(0, 0, rl, 0);
        g.lineTo(w - rrt, 0); if (rrt) g.quadraticCurveTo(w, 0, w, rrt);
        g.lineTo(w, my); g.ellipse(w / 2, my, w / 2, h - my, 0, 0, Math.PI); g.closePath(); g.fill();
        if (shade) {
          g.globalCompositeOperation = 'source-atop';
          // a soft round highlight on the knuckle (not a band), and the tucked tip slightly in shadow
          const kn = g.createRadialGradient(w / 2, h * 0.36, 0, w / 2, h * 0.36, w * 0.55);
          kn.addColorStop(0, 'rgba(255,236,218,0.24)'); kn.addColorStop(1, 'rgba(255,236,218,0)');
          g.fillStyle = kn; g.fillRect(0, 0, w, h);
          const tip = g.createLinearGradient(0, h * 0.55, 0, h);
          tip.addColorStop(0, 'rgba(50,25,14,0)'); tip.addColorStop(1, 'rgba(50,25,14,0.24)');
          g.fillStyle = tip; g.fillRect(0, 0, w, h);
        }
        return cv;
      };
      r.img = mk(false); r.curl = mk(true);
      { // where this toe's art really ends: the claw comes out there (the slice is wider than the toe)
        const cv = r.img, g = cv.getContext('2d'), w = cv.width, h = cv.height;
        let px = null; try { px = g.getImageData(0, 0, w, h).data; } catch (_) { /* tainted: fall back to the centre */ }
        r.tipX = 0.5; r.tipY = 1;
        if (px) for (let y = h - 1; y >= 0; y--) {
          let sx = 0, n = 0;
          for (let x = 0; x < w; x++) if (px[(y * w + x) * 4 + 3] > 160) { sx += x; n++; }
          if (n >= Math.max(2, w * 0.12)) { r.tipX = (sx / n + 0.5) / w; r.tipY = (y + 1) / h; break; }
        }
      }
      toes.push(r);
    }
    return (e[key] = { top: T.top, toes });
  }
  // paw.toes[i]: >0 curls toe i under (shorter, knuckle up), <0 reaches it out (longer); paw.splay spreads them
  function drawToes(ctx, im, kit, paw, cx, pawTop, y1, K) {
    const n = kit.toes.length, c = paw.toes || [], sp = paw.splay || 0, act = paw.finger;
    const y = (kit.top - pawTop) * K, h0 = (y1 - kit.top) * K;
    const order = [];
    for (let i = 0; i < n; i++) if (i !== act) order.push(i);
    if (act >= 0 && act < n) order.push(act);              // the working toe on top
    const pose = order.map((i) => {
      const t = kit.toes[i], ci = c[i] || 0;
      let s = ci >= 0 ? 1 - 0.42 * Math.min(1, ci) : 1 + 0.14 * Math.min(1, -ci);
      let w = (t.b - t.a) * K;
      if (i === act && paw.press > 0.05) { s *= 1 - 0.1 * paw.press; w *= 1 + 0.12 * paw.press; } // the toe tip flattens on the key
      const off = (i - (n - 1) / 2) / ((n - 1) / 2);         // -1 (outer left) .. 1
      return { t, ci, s, w, x: ((t.a + t.b) / 2 - cx) * K + off * sp * 1.6, r: off * sp * 0.16 };
    });
    for (const q of pose) {
      ctx.save(); ctx.translate(q.x, y); ctx.rotate(q.r);
      ctx.drawImage(q.t.img, -q.w / 2, 0, q.w, h0 * q.s);
      if (q.ci > 0.02) { ctx.globalAlpha = Math.min(1, q.ci * 1.4); ctx.drawImage(q.t.curl, -q.w / 2, 0, q.w, h0 * q.s); }
      ctx.restore();
    }
    // claws last, each clipped to below its own toe tip: only the little point poking out ever shows (never a
    // streak between toes). A bit more when a toe reaches out, none when it curls (cats sheathe them)
    for (const q of pose) {
      const claw = Math.max(0, Math.min(1, 0.55 - q.ci * 1.2));
      if (claw < 0.03) continue;
      const yb = h0 * q.s * q.t.tipY, cw = q.w * 0.16, cl = q.w * (0.14 + 0.12 * claw);
      ctx.save(); ctx.translate(q.x, y); ctx.rotate(q.r); ctx.translate((q.t.tipX - 0.5) * q.w, 0);
      ctx.beginPath(); ctx.rect(-cw, yb - 0.6, cw * 2, cl * 2); ctx.clip();
      ctx.globalAlpha = Math.min(1, claw * 1.6);
      ctx.beginPath(); ctx.moveTo(-cw / 2, yb - cl * 0.5); ctx.quadraticCurveTo(-cw * 0.35, yb + cl * 0.35, cw * 0.08, yb + cl * 0.7);
      ctx.quadraticCurveTo(cw * 0.3, yb + cl * 0.05, cw / 2, yb - cl * 0.5); ctx.closePath();
      ctx.fillStyle = '#f6eee6'; ctx.fill(); ctx.lineWidth = Math.max(0.5, q.w * 0.025); ctx.strokeStyle = 'rgba(120,88,72,0.45)'; ctx.stroke();
      ctx.restore();
    }
  }
  function drawLeg(ctx, e, X, side, paw, st) {
    const L = e.rig.legs[side];
    const im = side === 'l' ? e.legL : e.legR;
    if (!ok(im)) return;
    const K = X.K;
    const [x0, y0, x1, y1] = L.box;
    const sxp = im.naturalWidth / (x1 - x0);
    const cx = L.shoulder[0];
    const Sh = X.pt(L.shoulder);
    const legLen = (L.paw[1] - L.shoulder[1]) * K;            // shoulder -> paw anchor
    const wrist = (L.pawTop - L.shoulder[1]) * K;             // shoulder -> top of the paw
    const pawLen = (L.paw[1] - L.pawTop) * K;
    let dx = paw.x - Sh.x, dy = paw.y - paw.z - Sh.y;
    let d = Math.hypot(dx, dy);
    if (d < 1) { dx = 0; dy = 1; d = 1; }
    let len = Math.max(legLen * 0.58, Math.min(legLen * 1.36, d));
    let aim = Math.atan2(dy, dx) - Math.PI / 2;              // 0 = straight down
    const tuck = st.coverLift || 0;
    if (tuck) { // lift briefly towards the chest, with the toes hanging loosely below the wrist
      Sh.y -= 6 * tuck;
      aim = S.lerp(aim, side === 'l' ? -0.06 : 0.06, tuck);
      len = S.lerp(len, legLen * 0.81, tuck);
    }
    const lift = Math.max(tuck, Math.max(0, Math.min(1, (paw.z || 0) / 14)));
    const pr = (paw.press || 0) * (1 - tuck);
    // The paw keeps its own angle (a bent wrist points it more straight down), so hang it from the target
    // backwards: the wrist sits one paw-length above the target along the paw, and the forearm reaches
    // the wrist. With a straight wrist this is exactly the old single-line arm.
    const angP = aim * (1 - Math.max(0, Math.min(0.8, paw.wrist || 0)) * (1 - tuck));
    const T = { x: Sh.x - Math.sin(aim) * len, y: Sh.y + Math.cos(aim) * len };
    const W = { x: T.x + Math.sin(angP) * pawLen, y: T.y - Math.cos(angP) * pawLen };
    const ang = Math.atan2(W.y - Sh.y, W.x - Sh.x) - Math.PI / 2;
    const k = Math.max(0.3, Math.hypot(W.x - Sh.x, W.y - Sh.y) / wrist); // length scale of the upper leg
    // the paw first, a touch bigger when lifted, squash on press. The wrist can bend (paw.wrist 0..1 turns
    // the paw back toward pointing straight down, e.g. to lay it flat on the mouse); a collar of wrist fur
    // under the leg fills the outer side of the bend, so it never opens a gap.
    const sc = 1 + lift * 0.08;
    // a raised paw tips forward at the wrist (toes pointing down at the key), so from above it looks shorter
    const tip = 1 - lift * 0.16;
    ctx.save(); ctx.translate(W.x, W.y); ctx.rotate(angP);
    ctx.scale(1 + lift * 0.015 + pr * 0.02, sc * tip * (1 - pr * 0.12)); // barely any widening: wider than the leg it would jut out at the wrist
    const kit = toeKit(e, side, im);
    const COL = Math.abs(Math.sin(angP - ang)) > 0.02 ? 22 : 0; // source px of wrist fur drawn above the paw
    const palmEnd = kit ? kit.top + 2 : y1;
    ctx.drawImage(im, 0, (L.pawTop - COL - y0) * sxp, im.naturalWidth, (palmEnd - L.pawTop + COL) * sxp, (x0 - cx) * K, -COL * K, (x1 - x0) * K, (palmEnd - L.pawTop + COL) * K);
    if (kit) drawToes(ctx, im, kit, paw, cx, L.pawTop, y1, K);
    ctx.restore();
    // then the leg on top, reaching a few px down over the paw so the fur covers the joint (no seam)
    const OV = 7;                                            // source px of overlap past the wrist
    ctx.save(); ctx.translate(Sh.x, Sh.y); ctx.rotate(ang);
    const top = (y0 - L.shoulder[1]) * K;
    ctx.drawImage(im, 0, 0, im.naturalWidth, (L.pawTop + OV - y0) * sxp,
      (x0 - cx) * K, top * k, (x1 - x0) * K, (wrist - top) * k + OV * K);
    ctx.restore();
  }
  function drawLegs(ctx, st, cat, R, base) {
    const e = load(cat, base);
    if (!e.ready || paintedPose(e, st)) return;
    const X = bodyXform(st, R, e);
    drawLeg(ctx, e, X, 'l', st.paws[0], st);
    drawLeg(ctx, e, X, 'r', st.paws[1], st);
  }

  /* ---------------- helpers for the app */
  function restPaw(cat, R, side, base) {
    const e = load(cat, base);
    if (!e.ready) return null;
    const o = origin(R, e);
    return { x: o.x + e.rig.legs[side].paw[0] * e.K, y: o.y + e.rig.legs[side].paw[1] * e.K };
  }
  function shoulder(cat, st, R, side, base) {
    const e = load(cat, base);
    if (!e.ready) return null;
    return bodyXform(st, R, e).pt(e.rig.legs[side].shoulder);
  }
  function headCenter(cat, R, base) {
    const e = load(cat, base);
    if (!e.ready) return null;
    const h = e.rig.head, o = origin(R, e);
    return { x: o.x + h.cx * e.K, y: o.y + h.cy * e.K, rx: h.rx * e.K, ry: h.ry * e.K };
  }
  function mouthPoint(cat, st, R, base) { // the open mouth (catch face) on screen, follows lean/bob/hops
    const e = load(cat, base);
    if (!e.ready) return null;
    const X = bodyXform(st, R, e), p = X.pt(e.rig.mouthHole || [482, 507]);
    return { x: p.x, y: p.y, rx: 29 * X.K, ry: 25 * X.K };
  }
  function legReach(cat, base) { // a + b in screen px
    const e = load(cat, base);
    if (!e.ready) return 80;
    const L = e.rig.legs.l;
    return (L.paw[1] - L.shoulder[1]) * e.K;
  }

  root.PawSprite = { load, drawBody, drawLegs, restPaw, shoulder, headCenter, mouthPoint, legReach, CAT_H };
})(typeof window !== 'undefined' ? window : globalThis);
