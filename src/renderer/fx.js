/* PawDesk - particles, pop-up keycaps, manga-style emotion symbols and desk props.
 * No speech text: the cat communicates only through motion, faces and symbols.
 * SPDX-License-Identifier: GPL-3.0-only */
(function (root) {
  const S = root.PawScene;
  const FONT = '"Segoe UI", "Microsoft YaHei UI", "PingFang SC", system-ui, sans-serif';
  const LINE = '#2b2630';

  class FX {
    constructor() { this.parts = []; this.caps = []; this.prop = null; }

    /* ---------- keycaps flying out of the keyboard */
    cap(label, x, y, accent) {
      if (this.caps.length >= 3) this.caps.shift();
      const side = x < 216 ? -1 : 1; // fly outward, away from the face and paws
      this.caps.push({
        label, x, y: y - 14, vx: side * (45 + Math.random() * 35), vy: -120 - Math.random() * 30,
        rot: side * (0.1 + Math.random() * 0.2), vr: side * (0.6 + Math.random()), life: 0.9, max: 0.9, accent,
      });
    }

    /* ---------- particles & symbols */
    emit(type, x, y, opts = {}) {
      if (this.parts.length > 140) this.parts.shift();
      this.parts.push({
        type, x, y, vx: opts.vx ?? (Math.random() - 0.5) * 30, vy: opts.vy ?? -30 - Math.random() * 20,
        g: opts.g ?? 0, life: opts.life ?? 1.4, max: opts.life ?? 1.4, size: opts.size ?? 10,
        rot: opts.rot ?? 0, vr: opts.vr ?? 0, color: opts.color, onLand: opts.onLand, ty: opts.ty, follow: opts.follow,
      });
    }

    /* ---------- desk props (e.g. the water-break glass) */
    setProp(kind, life = 14, x = 44, y = 262) { this.prop = { kind, age: 0, life, x, y, gone: 0 }; }

    update(dt) {
      for (const c of this.caps) { c.vy += 260 * dt; c.x += c.vx * dt; c.y += c.vy * dt; c.rot += c.vr * dt; c.life -= dt; }
      this.caps = this.caps.filter((c) => c.life > 0);
      for (const p of this.parts) {
        p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt; p.life -= dt;
        if (p.ty != null && p.y >= p.ty) { p.life = 0; if (p.onLand) p.onLand(); }
      }
      this.parts = this.parts.filter((p) => p.life > 0);
      if (this.prop) {
        const pr = this.prop; pr.age += dt;
        if (pr.gone > 0) { pr.gone += dt; if (pr.gone > 0.5) this.prop = null; }
        else if (pr.age > pr.life) pr.gone = 0.001;
      }
    }

    draw(ctx, st, R) {
      this.drawProp(ctx, st);
      this.drawParts(ctx, st, R);
      this.drawCaps(ctx);
    }

    drawCaps(ctx) {
      for (const c of this.caps) {
        const a = Math.min(1, c.life / (c.max * 0.45));
        const age = c.max - c.life;
        const s = age < 0.08 ? 0.6 + age * 5 : 1;
        ctx.save();
        ctx.globalAlpha = a;
        ctx.translate(c.x, c.y); ctx.rotate(c.rot); ctx.scale(s, s);
        // warm cream keycap matching the keyboard: cream face, latte skirt, soft brown line
        ctx.font = `700 9px ${FONT}`;
        const tw = Math.max(12, ctx.measureText(c.label).width + 8);
        const h = 13;
        ctx.fillStyle = c.accent ? '#c99a72' : '#d6c2a3';
        ctx.beginPath(); ctx.roundRect(-tw / 2, -h / 2 + 2, tw, h + 1.5, 4); ctx.fill();
        ctx.fillStyle = c.accent ? '#f3dcc3' : '#faf3e3';
        ctx.beginPath(); ctx.roundRect(-tw / 2, -h / 2, tw, h, 4); ctx.fill();
        ctx.lineWidth = 1.1; ctx.strokeStyle = '#6b503e';
        ctx.beginPath(); ctx.roundRect(-tw / 2, -h / 2, tw, h + 2, 4); ctx.stroke();
        ctx.fillStyle = '#4e3728'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(c.label, 0, 0.5);
        ctx.restore();
      }
    }

    drawProp(ctx, st) {
      const p = this.prop; if (!p) return;
      const pop = Math.min(1, p.age * 5) * (p.gone ? Math.max(0, 1 - p.gone * 2) : 1);
      const bob = Math.sin(p.age * 3) * 1.5;
      ctx.save(); ctx.translate(p.x, p.y); ctx.scale(pop, pop);
      if (p.kind === 'fish') { // 摸鱼: a little fish lying on the keyboard
        ctx.rotate(-0.15);
        drawFish(ctx, 10);
        ctx.restore();
        return;
      }
      if (p.kind === 'water') { // a warm glass of water on the desk
        ctx.scale(1.45, 1.45);
        ctx.fillStyle = 'rgba(60,40,25,0.22)'; S.ell(ctx, 0, 5, 13, 3.5); ctx.fill();
        const glass = () => { ctx.beginPath(); ctx.moveTo(-10, -22); ctx.lineTo(10, -22); ctx.lineTo(8, 3); ctx.quadraticCurveTo(0, 6.5, -8, 3); ctx.closePath(); };
        glass(); ctx.fillStyle = 'rgba(255,250,242,0.75)'; ctx.fill();
        ctx.save(); glass(); ctx.clip();
        const lvl = -11 + Math.sin(p.age * 4) * 0.8;
        const wg = ctx.createLinearGradient(0, lvl, 0, 6); wg.addColorStop(0, '#a9dcf5'); wg.addColorStop(1, '#7cc0e6');
        ctx.fillStyle = wg; ctx.fillRect(-12, lvl, 24, 20);
        ctx.fillStyle = 'rgba(255,255,255,0.65)'; ctx.fillRect(-7, -20, 2.4, 22);
        ctx.restore();
        ctx.beginPath(); ctx.ellipse(0, -22, 10, 2.6, 0, 0, Math.PI * 2); ctx.strokeStyle = '#6b503e'; ctx.lineWidth = 1.1; ctx.stroke();
        glass(); ctx.lineWidth = 1.3; ctx.strokeStyle = '#6b503e'; ctx.lineJoin = 'round'; ctx.stroke();
        ctx.translate(0, -34 + bob); ctx.scale(0.8, 0.8);
        ctx.beginPath(); ctx.moveTo(0, -9); ctx.quadraticCurveTo(7, 0, 6, 3); ctx.arc(0, 3, 6, 0, Math.PI); ctx.quadraticCurveTo(-7, 0, 0, -9); ctx.closePath();
        ctx.fillStyle = '#7cc0e6'; ctx.fill(); ctx.lineWidth = 1.3; ctx.strokeStyle = '#6b503e'; ctx.stroke();
        ctx.fillStyle = '#fff'; S.ell(ctx, -2, 2, 1.6, 2.2); ctx.fill();
      }
      ctx.restore();
    }

    drawParts(ctx, st, R) {
      for (const p of this.parts) {
        const a = Math.min(1, p.life / (p.max * 0.4));
        const age = p.max - p.life;
        let x = p.x, y = p.y;
        if (p.follow && R) { x += R.hx; y += R.hy; }
        ctx.save();
        if (p.hole) { // everything past the lips is inside the mouth: hidden, so the fish disappears into it
          ctx.beginPath();
          if (p.hole.dir > 0) ctx.rect(p.hole.x, -1e4, 1e4, 2e4); else ctx.rect(p.hole.x - 1e4, -1e4, 1e4, 2e4);
          ctx.clip();
        } ctx.globalAlpha = a; ctx.translate(x, y); ctx.rotate(p.rot);
        ctx.lineJoin = 'round'; ctx.lineCap = 'round';
        const sc = age < 0.12 ? 0.4 + age * 5 : 1;
        ctx.scale(sc, sc);
        switch (p.type) {
          case 'heart':
            S.heart(ctx, 0, -p.size / 2, p.size); ctx.fillStyle = p.color || '#ff5c8a'; ctx.fill();
            ctx.strokeStyle = LINE; ctx.lineWidth = 1.5; ctx.stroke();
            break;
          case 'spark':
            S.star(ctx, 0, 0, p.size); ctx.fillStyle = p.color || '#ffe066'; ctx.fill();
            break;
          case 'z': { // drawn "z" stroke, not a font glyph
            const s = p.size;
            ctx.beginPath(); ctx.moveTo(-s / 2, -s / 2); ctx.lineTo(s / 2, -s / 2); ctx.lineTo(-s / 2, s / 2); ctx.lineTo(s / 2, s / 2);
            ctx.lineWidth = 4.5; ctx.strokeStyle = '#ffffff'; ctx.stroke();
            ctx.lineWidth = 2.4; ctx.strokeStyle = '#7f8cff'; ctx.stroke();
            break;
          }
          case 'vein': { // manga anger mark: coral strokes with a cream sticker rim
            const s = p.size * 1.4 * (1 + Math.max(0, 0.25 - age) * 1.5 + Math.sin(age * 14) * 0.05);
            for (const [col, w] of [['#fff6ea', 6], ['#e84a3c', 3.2]]) {
              ctx.strokeStyle = col; ctx.lineWidth = w;
              for (let i = 0; i < 4; i++) {
                ctx.save(); ctx.rotate(i * Math.PI / 2);
                ctx.beginPath(); ctx.moveTo(s * 0.18, -s * 0.55); ctx.quadraticCurveTo(s * 0.18, -s * 0.18, s * 0.55, -s * 0.18); ctx.stroke();
                ctx.restore();
              }
            }
            break;
          }
          case 'sweat': {
            const s = p.size;
            ctx.beginPath(); ctx.moveTo(0, -s); ctx.quadraticCurveTo(s * 0.75, 0, s * 0.6, s * 0.35); ctx.arc(0, s * 0.35, s * 0.6, 0, Math.PI); ctx.quadraticCurveTo(-s * 0.75, 0, 0, -s); ctx.closePath();
            ctx.fillStyle = '#9fdcff'; ctx.fill(); ctx.lineWidth = 1.6; ctx.strokeStyle = '#3d8fd0'; ctx.stroke();
            ctx.fillStyle = '#fff'; S.ell(ctx, -s * 0.2, s * 0.2, s * 0.15, s * 0.25); ctx.fill();
            break;
          }
          case 'burst': { // surprise lines
            ctx.strokeStyle = p.color || '#ff8a3d'; ctx.lineWidth = 3;
            const r0 = 6 + age * 20, r1 = r0 + p.size;
            for (let i = -2; i <= 2; i++) {
              const an = -Math.PI / 2 + i * 0.42;
              ctx.beginPath(); ctx.moveTo(Math.cos(an) * r0, Math.sin(an) * r0); ctx.lineTo(Math.cos(an) * r1, Math.sin(an) * r1); ctx.stroke();
            }
            break;
          }
          case 'question': { // drawn hook + dot
            const s = p.size / 10;
            ctx.scale(s, s);
            ctx.beginPath(); ctx.moveTo(-5, -6); ctx.bezierCurveTo(-5, -13, 6, -13, 6, -6); ctx.bezierCurveTo(6, -1, 0, 0, 0, 5);
            ctx.lineWidth = 7; ctx.strokeStyle = '#ffffff'; ctx.stroke();
            ctx.lineWidth = 3.6; ctx.strokeStyle = '#7a6cff'; ctx.stroke();
            ctx.fillStyle = '#7a6cff'; ctx.beginPath(); ctx.arc(0, 11, 2.6, 0, Math.PI * 2); ctx.fill();
            break;
          }
          case 'note': {
            const s = p.size / 12;
            ctx.scale(s, s);
            ctx.fillStyle = p.color || '#ff8a3d'; ctx.strokeStyle = LINE; ctx.lineWidth = 1.5;
            S.ell(ctx, -3, 6, 4.5, 3.4, -0.4); ctx.fill(); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(1, 5); ctx.lineTo(1, -9); ctx.quadraticCurveTo(6, -6, 7, -2); ctx.lineWidth = 2.2; ctx.strokeStyle = p.color || '#ff8a3d'; ctx.stroke();
            break;
          }
          case 'steam': {
            const s = p.size * (1 + age * 0.9);
            ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.strokeStyle = 'rgba(150,150,170,0.6)'; ctx.lineWidth = 1.2;
            S.ell(ctx, 0, 0, s, s * 0.8); ctx.fill(); ctx.stroke();
            S.ell(ctx, s * 0.7, -s * 0.3, s * 0.6, s * 0.5); ctx.fill();
            break;
          }
          case 'fish': drawFish(ctx, p.size); break;
          case 'ring': { // click ripple
            const r = p.size * (1 + age * 6);
            ctx.globalAlpha = a * 0.8; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.6;
            ctx.beginPath(); ctx.ellipse(0, 0, r, r * 0.55, 0, 0, Math.PI * 2); ctx.stroke();
            break;
          }
          case 'puff':
            ctx.fillStyle = 'rgba(255,255,255,0.85)'; S.ell(ctx, 0, 0, p.size * (1.6 - a * 0.6), p.size * (1.6 - a * 0.6)); ctx.fill();
            break;
          case 'tear':
            ctx.fillStyle = '#7cc8ff'; S.ell(ctx, 0, 0, p.size * 0.6, p.size); ctx.fill();
            break;
        }
        ctx.restore();
      }
    }
  }

  function drawFish(ctx, s) { // 小鱼干: a little dried fish, silver belly, toasty golden back
    ctx.lineWidth = Math.max(1, s * 0.12); ctx.strokeStyle = '#7a5236';
    // tail
    ctx.fillStyle = '#c99a5b';
    ctx.beginPath(); ctx.moveTo(s * 0.85, 0); ctx.quadraticCurveTo(s * 1.25, -s * 0.15, s * 1.55, -s * 0.55);
    ctx.quadraticCurveTo(s * 1.38, 0, s * 1.55, s * 0.55); ctx.quadraticCurveTo(s * 1.25, s * 0.15, s * 0.85, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
    // body
    const g = ctx.createLinearGradient(0, -s * 0.45, 0, s * 0.45);
    g.addColorStop(0, '#b07a43'); g.addColorStop(0.45, '#e2b878'); g.addColorStop(0.75, '#f4e7cf'); g.addColorStop(1, '#d9c7aa');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(-s, 0); ctx.bezierCurveTo(-s * 0.85, -s * 0.5, s * 0.4, -s * 0.48, s * 0.95, 0);
    ctx.bezierCurveTo(s * 0.4, s * 0.42, -s * 0.85, s * 0.45, -s, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
    // gill line + a couple of toasty stripes
    ctx.lineWidth = Math.max(0.7, s * 0.07); ctx.strokeStyle = 'rgba(122,82,54,0.6)';
    ctx.beginPath(); ctx.moveTo(-s * 0.45, -s * 0.28); ctx.quadraticCurveTo(-s * 0.33, 0, -s * 0.45, s * 0.26); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-s * 0.05, -s * 0.3); ctx.lineTo(s * 0.05, -s * 0.12); ctx.moveTo(s * 0.3, -s * 0.26); ctx.lineTo(s * 0.4, -s * 0.1); ctx.stroke();
    // eye
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(-s * 0.68, -s * 0.08, s * 0.15, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#3a2618'; ctx.beginPath(); ctx.arc(-s * 0.68, -s * 0.08, s * 0.08, 0, Math.PI * 2); ctx.fill();
  }

  root.PawFX = FX;
})(typeof window !== 'undefined' ? window : globalThis);
