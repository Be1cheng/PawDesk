/* PawDesk - particles, pop-up keycaps, manga-style emotion symbols and desk props.
 * No speech text: the cat communicates only through motion, faces and symbols.
 * SPDX-License-Identifier: GPL-3.0-only */
(function (root) {
  const S = root.PawScene;
  const FONT = '"Segoe UI", "Microsoft YaHei UI", "PingFang SC", system-ui, sans-serif';
  const LINE = '#2b2630';
  const CAP_SIZE = 22, CAP_DEPTH = 4, CAP_PAD = 12, CAP_SCALE = 3;
  const STAMP_SIZE = 17, STAMP_DEPTH = 3, MEOW_MAX_WIDTH = 38;
  const CAP_LIFE = 1, CAP_GRAVITY = 260, CAP_CACHE_LIMIT = 48;
  // Match the keyboard's rainbow backlight, with intermediate colors for the legend.
  const RGB_STOPS = ['#ff91bb', '#ffc37e', '#f4e887', '#77edbb', '#77ccff', '#af95ff'];
  const RGB_FRAMES = RGB_STOPS.flatMap((color, i) => [0, 1 / 3, 2 / 3].map(
    (t) => mixColor(color, RGB_STOPS[(i + 1) % RGB_STOPS.length], t),
  ));
  const capSprites = new Map();
  const orbSprites = new Map();
  let capMeasure, ringSprite, petalSprite, cupSprite, deskFishSprite, treatSprites;
  const ORB_POP = 0.24, ORB_LIFE = 3, ORB_FADE = 0.35, ORB_DROP = 0.16;

  function mixColor(a, b, t) {
    const from = parseInt(a.slice(1), 16), to = parseInt(b.slice(1), 16);
    const channel = (shift) => {
      const lo = (from >> shift) & 255, hi = (to >> shift) & 255;
      return Math.round(lo + (hi - lo) * t);
    };
    const rgb = (channel(16) << 16) | (channel(8) << 8) | channel(0);
    return '#' + rgb.toString(16).padStart(6, '0');
  }

  function capContext(width, height) {
    const canvas = document.createElement('canvas');
    canvas.width = width * CAP_SCALE;
    canvas.height = height * CAP_SCALE;
    const ctx = canvas.getContext('2d');
    ctx.scale(CAP_SCALE, CAP_SCALE);
    return ctx;
  }

  function capShade(ctx, y, height, top, middle, bottom) {
    const g = ctx.createLinearGradient(0, y, 0, y + height);
    g.addColorStop(0, top); g.addColorStop(0.52, middle); g.addColorStop(1, bottom);
    return g;
  }

  function capPath(ctx, width, height, y, round) {
    ctx.beginPath();
    ctx.roundRect(-width / 2, y, width, height, round ? height / 2 : 5);
  }

  function setLegend(ctx, font) {
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
  }

  function makeRainbowLegend(label, font, width, legend, maxWidth = width - 8) {
    // Only the small legend area needs one frame per color.
    const ctx = capContext(width, CAP_SIZE * RGB_FRAMES.length);
    setLegend(ctx, font);
    ctx.shadowBlur = 3 * CAP_SCALE;
    RGB_FRAMES.forEach((color, i) => {
      ctx.shadowColor = color;
      ctx.fillStyle = mixColor(color, legend, 0.3);
      ctx.fillText(label, width / 2, (i + 0.5) * CAP_SIZE, maxWidth);
    });
    return ctx.canvas;
  }

  function drawStampMark(ctx, mark, color, accentMark, face) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    switch (mark) {
      case 'bean':
        ctx.rotate(-0.45);
        S.ell(ctx, 0, 0, 3.3, 4.2); ctx.fillStyle = color; ctx.fill();
        ctx.beginPath(); ctx.moveTo(0, -3.4); ctx.bezierCurveTo(1.1, -1.1, -1.1, 1.1, 0, 3.4);
        ctx.strokeStyle = face; ctx.lineWidth = 1.1; ctx.stroke();
        break;
      case 'spark4':
        S.star(ctx, 0, 0, 4.2); ctx.fillStyle = color; ctx.fill();
        break;
      case 'heart':
        S.heart(ctx, 0, -3.4, 6.8); ctx.fillStyle = accentMark; ctx.fill();
        break;
      case 'bubble':
        ctx.save(); ctx.globalAlpha *= 0.24;
        S.ell(ctx, -0.8, 0.6, 3.0, 3.0); ctx.fillStyle = accentMark; ctx.fill();
        ctx.restore();
        ctx.strokeStyle = color; ctx.lineWidth = 1.1;
        S.ell(ctx, -0.8, 0.6, 3.0, 3.0); ctx.stroke();
        S.ell(ctx, 2.7, -2.5, 1.2, 1.2); ctx.stroke();
        S.ell(ctx, -1.8, -0.4, 0.8, 0.55, -0.5); ctx.fillStyle = '#ffffff'; ctx.fill();
        break;
      case 'flake':
        ctx.strokeStyle = color; ctx.lineWidth = 1.05;
        for (let i = 0; i < 3; i++) {
          const a = (i * Math.PI) / 3, dx = Math.cos(a) * 3.7, dy = Math.sin(a) * 3.7;
          ctx.beginPath(); ctx.moveTo(-dx, -dy); ctx.lineTo(dx, dy); ctx.stroke();
        }
        S.ell(ctx, 0, 0, 1.1, 1.1); ctx.fillStyle = accentMark; ctx.fill();
        break;
      case 'prism':
        ctx.beginPath(); ctx.moveTo(0, -4.1); ctx.lineTo(3.3, 0); ctx.lineTo(0, 4.1); ctx.lineTo(-3.3, 0); ctx.closePath();
        ctx.fillStyle = color; ctx.fill();
        ctx.beginPath(); ctx.moveTo(0, -4.1); ctx.lineTo(1.1, 0); ctx.lineTo(0, 4.1); ctx.lineTo(-1.1, 0); ctx.closePath();
        ctx.fillStyle = accentMark; ctx.fill();
        break;
      case 'ring':
        ctx.strokeStyle = color; ctx.lineWidth = 1.05; S.ell(ctx, 0, 0, 3.9, 2.6); ctx.stroke();
        ctx.strokeStyle = accentMark; ctx.lineWidth = 0.95; S.ell(ctx, 0, 0, 1.9, 1.3); ctx.stroke();
        break;
      case 'leaf':
        ctx.rotate(-0.35);
        ctx.beginPath(); ctx.moveTo(-3.5, 1.4); ctx.quadraticCurveTo(-1.2, -3.3, 3.7, -1.5);
        ctx.quadraticCurveTo(1.3, 3.3, -3.5, 1.4); ctx.closePath();
        ctx.fillStyle = color; ctx.fill();
        ctx.beginPath(); ctx.moveTo(-2.9, 1.1); ctx.quadraticCurveTo(0.2, -0.3, 2.4, -0.95);
        ctx.strokeStyle = face; ctx.lineWidth = 0.85; ctx.stroke();
        break;
      case 'aster':
        ctx.strokeStyle = color; ctx.lineWidth = 1.2;
        for (let i = 0; i < 3; i++) {
          const a = (i * Math.PI) / 3 + Math.PI / 6, dx = Math.cos(a) * 3.5, dy = Math.sin(a) * 3.5;
          ctx.beginPath(); ctx.moveTo(-dx, -dy); ctx.lineTo(dx, dy); ctx.stroke();
        }
        break;
      case 'dots3':
        ctx.fillStyle = color;
        for (const [dx, dy] of [[0, -2.2], [-2.3, 1.85], [2.3, 1.85]]) { S.ell(ctx, dx, dy, 1.2, 1.2); ctx.fill(); }
        break;
      case 'petal':
        ctx.beginPath(); ctx.moveTo(-2.4, 3.2); ctx.bezierCurveTo(-3.9, 0.2, -1.8, -3.2, 1.0, -3.4);
        ctx.quadraticCurveTo(1.2, -1.7, 2.6, -2.4); ctx.bezierCurveTo(4.1, 0.4, 1.1, 2.9, -2.4, 3.2); ctx.closePath();
        ctx.fillStyle = accentMark; ctx.fill();
        break;
      case 'blossom':
        ctx.fillStyle = accentMark;
        for (let i = 0; i < 5; i++) {
          const a = (i * Math.PI * 2) / 5 - Math.PI / 2;
          S.ell(ctx, Math.cos(a) * 2.15, Math.sin(a) * 2.15, 1.5, 1.15, a); ctx.fill();
        }
        S.ell(ctx, 0, 0, 1.1, 1.1); ctx.fillStyle = face; ctx.fill();
        break;
      default: // soft mini paw print
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(0, -0.45);
        ctx.bezierCurveTo(-1.75, -0.45, -2.55, 0.8, -2.45, 1.95);
        ctx.bezierCurveTo(-2.35, 3.1, -1.05, 3.4, 0, 2.85);
        ctx.bezierCurveTo(1.05, 3.4, 2.35, 3.1, 2.45, 1.95);
        ctx.bezierCurveTo(2.55, 0.8, 1.75, -0.45, 0, -0.45);
        ctx.closePath(); ctx.fill();
        for (const [tx, ty, r] of [[-2.8, -0.55, -0.35], [-1.0, -2.3, -0.12], [1.0, -2.3, 0.12], [2.8, -0.55, 0.35]]) {
          S.ell(ctx, tx, ty, 0.85, 1.1, r); ctx.fill();
        }
        break;
    }
    ctx.restore();
  }

  function makeCapRing(th) {
    const ctx = capContext(56, 28);
    S.ell(ctx, 28, 14, 25, 11);
    ctx.strokeStyle = th.accentSide + 'b0'; ctx.lineWidth = 2.6; ctx.stroke();
    ctx.strokeStyle = th.light; ctx.lineWidth = 1.2; ctx.stroke();
    return ctx.canvas;
  }

  function makeCapPetal(th) {
    const ctx = capContext(8, 9);
    ctx.beginPath(); ctx.moveTo(2, 8);
    ctx.bezierCurveTo(0.5, 4.6, 2.2, 1.3, 4.8, 1.2);
    ctx.quadraticCurveTo(5, 2.6, 6.4, 2);
    ctx.bezierCurveTo(8, 4.8, 5.1, 7.4, 2, 8);
    ctx.closePath();
    ctx.fillStyle = capShade(ctx, 1, 7, th.caseTop, th.accent, th.accentSide); ctx.fill();
    ctx.strokeStyle = th.accentSide; ctx.lineWidth = 0.65; ctx.stroke();
    return ctx.canvas;
  }

  function makeCapSprite(label, accent, th, kind = 'key') {
    const { id, line } = th;
    const round = id === 'retro', rgb = id === 'rgb', sakura = id === 'sakura';
    const quiet = kind === 'quiet', shiny = kind === 'shiny', meow = kind === 'meow';
    const capH = quiet ? STAMP_SIZE : CAP_SIZE;
    const depth = quiet ? STAMP_DEPTH : CAP_DEPTH;

    let face, side, legend, markCol, accentMark;
    if (quiet) {
      side = th.keySide;
      if (rgb) {
        face = mixColor(th.key, th.case, 0.35);
        markCol = mixColor(th.accent, th.legend, 0.45);
        accentMark = th.accent;
      } else if (sakura) {
        face = mixColor(th.key, th.mod, 0.32);
        markCol = mixColor(th.legend, th.accentSide, 0.45);
        accentMark = mixColor(th.accent, th.accentSide, 0.35);
      } else if (id === 'reactive') {
        face = mixColor(th.key, th.caseTop, 0.4);
        markCol = mixColor(th.legend, th.accentSide, 0.48);
        accentMark = th.accentSide;
      } else {
        face = mixColor(th.key, th.caseTop, 0.35);
        markCol = mixColor(th.legend, th.accentSide, 0.38);
        accentMark = mixColor(th.accentSide, th.accent, 0.35);
      }
    } else {
      const useAccent = shiny || accent;
      face = useAccent ? th.accent : th.key;
      side = useAccent ? th.accentSide : th.keySide;
      legend = useAccent ? th.accentLegend : th.legend;
      if (rgb) {
        face = useAccent ? mixColor(th.key, th.mod, 0.35) : th.key;
        side = useAccent ? th.modSide : th.keySide;
      } else if (id === 'reactive' && !useAccent) {
        face = mixColor(th.key, th.accent, 0.58);
        side = th.modSide;
      } else if (sakura) {
        face = mixColor(th.accentSide, th.line, useAccent ? 0.5 : 0.3);
        side = useAccent ? th.accentLegend : th.line;
        legend = '#ffffff';
      }
    }

    let font, width, maxTextW;
    if (quiet) {
      width = STAMP_SIZE;
    } else {
      const measure = capMeasure ??= capContext(1, 1);
      if (shiny) {
        font = `800 14px ${FONT}`;
        measure.font = font;
        width = Math.min(26, Math.max(CAP_SIZE, Math.ceil(measure.measureText(label).width + 8)));
        maxTextW = width - 6;
      } else if (meow) {
        const chars = [...label].length;
        const size = chars === 1 ? 14 : chars === 2 ? 12 : chars === 3 ? 10.5 : 9.5;
        font = `800 ${size}px ${FONT}`;
        measure.font = font;
        width = chars === 1 ? CAP_SIZE
          : Math.min(MEOW_MAX_WIDTH, Math.max(CAP_SIZE, Math.ceil(measure.measureText(label).width + 10)));
        maxTextW = width - 6;
      } else {
        const size = label.length === 1 ? 15 : label.length === 2 ? 13 : 11;
        font = `800 ${size}px ${FONT}`;
        measure.font = font;
        width = label.length === 1 ? CAP_SIZE
          : Math.min(116, Math.max(CAP_SIZE, Math.ceil(measure.measureText(label).width + 14)));
        maxTextW = width - 8;
      }
    }
    const spriteWidth = width + 2 * CAP_PAD;
    const spriteHeight = capH + 2 * (CAP_PAD + depth);
    const ctx = capContext(spriteWidth, spriteHeight);
    ctx.translate(spriteWidth / 2, spriteHeight / 2);

    const y = -capH / 2;
    capPath(ctx, width + (quiet ? 1.5 : 2), capH, y + depth, round);
    ctx.fillStyle = capShade(ctx, y + depth, capH, side, side, mixColor(side, line, quiet ? 0.45 : 0.65));
    // Canvas shadow sizes are in backing pixels, even with a scaled transform.
    ctx.save();
    if (!quiet) {
      const halo = rgb ? th.glow : id === 'breathe' ? th.light : shiny ? (th.light || th.glow) : null;
      if (halo) {
        ctx.shadowColor = halo + (shiny ? 'c4' : 'dc'); ctx.shadowBlur = (shiny ? 6 : 8) * CAP_SCALE; ctx.fill();
      }
    }
    ctx.shadowColor = line + (quiet ? '55' : '85'); ctx.shadowBlur = (quiet ? 3.5 : 5) * CAP_SCALE;
    ctx.shadowOffsetY = (quiet ? 2 : 3) * CAP_SCALE; ctx.fill();
    ctx.restore();
    ctx.lineWidth = quiet ? 0.85 : 1;
    ctx.strokeStyle = quiet ? mixColor(side, line, 0.55) : line;
    ctx.stroke();

    const rimTop = rgb ? th.caseTop : mixColor(face, '#ffffff', 0.85);
    capPath(ctx, width, capH, y, round);
    ctx.fillStyle = capShade(ctx, y, capH, rimTop,
      round ? th.mod : mixColor(face, rimTop, 0.4), round ? th.modSide : side);
    ctx.fill(); ctx.stroke();
    const inset = round ? (quiet ? 1.8 : 2.4) : (quiet ? 1.2 : 1.5);
    capPath(ctx, width - 2 * inset, capH - 2 * inset, y + inset, round);
    ctx.fillStyle = capShade(ctx, y, capH, mixColor(face, '#ffffff', rgb || (sakura && !quiet) ? 0.1 : 0.42),
      face, mixColor(face, side, quiet ? 0.18 : 0.26));
    ctx.fill();

    if (shiny) {
      ctx.save();
      capPath(ctx, width - 2 * inset, capH - 2 * inset, y + inset, round);
      ctx.clip();
      const sheen = ctx.createLinearGradient(-width / 2, y, width / 2, y + capH);
      sheen.addColorStop(0, 'rgba(255,255,255,0.42)');
      sheen.addColorStop(0.45, 'rgba(255,255,255,0.06)');
      sheen.addColorStop(0.55, 'rgba(255,255,255,0.22)');
      sheen.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = sheen;
      ctx.fillRect(-width / 2, y, width, capH);
      ctx.restore();
    }

    let rainbow, detail;
    if (quiet) {
      drawStampMark(ctx, label, markCol, accentMark, face);
    } else if (rgb && !shiny) {
      rainbow = makeRainbowLegend(label, font, width, th.legend, maxTextW);
    } else {
      ctx.save();
      setLegend(ctx, font);
      if (rgb && shiny) { ctx.shadowColor = th.glow; ctx.shadowBlur = 3 * CAP_SCALE; }
      ctx.fillStyle = legend;
      ctx.fillText(label, 0, shiny ? 0.5 : 0, maxTextW);
      ctx.restore();
    }
    if (!quiet && id === 'reactive') detail = ringSprite ??= makeCapRing(th);
    if (!quiet && sakura) detail = petalSprite ??= makeCapPetal(th);
    return { body: ctx.canvas, rainbow, detail, width, id };
  }

  function capSprite(label, accent, th, kind = 'key') {
    const key = kind === 'key' ? `${th.id}:${accent ? 1 : 0}:${label}` : `${th.id}:${kind[0]}:${label}`;
    const sprite = capSprites.get(key) || makeCapSprite(label, accent, th, kind);
    capSprites.delete(key);
    capSprites.set(key, sprite);
    if (capSprites.size > CAP_CACHE_LIMIT) capSprites.delete(capSprites.keys().next().value);
    return sprite;
  }

  function drawCapSprite(ctx, sprite, x, y, scale = 1) {
    const w = sprite.width * scale / CAP_SCALE, h = sprite.height * scale / CAP_SCALE;
    ctx.drawImage(sprite, x - w / 2, y - h / 2, w, h);
  }

  function drawCapSparkle(ctx, c, x, y, fade) {
    const base = ctx.globalAlpha, side = Math.sign(c.rot) || 1;
    ctx.save();
    const t1 = c.age / 0.44;
    if (t1 > 0 && t1 < 1) {
      const s1 = Math.sin(t1 * Math.PI);
      ctx.globalAlpha = base * fade * s1 * 0.95;
      ctx.fillStyle = c.sparkColor;
      S.star(ctx, x + side * (9 + 8 * t1), y - 9 - 9 * t1, 4.2 * (0.45 + 0.55 * s1));
      ctx.fill();
    }
    const t2 = (c.age - 0.06) / 0.36;
    if (t2 > 0 && t2 < 1) {
      const s2 = Math.sin(t2 * Math.PI);
      ctx.globalAlpha = base * fade * s2 * 0.85;
      ctx.fillStyle = '#ffffff';
      S.star(ctx, x - side * (8 + 6 * t2), y - 3 - 7 * t2, 2.7 * (0.4 + 0.6 * s2));
      ctx.fill();
    }
    ctx.restore();
  }

  function drawCapDetail(ctx, c, x, y, fade) {
    const { age, sprite } = c;
    if (sprite.id === 'reactive' && age < 0.32) {
      const t = age / 0.32;
      ctx.save();
      ctx.globalAlpha *= 0.85 * (1 - t);
      drawCapSprite(ctx, sprite.detail, c.x, c.y, 0.3 + t * 0.7);
      ctx.restore();
    } else if (sprite.id === 'sakura' && age > 0.04) {
      const t = age - 0.04, side = Math.sign(c.rot);
      const drift = sprite.width / 2 - 4 + 23 * t + 2 * Math.sin(14 * t);
      ctx.save();
      ctx.globalAlpha *= fade * Math.min(1, t * 8);
      ctx.translate(x + side * drift, y - 6 - 12 * t + 34 * t * t);
      ctx.rotate(side * (4 * t - 0.55));
      drawCapSprite(ctx, sprite.detail, 0, 0);
      ctx.restore();
    }
  }

  function makeOrbSprite(color) {
    const col = /^#[0-9a-f]{6}$/i.test(color) ? color : '#ffdaab';
    const ctx = capContext(24, 24);
    ctx.translate(12, 12);
    const halo = ctx.createRadialGradient(0, 0, 2, 0, 0, 11);
    halo.addColorStop(0, col + 'cc'); halo.addColorStop(0.55, col + '44'); halo.addColorStop(1, col + '00');
    S.ell(ctx, 0, 0, 11, 11); ctx.fillStyle = halo; ctx.fill();
    const core = ctx.createRadialGradient(-1.3, -1.5, 0.6, 0, 0, 4.8);
    core.addColorStop(0, '#ffffff'); core.addColorStop(0.55, mixColor('#ffffff', col, 0.38)); core.addColorStop(1, col);
    S.ell(ctx, 0, 0, 4.7, 4.7); ctx.fillStyle = core; ctx.fill();
    ctx.strokeStyle = mixColor(col, LINE, 0.28); ctx.lineWidth = 0.85; ctx.stroke();
    S.ell(ctx, -1.4, -1.5, 1.35, 1.05, -0.45); ctx.fillStyle = 'rgba(255,255,255,0.92)'; ctx.fill();
    return ctx.canvas;
  }

  function orbSprite(color) {
    const key = color || '#ffdaab';
    let s = orbSprites.get(key);
    if (!s) {
      s = makeOrbSprite(key);
      if (orbSprites.size >= 12) orbSprites.delete(orbSprites.keys().next().value);
      orbSprites.set(key, s);
    }
    return s;
  }

  function clipOrbPos(o, R) {
    const rx = R.hx + o.ox, ry = R.hy + o.oy;
    if (o.age < ORB_POP) {
      const u = o.age / ORB_POP, e = 1 - (1 - u) ** 3;
      return { x: S.lerp(o.x0, rx, e), y: S.lerp(o.y0, ry, e) - Math.sin(u * Math.PI) * 24 };
    }
    return { x: rx, y: ry };
  }

  class FX {
    constructor() { this.parts = []; this.caps = []; this.prop = null; this.clipOrb = null; }

    /* ---------- keycaps flying out of the keyboard */
    cap(label, x, y, accent, th, delay = 0, opts = null) {
      const theme = th ?? root.PawKeyboard.THEMES.latte;
      const kind = opts?.kind || 'key';
      const quiet = kind === 'quiet', shiny = kind === 'shiny';
      const sprite = capSprite(quiet ? (opts.mark || 'paw') : label, shiny ? true : accent, theme, kind);
      if (this.caps.length >= 4) this.caps.shift();
      const side = x < 216 ? -1 : 1; // fly outward, away from the face and paws
      // Allow for rotation, the initial pop, and the sakura petal's outward drift.
      const radius = Math.hypot(sprite.body.width, sprite.body.height) / (2 * CAP_SCALE);
      const popRoom = radius * 1.15;
      const petalRoom = !quiet && sprite.id === 'sakura' ? sprite.width / 2 + 27 : 0;
      const sparkleRoom = shiny ? sprite.width / 2 + 18 : 0;
      const endRoom = Math.max(radius, petalRoom, sparkleRoom);
      const startX = S.clamp(x + side * (quiet ? 8 : 10), popRoom, S.W - popRoom);
      const room = side < 0 ? startX : S.W - startX;
      const speed = (quiet ? 62 : 78) + Math.random() * (quiet ? 24 : 30);
      const vx = Math.max(0, Math.min(speed, (room - popRoom) / 0.12, (room - endRoom) / CAP_LIFE));
      this.caps.push({
        sprite, x: startX, y: y - 6, vx: side * vx,
        vy: (quiet ? -128 : -150) - Math.random() * (quiet ? 22 : 30) - Math.min(25, (speed - vx) * 0.28),
        rot: side * (quiet ? 0.04 : 0.06), vr: side * ((quiet ? 0.12 : 0.17) + Math.random() * (quiet ? 0.18 : 0.27)),
        age: -delay, alpha: quiet ? 0.86 : 1, shiny,
        sparkColor: shiny ? mixColor(theme.light || theme.glow || '#ffe8a3', '#ffffff', 0.35) : null,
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

    /* ---------- clipboard light orb (Ctrl+C -> Ctrl+V): static while resting to keep idle FPS low */
    setClipOrb(x0, y0, color) {
      this.clipOrb = { x0, y0, ox: 56, oy: -54, age: 0, life: ORB_LIFE, color: color || '#ffdaab', drop: null };
    }

    dropClipOrb(tx, ty, R, th, onLand) {
      const o = this.clipOrb;
      if (!o || o.drop || !R) return false;
      const pos = clipOrbPos(o, R);
      o.drop = { sx: pos.x, sy: pos.y, tx, ty, age: 0, dur: ORB_DROP, color: th?.light || th?.glow || o.color, accent: th?.accent || '#ffe066', onLand };
      return true;
    }

    clearClipOrb() { this.clipOrb = null; }

    clipOrbMoving() {
      const o = this.clipOrb;
      return !!o && (o.age < ORB_POP || !!o.drop);
    }

    update(dt) {
      let capExpired = false;
      for (const c of this.caps) {
        c.age += dt;
        if (c.age >= CAP_LIFE) capExpired = true;
      }
      if (capExpired) {
        let live = 0;
        for (const c of this.caps) if (c.age < CAP_LIFE) this.caps[live++] = c;
        this.caps.length = live;
      }
      let expired = false;
      for (const p of this.parts) {
        p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt; p.life -= dt;
        if (p.ty != null && p.y >= p.ty) { p.life = 0; if (p.onLand) p.onLand(); }
        if (!(p.life > 0)) expired = true;
      }
      if (expired) {
        let live = 0;
        for (const p of this.parts) if (p.life > 0) this.parts[live++] = p;
        this.parts.length = live;
      }
      if (this.prop) {
        const pr = this.prop; pr.age += dt;
        if (pr.gone > 0) { pr.gone += dt; if (pr.gone > 0.5) this.prop = null; }
        else if (pr.age > pr.life) pr.gone = 0.001;
      }
      if (this.clipOrb) {
        const o = this.clipOrb;
        if (o.drop) {
          o.drop.age += dt;
          if (o.drop.age >= o.drop.dur) {
            const { tx, ty, color, accent, onLand } = o.drop;
            this.emit('ring', tx, ty, { vx: 0, vy: 0, size: 5, life: 0.34, color });
            this.emit('spark', tx - 6, ty - 3, { vx: -22, vy: -34, g: 70, size: 3.6, life: 0.44, color });
            this.emit('spark', tx + 6, ty - 3, { vx: 22, vy: -38, g: 70, size: 3.2, life: 0.44, color: accent });
            this.clipOrb = null;
            if (onLand) onLand();
          }
        } else {
          o.age += dt;
          if (o.age >= o.life) this.clipOrb = null;
        }
      }
    }

    draw(ctx, st, R, showProp = true) {
      if (showProp) this.drawProp(ctx, st);
      this.drawParts(ctx, st, R);
      this.drawCaps(ctx);
    }

    drawCaps(ctx) {
      const peak = 0.055, settle = 0.12;
      for (const c of this.caps) {
        const { age, sprite } = c;
        if (age <= 0 || age >= CAP_LIFE) continue;
        const pop = age < peak ? 1.15 * (1 - (1 - age / peak) ** 3)
          : 1 + 0.15 * Math.max(0, (settle - age) / (settle - peak)) ** 2;
        const tail = S.clamp((CAP_LIFE - age) / 0.38, 0, 1);
        const fade = tail * tail * (3 - 2 * tail);
        const scale = pop * (0.55 + 0.45 * fade);
        const x = c.x + c.vx * age;
        const y = c.y + c.vy * age + 0.5 * CAP_GRAVITY * age ** 2;
        if (sprite.detail) drawCapDetail(ctx, c, x, y, fade);
        ctx.save();
        ctx.globalAlpha *= fade * (c.alpha ?? 1);
        ctx.translate(x, y); ctx.rotate(c.rot + c.vr * age); ctx.scale(scale, scale);
        drawCapSprite(ctx, sprite.body, 0, 0);
        if (sprite.rainbow) {
          const frame = Math.min(RGB_FRAMES.length - 1, Math.floor(age / CAP_LIFE * RGB_FRAMES.length));
          const row = CAP_SIZE * CAP_SCALE;
          ctx.drawImage(sprite.rainbow, 0, frame * row, sprite.rainbow.width, row,
            -sprite.width / 2, -CAP_SIZE / 2, sprite.width, CAP_SIZE);
        }
        ctx.restore();
        if (c.shiny && age < 0.46) drawCapSparkle(ctx, c, x, y, fade);
      }
    }

    clearKeycaps() {
      this.caps.length = 0;
      capSprites.clear();
    }

    drawProp(ctx, st) {
      const p = this.prop; if (!p) return;
      const pop = Math.min(1, p.age * 5) * (p.gone ? Math.max(0, 1 - p.gone * 2) : 1);
      ctx.save(); ctx.translate(p.x, p.y); ctx.scale(pop, pop);
      if (p.kind === 'fish') { // 摸鱼: a little fish lying on the keyboard
        ctx.rotate(-0.15);
        if (!deskFishSprite) {
          const art = capContext(36, 14);
          art.translate(18, 7);
          drawFish(art, 10);
          deskFishSprite = art.canvas;
        }
        drawCapSprite(ctx, deskFishSprite, 0, 0);
      } else if (p.kind === 'water') {
        ctx.scale(1.45, 1.45);
        drawCapSprite(ctx, cupSprite ??= makeCupSprite(), 0, -9);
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
        if (p.hole) {
          const { x: mx, y: my, rx, ry, lipY } = p.hole;
          // Show the fish above the lips and through the opening, masking the surrounding muzzle.
          ctx.beginPath();
          ctx.rect(0, 0, S.W, lipY);
          ctx.moveTo(mx + rx, my);
          ctx.ellipse(mx, my, rx, ry, 0, 0, Math.PI * 2);
          ctx.clip();
        }
        ctx.globalAlpha *= a; ctx.translate(x, y); ctx.rotate(p.rot);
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
          case 'fish': drawTreat(ctx, p.size, p.tailWag); break;
          case 'ring': { // click ripple
            const r = p.size * (1 + age * 6);
            ctx.globalAlpha *= 0.8; ctx.strokeStyle = p.color || '#ffffff'; ctx.lineWidth = 1.6;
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
      this.drawClipOrb(ctx, R);
    }

    drawClipOrb(ctx, R) {
      const o = this.clipOrb;
      if (!o || !R) return;
      let x, y, sc = 1, a = 1;
      if (o.drop) {
        const u = Math.min(1, o.drop.age / o.drop.dur);
        x = S.lerp(o.drop.sx, o.drop.tx, u);
        y = S.lerp(o.drop.sy, o.drop.ty, u * u) - Math.sin(u * Math.PI) * 14;
        sc = 1 - u * 0.2;
      } else {
        const pos = clipOrbPos(o, R);
        x = pos.x; y = pos.y;
        if (o.age < ORB_POP) {
          const u = o.age / ORB_POP, e = 1 - (1 - u) ** 3;
          sc = 0.35 + 0.65 * e + Math.sin(u * Math.PI) * 0.16;
          a = Math.min(1, u * 3);
        } else if (o.life - o.age < ORB_FADE) {
          a = Math.max(0, (o.life - o.age) / ORB_FADE);
        }
      }
      if (a <= 0.01) return;
      ctx.save();
      ctx.globalAlpha *= a;
      drawCapSprite(ctx, orbSprite(o.color), x, y, sc);
      ctx.restore();
    }
  }

  function makeCupSprite() {
    const ctx = capContext(30, 34);
    ctx.translate(15, 26);
    ctx.lineCap = 'round';

    // Bake a soft contact shadow into the sprite without a blur filter.
    ctx.save();
    ctx.translate(0, 5.4);
    ctx.scale(1, 0.2);
    const shadow = ctx.createRadialGradient(0, 0, 2, 0, 0, 13);
    shadow.addColorStop(0, '#57404a4a'); shadow.addColorStop(1, '#57404a00');
    S.ell(ctx, 0, 0, 13, 13); ctx.fillStyle = shadow; ctx.fill();
    ctx.restore();

    const shape = new Path2D();
    shape.moveTo(-11, -21.6); shape.lineTo(11, -21.6);
    shape.bezierCurveTo(10.7, -13, 10.1, -5, 9.2, 0.5);
    shape.bezierCurveTo(8.4, 7.5, -8.4, 7.5, -9.2, 0.5);
    shape.bezierCurveTo(-10.1, -5, -10.7, -13, -11, -21.6); shape.closePath();
    const glass = ctx.createLinearGradient(-11, 0, 11, 0);
    glass.addColorStop(0, '#b2d6df'); glass.addColorStop(0.30, '#f8fffd');
    glass.addColorStop(0.72, '#e5f5f8'); glass.addColorStop(1, '#b3d1df');
    ctx.fillStyle = glass; ctx.fill(shape);
    ctx.save(); ctx.clip(shape);
    ctx.fillStyle = capShade(ctx, -11, 17, '#bde9ed', '#92d2e4', '#85b9db');
    ctx.fillRect(-11, -11, 22, 17);
    S.ell(ctx, 0, -11, 10.65, 2.35);
    ctx.fillStyle = '#d7f4f1'; ctx.fill();
    ctx.lineWidth = 0.6; ctx.strokeStyle = '#82bfce'; ctx.stroke();
    S.ell(ctx, 3.2, -11.45, 3, 0.5); ctx.fillStyle = '#ffffff'; ctx.fill();
    ctx.restore();
    ctx.strokeStyle = '#6d8299'; ctx.lineWidth = 1; ctx.stroke(shape);

    S.ell(ctx, 0, -21.6, 11, 3.05);
    ctx.fillStyle = '#fbfcf5'; ctx.fill(); ctx.stroke();
    S.ell(ctx, 0, -21.65, 8.8, 1.7);
    ctx.fillStyle = '#c3dee7'; ctx.fill();
    ctx.beginPath(); ctx.moveTo(-7.7, -17.6); ctx.quadraticCurveTo(-7.3, -11.3, -6.5, -7.1);
    ctx.moveTo(-5.8, -4.8); ctx.lineTo(-5.6, -3.3);
    ctx.moveTo(-5.3, 1.7); ctx.quadraticCurveTo(-0.3, 3.9, 5.4, 1.7);
    ctx.lineWidth = 1.3; ctx.strokeStyle = '#f5ffffb8'; ctx.stroke();

    // Small paw decal, angled with the curved front of the glass.
    ctx.fillStyle = '#fff4de';
    S.ell(ctx, 2.1, -3.5, 2.1, 1.5); ctx.fill();
    S.ell(ctx, -0.25, -5.7, 0.9, 1); ctx.fill();
    S.ell(ctx, 1.6, -6.75, 0.91, 1.06); ctx.fill();
    S.ell(ctx, 3.6, -6.6, 0.86, 1.02); ctx.fill();
    S.ell(ctx, 5.0, -5.35, 0.76, 0.9); ctx.fill();
    return ctx.canvas;
  }

  function makeTreatSprites() {
    const body = capContext(24, 14);
    body.translate(12, 7);
    body.lineJoin = 'round'; body.lineCap = 'round';
    body.beginPath(); body.moveTo(-10, 0);
    body.bezierCurveTo(-9.8, -3.3, -5.6, -4.8, -1.8, -4.3);
    body.bezierCurveTo(2.3, -4.1, 6.1, -2.8, 8.8, -0.55);
    body.quadraticCurveTo(9.3, 0.1, 8.1, 0.9);
    body.bezierCurveTo(3.2, 4.9, -4.7, 5.8, -8.4, 2.5);
    body.quadraticCurveTo(-10, 1.2, -10, 0); body.closePath();
    body.fillStyle = capShade(body, -4.4, 9, '#ab6d3e', '#eac081', '#ffe4b0'); body.fill();
    body.strokeStyle = '#87583c'; body.lineWidth = 1; body.stroke();
    body.beginPath(); body.moveTo(-4.7, -2.8); body.quadraticCurveTo(-3.1, -0.5, -4.1, 2.2);
    body.moveTo(-0.7, -2.75); body.quadraticCurveTo(0.25, -2.0, 0.4, -1.0);
    body.moveTo(2.1, -2.25); body.quadraticCurveTo(3.0, -1.6, 3.2, -0.85);
    body.strokeStyle = '#a46b46'; body.lineWidth = 0.72; body.stroke();
    S.ell(body, -7.15, -0.7, 1.28, 1.3); body.fillStyle = '#57362c'; body.fill();
    S.ell(body, -7.42, -1.03, 0.36, 0.36); body.fillStyle = '#ffedcf'; body.fill();

    const tail = capContext(12, 14);
    tail.translate(2, 7);
    tail.lineJoin = 'round'; tail.lineCap = 'round';
    tail.beginPath(); tail.moveTo(0, -0.6);
    tail.quadraticCurveTo(4, -1.7, 7.7, -4.8);
    tail.quadraticCurveTo(8.1, -2.6, 6.1, 0);
    tail.quadraticCurveTo(8.0, 2.4, 7.5, 4.7);
    tail.quadraticCurveTo(3.2, 2.1, 0, 0.6); tail.closePath();
    tail.fillStyle = capShade(tail, -4.8, 9.5, '#b87d4d', '#cd9460', '#e2ae74'); tail.fill();
    tail.strokeStyle = '#87583c'; tail.lineWidth = 0.9; tail.stroke();
    tail.beginPath(); tail.moveTo(3, -0.1); tail.quadraticCurveTo(4.5, -1.1, 6.2, -2.3);
    tail.moveTo(3, 0.3); tail.quadraticCurveTo(4.5, 1.1, 6.2, 2.2);
    tail.strokeStyle = '#9c6846'; tail.lineWidth = 0.65; tail.stroke();
    return { body: body.canvas, tail: tail.canvas };
  }

  function drawTreat(ctx, size, tailWag = 0) {
    const { body, tail } = treatSprites ??= makeTreatSprites();
    ctx.scale(size / 10, size / 10);
    ctx.save(); ctx.translate(7.6, 0); ctx.rotate(tailWag);
    drawCapSprite(ctx, tail, 4, 0);
    ctx.restore();
    drawCapSprite(ctx, body, 0, 0);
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
