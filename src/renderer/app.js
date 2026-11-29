/* PawDesk - renderer app: state machine, animation & input.
 * Design rules: no text, no over-the-top motion. Real cat body language
 * (paws resting on the keys, slow blinks, lip licks, pounce wiggles) plus popular
 * meme moments, all shown purely through animation.
 * SPDX-License-Identifier: GPL-3.0-only */
(function () {
  const S = window.PawScene, KB = window.PawKeyboard, A = window.PawAudio;
  const paw = window.paw; // bridge from preload (or the mock in preview.html)
  const canvas = document.getElementById('c');
  const ctx = canvas.getContext('2d');
  const fx = new window.PawFX();
  const shortcutModifier = navigator.platform.startsWith('Mac') ? 'Meta' : 'Ctrl';
  const shortcutModifierRight = shortcutModifier + 'Right';
  const otherShortcutModifier = shortcutModifier === 'Meta' ? 'Ctrl' : 'Meta';
  const otherShortcutModifierRight = otherShortcutModifier + 'Right';

  let settings = { scale: 1, opacity: 1, hoverFade: 'fade', peekStyle: 'cozy', skin: 'siamese', kbTheme: 'latte', showKeycaps: true, privacy: false, showMouse: true, popMode: false, soundMeow: true, soundKeys: false, keySound: 'clicky', volume: 0.6, lang: 'zh' };

  /* ------------------------------------------------------------ state */
  // home position: paws resting on the keys (around F and J)
  // home position: where the paws rest in the art itself (on the keyboard's second row)
  const restPaw = (side, fb) => (window.PawSprite && window.PawSprite.restPaw(settings.skin, S.rig(st), side, '../../')) || fb;
  const restL = () => restPaw('l', S.keyPoint(0.36, 0.2));
  const restR = () => restPaw('r', S.keyPoint(0.55, 0.2));
  // toes: curl per toe (see sprite.js drawToes), finger = the toe that does the pressing
  const mkPaw = (p) => ({ x: p.x, y: p.y, vx: 0, vy: 0, tx: p.x, ty: p.y, z: 0, vz: 0, press: 0, lastHit: -9, strike: null, held: false, padPress: false,
    toes: [0, 0, 0, 0], tt: [0, 0, 0, 0], finger: -1, splay: 0, wrist: 0, knead: -9 });
  const st = {
    t: 0, look: { x: 0, y: 0 }, eye: { x: 0, y: 0 }, blink: 0, lid: 0, happy: 0, surprise: 0, dizzy: 0, mouth: 0,
    dilate: 0.2, eyeBright: 0, flow: 0, fever: 0, bubble: 0, headDrop: 0, headShake: 0, tilt: 0, earTwitch: [0, 0], earDroop: 0,
    poseTilt: 0, posePitch: 0, earPerk: 0, shrink: 0, plate: 0,
    tongue: 0, hiss: 0, huh: 0, cry: 0, shock: 0, tired: 0, coal: 0, cross: 0, crouch: 0, peek: 0, bob: 0, spin: 0, spinPhase: 0,
    jump: 0, jumpV: 0, squash: 0, squashV: 0, tailSpeed: 2, held: false, sleeping: false,
    coverLift: 0, coverBlink: 0, coverPose: null, coverDrift: 0, coverSettle: 0, shyNod: 0, shyV: 0,
    paws: [mkPaw(S.keyPoint(0.36, 0.2)), mkPaw(S.keyPoint(0.55, 0.2))],
    mouse: { ox: 0, oy: 0, l: 0, r: 0, wheel: 0, x: S.MOUSE.x, y: S.MOUSE.y, gripped: false },
    hand: { ox: 0, oy: 0 }, // where the cat WANTS to move the mouse (from the real cursor's motion)
    keyHeat: {}, keysDown: {}, kbWaves: [], showMouse: true,
  };
  const cursor = { x: 170, y: 120, moved: 0, speed: 0, lastT: 0 };
  const now = () => performance.now() / 1000;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const T = { squish: 0, blep: 0, relax: 0, wiggle: 0, tilt: 0, happy: 0, dizzy: 0, surprise: 0, eat: 0, meow: 0, hiss: 0, huh: 0, cry: 0, spin: 0, wave: 0, stretch: 0, tongue: 0, pop: 0, shock: 0, groom: 0, slowBlink: 0, soul: 0, pat: 0,
    enterNod: 0, copyPerk: 0, stamp: 0, undo: 0, tabGlance: 0, saveSmile: 0, bkspTilt: 0 };
  const on = (k) => now() < T[k];

  let lastInput = now();
  let lastMouseUse = -9;
  let nextBlink = 2, blinkT = -1;
  let nextIdle = 6;
  let yawnT = -1;
  let petAccum = 0, lastHeart = 0, purring = false;
  let spinAcc = 0, lastAngle = null;
  let kpm = 0, kpmOverride = null, lastKeyT = -9, lastSteam = 0, lastSweat = 0;
  let peakFlow = 0, flowCooled = true;
  let undoStreak = 0, lastUndoT = -9, undoShakeT = -9, undoShakeDir = 1, tabDir = 1;
  const KPM_WIN = 6;
  const kpmKeys = [], pastes = [], devQueue = [];
  const arrowPose = { x: 0, y: 0, until: -9, lastCapT: -9, lastDir: null, count: 0 };
  const cool = { enter: 0, bksp: 0, bkspPuff: 0, space: 0, copy: 0, paste: 0, undo: 0, undoSweat: 0, tab: 0, save: 0 };
  const ARROW_DIRS = {
    ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 },
    NumpadArrowLeft: { x: -1, y: 0 }, NumpadArrowRight: { x: 1, y: 0 }, NumpadArrowUp: { x: 0, y: -1 }, NumpadArrowDown: { x: 0, y: 1 },
  };
  function flowFromKpm(v) {
    if (v <= 0) return 0;
    if (v < 60) return (v / 60) * 0.2;
    if (v < 140) return 0.2 + ((v - 60) / 80) * 0.3;
    if (v < 240) return 0.5 + ((v - 140) / 100) * 0.3;
    return Math.min(1, 0.8 + ((v - 240) / 60) * 0.2);
  }
  function addWave(wave) {
    if (wave.kind === 'arrow' || wave.kind === 'save') {
      const idx = st.kbWaves.findIndex((w) => w.kind === wave.kind);
      if (idx >= 0) { st.kbWaves[idx] = { age: 0, ...wave }; return; }
    }
    if (st.kbWaves.length >= 6) st.kbWaves.shift();
    st.kbWaves.push({ age: 0, ...wave });
  }
  /* Quiet milestones from today's key count: the nameplate finish (scene.js) and, now and then, a reward snack.
   * Every threshold is jittered by +-15%, fixed for the day, so none of them reveals an exact count.
   * All of it runs from key and settings events plus the frame loop that is already running. */
  const PLATE_AT = [500, 2000, 5000];   // silver, gold, pearl
  const SNACK_EVERY = 1000, SNACK_GAP = 600; // keys between snacks (each gap +-15%); the least seconds between two snacks
  const ms = { id: 0, keys: -1, plateAt: PLATE_AT, snackNext: Infinity, snackK: 0, snackDue: false, lastSnack: -Infinity };
  function dayJitter(id, n) { // a stable 0.85..1.15 per day and slot (integer hash), so a restart keeps the same thresholds
    let h = Math.imul(id, 0x9e3779b1) ^ Math.imul(n + 1, 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 16), 0x7feb352d); h = Math.imul(h ^ (h >>> 15), 0x846ca68b); h ^= h >>> 16;
    return 0.85 + 0.3 * ((h >>> 0) / 4294967296);
  }
  function nextSnackAt(id, count) {
    do ms.snackNext += SNACK_EVERY * dayJitter(id, 100 + ++ms.snackK); while (ms.snackNext <= count);
  }
  function syncDayKeys(count, late = false, dayId = null) {
    if (!Number.isFinite(count) || count < 0) return;
    // the count's own day from main: a packet built just before midnight must not seed the new day
    const d = new Date();
    const id = typeof dayId === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dayId) ? +dayId.replace(/-/g, '')
      : d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
    if (ms.id && id < ms.id) return; // yesterday's count arriving late
    const newDay = id !== ms.id;
    if (!newDay && late && count <= ms.keys) return; // a late settings reply must not turn the count back
    const reset = newDay || count < ms.keys;
    ms.keys = count;
    if (reset) {
      // thresholds already passed today give nothing: restarting the app must not hand out a snack
      ms.id = id; ms.snackK = 0; ms.snackNext = 0; ms.snackDue = false;
      ms.plateAt = PLATE_AT.map((n, i) => n * dayJitter(id, i));
      nextSnackAt(id, count);
    } else if (count >= ms.snackNext) {
      ms.snackDue = true;
      nextSnackAt(id, count);
    }
    st.plate = ms.plateAt.filter((n) => count >= n).length;
  }
  // The snack waits for a natural pause: typing stopped a moment ago and was not fast, the cat is not covering its eyes,
  // and nothing else is going on. Checked once per frame, and only while a snack is due.
  // A lost key-up must not stick. Main drops key repeats, so a modifier held while thinking gets a longer grace.
  function pruneHeld(t) {
    for (const [n, t0] of heldKeys) if (t - t0 > (KB.MODIFIER_NAMES[n] ? 30 : 4)) heldKeys.delete(n);
  }
  function prunePrivate(t) {
    while (privatePresses.length && t - privatePresses[0].t > 6) {
      const press = privatePresses.shift(), holders = capHolders[press.name];
      if (holders) { holders.delete(press); if (!holders.size) capUp(press.name); }
    }
  }
  function snackBusy(tn) {
    pruneHeld(tn); prunePrivate(tn);
    if (hidden || settings.paused || st.held || st.sleeping || fishCatch || popupOpen || pointerDown || secondaryPointer !== null ||
        privateInput || coverPhase > 0 || st.coverBlink > 0 || st.shyNod || st.shyV || fadeAmt > 0.01 || fadeTarget ||
        huntPhase || yawnT >= 0 || heldKeys.size || privatePresses.length || tn - HAND.t0 < HAND.dur || mouseInUse(tn) ||
        tn < arrowPose.until || (fx.prop && !fx.prop.gone) || fx.clipOrb) return true;
    for (const k in T) if (k !== 'tilt' && tn < T[k]) return true; // any other animation still playing
    return false;
  }
  function trySnack(tn) {
    if (tn - lastKeyT > 30) { ms.snackDue = false; return; } // the typing is long over: the moment has passed
    if (tn - ms.lastSnack < SNACK_GAP || tn - lastKeyT < 1.4 || st.flow > 0.3 || snackBusy(tn)) return;
    ms.snackDue = false; ms.lastSnack = tn;
    feed();
  }
  let streakStart = 0, tiredOverride = null;
  let hunt = 0, huntPhase = 0, huntT = 0, huntCool = 0, huntTarget = 0;
  let slowBlinkCool = 0;
  let moyuShown = false;
  let maodieCool = 0;
  // keys physically held right now: name -> time it went down (memory only)
  const heldKeys = new Map();
  const privateKeys = ['F', 'J', 'D', 'K'];
  // Natural touch-typing choreography for masked stream presses: never correlated with the real key.
  // The keyboard faces the cat (180 deg rotated): left-hand keys sit under paws[1], right-hand under paws[0].
  const SOFT_HANDS = [
    { paw: 1, home: ['D', 'F'], rows: ['QWERT', 'ASDFG', 'ZXCVB'] },
    { paw: 0, home: ['J', 'K'], rows: ['YUIOP', 'HJKL', 'NM'] },
  ];
  const ROW_STAGGER = [0, 0.25, 0.75];
  const CORE_HOME = new Set(['S', 'D', 'F', 'G', 'H', 'J', 'K', 'L']);
  const EDGE_KEYS = new Set(['Q', 'A', 'Z', 'P']);
  const SOFT_NEXT = SOFT_HANDS.map(({ rows }) => {
    const nodes = [];
    rows.forEach((row, r) => {
      for (let c = 0; c < row.length; c++) nodes.push({ key: row[c], r, x: c + ROW_STAGGER[r] });
    });
    const map = Object.create(null);
    for (const a of nodes) {
      const opts = [];
      let total = 0;
      for (const b of nodes) {
        if (b.key === a.key) continue;
        const dr = Math.abs(b.r - a.r), dx = Math.abs(b.x - a.x);
        if (dr > 1 || dx > 1.05) continue;
        // Stay on the home row area most of the time; rarely jump to the top or bottom row.
        let w = dr === 0 ? (a.r === 1 ? 4.0 : 1.3) : (b.r === 1 ? 3.8 : b.r === 0 ? 0.55 : 0.35);
        if (CORE_HOME.has(b.key)) w *= 1.35;
        else if (EDGE_KEYS.has(b.key)) w *= 0.65;
        total += w;
        opts.push([b.key, total]);
      }
      map[a.key] = { opts, total };
    }
    return map;
  });
  const softDance = { hand: 0, pos: ['F', 'J'], lastT: -9, sameStreak: 0 };
  function pickSoftKey(t, mouseBusy) {
    const dt = t - softDance.lastT;
    if (dt > 2.2) {
      softDance.pos[0] = SOFT_HANDS[0].home[Math.random() < 0.5 ? 0 : 1];
      softDance.pos[1] = SOFT_HANDS[1].home[Math.random() < 0.5 ? 0 : 1];
      softDance.sameStreak = 0;
      softDance.hand = mouseBusy ? 0 : (Math.random() < 0.5 ? 0 : 1);
    } else if (mouseBusy) {
      softDance.sameStreak = softDance.hand === 0 ? softDance.sameStreak + 1 : 0;
      softDance.hand = 0;
    } else {
      // Alternate hands most of the time; slow taps linger briefly on one paw, fast typing enters a drumbeat.
      const maxSame = dt > 0.42 ? 3 : 2;
      const altProb = dt < 0.11 || st.flow > 0.72 ? 0.88 : dt > 0.42 ? 0.46 : 0.72;
      if (softDance.sameStreak >= maxSame || Math.random() < altProb) {
        softDance.hand = 1 - softDance.hand;
        softDance.sameStreak = 0;
      } else {
        softDance.sameStreak++;
      }
    }
    const h = softDance.hand;
    const prev = softDance.pos[h];
    const sameHandTap = dt <= 2.2 && softDance.sameStreak > 0;
    const doubleProb = sameHandTap && dt < 0.35 ? 0.16 : (!sameHandTap && dt <= 2.2 ? 0.08 : 0);
    let key = prev;
    if (Math.random() >= doubleProb) {
      const { opts, total } = SOFT_NEXT[h][prev];
      const r = Math.random() * total;
      key = opts[opts.length - 1][0];
      for (let j = 0; j < opts.length; j++) {
        if (r <= opts[j][1]) { key = opts[j][0]; break; }
      }
    }
    softDance.pos[h] = key;
    softDance.lastT = t;
    return { name: key, paw: SOFT_HANDS[h].paw };
  }
  // Stand-ins for masked letters in stream mode: quiet theme stamps (~85%), rare shiny icons (~15%), or meow words.
  const QUIET_STAMPS = {
    latte: ['paw', 'bean', 'spark4', 'heart'],
    breathe: ['bubble', 'paw', 'flake', 'spark4'],
    rgb: ['prism', 'paw', 'spark4', 'ring'],
    reactive: ['ring', 'paw', 'leaf', 'spark4'],
    retro: ['aster', 'paw', 'dots3', 'spark4'],
    sakura: ['petal', 'paw', 'blossom', 'heart'],
  };
  const ICONS = {
    latte: ['\u{1F43E}', '\u{1F41F}', '\u2615', '\u{1F36A}', '\u{1F950}', '\u{1F36E}', '\u{1F36F}', '\u{1F375}', '\u2764', '\u2B50', '\u2601', '\u266A'],
    breathe: ['\u2744', '\u{1F4A7}', '\u2601', '\u{1F319}', '\u2B50', '\u2728', '\u{1F43E}', '\u{1F41F}', '\u{1F40B}', '\u{1F41A}', '\u{1F30A}', '\u266A'],
    rgb: ['\u2728', '\u2B50', '\u26A1', '\u{1F308}', '\u{1F48E}', '\u{1F43E}', '\u{1F52E}', '\u{1F3AE}', '\u{1F3B5}', '\u{1F320}', '\u{1F4AB}', '\u{1F49C}'],
    reactive: ['\u{1F4AB}', '\u2728', '\u{1F43E}', '\u{1F340}', '\u{1F331}', '\u{1F33F}', '\u{1F375}', '\u{1F41F}', '\u2B50', '\u{1F49A}', '\u266A', '\u{1F4A5}'],
    retro: ['\u2726', '\u266A', '\u2766', '\u2605', '\u2042', '\u2618', '\u{1F43E}', '\u2709', '\u2712', '\u2740', '\u{1F4DC}', '\u2615'],
    sakura: ['\u{1F338}', '\u{1F33A}', '\u{1F380}', '\u{1F497}', '\u{1F43E}', '\u2728', '\u{1F496}', '\u{1F361}', '\u{1F353}', '\u{1F337}', '\u{1F98B}', '\u{1F3B6}'],
  };
  const MEOW = {
    zh: ['喵', '咪', '呜', '喵呜', '咪咪', '呼噜', '咕噜', '嗷呜', '喵~', '哒', '嗒嗒', '咔哒', '啪嗒', '嘿咻', '呼呼'],
    en: ['meow', 'mew', 'mrr', 'purr', 'nya', 'mrow', 'prr', 'mew~', 'tap', 'tik', 'pat', 'boop'],
  };
  const SHINY_CHANCE = 0.15;
  let lastSoft = '', lastQuiet = '', lastShiny = '';
  function pickNoTwin(set, prev) {
    let pick;
    do pick = set[Math.floor(Math.random() * set.length)]; while (set.length > 1 && pick === prev);
    return pick;
  }
  function softCap() {
    if (settings.keycapStyle === 'meow') {
      const set = MEOW[settings.lang === 'en' ? 'en' : 'zh'];
      const label = (lastSoft = pickNoTwin(set, lastSoft));
      return { label, accent: false, opts: { kind: 'meow' } };
    }
    const theme = settings.kbTheme;
    if (Math.random() < SHINY_CHANCE) {
      const set = ICONS[theme] || ICONS.latte;
      const label = (lastShiny = pickNoTwin(set, lastShiny));
      return { label, accent: true, opts: { kind: 'shiny' } };
    }
    const set = QUIET_STAMPS[theme] || QUIET_STAMPS.latte;
    const mark = (lastQuiet = pickNoTwin(set, lastQuiet));
    return { label: '', accent: false, opts: { kind: 'quiet', mark } };
  }
  const privatePresses = []; // FIFO: main sends the same name for every private key event
  let privateInput = false, coverPhase = 0, coverChangedAt = -Infinity, nextCoverPeek = Infinity;
  let coverRising = false, coverStartedAt = 0, coverFrom = 0;
  const catSkin = () => window.PawRigs?.[settings.skin] ? settings.skin : 'siamese';
  const covering = () => privateInput && !settings.privacy;
  const suppressTyping = () => !settings.privacy && (privateInput || coverPhase > 0 || st.coverBlink > 0);
  const recentKeys = [], backspaces = [], pokes = [];
  let wasSleeping = false;
  let hover = null, ignoring = true;
  let pointerDown = null, lastClickT = -9, noClickUntil = 0;
  let hasCursor = false, ctrl = false, popupOpen = false, pointerHeld = false, desktopPress = false, secondaryPointer = null;
  let hookActive = false, fadePressed = false, immediatePass = false, goodbyeUntil = 0;
  let fadeAmt = 0, fadeTarget = 0, fadeFrom = 0, fadeStart = 0;
  let lookSince = null, leaveSince = null, fastSince = null, insideSince = null, closedAt = -Infinity;
  let stroke = null, strokeUntil = -Infinity, gentleUntil = -Infinity;
  let ctrlSince = null, ctrlOverride = false, ctrlFromPeek = false, ctrlKeyPending = false, awakeUntil = -Infinity;
  let scrollUntil = -Infinity, turnStart = 0, turnAngle = 0;
  const motion = [], MOTION_WINDOW = 0.12;
  const dipScale = () => window.innerWidth / S.W;
  const lens = { x: 0, y: 0, tx: 0, ty: 0, vx: 0, vy: 0, size: 0.45 };
  let lensSizeFrom = lens.size;
  const PEEK_STYLES = { cozy: { cat: 0.85, desk: 0.22 }, clear: { cat: 0.50, desk: 0.16 } };
  const PEEK_REACTION = 0.3;
  const hoverFadeMode = () => settings.hoverFade === 'peek' && !hookActive ? 'fade' : settings.hoverFade;
  const prune = (arr, win) => { const t = now(); while (arr.length && t - arr[0] > win) arr.shift(); };
  const head = () => S.rig(st);
  const GRIP = 0; // paw anchor -> mouse centre: the palm lies on the mouse's back, the toes wrap over the buttons
  const TOE_X = [[-15.6, -6.6, 4.7, 15.4], [-18.4, -7.9, 3.5, 12.5]]; // each toe's x offset from the paw anchor (logical px)
  const MOUSE_HOLD = 1.6; // seconds the paw stays on the mouse after the last mouse activity
  const mouseInUse = (t = now()) => settings.showMouse && t - lastMouseUse < MOUSE_HOLD;

  /* ------------------------------------------------------------ reactions */
  function startle() { T.surprise = now() + 0.7; st.jumpV = -90; A.meow('short'); }
  function wake(byKey) {
    const was = st.sleeping;
    lastInput = now();
    if (was && byKey) startle();
  }
  function hiss() {
    T.hiss = now() + 1.8; pokes.length = 0;
    if (settings.skin === 'maodie') { // the meme cat really hisses
      fx.emit('vein', 52, -54, { follow: true, vx: 0, vy: 0, size: 11, life: 1.1 });
      A.hiss();
    } else { // the siamese just pouts: a little huff of air and a sulky mew
      fx.emit('puff', 58, -6, { follow: true, vx: 18, vy: -6, size: 4, life: 0.7 });
      fx.emit('puff', -58, -6, { follow: true, vx: -18, vy: -6, size: 4, life: 0.7 });
      A.meow('short');
    }
  }
  function huh() {
    T.huh = now() + 2; backspaces.length = 0;
    fx.emit('question', 60, -72, { follow: true, vx: 0, vy: -3, size: 12, life: 1.8 });
    fx.emit('sweat', -62, -24, { follow: true, vx: 0, vy: 6, size: 6, life: 1.4 });
  }
  // petting: a chubby cartoon hand comes in from the upper right, strokes the head a few times and leaves;
  // the cat closes its eyes, leans into the hand and purrs
  const HAND = { img: new Image(), t0: -9, dur: 2.4 };
  HAND.img.src = '../../assets/props/hand.webp'; // preload, so the first pet already shows the hand
  function wiggle() {
    T.squish = 0;
    const t = now();
    if (t - HAND.t0 < HAND.dur) return;
    HAND.t0 = t; T.happy = t + HAND.dur + 0.3;
    delayHearts(2, 900); delayHearts(2, 1700);
  }
  function handPose(t) { // enter 0..1, stroke offset -1..1 (along the head), contact 0..1
    const el = t - HAND.t0;
    if (el < 0 || el > HAND.dur) return null;
    const IN = 0.32, OUT = 0.3;
    const enter = Math.min(1, el / IN), leave = Math.max(0, (el - (HAND.dur - OUT)) / OUT);
    const e = 1 - Math.pow(1 - enter * (1 - leave), 3);
    const su = Math.max(0, Math.min(1, (el - IN) / (HAND.dur - IN - OUT)));
    const stroke = -Math.sin(su * Math.PI * 3);            // three slow strokes, back and forth
    const contact = el > IN && el < HAND.dur - OUT ? 1 : e;
    return { e, stroke, contact };
  }
  function drawHand(ctx, R) {
    const hp = handPose(now());
    if (!hp || !HAND.img || !HAND.img.complete || !HAND.img.naturalWidth) return;
    const w = 96, h = w * HAND.img.naturalHeight / HAND.img.naturalWidth;
    // the palm (about 40% / 62% into the image) rests on the crown; the arm comes from the upper right
    const ax = w * 0.4, ay = h * 0.62;
    const x = R.hx + 10 + hp.stroke * 16 + (1 - hp.e) * 90;
    const y = R.hy - R.hry * 0.58 + Math.abs(hp.stroke) * -2 + (1 - hp.e) * -80 + (st.bob || 0) * 0.5;
    ctx.save(); ctx.globalAlpha = Math.min(1, hp.e * 1.6);
    ctx.translate(x, y); ctx.rotate(-0.08 + hp.stroke * 0.07 + (1 - hp.e) * 0.25);
    ctx.drawImage(HAND.img, -ax, -ay, w, h);
    ctx.restore();
  }
  function greet() { if (hidden) return; T.wave = now() + 2; A.meow('short'); }
  function bye() {
    T.cry = now() + 1.4; T.wave = goodbyeUntil = now() + 2.6;
    if (settings.hoverFade !== 'off') updateHover();
    A.meow('long');
  }
  function soul() { // break time: a long, relaxed stretch with eyes closed and a few soft sparkles
    T.stretch = now() + 3.2; T.relax = now() + 3.2;
    const R = head();
    for (let i = 0; i < 5; i++) fx.emit('spark', R.hx + rnd(-70, 70), R.hy + rnd(-60, -20), { vy: rnd(-25, -12), vx: rnd(-8, 8), size: rnd(2.5, 4), life: 1.8, color: ['#ffe8a3', '#ffd1dc', '#cfe8ff'][i % 3] });
  }
  function water() { fx.setProp('water', 16, 362, 372); A.squeak(); }
  function hearts(n, R = head()) { for (let i = 0; i < n; i++) fx.emit('heart', R.hx + rnd(-36, 36), R.hy - 46, { vy: rnd(-45, -28), size: rnd(7, 10), life: 1.4 }); }

  function delayHearts(n, delay) { setTimeout(() => { if (!hidden) hearts(n); }, delay); }

  /* ------------------------------------------------------------ paw strikes: instant, explicit lift -> press */
  const STRIKE = 0.085; // seconds from lift to key contact
  function strike(p, to, height = 10, dur = STRIKE) {
    p.strike = { t0: now(), dur, from: { x: p.x, y: p.y, z: p.z }, to, h: height };
    p.lastHit = now();
  }

  let privAlt = 0;
  let lastKeyPos = null, lastPaw = 1, lastPawT = -9;
  // pick a paw like a real cat: the nearer one, but keep using the same paw for nearby keys
  // (hunt-and-peck), and leave the right paw on the mouse while the mouse is in use
  function choosePaw(target, t) {
    const mouseBusy = settings.showMouse && t - lastMouseUse < 0.8;
    if (mouseBusy) return 1;
    const cost = st.paws.map((p, i) => {
      const home = i ? restR() : mouseInUse(t) ? S.mousePos(st) : restL();
      let c = Math.hypot(target.x - home.x, target.y - home.y);
      if (i === lastPaw && t - lastPawT < 0.6 && Math.hypot(target.x - p.x, target.y - p.y) < 38) c -= 30;
      return c;
    });
    return cost[0] < cost[1] ? 0 : 1;
  }
  const capHolders = {}; // cap name -> Map(input name -> time down); several physical keys can share a cap
  function capUp(cap) { delete st.keysDown[cap]; for (const p of st.paws) if (p.key === cap) { p.held = false; p.padPress = false; p.key = null; p.z = Math.max(p.z, 3); } }
  function releaseAll() { // e.g. after hiding: key-ups that happened meanwhile were never seen
    heldKeys.clear();
    privatePresses.length = 0;
    for (const cap in capHolders) { capHolders[cap].clear(); capUp(cap); }
    for (const p of st.paws) { p.held = false; p.padPress = false; p.key = null; }
  }
  function choreographSpecial(t, rawName, target, info) {
    const th = KB.THEMES[settings.kbTheme] || KB.THEMES.latte;
    const R = head();
    if (info.isEnter) {
      st.bob = Math.max(st.bob, 3.2);
      if (t >= cool.enter) {
        cool.enter = t + 0.55;
        T.enterNod = t + 0.26;
        st.squashV = Math.max(st.squashV, 2.6);
        addWave({ kind: 'enter', dur: 0.44 });
        if (!settings.privacy) A.special('enter');
      }
    } else if (info.isBksp) {
      if (info.bkspCount >= 7) {
        T.bkspTilt = 0;
        huh();
      } else if (info.bkspCount >= 3) {
        T.bkspTilt = t + 0.55;
        st.bob = Math.max(st.bob, 2.0);
        if (t >= cool.bksp) {
          cool.bksp = t + 0.2;
          st.earTwitch[info.bkspCount % 2] = 0.85;
          addWave({ kind: 'bksp', x: target.x, y: target.y, dur: 0.24 });
        }
        if (t >= cool.bkspPuff) {
          cool.bkspPuff = t + 0.35;
          fx.emit('puff', target.x + rnd(-6, 6), target.y - 6, { vx: rnd(-10, 10), vy: -18, size: 3, life: 0.45 });
        }
      } else if (t >= cool.bksp) {
        cool.bksp = t + 0.22;
        st.earTwitch[info.bkspCount % 2] = 1;
        addWave({ kind: 'bksp', x: target.x, y: target.y, dur: 0.22 });
      }
    } else if (info.isSpace) {
      if (t >= cool.space) {
        cool.space = t + 0.18;
        st.bob = Math.max(st.bob, 2.2);
        st.squashV = Math.max(st.squashV, 2.2);
        addWave({ kind: 'space', dur: 0.42 });
      }
    } else if (info.isCopy) {
      if (t >= cool.copy) {
        cool.copy = t + 0.45;
        T.copyPerk = t + 0.58;
        st.earTwitch[1] = 0.9;
        st.squashV = Math.min(st.squashV, -2.4);
        fx.setClipOrb(target.x, target.y - 4, th.light || th.glow);
        if (!settings.privacy) A.special('copy');
      }
    } else if (info.isPaste) {
      st.bob = Math.max(st.bob, info.stamping ? 3.5 : 3.0);
      if (t >= cool.paste) {
        cool.paste = t + (info.stamping ? 0.22 : 0.32);
        st.squashV = Math.max(st.squashV, info.stamping ? 3.6 : 2.8);
        const dropped = fx.dropClipOrb(target.x, target.y - 2, R, th, () => addWave({ kind: 'paste', x: target.x, y: target.y, dur: 0.36 }));
        if (!dropped) {
          addWave({ kind: 'paste', x: target.x, y: target.y, dur: 0.34 });
          if (info.stamping) fx.emit('spark', target.x + rnd(-8, 8), target.y - 6, { vx: rnd(-18, 18), vy: -28, g: 70, size: 3.2, life: 0.38, color: th.light || th.glow });
        }
        if (!settings.privacy) A.special('paste');
      }
      if (info.stamping) T.stamp = t + 0.9;
    } else if (info.isUndo) {
      undoStreak = t - lastUndoT < 2.5 ? undoStreak + 1 : 1;
      lastUndoT = t;
      if (t >= cool.undo) {
        cool.undo = t + 0.32;
        T.undo = t + 0.46;
        undoShakeT = t;
        undoShakeDir = -undoShakeDir;
        st.squashV = Math.max(st.squashV, 2.4);
        addWave({ kind: 'undo', dur: 0.42 });
        if (!settings.privacy) A.special('undo');
      }
      if (undoStreak >= 3 && t >= cool.undoSweat) {
        cool.undoSweat = t + 1.4;
        fx.emit('sweat', -58, -22, { follow: true, vx: 0, vy: 8, size: 5, life: 1.0 });
      }
    } else if (info.isTab) {
      if (t >= cool.tab) {
        cool.tab = t + 0.25;
        tabDir = heldKeys.has('Shift') || heldKeys.has('ShiftRight') ? -1 : 1;
        T.tabGlance = t + 0.36;
        addWave({ kind: 'tab', dir: tabDir, dur: 0.28 });
        if (!settings.privacy) A.special('tab');
      }
    } else if (info.arrowDir) {
      const changed = arrowPose.lastDir !== rawName;
      arrowPose.count = t < arrowPose.until ? arrowPose.count + 1 : 1;
      arrowPose.x = info.arrowDir.x;
      arrowPose.y = info.arrowDir.y;
      arrowPose.until = t + 0.65;
      arrowPose.lastDir = rawName;
      if (changed && info.arrowDir.x) st.earTwitch[info.arrowDir.x < 0 ? 0 : 1] = 0.75;
      addWave({ kind: 'arrow', x: target.x, y: target.y, dx: info.arrowDir.x, dy: info.arrowDir.y, dur: 0.34 });
    } else if (info.isSave) {
      if (t >= cool.save) {
        cool.save = t + 1.0;
        T.saveSmile = t + 0.95;
        T.happy = Math.max(T.happy, t + 0.85);
        addWave({ kind: 'save', dur: 0.85 });
        if (Math.random() < 0.5) fx.emit('heart', R.hx + rnd(-16, 16), R.hy - 48, { vx: rnd(-6, 6), vy: -32, size: 7.5, life: 1.25 });
        else fx.emit('spark', R.hx + rnd(-16, 16), R.hy - 50, { vx: rnd(-6, 6), vy: -30, size: 5.5, life: 1.25, color: '#ffe07a' });
        if (!settings.privacy) A.special('save');
      }
    }
  }
  function pressKey(name, synthetic, soft) {
    const t = now();
    wake(true);
    if (!streakStart || t - lastKeyT > 180) streakStart = t;
    lastKeyT = t;
    if (fx.prop && fx.prop.kind === 'fish' && !fx.prop.gone) fx.prop.gone = 0.001;
    if (suppressTyping()) {
      return;
    }
    const rawName = name;
    let privatePress, softPaw = -1;
    if (name === 'Hidden') {
      // an anonymous letter walks naturally across touch-typing keys; a fully private key stays on fixed home keys
      if (soft) {
        const step = pickSoftKey(t, settings.showMouse && t - lastMouseUse < 0.8);
        name = step.name;
        softPaw = step.paw;
      } else {
        name = privateKeys[privAlt++ % privateKeys.length];
      }
      prunePrivate(t);
      privatePress = { name, soft, t }; // distinct holder even when another press uses the same cap
      privatePresses.push(privatePress);
    }
    // Only a held modifier (Shift / Ctrl / Alt / Win) makes a combo like "Ctrl+C". Two letters never do:
    // fast typing overlaps keys, and a slow or lost key-up must not glue the next letter on ("A+B").
    pruneHeld(t);
    const hasShortcutModifier = heldKeys.has(shortcutModifier) || heldKeys.has(shortcutModifierRight);
    const shortcutOnly = !privatePress && hasShortcutModifier && !heldKeys.has('Alt') && !heldKeys.has('AltRight') &&
      !heldKeys.has(otherShortcutModifier) && !heldKeys.has(otherShortcutModifierRight) && !heldKeys.has('Shift') && !heldKeys.has('ShiftRight');
    const isEnter = !privatePress && (rawName === 'Enter' || rawName === 'NumpadEnter');
    const isBksp = !privatePress && rawName === 'Backspace';
    const isSpace = !privatePress && rawName === 'Space';
    const isTab = !privatePress && rawName === 'Tab';
    const arrowDir = !privatePress ? ARROW_DIRS[rawName] || null : null;
    const isCopy = shortcutOnly && rawName === 'C';
    const isPaste = shortcutOnly && rawName === 'V';
    const isUndo = shortcutOnly && rawName === 'Z';
    const isSave = shortcutOnly && rawName === 'S';
    if (!isUndo && !KB.MODIFIER_NAMES[rawName]) undoStreak = 0;
    let bkspCount = 0;
    if (isBksp) {
      if (!synthetic) { backspaces.push(t); prune(backspaces, 3); bkspCount = backspaces.length; }
      else bkspCount = 1;
    }
    let stamping = false;
    if (isPaste && !synthetic) { pastes.push(t); prune(pastes, 2); stamping = pastes.length >= 3; }
    const arrowRepeat = !!(arrowDir && t < arrowPose.until && arrowPose.lastDir === rawName);

    const k = KB.keyFor(name);
    const holder = privatePress || (synthetic ? name + '#' + t : name);
    (capHolders[k.name] = capHolders[k.name] || new Map()).set(holder, t);
    st.keysDown[k.name] = true;
    st.keyHeat[k.name] = 1;
    const target = S.keyPoint(k.u, k.v);
    const i = softPaw >= 0 ? softPaw : choosePaw(target, t);
    const p = st.paws[i];
    // the paw lands exactly on the key; far keys make the body lean over (see update)
    const dist = Math.hypot(p.x - target.x, p.y - target.y);
    let strikeH = 8 + Math.min(6, dist * 0.06);
    let strikeDur = 0.075 + Math.min(0.05, dist / 2500);
    if (isEnter) { strikeH += 4; strikeDur = Math.min(strikeDur, 0.085); }
    else if (isPaste) { strikeH += stamping ? 6 : 4; strikeDur = stamping ? 0.06 : Math.min(strikeDur, 0.08); }
    else if (isBksp && bkspCount >= 3 && bkspCount < 7) { strikeH = 7; strikeDur = 0.055; }
    else if (arrowRepeat) { strikeH = 5; strikeDur = 0.06; }

    let toeOff = 0;
    if (isSpace) {
      p.finger = -1; p.padPress = true; // Space: soft paw-pad press instead of a single poked toe
    } else {
      p.padPress = false;
      // which toe presses: one of the two middle toes, mostly the inner one; hunt-and-peck keeps the same toe
      const inner = i === 0 ? 2 : 1, other = i === 0 ? 1 : 2;
      if (!(i === lastPaw && t - lastPawT < 0.6 && p.finger >= 0)) p.finger = Math.random() < 0.72 ? inner : other;
      // a toe sitting right of the paw's centre should hit a key that lies right of it: shift the paw so the toe lands on the key
      toeOff = TOE_X[i][p.finger] || 0;
    }
    strike(p, { x: target.x - toeOff, y: target.y + 1 }, strikeH, strikeDur);
    lastKeyPos = target; lastPaw = i; lastPawT = t;
    p.held = true; p.key = k.name;
    st.bob = 1.6;
    const skipCap = arrowRepeat && t - arrowPose.lastCapT < 0.8;
    if (settings.showKeycaps && name !== 'Unknown' && !skipCap) {
      const th = KB.THEMES[settings.kbTheme];
      const delay = p.strike ? p.strike.dur : 0;
      if (privatePress?.soft && !settings.privacy) {
        const cap = softCap();
        fx.cap(cap.label, target.x, target.y - 4, cap.accent, th, delay, cap.opts);
      } else if (!settings.privacy && !privatePress) {
        const combo = new Set();
        for (const [n] of heldKeys) {
          if (n !== name && KB.MODIFIER_NAMES[n]) combo.add(KB.labelFor(n));
        }
        combo.add(KB.labelFor(name));
        const label = [...combo].join('+');
        // the cap pops when the toe actually hits the key, not while the paw is still in the air
        fx.cap(label, target.x, target.y - 4, k.accent || label.length > 2, th, delay);
      }
      if (arrowDir) arrowPose.lastCapT = t;
    }
    if (!synthetic && !privatePress) heldKeys.set(name, t);
    if (settings.soundKeys) {
      let kind = 'down';
      if (!privatePress && !settings.privacy) {
        if (isSpace) kind = 'spaceDown';
        else if (isEnter) kind = 'enterDown';
        else if (isBksp) kind = 'bkspDown';
      }
      A.key(kind);
    }
    choreographSpecial(t, rawName, target, { isEnter, isBksp, bkspCount, isSpace, isTab, arrowDir, isCopy, isPaste, stamping, isUndo, isSave });
    if (settings.popMode) { T.pop = t + 0.2; A.pop(); }
    huntPhase = 0; hunt = 0;
    if (synthetic) return;
    kpmKeys.push(t); prune(kpmKeys, KPM_WIN);
    flowCooled = false;
    recentKeys.push(t); prune(recentKeys, 0.4);
    if (recentKeys.length >= 7 && !on('shock')) T.shock = t + 1.3; // keyboard smash -> shocked
  }
  function releaseKey(name) {
    if (suppressTyping() || (name === 'Hidden' && !privatePresses.length)) return;
    if (settings.soundKeys) A.keyUp(!settings.privacy && name === 'Space' ? 'spaceUp' : 'up');
    if (name === 'Hidden') {
      const press = privatePresses.shift();
      if (press) {
        const holders = capHolders[press.name];
        holders.delete(press);
        if (!holders.size) capUp(press.name);
      }
      return;
    }
    const k = KB.keyFor(name);
    const h = capHolders[k.name];
    if (h) {
      h.delete(name);
      for (const n of h.keys()) if (typeof n === 'string' && n.startsWith(name + '#')) { h.delete(n); break; }
    }
    heldKeys.delete(name);
    if (!h || !h.size) capUp(k.name);
  }

  function onInput(e) {
    switch (e.t) {
      case 'kd':
        // The hook sends the modifier edge immediately before Ctrl's own (possibly private) key-down.
        if (ctrl && !(ctrlKeyPending && (e.name === 'Hidden' || e.name === 'Ctrl' || e.name === 'CtrlRight'))) {
          const resume = ctrlFromPeek && hoverFadeMode() === 'peek' && canFade(now()) && !pointerHeld && hover && isDragRegion(hover);
          cancelCtrl();
          if (resume) revealLens();
        }
        ctrlKeyPending = false;
        if (typeof e.kpm === 'number') kpm = e.kpm;
        if (typeof e.day === 'number') syncDayKeys(e.day, false, e.dayId);
        if (!e.pending) pressKey(e.name, false, !!e.soft);
        break;
      case 'ku':
        if (!e.pending) releaseKey(e.name);
        break;
      case 'reset':
        releaseAll();
        hasCursor = ctrl = pointerHeld = desktopPress = false;
        pointerDown = secondaryPointer = null;
        resetFade();
        updateHover();
        break;
      case 'md': {
        wake(true); lastMouseUse = now();
        if (e.b === 1) st.mouse.l = 1; else if (e.b === 2) st.mouse.r = 1;
        if (settings.showMouse && !st.paws[0].strike) { // the paw on the mouse clicks down
          st.paws[0].press = 1; st.paws[0].z = -1.5; st.paws[0].finger = e.b === 2 ? 1 : 2; // the clicking toe flattens on the button
        }
        if (settings.popMode) { T.pop = now() + 0.2; A.pop(); }
        break;
      }
      case 'wh': scrollPeek(); lastMouseUse = now(); st.mouse.wheel += e.r > 0 ? 1 : -1; st.mouse.wheelT = lastMouseUse; st.mouse.wheelDir = e.r > 0 ? 1 : -1; wake(false); break;
    }
  }

  function clearTyping() {
    // Preserve each paw's current height, including a strike interrupted in midair.
    for (const p of st.paws) { p.strike = null; p.key = null; p.padPress = false; p.lastHit = -9; }
    releaseAll();
    fx.clearKeycaps();
    fx.clearClipOrb();
    st.keyHeat = {};
    st.kbWaves.length = 0;
    kpmKeys.length = 0; pastes.length = 0; kpmOverride = null;
    st.flow = peakFlow = 0; flowCooled = true;
    undoStreak = 0; undoShakeT = -9;
    arrowPose.until = -9; arrowPose.count = 0; arrowPose.lastDir = null;
    T.enterNod = T.copyPerk = T.stamp = T.undo = T.tabGlance = T.saveSmile = T.bkspTilt = 0;
    lastKeyPos = null; lastPawT = -9;
    softDance.lastT = -9; softDance.sameStreak = 0;
  }
  paw.on('private-input', ({ on }) => {
    if (privateInput === on) return;
    privateInput = on; coverChangedAt = now();
    if (covering()) clearTyping();
    pokeLoop();
  });
  paw.on('input', (e) => {
    onInput(e);
    if (!(covering() && (e.t === 'kd' || e.t === 'ku'))) pokeLoop();
  });
  paw.on('cursor', (c) => {
    const hadCursor = hasCursor;
    if (!hasCursor) { hasCursor = true; ignoring = null; }
    const t = now();
    const dx = c.x - cursor.x, dy = c.y - cursor.y;
    const d = Math.hypot(dx, dy);
    const scale = dipScale(), dip = d * scale;
    const dt = Math.max(0.008, t - cursor.lastT);
    const region = hitAt(c.x, c.y);
    const moved = hadCursor && cursor.lastT > 0 && d > 0;
    if (c.outsideHeld && !pointerDown && secondaryPointer === null && !st.held) desktopPress = true;
    if (moved && settings.hoverFade !== 'off') {
      // The main process omits stationary polls. Keep the pause before a new movement in the window.
      if (!motion.length || dt > 0.032) motion.push({ t: t - Math.min(dt, 0.016), x: cursor.x * scale, y: cursor.y * scale });
      motion.push({ t, x: c.x * scale, y: c.y * scale });
      while (motion.length > 1 && motion[1].t <= t - MOTION_WINDOW) motion.shift();
    }
    cursor.x = c.x; cursor.y = c.y; cursor.lastT = t;
    cursor.speed = cursor.speed * 0.7 + (moved ? dip / dt : 0) * 0.3;
    if (moved && !pointerHeld && canFade(t) && !desktopPress) {
      if (dip > 0.5) trackSpin(t, scale);
      if (hover === 'head' && region === 'head') {
        trackStroke(dx * scale, dy * scale, t, dt);
        if (!suppressHover(t)) trackPet(dip);
      } else stroke = null;
    } else if (moved) { stroke = null; lastAngle = null; turnAngle = 0; }
    if (moved && dip > 0.5) {
      cursor.moved = t;
      st.hand.ox = S.clamp(st.hand.ox + dx * 0.05, -18, 12); // the cat's intent; its paw moves, the mouse follows the paw
      st.hand.oy = S.clamp(st.hand.oy + dy * 0.05, -9, 9);
      lastMouseUse = t;
      if (dip > 3) wake(false);
    }
    updateHover(region);
    if (d > 0) pokeLoop(false); // just make sure the loop is awake; it keeps its own pace while the cursor moves
  });
  paw.on('modifier', (m) => {
    const down = hookActive && !hidden && !popupOpen && m.ctrl;
    if (down && !ctrl) {
      ctrlSince = pointerHeld || pointerDown || secondaryPointer || heldKeys.size || privatePresses.length ? null : now();
      ctrlKeyPending = true;
    } else if (!down) {
      if (ctrlOverride) awakeUntil = now() + 0.8;
      cancelCtrl();
    }
    ctrl = down;
    if (hoverFadeMode() === 'peek') updateHover();
  });
  paw.on('hook-active', (active) => {
    hookActive = active;
    if (!active) { ctrl = false; cancelCtrl(); }
    if (settings.hoverFade === 'peek') updateHover();
  });
  paw.on('pointer-held', (held) => {
    if (held && !pointerHeld) {
      desktopPress = ignoring !== false && !pointerDown && secondaryPointer === null && !st.held;
      if (!ctrlOverride) cancelCtrl();
      stroke = null;
      if (desktopPress) { lookSince = null; strokeUntil = awakeUntil = -Infinity; }
    }
    if (!held) desktopPress = false;
    pointerHeld = held;
    updateHover();
  });
  paw.on('popup-open', (open) => {
    popupOpen = open;
    if (open) { ctrl = false; cancelCtrl(); }
    if (settings.hoverFade !== 'off') updateHover();
  });
  // a new version has been downloaded: a little gift box waits on the desk (click it to update now)
  const GIFT = { left: 30, right: 392, y: 372 };
  const gift = { on: false, a: 0, x: GIFT.left };
  paw.on('update', (u) => {
    gift.on = u?.status === 'ready';
    gift.x = u?.giftRight ? GIFT.right : GIFT.left;
    pokeLoop();
  });
  function drawGift(ctx, t, dt) {
    gift.a = Math.max(0, Math.min(1, gift.a + (gift.on ? dt * 3 : -dt * 4)));
    if (gift.a <= 0) return;
    const a = gift.a, pop = a < 1 ? 0.6 + 0.4 * (1 - Math.pow(1 - a, 3)) + Math.sin(a * Math.PI) * 0.12 : 1;
    const hop = Math.max(0, Math.sin((t % 5) / 0.45 * Math.PI)) * ((t % 5) < 0.45 ? 3 : 0); // a small hop every 5 s
    ctx.save(); ctx.globalAlpha = a; ctx.translate(gift.x, GIFT.y);
    ctx.fillStyle = 'rgba(40,28,20,0.18)'; ctx.beginPath(); ctx.ellipse(0, 1, 13 - hop, 3.2, 0, 0, Math.PI * 2); ctx.fill();
    ctx.translate(0, -hop); ctx.scale(pop, pop);
    ctx.lineWidth = 1; ctx.strokeStyle = '#b5657a';
    ctx.fillStyle = '#f4a9bb'; ctx.beginPath(); ctx.roundRect(-10, -15, 20, 15, 2.5); ctx.fill(); ctx.stroke();      // box
    ctx.fillStyle = '#f7bccb'; ctx.beginPath(); ctx.roundRect(-11.5, -19, 23, 5.5, 2); ctx.fill(); ctx.stroke();       // lid
    ctx.fillStyle = '#fff4e6'; ctx.fillRect(-2, -19, 4, 19);                                                         // ribbon
    ctx.strokeStyle = '#fff4e6'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';                                          // bow
    ctx.beginPath(); ctx.ellipse(-4, -21.5, 4, 2.6, -0.5, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(4, -21.5, 4, 2.6, 0.5, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.fillRect(-8, -13, 3, 11);                                          // shine
    const tw = (t * 1.3) % 1;                                                                                          // a twinkle
    if (tw < 0.5) { const k = Math.sin(tw / 0.5 * Math.PI); ctx.fillStyle = `rgba(255,236,170,${k})`; ctx.save(); ctx.translate(12, -22); ctx.rotate(0.785); ctx.fillRect(-1.6 * k, -1.6 * k, 3.2 * k, 3.2 * k); ctx.restore(); }
    ctx.restore();
  }

  function applySettings(s, initial = false) {
    const wasCovering = covering();
    const visualOnly = Object.keys(s).every((key) => key === 'opacity' || key === 'hoverFade' || key === 'peekStyle');
    if ((s.privacy !== undefined && s.privacy !== settings.privacy) || (s.paused && !settings.paused)) releaseAll();
    if (s.privacy === true && !settings.privacy) fx.clearKeycaps();
    const opacityChanged = s.opacity !== undefined && s.opacity !== settings.opacity;
    settings = { ...settings, ...s };
    if (s.dayKeys !== undefined) syncDayKeys(s.dayKeys, true, s.dayId);
    if (!wasCovering && covering()) clearTyping();
    if (!visualOnly) {
      st.showMouse = settings.showMouse;
      A.configure(settings);
      if (!initial) {
        resize();
        ignoring = null; // main may have reset click-through: re-announce our state
      }
    }
    if (s.hoverFade === 'off') resetFade();
    if (!initial && (!visualOnly || s.hoverFade !== undefined)) updateHover();
    if (opacityChanged) canvas.style.opacity = settings.opacity;
    if (!initial && (!visualOnly || (s.peekStyle !== undefined && fadeAmt > 0.001))) pokeLoop();
  }
  paw.on('settings', applySettings);
  paw.on('act', (kind) => {
    ({ greet, water, rest: soul, soul, bye, feed, spin: wiggle, wiggle, hiss })[kind]?.();
    pokeLoop();
  });
  paw.on('held', (h) => {
    st.held = h;
    if (h) { T.meow = now() + 0.45; A.meow('short'); }                     // picked up: a little mew, big round eyes
    else { noClickUntil = now() + 0.4; st.squashV = 7; st.bob = 3; T.happy = now() + 0.6; } // set down: soft landing bounce
    if (settings.hoverFade !== 'off') updateHover();
    pokeLoop();
  });
  paw.on('feed', () => { feed(); pokeLoop(); });

  /* ------------------------------------------------------------ pointer interactions */
  function trackSpin(t, scale) {
    const R = head();
    const dx = cursor.x - R.hx, dy = cursor.y - R.hy;
    const r = Math.hypot(dx, dy) * scale;
    if (r < 30 || r > 170) { lastAngle = null; turnAngle = 0; return; }
    const a = Math.atan2(dy, dx);
    if (lastAngle != null) {
      let da = a - lastAngle;
      if (da > Math.PI) da -= Math.PI * 2; if (da < -Math.PI) da += Math.PI * 2;
      spinAcc += da;
      if (settings.hoverFade !== 'off') {
        if (t - turnStart > 0.6 || turnAngle * da < 0) { turnStart = t; turnAngle = 0; }
        turnAngle += da;
        if (Math.abs(turnAngle) >= Math.PI) {
          awakeUntil = t + 1.2; wake(false);
          turnStart = t; turnAngle = 0;
        }
      }
      if (Math.abs(spinAcc) > Math.PI * 2 * 3 && !on('dizzy')) { T.dizzy = now() + 3; spinAcc = 0; }
    }
    lastAngle = a;
  }
  function trackPet(d) {
    if (st.sleeping || st.held) return;
    if (hover === 'head' && !pointerDown) {
      petAccum += d;
      if (petAccum > 240) T.happy = now() + 1.2;
    }
  }
  function trackStroke(dx, dy, t, dt) {
    if (!stroke || t - stroke.t > 1.2) stroke = { x: 0, y: 0, ux: 0, uy: 0, length: 0, travel: 0, t: t - Math.min(dt, 0.016) };
    stroke.x += dx; stroke.y += dy; stroke.travel += Math.hypot(dx, dy);
    const length = Math.hypot(stroke.x, stroke.y);
    const elapsed = t - stroke.t, speed = stroke.travel / Math.max(elapsed, 0.008);
    if (!fadeTarget && length >= 4 && stroke.length + length >= 40 && speed >= 45 && speed <= 450) {
      awakeUntil = t + 1.4; // one pass followed by a pause still gets the 1.2 s slow blink
    }
    if (length < 12) return;
    const ux = stroke.x / length, uy = stroke.y / length;
    const reversing = elapsed <= 1.2 && speed >= 45 && ux * stroke.ux + uy * stroke.uy < -0.17;
    stroke.length = speed >= 45 && speed <= 450 ? stroke.length + length : 0;
    if (reversing || (t < strokeUntil && speed >= 35)) {
      wake(false);
      if (reversing && t >= strokeUntil && fadeTarget && t - lastHeart > 0.7) { lastHeart = t; hearts(1); }
      strokeUntil = t + 1.8;
      gentleUntil = speed <= 120 ? t + 0.65 : -Infinity;
    }
    stroke.x = stroke.y = stroke.travel = 0;
    stroke.ux = ux; stroke.uy = uy; stroke.t = t;
  }

  // Measure travel outside a moving 10 DIP deadzone. Small reversals during a slow
  // read don't add up to a swipe, but a real change of direction still counts.
  function intentSpeed(t) {
    const start = t - MOTION_WINDOW;
    while (motion.length > 1 && motion[1].t <= start) motion.shift();
    if (motion.length < 2) return 0;
    const p = motion[0], q = motion[1], jitter = 10;
    const u = p.t < start ? (start - p.t) / (q.t - p.t) : 0;
    let x = S.lerp(p.x, q.x, u), y = S.lerp(p.y, q.y, u), distance = 0;
    for (let i = 1; i < motion.length; i++) {
      const dx = motion[i].x - x, dy = motion[i].y - y, d = Math.hypot(dx, dy);
      if (d <= jitter) continue;
      distance += d - jitter;
      x += dx * (1 - jitter / d); y += dy * (1 - jitter / d);
    }
    return distance > 0 ? (distance + jitter) / MOTION_WINDOW : 0;
  }
  const suppressHover = (t) => (immediatePass || fadeAmt > PEEK_REACTION) && t >= strokeUntil;

  function setFadeTarget(target) {
    if (target === fadeTarget) return;
    fadeFrom = fadeAmt;
    fadeStart = now();
    fadeTarget = target;
    if (!target) { closedAt = fadeStart; immediatePass = false; }
    if (target && fadeAmt === 0) {
      lens.x = lens.tx = cursor.x; lens.y = lens.ty = cursor.y;
      lens.vx = lens.vy = 0; lens.size = 0.45;
    }
    lensSizeFrom = lens.size;
    pokeLoop();
  }

  function advanceFade(t, dt) {
    if (fadeAmt !== fadeTarget) {
      const u = S.clamp((t - fadeStart) / (fadeTarget ? 0.26 : 0.22), 0, 1);
      const e = fadeTarget ? ease(u) : u * u * (3 - 2 * u);
      const amount = u === 1 ? fadeTarget : S.lerp(fadeFrom, fadeTarget, e);
      lens.size = S.lerp(lensSizeFrom, fadeTarget ? 1 : lensSizeFrom * 0.70, e);
      if (fadeAmt <= PEEK_REACTION && amount > PEEK_REACTION) {
        hunt = 0;
        if (huntPhase === 1) huntPhase = 0; // stop the wind-up, let an airborne cat land
      }
      fadeAmt = st.peek = amount;
    }
    if (lensMoving()) {
      // Exact critically damped step for a fixed target, even after a long frame.
      const tau = 0.07, decay = Math.exp(-dt / tau);
      const dx = lens.x - lens.tx, dy = lens.y - lens.ty;
      const ax = lens.vx + dx / tau, ay = lens.vy + dy / tau;
      lens.x = lens.tx + (dx + ax * dt) * decay;
      lens.y = lens.ty + (dy + ay * dt) * decay;
      lens.vx = (lens.vx - ax * dt / tau) * decay;
      lens.vy = (lens.vy - ay * dt / tau) * decay;
      if (Math.hypot(lens.x - lens.tx, lens.y - lens.ty) < 0.05 && Math.hypot(lens.vx, lens.vy) < 1) {
        lens.x = lens.tx; lens.y = lens.ty; lens.vx = lens.vy = 0;
      }
    }
  }

  function lensMoving() {
    return fadeAmt > 0 && (lens.x !== lens.tx || lens.y !== lens.ty || lens.vx !== 0 || lens.vy !== 0);
  }

  function cancelCtrl() {
    ctrlSince = null; ctrlOverride = ctrlFromPeek = ctrlKeyPending = false;
  }

  function resetFade() {
    fadePressed = immediatePass = false;
    cancelCtrl();
    lookSince = leaveSince = fastSince = insideSince = null;
    stroke = null; turnAngle = 0; motion.length = 0;
    strokeUntil = gentleUntil = awakeUntil = scrollUntil = closedAt = -Infinity;
    if (fadeAmt > 0) pokeLoop();
    fadeAmt = fadeTarget = st.peek = 0;
    ignoring = null;
  }

  function canFade(t) {
    return !hidden && !popupOpen && !pointerDown && secondaryPointer === null &&
      !st.held && !fishCatch && t >= T.eat && t >= goodbyeUntil;
  }

  function scrollPeek() {
    const t = now(), mode = hoverFadeMode();
    if (ctrl && !ctrlOverride) cancelCtrl(); // Ctrl + scrolling belongs to the current target
    if (mode === 'off' || ctrl || !hover || !isDragRegion(hover) || !canFade(t) ||
        pointerHeld || fadePressed || t < Math.max(awakeUntil, strokeUntil)) return;
    scrollUntil = t + 0.25; // keep successive wheel packets on their original desktop target
    revealLens();
  }

  function revealLens() {
    setFadeTarget(1);
    immediatePass = true; // wheel packets and Ctrl chords keep their target during the opening
    updateHover();
    pokeLoop();
  }

  function updateFade(mode, propActive, t) {
    const scale = dipScale();
    const near = hasCursor && !propActive && (!!hover || S.nearPet(st, cursor.x, cursor.y, (fadeTarget ? 18 : 6) / scale));
    if (!near || mode !== 'fade') fadePressed = false;
    if (mode === 'peek' && near && ctrl && !ctrlOverride && ctrlSince !== null && t - ctrlSince >= 0.2 &&
        !pointerHeld && !settings.lockThrough) {
      ctrlFromPeek = fadeTarget && ignoring === true;
      ctrlOverride = true;
    }
    const blocked = desktopPress ? hidden || popupOpen : !canFade(t) || fadePressed || pointerHeld ||
      (mode === 'peek' && ctrlOverride) || t < Math.max(strokeUntil, awakeUntil);
    if (blocked || propActive) {
      lookSince = leaveSince = fastSince = null;
      setFadeTarget(0);
      return;
    }
    if (!near) {
      lookSince = fastSince = null;
      if (fadeTarget) {
        leaveSince ??= t;
        const close = S.nearPet(st, cursor.x, cursor.y, 80 / scale);
        if (t - leaveSince >= (close ? 0.3 : 0.05)) setFadeTarget(0);
      }
      return;
    }
    leaveSince = null;
    // Remember the last in-range sample through the leave delay and shrink-out.
    if (fadeTarget) { lens.tx = cursor.x; lens.ty = cursor.y; }
    const desk = hover === 'keyboard' || hover === 'mouse' || (!hover && cursor.y >= S.KQ.tl.y - 12);
    const speed = intentSpeed(t);
    const limit = fadeTarget ? 600 : (desk ? 300 : 220);
    if (!desktopPress && t >= scrollUntil && speed > limit) {
      lookSince = null;
      fastSince ??= t;
      // A quick return to the start of a line is still reading.
      if (hover !== 'body' || t - fastSince >= 0.18) setFadeTarget(0);
      return;
    }
    fastSince = null;
    lookSince ??= t;
    let dwell = desk ? 0.25 : 0.32;
    if (hover === 'head') dwell = stroke?.length >= 12 && t - stroke.t < 1.2 ? 0.9 : 0.42;
    if (t - closedAt < 1) dwell = 0.12;
    if (desktopPress) dwell = 0.08;
    if (t - lookSince >= dwell) setFadeTarget(1);
  }

  function updateHover(region = hasCursor ? hitAt(cursor.x, cursor.y) : null) {
    const t = now();
    if (region) insideSince ??= t;
    else insideSince = null;
    hover = region;
    const propActive = !isDragRegion(hover) || !isDragRegion(pointerDown?.region) || !isDragRegion(secondaryPointer?.region);
    const mode = hoverFadeMode();
    if (mode !== 'off') updateFade(mode, propActive && !desktopPress, t);
    const scrolling = t < scrollUntil && !ctrl;
    const clickThrough = fadeTarget && (immediatePass || fadeAmt >= 0.75) && hover && (scrolling ||
      (mode === 'peek' && t - insideSince >= 0.12));
    const ig = hidden || desktopPress || (!propActive && (settings.lockThrough || !!clickThrough ||
      (!hover && !pointerDown && secondaryPointer === null && !st.held)));
    if (ig !== ignoring) { ignoring = ig; paw.send('set-ignore', { ignore: ig, propActive }); }
    const passing = mode !== 'off' && t - insideSince < 0.08 && cursor.speed > 400;
    const style = ig || passing ? 'default' : hover === 'head' ? 'grab' : hover ? 'pointer' : 'default';
    if (canvas.style.cursor !== style) canvas.style.cursor = style;
  }
  function hitAt(x, y) {
    if (gift.on && gift.a > 0.5 && Math.abs(x - gift.x) < 15 && y > GIFT.y - 26 && y < GIFT.y + 6) return 'gift';
    const p = fx.prop;
    if (p && !p.gone && p.kind === 'water' && Math.abs(x - p.x) < 18 && y > p.y - 45 && y < p.y + 10) return 'prop';
    return S.hitTest(st, x, y);
  }

  let fishCatch = null;
  const GULP_DURATION = 0.30, UPPER_LIP = 0.72;
  const mouth = () => {
    const R = head();
    return window.PawSprite?.mouthPoint(settings.skin, st, R, '../../') || { x: R.hx, y: R.hy + 30, rx: 8, ry: 7 };
  };
  function feed() {
    if (fishCatch) return;
    wake(false);
    const M = mouth(), fromRight = Math.random() < 0.7;
    const x0 = fromRight ? S.W + 24 : -24, y0 = M.y + rnd(-12, 8);
    fx.emit('fish', x0, y0, { vx: 0, vy: 0, life: 99, size: 13 });
    fishCatch = { p: fx.parts[fx.parts.length - 1], t0: now(), x0, y0,
      dur: rnd(0.8, 0.95), height: rnd(97, 112), jumped: false, gulp: -1 };
    if (settings.hoverFade !== 'off') updateHover();
  }
  function updateFish(dt, tn) {
    const f = fishCatch; if (!f) return;
    const p = f.p, M = mouth();
    const lipY = M.y - M.ry * UPPER_LIP;
    const entryY = lipY - p.size; // the fish's nose sits one size unit from its center
    if (f.gulp < 0) {
      const u = Math.min(1, (tn - f.t0) / f.dur), left = 1 - u;
      const dx = M.x - f.x0, dy = entryY - f.y0;
      // Travel sideways early, then drop nearly straight down along the arc's tangent.
      p.x = M.x - dx * left ** 3;
      p.y = S.lerp(f.y0, entryY, u) - 4 * f.height * u * left;
      p.rot = Math.atan2(4 * f.height * (1 - 2 * u) - dy, -3 * dx * left ** 2);
      p.tailWag = Math.sin(u * 24) * 0.13;
      if (!st.catching && u >= 0.38) { st.catching = true; A.meow('short'); }
      if (!f.jumped && u > 0.8) { f.jumped = true; st.jumpV = -90; }
      if (u < 1) return;
      f.gulp = 0;
      st.squashV = -5;
      p.hole = {};
    } else {
      f.gulp += dt;
    }
    const v = Math.min(1, f.gulp / GULP_DURATION);
    const e = v * (1.25 - 0.25 * v);
    p.hole.x = M.x; p.hole.y = M.y; p.hole.rx = M.rx; p.hole.ry = M.ry; p.hole.lipY = lipY;
    p.x = M.x;
    p.y = S.lerp(entryY, M.y + M.ry + p.size * 1.65, e);
    p.rot = -Math.PI / 2;
    p.tailWag = Math.sin(24 + f.gulp * 45) * S.lerp(0.13, 0.34, v);
    if (v >= 1) {
      p.life = 0; fishCatch = null; st.catching = false;
      T.eat = tn + 1.2; T.happy = tn + 2.2;
      A.chomp(); delayHearts(3, 150);
    }
  }

  function clickAt(region) {
    const t = now();
    const dbl = t - lastClickT < 0.35;
    lastClickT = dbl ? -9 : t;
    if (region === 'gift') { paw.send('update-apply'); return; } // the cat waves goodbye, then the update installs
    if (region === 'prop') { if (!fx.prop || fx.prop.gone) return; fx.prop.gone = 0.001; T.happy = t + 1.2; hearts(2); A.meow('short'); return; }
    if ((region === 'head' || region === 'body') && st.sleeping) { wake(true); return; }
    if (region === 'head' && dbl) { pokes.length = 0; wiggle(); return; }
    if (region === 'head' || region === 'body') {
      pokes.push(t); prune(pokes, 3);
      if (pokes.length >= (settings.skin === 'maodie' ? 2 : 5)) { hiss(); return; }
    }
    if (region === 'head') { // boop! a happy squint, a little squash and a mew
      T.squish = t + 0.75; A.meow('short');
      st.squashV = -7; st.bob = 3; hearts(1);
      if (settings.popMode) { T.pop = t + 0.18; A.pop(); }
    } else if (region === 'body') {
      T.meow = t + 0.35; A.meow('short');
      st.earTwitch[Math.random() < 0.5 ? 0 : 1] = 1;
      if (dbl) { T.slowBlink = t + 1.3; hearts(1); }
    } else if (region === 'keyboard') {
      const k = S.keyAt(cursor.x, cursor.y);
      if (k) { pressKey(k.name, true); setTimeout(() => releaseKey(k.name), 120); }
    } else if (region === 'mouse') {
      st.mouse.l = 1; lastMouseUse = t; A.squeak();
    }
  }

  const evPos = (e) => ({ x: e.clientX * S.W / window.innerWidth, y: e.clientY * S.W / window.innerWidth });
  const isDragRegion = (region) => region !== 'prop' && region !== 'gift';
  function resyncAfterDrag() {
    if (!hidden) { ignoring = null; updateHover(); }
  }
  canvas.addEventListener('pointermove', (e) => {
    // Windows forwards mouse moves without button flags while the window is click-through.
    if (ignoring !== false || !e.isTrusted || e.pointerType !== 'mouse' || e.buttons !== 0) return;
    if (pointerHeld) paw.send('pointer-released');
    if (pointerDown || secondaryPointer !== null) cancelPointer(e);
  });
  canvas.addEventListener('pointerdown', (e) => {
    if (desktopPress) return;
    if (!ctrlOverride) cancelCtrl();
    pokeLoop();
    const ep = evPos(e); cursor.x = ep.x; cursor.y = ep.y;
    const region = hitAt(ep.x, ep.y);
    if (!region) return;
    const mode = hoverFadeMode();
    const fadeEnabled = mode !== 'off';
    hasCursor = true;
    if (mode === 'fade' && isDragRegion(region)) fadePressed = true;
    if (mode === 'peek') awakeUntil = now() + 0.8;
    if (e.button === 2) {
      if (fadeEnabled) updateHover();
      paw.send('context-menu');
      return;
    }
    if (pointerDown) return;
    if (e.button === 0) {
      pointerDown = { region, id: e.pointerId };
      if (isDragRegion(region)) paw.send('drag-start');
    } else {
      if (!fadeEnabled) return;
      secondaryPointer = { region, id: e.pointerId };
    }
    try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    if (fadeEnabled) updateHover();
  });
  window.addEventListener('pointerup', async (e) => {
    if (secondaryPointer?.id === e.pointerId) { secondaryPointer = null; updateHover(); }
    if (!pointerDown || pointerDown.id !== e.pointerId || (e.button !== 0 && (e.buttons & 1))) return; // left released (even if another button went up last)
    const region = pointerDown.region; pointerDown = null;
    if (hoverFadeMode() === 'peek') awakeUntil = now() + 0.8;
    if (isDragRegion(region)) {
      const moved = await paw.invoke('drag-end').finally(resyncAfterDrag);
      if (moved) return;
    } else {
      updateHover();
      const { x, y } = evPos(e);
      if (hitAt(x, y) !== region) return;
    }
    if (now() > noClickUntil) { clickAt(region); pokeLoop(); }
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('wheel', (e) => {
    if (!hover) return;
    if (e.ctrlKey) {
      if (ignoring !== false) return;
      e.preventDefault(); paw.send('scale-step', e.deltaY < 0 ? 1 : -1);
    }
    else { scrollPeek(); st.mouse.wheel += e.deltaY > 0 ? 1 : -1; lastMouseUse = now(); st.mouse.wheelT = lastMouseUse; st.mouse.wheelDir = e.deltaY > 0 ? 1 : -1; }
  }, { passive: false });
  function cancelPointer(e) {
    if (secondaryPointer?.id === e.pointerId) { secondaryPointer = null; updateHover(); }
    if (!pointerDown || pointerDown.id !== e.pointerId) return;
    const region = pointerDown.region; pointerDown = null;
    if (isDragRegion(region)) paw.invoke('drag-end').catch(() => {}).finally(resyncAfterDrag);
    else updateHover();
  }
  window.addEventListener('pointercancel', cancelPointer);
  canvas.addEventListener('lostpointercapture', cancelPointer);

  /* ------------------------------------------------------------ simulation */
  // semi-implicit Euler with sub-steps: stays stable even when a frame takes long (background tab, GC pause)
  function spring(o, key, vkey, target, k, damp, dt) {
    if (Math.abs(o[key] - target) < 0.001 && Math.abs(o[vkey]) < 0.001) return;
    const n = Math.max(1, Math.ceil(dt / 0.004)), h = dt / n;
    for (let i = 0; i < n; i++) {
      o[vkey] += (k * (target - o[key]) - damp * o[vkey]) * h;
      o[key] += o[vkey] * h;
    }
    if (!Number.isFinite(o[key]) || Math.abs(o[key] - target) > 2000) { o[key] = target; o[vkey] = 0; }
  }
  const approach = (v, target, rate, dt) => v + (target - v) * (1 - Math.exp(-rate * dt));
  const ease = (u) => 1 - (1 - u) * (1 - u);
  const GROOM_DURATION = 2.8;

  // Exposure boundaries on the 60 Hz drawing sheet: a quick, shy "whoosh" (rig lift 67 ms, chin 50 ms, then the
  // paws land on the eyes with a soft squash). Fast actions read as snappy, not as missing in-betweens.
  const liftPoses = [[4, 'mid'], [7, 'cover']];
  const LIFT_END = liftPoses[0][0] / 60, COVER_START = liftPoses.at(-1)[0] / 60, COVER_END = COVER_START + 8 / 60;
  const TICK_SLOP = 0.0002; // rAF timestamps are rounded to a fraction of a millisecond
  const coverTick = (elapsed) => Math.floor((elapsed + TICK_SLOP) * 60);
  function phaseAt(t) {
    const elapsed = Math.max(0, t - coverStartedAt);
    const phase = coverFrom + (coverRising ? elapsed : -elapsed);
    if (phase <= TICK_SLOP) return 0;
    return phase >= COVER_END - TICK_SLOP ? COVER_END : phase;
  }
  function updateCover(dt, t, available) {
    available = available && !settings.privacy && !!window.PawSprite?.load(catSkin()).poses.cover;
    const up = available && covering(), previous = coverPhase;
    if (!available) {
      coverRising = false;
      coverStartedAt = t;
      coverFrom = st.coverBlink = st.shyNod = st.shyV = 0;
    } else if (up !== coverRising) {
      // A request made during a skin load or another action starts when the cat is ready.
      const start = coverChangedAt >= coverStartedAt ? coverChangedAt : t;
      coverFrom = phaseAt(start);
      coverStartedAt = start;
      coverRising = up;
    }
    coverPhase = phaseAt(t);
    const lift = Math.min(1, coverPhase / LIFT_END);
    st.coverLift = lift * lift;
    if (up) st.coverBlink = Math.max(st.coverBlink, st.coverLift * 0.18);
    else if (available && previous > 0 && lift < 1) st.coverBlink = Math.max(st.coverBlink, 1 - lift);
    if (!up && !coverPhase) {
      const downTime = Math.min(dt, Math.max(0, t - coverStartedAt - coverFrom));
      st.coverBlink = Math.max(0, st.coverBlink - downTime / 0.10);
    }
    const rise = Math.min(1, coverPhase / COVER_START);
    st.coverDrift = 1.6 * rise * rise * (3 - 2 * rise);
    // Include the boundary in the next drawing in either direction, within the vsync clock's precision.
    const tick = up ? coverTick(coverPhase) : Math.ceil((coverPhase - TICK_SLOP) * 60) - 1;
    st.coverPose = liftPoses.findLast(([start]) => tick >= start)?.[1] || null;
    const settle = S.clamp((coverPhase - COVER_START) / (COVER_END - COVER_START), 0, 1);
    st.coverSettle = Math.sin(ease(settle) * Math.PI) ** 2;

    if (!up || coverPhase < COVER_END) nextCoverPeek = Infinity;
    else if (nextCoverPeek === Infinity) nextCoverPeek = t + 4;
    else if (t >= nextCoverPeek - TICK_SLOP) {
      const peekTick = coverTick(t - nextCoverPeek);
      if (peekTick < 18) st.coverPose = 'mid'; // a short peek: paws drop to the chin, eyes stay shut
      else nextCoverPeek += rnd(6, 9);
    }
    if (st.shyV || st.shyNod) {
      spring(st, 'shyNod', 'shyV', 0, 240, 24, dt);
      st.shyNod = Math.min(1.6, st.shyNod);
      if (Math.abs(st.shyV) + Math.abs(st.shyNod) < 0.01) st.shyNod = st.shyV = 0;
    }
  }

  // toes move like fingers: they curl in while the paw lifts, one toe reaches out and taps the key,
  // they wrap over the mouse and click its buttons, dangle loosely when the cat is picked up,
  // and now and then a resting paw kneads a little
  function poseToes(p, i, t, tn, dt, waving, sleeping) {
    const tt = p.tt, f = p.finger;
    let splay = 0, wrist = 0, rate = 26;
    const all = (v) => { tt[0] = tt[1] = tt[2] = tt[3] = v; };
    if (st.held) {
      for (let k = 0; k < 4; k++) tt[k] = -0.2 + 0.3 * Math.sin(t * 3.2 + k * 0.9 + i * 2); splay = 0.7; rate = 10;
    } else if (st.coverLift > 0) {
      all(0); // relaxed toes as the paws leave the keys
    } else if (p.padPress && (p.strike || p.held)) {
      all(-0.15); splay = 0.28; rate = 42;                 // Space: soft paw-pad press
    } else if (p.strike) {
      const u = Math.min(1, (tn - p.strike.t0) / p.strike.dur);
      all(0.7);                                            // the other toes tuck in
      if (f >= 0) tt[f] = u < 0.75 ? -1 : -0.55;           // the pressing toe reaches out ...
      splay = 0.15; rate = 60;
    } else if (p.held && f >= 0) {
      all(0.5); tt[f] = -0.35;                             // ... and stays down on a held key
    } else if (i === 0 && st.mouse.gripped) {
      all(0.72); splay = -0.2;                             // claw grip: knuckles up, toes tucked over the buttons
      tt[2] = 0.72 - st.mouse.l * 0.95;                    // left button: the inner toe clicks
      tt[1] = 0.72 - st.mouse.r * 0.95;                    // right button: the next one
      wrist = 0.55; rate = 40;
      const ws = tn - (st.mouse.wheelT ?? -9);
      if (ws < 0.5) { // scrolling: the inner toe rolls the wheel in strokes (about three notches each), then lifts back
        const u = (st.mouse.wheelPh || 0) % 1, fade = Math.min(1, (0.5 - ws) / 0.2);
        const pull = u < 0.8 ? u / 0.8 : 1 - (u - 0.8) / 0.2;       // drag along the wheel, then a quick return
        const stroke = st.mouse.wheelDir > 0 ? -0.95 + 1.95 * pull : 1 - 1.95 * pull; // down: pull the toe in; up: push it out
        tt[2] = S.lerp(tt[2], stroke, fade); tt[1] = S.lerp(tt[1], 0.9, fade); rate = 30;
      }
    } else if (i === 0 && mouseInUse(tn) && !p.strike) {
      all(-0.3); splay = 0.5; wrist = 0.4;                 // reaching for the mouse: toes open
    } else if (i === 1 && waving) {
      all(-0.45); splay = 1; rate = 14;
    } else {
      const since = tn - p.lastHit;
      all(0.06);
      if (f >= 0 && since < 0.35) { const v = 1 - since / 0.35; all(0.06 + 0.3 * v); tt[f] = -0.45 * v; } // settle after a tap
      // kneading: an occasional slow flex of the toes on a resting paw
      if (!sleeping && since > 2.5 && tn > p.knead + 1.2 && Math.random() < dt * 0.09) p.knead = tn;
      const kv = tn - p.knead;
      if (kv >= 0 && kv < 1.2) { const w = Math.sin(kv / 1.2 * Math.PI); for (let k = 0; k < 4; k++) tt[k] = 0.06 + w * (0.55 + 0.12 * Math.sin(k * 1.7)); splay = -0.15 * w; rate = 9; }
    }
    for (let k = 0; k < 4; k++) p.toes[k] = approach(p.toes[k], tt[k], rate, dt);
    p.splay = approach(p.splay, splay, 14, dt);
    p.wrist = approach(p.wrist, wrist, 12, dt);
  }

  function isWorkHours() {
    const day = new Date();
    const weekday = day.getDay(), hour = day.getHours();
    return weekday >= 1 && weekday <= 5 && hour >= 9 && hour < 18;
  }

  function update(dt, frameTime = now()) {
    const t = (st.t += dt);
    const tn = now();
    while (devQueue.length && devQueue[0].at <= tn) devQueue.shift().fn();
    const idle = tn - lastInput;
    advanceFade(tn, dt);
    const peeking = suppressHover(tn);
    const R = head();

    // --- moods
    const sleeping = !st.held && idle > 100;
    const drowsy = !st.held && idle > 40;
    const loafing = !st.held && idle > 18 && !on('wave') && !on('stretch'); // 揣手手
    if (sleeping && !wasSleeping) { fx.emit('z', R.hx + 54, R.hy - 54, { vy: -12, vx: 7, size: 8, life: 2.4 }); if (fx.prop && fx.prop.kind === 'fish') fx.prop.gone = 0.001; }
    wasSleeping = sleeping;
    st.sleeping = sleeping;

    // 摸鱼: idle during work hours -> a fish appears and the cat literally pets it
    if (idle > 45 && !sleeping && !moyuShown && !fx.prop && isWorkHours()) {
      moyuShown = true; const fp = S.keyPoint(0.12, 0.22);
      fx.setProp('fish', 50, fp.x, fp.y);
    }
    if (idle < 2) moyuShown = false;
    const moyu = !!(fx.prop && fx.prop.kind === 'fish' && !fx.prop.gone);

    st.happy = approach(st.happy, on('happy') || on('eat') || moyu ? 1 : 0, 14, dt);
    st.dizzy = on('dizzy') ? 1 : 0;
    st.surprise = approach(st.surprise, on('surprise') ? 1 : 0, 12, dt);
    st.hiss = approach(st.hiss, on('hiss') ? 1 : 0, 10, dt);
    st.huh = approach(st.huh, on('huh') ? 1 : 0, 8, dt);
    st.shock = approach(st.shock, on('shock') ? 1 : 0, 10, dt);
    st.cry = approach(st.cry, on('cry') ? 1 : 0, 8, dt);
    // smooth flow heat from sliding-window KPM (L0 <60, L1 60-140, L2 140-240, L3 240+)
    prune(kpmKeys, KPM_WIN);
    const typingActive = tn - lastKeyT < 1.5;
    const winKpm = kpmKeys.length * (60 / KPM_WIN);
    const effKpm = kpmOverride != null ? kpmOverride : winKpm;
    const flowTarget = typingActive ? flowFromKpm(effKpm) : 0;
    st.flow = approach(st.flow, flowTarget, flowTarget > st.flow ? 2.6 : 1.6, dt);
    if (st.flow < 0.004 && flowTarget === 0) st.flow = 0;
    if (typingActive) {
      if (st.flow > peakFlow) peakFlow = st.flow;
    } else {
      if (kpmOverride != null) { kpmOverride = Math.max(0, kpmOverride - dt * 120); if (kpmOverride <= 0) kpmOverride = null; }
      if (!flowCooled && peakFlow >= 0.28 && !sleeping && !st.held && !covering()) {
        flowCooled = true;
        peakFlow = 0;
        const M = mouth();
        fx.emit('puff', M.x + 11, M.y - 2, { vx: 13, vy: -10, size: 3.6, life: 0.75 });
        if (blinkT < 0 && !on('slowBlink') && !on('happy')) { blinkT = 0; nextBlink = rnd(2.8, 5.5); }
      } else if (!flowCooled && st.flow < 0.02) {
        flowCooled = true;
        peakFlow = 0;
      }
    }
    kpm = effKpm;
    st.fever = S.clamp((st.flow - 0.74) / 0.11, 0, 1);
    // 班味: dark circles after ~40 min of continuous typing
    const streak = tn - lastKeyT < 180 && streakStart ? tn - streakStart : 0;
    st.tired = approach(st.tired, tiredOverride != null ? tiredOverride : S.clamp((streak - 40 * 60) / 600, 0, 1), 1, dt);
    const siamese = settings.skin === 'siamese', maodie = settings.skin === 'maodie';
    st.coal = approach(st.coal, siamese ? (tiredOverride != null ? tiredOverride : S.clamp(streak / 1800, 0, 1)) : 0, 0.5, dt); // 挖煤: face darkens with work
    st.cross = approach(st.cross, siamese && (tn - lastKeyT < 0.8 || moyu) ? 1 : 0, 5, dt);        // siamese squint-cross when focusing close
    // 圆头耄耋: hisses at a cursor that rushes at its face
    if (!peeking && maodie && !on('hiss') && tn > maodieCool && cursor.speed > 700 && Math.hypot(cursor.x - R.hx, cursor.y - R.hy) < 110 && tn - cursor.moved < 0.1) { maodieCool = tn + 6; hiss(); }

    st.spin = 0;
    // gentle wiggle sway, and an occasional curious head tilt (upright most of the time)
    st.sway = on('wiggle') ? Math.sin(t * 16) * 0.05 * Math.min(1, (T.wiggle - tn) * 2) : 0;
    if (!on('tilt') && Math.random() < dt * 0.06 && !sleeping) { T.tilt = tn + 1.8 + Math.random(); st.tiltDir = Math.random() < 0.5 ? -1 : 1; }
    st.headTilt = approach(st.headTilt || 0, on('tilt') ? 0.07 * (st.tiltDir || 1) : st.huh > 0.5 ? 0.08 : 0, 4, dt);

    // petting -> purr + kneading
    petAccum = Math.max(0, petAccum - dt * (tn < gentleUntil && tn - cursor.moved < 0.14 ? 45 : 120));
    const shouldPurr = (on('happy') && petAccum > 180) || tn - HAND.t0 < HAND.dur;
    if (shouldPurr !== purring) { purring = shouldPurr; A.purr(purring); }
    if (shouldPurr && tn - lastHeart > 0.7) { lastHeart = tn; hearts(1, R); }
    spinAcc *= Math.exp(-dt * 0.6);

    // slow blink ("I love you" in cat) when the cursor rests on the head
    if (!peeking && hover === 'head' && tn - cursor.moved > 1.2 && !on('slowBlink') && tn > slowBlinkCool && !sleeping) {
      T.slowBlink = tn + 1.3; slowBlinkCool = tn + 7;
      delayHearts(1, 700);
    }

    // hunting: a busy cursor near the cat -> crouch, butt wiggle, swipe
    const cdist = Math.hypot(cursor.x - R.bx, cursor.y - 200);
    const tempting = !peeking && !hover && cdist > 70 && cdist < 200 && cursor.speed > 260 && tn - cursor.moved < 0.15 && tn - lastKeyT > 1.5 && !sleeping && !st.held;
    if (huntPhase === 0) {
      hunt = tempting ? hunt + dt : Math.max(0, hunt - dt * 0.8);
      if (hunt > 0.9 && tn > huntCool) { huntPhase = 1; huntT = tn; }
    } else if (huntPhase === 1 && tn - huntT > 0.9) { // pounce!
      huntPhase = 2; huntT = tn;
      st.jumpV = -110; // a small lunge; the paws stay on the keyboard
      A.squeak();
    } else if (huntPhase === 2 && tn - huntT > 0.55) {
      huntPhase = 0; hunt = 0; huntCool = tn + 8;
    }
    const stretchingNow = on('stretch');
    const flowCrouch = !sleeping && !st.held ? S.clamp((st.flow - 0.2) / 0.8, 0, 1) * 0.26 : 0;
    st.crouch = approach(st.crouch, huntPhase === 1 ? 1 : stretchingNow ? 1.3 : flowCrouch, stretchingNow ? 3 : 8, dt);
    st.wiggle = approach(st.wiggle || 0, huntPhase === 1 ? 1 : 0, 8, dt);

    // --- look target
    const patrolling = tn < arrowPose.until;
    let lx, ly;
    if (st.held) { lx = Math.sin(t * 2) * 0.2; ly = 0.3; }
    else if (sleeping) { lx = 0; ly = 0.5; }
    else if (st.dizzy) { lx = Math.sin(t * 6) * 0.6; ly = Math.cos(t * 6) * 0.3; }
    else if (moyu) { lx = -0.45; ly = 0.7; }
    else if (fx.prop && fx.prop.kind === 'water' && !fx.prop.gone) { lx = -0.8; ly = 0.6; }
    else if (on('groom')) { lx = -0.2; ly = 0.2; }
    else if (on('tabGlance')) { lx = tabDir * 0.95; ly = 0.04; }
    else if (patrolling) { lx = arrowPose.x * 0.9; ly = arrowPose.y * 0.78; }
    else {
      // priority: a moving mouse > the key just typed > the cursor, lazily
      let tx = cursor.x, ty = cursor.y;
      const mouseActive = peeking || tn - cursor.moved < 0.9;
      if (!mouseActive && lastKeyPos && tn - lastKeyT < 1.6) { tx = lastKeyPos.x; ty = lastKeyPos.y; }
      const dx = tx - R.hx, dy = ty - (R.hy + 6);
      lx = dx / (Math.abs(dx) + 70); ly = dy / (Math.abs(dy) + 70);
    }
    st.look.x = approach(st.look.x, lx, 6, dt); st.look.y = approach(st.look.y, ly, 6, dt);
    st.eye.x = approach(st.eye.x, S.clamp(lx * 1.35, -1, 1), 18, dt); st.eye.y = approach(st.eye.y, S.clamp(ly * 1.35, -1, 1), 18, dt);
    const baseDil = st.held || huntPhase === 1 ? 1 : on('copyPerk') ? 0.95 : st.surprise > 0.5 ? 0.85 : st.happy > 0.5 ? 0.6 : drowsy ? 0.5 : 0.25 + st.flow * 0.28;
    st.dilate = approach(st.dilate, Math.min(1, baseDil), on('copyPerk') ? 18 : 6, dt);
    st.eyeBright = approach(st.eyeBright, on('copyPerk') ? 1 : 0, on('copyPerk') ? 22 : 8, dt);

    // --- blinking, lids, yawns
    if (blinkT >= 0) { // quick close (70ms), a tiny hold, softer open (110ms) - like a real blink
      blinkT += dt;
      const u = blinkT;
      st.blink = u < 0.07 ? u / 0.07 : u < 0.1 ? 1 : Math.max(0, 1 - (u - 0.1) / 0.11);
      st.blink = st.blink * st.blink * (3 - 2 * st.blink);
      if (u > 0.21) { blinkT = -1; st.blink = 0; }
    }
    else if ((nextBlink -= dt) <= 0) { blinkT = 0; nextBlink = Math.random() < 0.2 ? 0.25 : rnd(2.5, 6); }
    let yawnTilt = 0;
    if (yawnT >= 0) {
      yawnT += dt;
      const p = yawnT / 2.2;
      const k = p < 0.25 ? p / 0.25 : p > 0.75 ? (1 - p) / 0.25 : 1;
      st.mouth = Math.max(st.mouth, k); yawnTilt = -0.1 * k;
      if (yawnT > 2.2) yawnT = -1;
    }
    const grooming = tn < T.groom;
    const groomLeft = T.groom - tn;
    const groomStroke = grooming ? Math.sin((GROOM_DURATION - groomLeft) * 14) * Math.min(1, groomLeft * 6) : 0;
    const licking = groomStroke > 0.15;
    let lidTarget = sleeping ? 1 : loafing ? 0.5 : drowsy ? 0.6 : 0;
    if (on('slowBlink')) { const u = (T.slowBlink - tn) / 1.3; lidTarget = Math.sin(u * Math.PI) * 0.95; }
    if (on('saveSmile')) { const u = (T.saveSmile - tn) / 0.95; lidTarget = Math.max(lidTarget, Math.sin(u * Math.PI) * 0.8); }
    if (grooming) lidTarget = 0.88; // leave the blep and its lowered lids visible
    if (yawnT >= 0 || on('relax')) lidTarget = 0.95;
    if (st.hiss > 0.5) lidTarget = 0.4;
    if (st.flow > 0.45) lidTarget = Math.max(lidTarget, S.clamp((st.flow - 0.45) / 0.55, 0, 1) * 0.24); // focused
    if (on('enterNod')) lidTarget = Math.max(lidTarget, 0.28);
    if (st.tired > 0.5 && !sleeping) lidTarget = Math.max(lidTarget, 0.35);
    if (st.surprise > 0.5 || st.huh > 0.5 || st.shock > 0.5 || huntPhase === 1) lidTarget = 0;
    st.lid = approach(st.lid, lidTarget, sleeping ? 2 : on('slowBlink') || on('saveSmile') ? 12 : 7, dt);
    st.headDrop = approach(st.headDrop, sleeping ? 8 : drowsy ? 3 : 0, 2.5, dt);
    st.earDroop = approach(st.earDroop, sleeping ? 0.5 : on('pat') ? 0.6 : on('undo') ? 0.65 : st.cry > 0.5 ? 0.7 : st.tired > 0.5 ? 0.25 : on('copyPerk') ? -0.45 : st.surprise > 0.5 ? -0.2 : huntPhase === 1 ? -0.15 : 0, 8, dt);
    st.bubble = approach(st.bubble, sleeping ? 1 : 0, sleeping ? 0.6 : 8, dt);
    st.tilt = approach(st.tilt, yawnTilt + st.huh * 0.24 + (st.dizzy ? Math.sin(t * 5) * 0.1 : 0), 8, dt);
    st.bob = approach(st.bob, Math.max(0, groomStroke) * 1.8, 18, dt);
    if (sleeping && Math.random() < dt * 0.5) fx.emit('z', R.hx + 50 + rnd(0, 10), R.hy - 50, { vy: -14, vx: rnd(5, 12), size: rnd(6, 9), life: 2.6 });
    if (st.cry > 0.5 && Math.random() < dt * 5) fx.emit('tear', R.hx + (Math.random() < 0.5 ? -40 : 40), R.hy + 30, { vx: rnd(-8, 8), vy: 20, g: 300, size: 3, life: 0.6 });

    // idle micro-actions (real cat habits)
    if ((nextIdle -= dt) <= 0) {
      nextIdle = rnd(6, 12);
      if (!sleeping && !st.held && !st.spin && !moyu && huntPhase === 0) {
        const r = Math.random();
        if (settings.skin === 'maodie' && r < 0.3 && idle > 3) hiss();      // 圆头耄耋: hisses at nothing in particular
        else if (r < 0.3) st.earTwitch[Math.random() < 0.5 ? 0 : 1] = 1;
        else if (r < 0.5 && idle > 5 && !loafing) T.groom = tn + GROOM_DURATION;          // 舔爪洗脸
        else if (r < 0.62 && idle > 4) T.blep = tn + 1.6;                       // blep
        else if (r < 0.75 && (drowsy || idle > 15) && yawnT < 0) yawnT = 0;
        else if (r < 0.85) st.headShake = rnd(-3, 3);
      }
    }
    st.earTwitch[0] = approach(st.earTwitch[0], 0, 7, dt); st.earTwitch[1] = approach(st.earTwitch[1], 0, 7, dt);
    const undoEl = tn - undoShakeT;
    const undoShake = undoEl >= 0 && undoEl < 0.34 ? Math.sin((undoEl / 0.34) * Math.PI * 2) * (1 - undoEl / 0.34) * undoShakeDir : 0;
    st.headShake = approach(st.headShake, undoShake ? undoShake * 3.8 : st.hiss > 0.5 ? Math.sin(t * 36) * 1 : 0, undoShake ? 28 : 4, dt);
    const poseTiltT = (on('bkspTilt') ? -0.055 : 0) + st.huh * 0.075 + (on('tabGlance') ? tabDir * 0.038 : 0) + (patrolling ? arrowPose.x * 0.062 : 0) + undoShake * 0.045;
    const enterNod = on('enterNod') ? Math.sin(((T.enterNod - tn) / 0.26) * Math.PI) * 0.7 : 0;
    const posePitchT = enterNod + (patrolling ? arrowPose.y * 0.9 : 0);
    st.poseTilt = approach(st.poseTilt, poseTiltT, 16, dt);
    st.posePitch = approach(st.posePitch, posePitchT, 18, dt);
    st.earPerk = approach(st.earPerk, Math.min(1, (on('copyPerk') ? 1 : 0) + (patrolling && arrowPose.y < 0 ? 0.35 : 0)), on('copyPerk') ? 22 : 10, dt);
    st.shrink = approach(st.shrink, on('undo') ? 1 : 0, on('undo') ? 22 : 10, dt);
    st.tongue = approach(st.tongue, on('tongue') || licking ? 1 : 0, 16, dt);

    // mouth
    let mouthT = 0;
    if (on('meow')) mouthT = 0.6;
    if (on('pop')) mouthT = 1;
    if (on('eat')) { mouthT = Math.sin(tn * 14) > 0 ? 0.55 : 0.1; if (Math.random() < dt * 5) A.chomp(); }
    if (st.hiss > 0.5) mouthT = 0.8;
    if (st.surprise > 0.5 || st.huh > 0.5 || st.shock > 0.5) mouthT = 0.3;
    if (st.cry > 0.5) mouthT = 0.35;
    if (yawnT < 0) st.mouth = approach(st.mouth, mouthT, on('pop') ? 40 : 18, dt);

    // body: gravity for the rare small hop; a held cat turns into liquid (stretches long)
    st.jumpV += 1200 * dt; st.jump += st.jumpV * dt;
    if (st.jump > 0) { st.jump = 0; st.jumpV = 0; }
    st.lift = approach(st.lift || 0, st.held ? -10 : 0, 18, dt);
    const stretching = on('stretch');
    if (stretching && yawnT < 0 && T.stretch - tn > 2.2) yawnT = 0; // stretch comes with a big yawn
    spring(st, 'squash', 'squashV', st.held ? -0.45 : stretching ? 0.12 : st.hiss > 0.5 ? (settings.skin === 'maodie' ? -0.28 : 0.18) : 0, 200, 14, dt); // 脊背龙: the maodie arches up tall
    const flowTail = 1.15 + st.flow * 1.45;
    st.tailSpeed = approach(st.tailSpeed, st.hiss > 0.5 ? 3 : huntPhase === 1 ? 2.8 : sleeping ? 0.5 : st.happy > 0.5 ? Math.max(1.9, flowTail) : flowTail, 1.5, dt);
    st.tailPhase = (st.tailPhase || 0) + dt * st.tailSpeed;

    // fast typing: subtle steam + a bead of sweat
    if (st.fever > 0.5 && tn - lastSteam > 0.4) {
      lastSteam = tn; const s = Math.random() < 0.5 ? -1 : 1;
      fx.emit('steam', R.hx + s * 50, R.hy - 74, { vx: s * rnd(6, 12), vy: rnd(-34, -22), size: rnd(2.5, 4), life: 0.9 });
    }
    if (st.fever > 0.7 && tn - lastSweat > 2.2) { lastSweat = tn; fx.emit('sweat', -60, -20, { follow: true, vx: 0, vy: 10, size: 5.5, life: 1.2 }); }

    // --- expression flags for the illustrated faces
    st.meowing = on('meow');
    st.squish = on('squish');
    st.popping = on('pop');
    st.chewing = on('eat');
    st.blepping = licking || on('blep') || on('stamp') || (st.flow > 0.62 && Math.sin(t * (st.fever > 0.5 ? 0.7 : 0.55)) > (st.fever > 0.5 ? 0.55 : 0.8)); // concentration blep while typing fast
    st.yawning = yawnT >= 0;
    updateFish(dt, tn);
    if (privateInput || coverPhase || st.coverBlink || st.shyNod || st.shyV) {
      updateCover(dt, frameTime, !(st.held || loafing || sleeping || fishCatch || st.chewing || stretching ||
        grooming || moyu || huntPhase || on('wiggle') || on('wave') || on('happy') || st.squish || st.meowing ||
        st.yawning || on('hiss') || on('blep') || on('surprise') || st.dizzy || st.popping ||
        on('tongue') || on('slowBlink') || on('huh') || on('shock')));
    }
    if (fishCatch && fishCatch.gulp < 0) { // eyes locked on the falling fish
      const fp = fishCatch.p;
      st.eye.x = S.clamp((fp.x - R.hx) / 50, -1, 1); st.eye.y = S.clamp((fp.y - R.hy) / 50, -1, 1);
      st.lid = 0; st.dilate = 1;
    }
    // a pat from the hand squashes the head down a little
    { const hp = handPose(tn); if (hp && hp.contact > 0.5) { st.bob = Math.max(st.bob || 0, 2.2 + Math.abs(hp.stroke) * 1.5); st.lid = Math.max(st.lid, 0.95); } st.petLean = hp ? hp.stroke * 0.035 * hp.contact : 0; }

    // --- body lean: follow the cursor a little; lean over when a paw has to reach far
    {
      const SPR = window.PawSprite;
      let leanT = st.look.x * (mouseInUse(tn) ? 0.01 : 0.035) + (st.petLean || 0) + (st.mouse.gripped ? st.hand.ox * 0.003 : 0); // the shoulder goes with the arm that moves the mouse
      let reachT = !sleeping && !st.held ? S.clamp((st.flow - 0.35) / 0.65, 0, 1) * 0.3 : 0; // 0..1: how far the chest dips forward so a paw can reach the front rows
      if (SPR && !st.held) {
        const reach = SPR.legReach(settings.skin) * 1.12;
        st.paws.forEach((p, i) => {
          const sh = SPR.shoulder(settings.skin, st, R, i ? 'r' : 'l');
          if (!sh) return;
          const shy = sh.y - (st.reach || 0) * 9;                 // measured from the upright pose, so it does not chase itself
          const tx = p.strike ? p.strike.to.x : p.tx, ty = p.strike ? p.strike.to.y : p.ty;
          const need = Math.hypot(tx - sh.x, ty - shy) - reach;
          const onMouse = i === 0 && !p.strike && mouseInUse(tn) && tn - p.lastHit > 0.45;
          // sideways: lean toward far keys; the mouse arm takes the shoulder with it, so the arm is not stretched thin
          if (need > 0) leanT += Math.sign(tx - sh.x) * Math.min(onMouse ? 0.2 : 0.14, need / (onMouse ? 80 : 170));
          if (need > 0 && ty > shy) reachT = Math.max(reachT, Math.min(1, need / 22) * ((ty - shy) / Math.hypot(tx - sh.x, ty - shy)));
        });
      }
      st.reach = approach(st.reach || 0, reachT, 16, dt);
      leanT = S.clamp(leanT, -0.24, 0.18);
      st.lean = approach(st.lean || 0, leanT, 9, dt);
      st.leanX = st.lean * 70;
    }

    // --- paws
    const waving = on('wave') && tn - lastPawT > 0.4;
    st.paws.forEach((p, i) => {
      const side = i ? 1 : -1;
      if (p.strike) { // explicit lift -> press tween, no spring lag
        const s = p.strike, u = Math.min(1, (tn - s.t0) / s.dur);
        const e = ease(u);
        p.x = S.lerp(s.from.x, s.to.x, e); p.y = S.lerp(s.from.y, s.to.y, e);
        p.z = S.lerp(s.from.z, 0, u) + Math.sin(Math.PI * u) * s.h;
        if (u >= 1) { p.strike = null; p.z = 0; p.press = 1; p.vx = p.vy = p.vz = 0; p.tx = p.x; p.ty = p.y; }
        return;
      }
      let zt = 0, settle = false;
      if (st.held) { // picked up: the front legs hang straight down from the shoulders, swinging a little
        const SPR = window.PawSprite, sh = SPR && SPR.shoulder(settings.skin, st, R, i ? 'r' : 'l');
        const L = SPR ? SPR.legReach(settings.skin) : 80;
        if (sh) { p.tx = sh.x + side * 2 + Math.sin(t * 2.6 + i * 1.7) * 3; p.ty = sh.y + L * 0.98; }
      } else if (stretching) { // long forward stretch over the desk
        const kp = S.keyPoint(i ? 0.62 : 0.34, 0.5); p.tx = kp.x; p.ty = kp.y; // front paws reach forward
      } else if (st.spin) {
        p.tx = R.bx + side * 26; p.ty = 238;
      } else if (i === 1 && waving) { // lift the paw off the keys and give a little wave
        const r = restR(); p.tx = r.x + 6 + Math.sin(t * 10) * 7; p.ty = r.y; zt = 18;
      } else if (p.held && tn - p.lastHit < 2) {
        // keep pressing the held key
      } else if (i === 0 && !st.coverLift && mouseInUse(tn) && tn - p.lastHit > 0.45) {
        // the paw first reaches the mouse where it lies, grips it, then moves it around itself
        const m = S.mousePos(st);
        if (!st.mouse.gripped) { p.tx = m.x; p.ty = m.y - GRIP; }
        else { p.tx = S.MOUSE.x + st.hand.ox; p.ty = S.MOUSE.y + st.hand.oy - GRIP; }
        zt = tn - lastMouseUse < 0.15 && st.mouse.l + st.mouse.r > 0.5 ? 0 : 0;
      } else if (tn - p.lastHit > 0.5) {
        if (p.held && tn - p.lastHit >= 2) p.held = false; // long hold / lost key-up: let the paw relax // back to the home position, resting on the keys
        const r = i ? restR() : restL();
        p.tx = r.x; p.ty = r.y + Math.sin(t * 2.4 + i) * 0.5;
        settle = true;
      }
      // going back to rest is an unhurried move; reaching for a key or the mouse stays snappy
      spring(p, 'x', 'vx', p.tx, settle ? 420 : 1100, settle ? 38 : 60, dt);
      spring(p, 'y', 'vy', p.ty, settle ? 420 : 1100, settle ? 38 : 60, dt);
      spring(p, 'z', 'vz', p.held ? 0 : zt, 1300, 60, dt);
      p.press = approach(p.press, p.held ? 0.8 : 0, 10, dt);
    });

    st.paws.forEach((p, i) => poseToes(p, i, t, tn, dt, waving, sleeping));

    for (const k in st.keyHeat) { st.keyHeat[k] -= dt * 2; if (st.keyHeat[k] <= 0) delete st.keyHeat[k]; }
    for (const cap in capHolders) { // a key-up that never arrived must not leave a cap pressed forever
      const h = capHolders[cap];
      for (const [n, t0] of h) if (tn - t0 > 6) h.delete(n);
      if (!h.size && st.keysDown[cap]) capUp(cap);
    }
    st.mouse.l = approach(st.mouse.l, 0, 8, dt); st.mouse.r = approach(st.mouse.r, 0, 8, dt);
    { // scrolling: the wheel phase runs while notches keep coming; scrollA fades the on-screen cues in and out
      const ws = tn - (st.mouse.wheelT ?? -9);
      if (ws < 0.18) st.mouse.wheelPh = (st.mouse.wheelPh || 0) + dt * 3.2;
      st.mouse.scrollA = approach(st.mouse.scrollA || 0, ws < 0.3 ? 1 : 0, ws < 0.3 ? 14 : 5, dt);
    }
    st.hand.ox = approach(st.hand.ox, 0, 1.6, dt); st.hand.oy = approach(st.hand.oy, 0, 1.6, dt);
    { // grip: while the paw sits on the mouse, the mouse goes wherever the paw pushes it (never the other way round)
      const p = st.paws[0], m = S.mousePos(st);
      const onIt = !st.coverLift && mouseInUse(tn) && !p.strike && tn - p.lastHit > 0.45 && Math.hypot(p.x - m.x, p.y + GRIP - m.y) < 7;
      st.mouse.gripped = onIt;
      if (onIt) {
        st.mouse.x = p.x; st.mouse.y = p.y + GRIP;
        // the mouse turns a little to line up with the forearm holding it (and stays turned when let go)
        const sh = window.PawSprite && window.PawSprite.shoulder(settings.skin, st, head(), 'l');
        if (sh) st.mouse.yaw = approach(st.mouse.yaw || 0, Math.atan2(p.x - sh.x, p.y - sh.y) * 0.12, 8, dt);
      }
      st.mouse.ox = st.mouse.x - S.MOUSE.x; st.mouse.oy = st.mouse.y - S.MOUSE.y;
    }
    if (st.kbWaves.length) {
      let live = 0;
      for (const w of st.kbWaves) { w.age += dt; if (w.age < w.dur) st.kbWaves[live++] = w; }
      st.kbWaves.length = live;
    }
    if (ms.snackDue) trySnack(tn);
    fx.update(dt);
    updateHover();
  }

  /* ------------------------------------------------------------ render */
  let viewW, viewH, viewDpr, dprQuery, pxScale = 1;
  function resize() {
    const dpr = window.devicePixelRatio || 1;
    if (dpr !== viewDpr) {
      dprQuery?.removeEventListener('change', resize);
      dprQuery = window.matchMedia(`(resolution: ${dpr}dppx)`);
      dprQuery.addEventListener('change', resize);
      viewDpr = dpr;
    }
    const w = window.innerWidth, h = window.innerHeight;
    const scale = (w / S.W) * dpr;
    const width = Math.round(w * dpr), height = Math.round(h * dpr);
    if (width === canvas.width && height === canvas.height && scale === pxScale && w === viewW && h === viewH) return;
    if (w !== viewW) { motion.length = 0; stroke = null; lastAngle = null; cursor.lastT = 0; }
    pxScale = scale; viewW = w; viewH = h;
    if (width !== canvas.width) canvas.width = width;
    if (height !== canvas.height) canvas.height = height;
    canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
    pokeLoop();
  }
  window.addEventListener('resize', resize);

  function drawPeekLens(catOpacity) {
    const scale = viewW / S.W;
    const core = Math.min(62 * scale, 56 * Math.pow(scale, 0.7)) / scale;
    const outer = Math.min(118, core + 52 * Math.pow(scale, -0.2));
    const oval = 0.74;

    ctx.save();
    ctx.translate(lens.x, lens.y);
    ctx.scale(1, oval);
    const mask = ctx.createRadialGradient(0, 0, core * lens.size, 0, 0, outer * lens.size);
    for (let i = 0; i <= 24; i++) {
      const u = i / 24;
      const kept = S.lerp(0.08, catOpacity, u * u * (3 - 2 * u));
      mask.addColorStop(u, `rgba(0,0,0,${1 - kept})`);
    }
    ctx.globalCompositeOperation = 'destination-out';
    ctx.globalAlpha = fadeAmt;
    ctx.fillStyle = mask;
    ctx.fillRect(-lens.x - 1, -lens.y / oval - 1, canvas.width / pxScale + 2, canvas.height / (pxScale * oval) + 2);
    ctx.restore();
  }

  function render() {
    const th = KB.THEMES[settings.kbTheme] || KB.THEMES.latte;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(pxScale, 0, 0, pxScale, 0, 0);
    S.setCat(catSkin());
    const opts = { showMouse: settings.showMouse, base: '../../' };
    const style = fadeAmt > 0.001 ? PEEK_STYLES[settings.peekStyle] : null;
    let R;
    if (style) {
      // The lens also fades the desk. Compensate so it lands at the style's desk opacity outside it.
      const catAlpha = style === PEEK_STYLES.cozy ? S.lerp(style.cat, 0.55, S.clamp(dipScale() - 1, 0, 1)) : style.cat;
      const deskAlpha = S.lerp(1, style.desk, fadeAmt) / S.lerp(1, catAlpha, fadeAmt);
      const water = fx.prop?.kind === 'water';
      R = S.drawFadedWorld(ctx, st, th, opts, fx, deskAlpha, !water);
      drawPeekLens(catAlpha);
      if (water) fx.drawProp(ctx, st);
    } else {
      R = S.drawWorld(ctx, st, th, opts);
    }
    const tn = now(); drawGift(ctx, tn, Math.min(0.1, tn - (drawGift.t || tn))); drawGift.t = tn;
    drawHand(ctx, R);
    if (!style) fx.draw(ctx, st, R);
  }

  // adaptive frame rate: full speed while something is happening, much less while idle/asleep
  let lastDraw = now(), hidden = false, forceFrame = false;
  let frameId = null, loopTimer = null;

  // wake the loop now; force = draw on the next vsync even if the frame interval has not passed yet
  function pokeLoop(force = true) {
    if (hidden) return;
    if (force) forceFrame = true;
    clearTimeout(loopTimer); loopTimer = null;
    if (frameId === null) frameId = requestAnimationFrame(frame);
  }
  document.addEventListener('visibilitychange', () => {
    if (!ctrl) return;
    ctrl = false; cancelCtrl();
    if (hoverFadeMode() === 'peek') updateHover();
  });
  paw.on('visible', (v) => {
    hidden = !v; lastDraw = now();
    releaseAll(); pointerDown = null; st.held = false;
    hasCursor = ctrl = pointerHeld = desktopPress = false;
    secondaryPointer = null; resetFade();
    if (!v) { purring = false; A.purr(false); petAccum = 0; st.kbWaves.length = 0; fx.clearClipOrb(); if (fishCatch) { fishCatch.p.life = 0; fishCatch = null; st.catching = false; } }
    updateHover(); // main re-armed click-through; the next cursor sample re-evaluates hover
    if (v === true) pokeLoop();
    else {
      clearTimeout(loopTimer); loopTimer = null;
      if (frameId !== null) cancelAnimationFrame(frameId);
      frameId = null;
    }
  });

  function coverMoving(t) {
    // Wake one idle interval before a peek.
    return t - coverChangedAt < LIFT_END || coverRising && coverPhase < COVER_END || !coverRising && coverPhase > 0 ||
      !coverPhase && st.coverBlink > 0 || t >= nextCoverPeek - 1 / 24;
  }
  function frameInterval(t) {
    // 60 fps only while something is really moving (typing, petting, fish, drag); eyes following the
    // cursor look fine at 40; idle breathing/tail at 24; asleep 10 - keeps the GPU cost of the transparent window low
    const action = coverMoving(t) || fadeAmt !== fadeTarget || lensMoving() || t - HAND.t0 < HAND.dur || t - lastPawT < 1.2 || t - lastMouseUse < 0.3 && st.mouse.gripped || fx.parts.some((p) => p.type !== 'z') || fx.caps.length || st.kbWaves.length || fx.clipOrbMoving() || devQueue.length || pointerDown || st.held || fishCatch
      || st.paws.some((p) => Math.abs(p.vx) + Math.abs(p.vy) + Math.abs(p.vz) > 25); // a paw still swinging (e.g. back from the mouse) must not stutter
    const lively = t - cursor.moved < 1.2 || !covering() && t - lastInput < 3;
    return action ? 1 / 60 : lively ? 1 / 40 : st.sleeping ? 1 / 10 : 1 / 24;
  }

  function frame(timestamp) {
    frameId = null;
    if (hidden) return;
    const t = Math.max(lastDraw, timestamp / 1000);
    let interval = frameInterval(t);
    // Sample the cover clock once per 60 Hz tick, including on displays whose refresh is not a multiple of 60.
    const origin = t >= nextCoverPeek - 1 / 24 ? nextCoverPeek : coverStartedAt + (coverRising ? -coverFrom : coverFrom);
    const due = coverMoving(t) ? coverTick(t - origin) > coverTick(lastDraw - origin) : t - lastDraw >= interval - 0.003;
    if (forceFrame || due) {
      forceFrame = false;
      const dt = Math.min(0.1, t - lastDraw); lastDraw = t;
      try { update(dt, t); render(); } catch (err) { if (!frame.warned) { frame.warned = true; console.error('[frame]', err); } }
      interval = frameInterval(t);
    }
    if (hidden || frameId !== null || loopTimer !== null) return; // an input during the frame already queued the next one
    // Allow a few ms for the timer to wake before the next paint is due.
    const delay = (lastDraw + interval - now()) * 1000 - 9;
    if (interval > 1 / 60 && delay > 0) {
      loopTimer = setTimeout(() => {
        loopTimer = null;
        frameId = requestAnimationFrame(frame);
      }, delay);
    } else frameId = requestAnimationFrame(frame);
  }

  canvas.style.opacity = settings.opacity;
  resize();
  if (paw.invoke) paw.invoke('get-settings').then((s) => { if (s) applySettings(s, true); }).catch(() => {});

  // exposed for the preview/test harness
  const isPreview = location.pathname.endsWith('/preview.html');
  function queueStep(delay, fn) {
    devQueue.push({ at: now() + delay, fn });
    devQueue.sort((a, b) => a.at - b.at);
    pokeLoop();
  }
  function devTap(name, at = 0, hold = 0.07) {
    queueStep(at, () => onInput({ t: 'kd', name }));
    queueStep(at + hold, () => onInput({ t: 'ku', name }));
  }
  function devSoft(at = 0, hold = 0.06) {
    queueStep(at, () => onInput({ t: 'kd', name: 'Hidden', soft: true }));
    queueStep(at + hold, () => onInput({ t: 'ku', name: 'Hidden', soft: true }));
  }
  function devChord(mod, keys, spacing = 0.14) {
    queueStep(0, () => onInput({ t: 'kd', name: mod }));
    keys.forEach((k, idx) => devTap(k, 0.04 + idx * spacing, 0.06));
    queueStep(0.08 + keys.length * spacing, () => onInput({ t: 'ku', name: mod }));
  }
  function triggerSpecial(kind) {
    if (!isPreview) return;
    if (devQueue.length) { devQueue.length = 0; releaseAll(); }
    if (kind === 'enter') devTap('Enter');
    else if (kind === 'bksp1') devTap('Backspace');
    else if (kind === 'bksp4') [0, 0.12, 0.24, 0.36].forEach((d) => devTap('Backspace', d, 0.05));
    else if (kind === 'bksp7') for (let i = 0; i < 7; i++) devTap('Backspace', i * 0.09, 0.04);
    else if (kind === 'space') devTap('Space');
    else if (kind === 'copy') devChord('Ctrl', ['C']);
    else if (kind === 'paste') devChord('Ctrl', ['V']);
    else if (kind === 'stamp') devChord('Ctrl', ['V', 'V', 'V', 'V'], 0.15);
    else if (kind === 'undo') devChord('Ctrl', ['Z']);
    else if (kind === 'undo3') devChord('Ctrl', ['Z', 'Z', 'Z'], 0.22);
    else if (kind === 'tab') devTap('Tab');
    else if (kind === 'arrows') ['ArrowLeft', 'ArrowLeft', 'ArrowLeft', 'ArrowRight', 'ArrowRight', 'ArrowUp', 'ArrowDown'].forEach((k, i) => devTap(k, i * 0.14, 0.06));
    else if (kind === 'save') devChord('Ctrl', ['S']);
    else if (kind === 'flow1' || kind === 'flow2' || kind === 'flow3') {
      const targetKpm = kind === 'flow1' ? 100 : kind === 'flow2' ? 190 : 280;
      kpmOverride = targetKpm; kpm = targetKpm; flowCooled = false;
      const seq = 'ASDFJKLQWE';
      for (let i = 0; i < 10; i++) devTap(seq[i], i * 0.1, 0.05);
    } else if (kind === 'cooldown') {
      kpmOverride = 210; kpm = 210; st.flow = 0.72; peakFlow = 0.72; flowCooled = false;
      devTap('F', 0, 0.06);
    } else if (kind === 'streamStamps' || kind === 'streamMeow') {
      settings.keycapStyle = kind === 'streamMeow' ? 'meow' : 'icons';
      const gaps = [0, 0.5, 0.98, 1.18, 1.36, 1.54, 1.72, 1.9, 2.02, 2.12, 2.22, 2.32, 2.42, 2.52];
      gaps.forEach((d, idx) => (idx === 7 ? devTap('Space', d, 0.06) : devSoft(d, 0.06)));
      devTap('Enter', 2.7, 0.07);
    }
    pokeLoop();
  }
  if (isPreview && paw.emit) {
    const panel = document.getElementById('panel');
    const anchor = panel.querySelector('p');
    for (const on of [true, false]) {
      const button = document.createElement('button');
      button.textContent = on ? 'Private on' : 'Private off';
      button.onclick = () => paw.emit('private-input', { on });
      panel.insertBefore(button, anchor);
    }
    const h = document.createElement('h4');
    h.textContent = 'Special / Flow';
    panel.insertBefore(h, anchor);
    for (const [id, label] of [
      ['enter', 'Enter'], ['bksp1', 'Bksp×1'], ['bksp4', 'Bksp×4'], ['bksp7', 'Bksp×7'],
      ['space', 'Space'], ['copy', 'Ctrl+C'], ['paste', 'Ctrl+V'], ['stamp', 'Ctrl+V×4'],
      ['undo', 'Ctrl+Z'], ['undo3', 'Ctrl+Z×3'], ['tab', 'Tab'], ['arrows', 'Arrows'],
      ['save', 'Ctrl+S'], ['flow1', 'Flow L1'], ['flow2', 'Flow L2'], ['flow3', 'Flow L3'], ['cooldown', 'Cool-down'],
      ['streamStamps', 'Stream stamps'], ['streamMeow', 'Stream meow'],
    ]) {
      const button = document.createElement('button');
      button.textContent = label;
      button.onclick = () => triggerSpecial(id);
      panel.insertBefore(button, anchor);
    }
  }
  if (isPreview) window.__paw = {
    st, fx, T, pressKey, releaseKey, clickAt, feed, greet, water, soul, bye, wiggle, hiss, huh, onInput,
    trigger: triggerSpecial,
    syncDayKeys, milestone: ms,
    setIdle: (s) => { lastInput = now() - s; },
    setKpm: (v) => { kpmOverride = v; kpm = v; if (v > 0) { lastKeyT = now(); flowCooled = false; } },
    setTired: (v) => { tiredOverride = v; },
    groom: () => { T.groom = now() + GROOM_DURATION; }, loaf: () => { lastInput = now() - 25; },
    moyu: () => { const fp = S.keyPoint(0.12, 0.22); fx.setProp('fish', 50, fp.x, fp.y); lastInput = now() - 50; },
    hunt: () => { huntPhase = 1; huntT = now(); cursor.x = 40; cursor.y = 150; },
    tick: (dt) => { update(dt); render(); }, // test harness: advance the simulation by hand
    render: () => render(), // test harness: redraw without advancing
    get settings() { return settings; },
  };
})();
