/* PawDesk - sounds: real recorded meows and purr (CC0, assets/sounds - see README), small effects synthesized with WebAudio
 * SPDX-License-Identifier: GPL-3.0-only */
(function (root) {
  let ac = null, master = null, purrNode = null;
  const opts = { volume: 0.6, meow: true, keys: false, keySound: 'clicky' };
  const activeClips = new Set();
  let idleTimer = null, effectEnd = 0, suspending = false;

  function scheduleSuspend() {
    clearTimeout(idleTimer); idleTimer = null;
    if (!ac || activeClips.size || (purrEl && !purrEl.paused)) return;
    idleTimer = setTimeout(() => {
      idleTimer = null;
      if (ac.state !== 'running') return;
      suspending = true;
      ac.suspend().catch(() => {}).finally(() => { suspending = false; });
    }, 5000 + Math.max(0, effectEnd - ac.currentTime) * 1000);
  }

  function ctx(duration) {
    if (!ac) {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      master = ac.createGain(); master.gain.value = opts.volume; master.connect(ac.destination);
    }
    if (suspending || ac.state === 'suspended') ac.resume().catch(() => {});
    effectEnd = Math.max(effectEnd, ac.currentTime + duration);
    scheduleSuspend();
    return ac;
  }
  function noiseBuffer(a) {
    if (nb) return nb;
    const b = a.createBuffer(1, a.sampleRate, a.sampleRate);
    const d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return (nb = b);
  }
  let nb = null;
  const base = '../../assets/sounds/';
  const pool = {};
  let lastMeow = 0, purrEl = null, purrWant = 0, purrFade = null, purrRequested = false;
  function clip(name) { // a few preloaded elements per sound so overlapping plays work
    const list = pool[name] || (pool[name] = []);
    const free = list.find((e) => e.paused || e.ended);
    if (free) { free.currentTime = 0; return free; }
    const el = new window.Audio(base + name + '.ogg'); el.preload = 'auto';
    if (list.length < 4) list.push(el);
    return el;
  }

  // key clicks: real clicky-switch recordings (CC0, assets/sounds/keys - see README), loaded once on first use
  const KEY_TAKES = 9;
  let keyBank = null, keyLoading = null, freeKeyVoices = null;

  function loadKeyBank(a) {
    const take = (name) => fetch(base + 'keys/' + name + '.wav')
      .then((r) => r.arrayBuffer()).then((b) => a.decodeAudioData(b));
    const takes = (kind) => Promise.all(Array.from({ length: KEY_TAKES }, (_, i) => take(kind + (i + 1))));
    keyLoading = Promise.all([takes('down'), takes('up')])
      .then(([down, up]) => { keyBank = { down, up }; })
      .catch(() => { keyLoading = null; }); // try again on a later key
  }

  function createKeyVoices(a) {
    const bus = a.createGain(); bus.gain.value = 0.75; bus.connect(master);
    return Array.from({ length: 8 }, () => {
      const gain = a.createGain(); gain.connect(bus);
      return gain;
    });
  }

  // space and enter sound a touch deeper and fuller than letter keys; backspace slightly crisper
  const KEY_VOICING = {
    down: { set: 'down', rate: 1, gain: 1 },
    up: { set: 'up', rate: 1, gain: 1 },
    spaceDown: { set: 'down', rate: 0.86, gain: 1.1 },
    spaceUp: { set: 'up', rate: 0.88, gain: 1.1 },
    enterDown: { set: 'down', rate: 0.92, gain: 1.05 },
    bkspDown: { set: 'down', rate: 1.12, gain: 0.82 },
  };
  const SPECIAL_COOL = { enter: 600, copy: 500, paste: 400, undo: 800, tab: 300, save: 1000 };
  const lastSpecial = {};

  function playSpecial(kind) {
    if (!opts.keys || opts.volume <= 0) return;
    if (kind === 'enter' && opts.keySound === 'piano') return; // the paw piano answers Enter with its own resolution
    const cool = SPECIAL_COOL[kind];
    if (!cool) return;
    const now = performance.now();
    if (now - (lastSpecial[kind] || 0) < cool) return;
    lastSpecial[kind] = now;
    // a little lookahead so the short attack is never cut by the audio thread
    const a = ctx(kind === 'save' ? 0.2 : 0.12), t = a.currentTime + 0.005;
    const o = a.createOscillator(), g = a.createGain();
    g.gain.value = 0.0001;
    o.onended = () => { o.disconnect(); g.disconnect(); };
    o.connect(g).connect(master);
    if (kind === 'enter') {
      o.type = 'sine';
      o.frequency.setValueAtTime(740, t); o.frequency.exponentialRampToValueAtTime(880, t + 0.06);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.075, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
      o.start(t); o.stop(t + 0.095);
    } else if (kind === 'copy') {
      o.type = 'sine';
      o.frequency.setValueAtTime(780, t); o.frequency.exponentialRampToValueAtTime(1180, t + 0.065);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.07, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
      o.start(t); o.stop(t + 0.085);
    } else if (kind === 'paste') {
      o.type = 'triangle';
      o.frequency.setValueAtTime(240, t); o.frequency.exponentialRampToValueAtTime(110, t + 0.055);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.095, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.068);
      o.start(t); o.stop(t + 0.072);
    } else if (kind === 'undo') {
      o.type = 'sine';
      o.frequency.setValueAtTime(680, t); o.frequency.exponentialRampToValueAtTime(330, t + 0.085);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.075, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.095);
      o.start(t); o.stop(t + 0.1);
    } else if (kind === 'tab') {
      o.type = 'triangle';
      o.frequency.setValueAtTime(960, t); o.frequency.exponentialRampToValueAtTime(1320, t + 0.038);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.055, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.048);
      o.start(t); o.stop(t + 0.052);
    } else if (kind === 'save') {
      o.type = 'sine';
      o.frequency.setValueAtTime(660, t); o.frequency.setValueAtTime(660, t + 0.045); o.frequency.exponentialRampToValueAtTime(880, t + 0.06); // a quick glide, not a jump
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.065, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
      o.start(t); o.stop(t + 0.185);
    }
  }

  function playKey(kind) {
    if (!opts.keys || opts.volume <= 0 || freeKeyVoices?.length === 0) return;
    const a = ctx(0.2);
    if (!keyBank) { if (!keyLoading) loadKeyBank(a); return; }
    if (!freeKeyVoices) freeKeyVoices = createKeyVoices(a);
    const voice = freeKeyVoices.pop(), v = KEY_VOICING[kind];
    const src = a.createBufferSource(), takes = keyBank[v.set];
    src.buffer = takes[Math.floor(Math.random() * takes.length)];
    src.playbackRate.value = v.rate * (0.98 + Math.random() * 0.04);
    voice.gain.value = v.gain * (0.9 + Math.random() * 0.15);
    src.onended = () => { src.disconnect(); freeKeyVoices.push(voice); };
    src.connect(voice); src.start();
  }

  // Paw piano: soft, short, warm notes synthesized from a pentatonic scale (C D E G A over two octaves). The melody is
  // a gentle random walk that never looks at which key was pressed, so it says nothing about what is typed.
  const PIANO_SCALE = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25, 783.99, 880.0];
  const PIANO_VOICES = 6; // like the clicky voices, a fast burst drops notes instead of piling them up
  let pianoBus = null, pianoActive = 0, pianoStep = 4;

  function pianoWalk() {
    // mostly neighbours, now and then a skip or a repeat; leans back toward the middle and bounces off both ends
    const up = 0.5 + (4.5 - pianoStep) * 0.06;
    const r = Math.random(), size = r < 0.62 ? 1 : r < 0.86 ? 2 : r < 0.94 ? 3 : 0;
    let next = pianoStep + (Math.random() < up ? size : -size);
    if (next < 0 || next > 9) next = pianoStep + (next > 9 ? -size : size);
    return (pianoStep = Math.max(0, Math.min(9, next)));
  }

  function pianoNote(a, freq, t, vel, dur) {
    if (!pianoBus) {
      pianoBus = a.createBiquadFilter(); pianoBus.type = 'lowpass'; pianoBus.frequency.value = 2800; pianoBus.Q.value = 0.4;
      pianoBus.connect(master);
    }
    const o = a.createOscillator(), o2 = a.createOscillator(), g = a.createGain(), g2 = a.createGain();
    const drift = 1 + (Math.random() - 0.5) * 0.006; // a few cents of life
    o.frequency.value = freq * drift; o2.frequency.value = freq * 2 * drift;
    g2.gain.value = 0.26; // a soft second partial: warm and a little wooden
    const peak = 0.21 * vel;
    // short attack and a release that ends exactly at silence: no clicks, no pops
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.012);
    g.gain.exponentialRampToValueAtTime(peak * 0.4, t + 0.14);
    g.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(g); o2.connect(g2); g2.connect(g); g.connect(pianoBus);
    pianoActive++;
    o.onended = () => { pianoActive--; o.disconnect(); o2.disconnect(); g2.disconnect(); g.disconnect(); };
    o.start(t); o2.start(t);
    o.stop(t + dur + 0.02); o2.stop(t + dur + 0.02);
  }

  function playPiano(kind) {
    if (!opts.keys || opts.volume <= 0 || pianoActive >= PIANO_VOICES) return;
    const a = ctx(0.8), t = a.currentTime + 0.005;
    // while the context wakes up its clock stands still: queue one note, never a chord of every key pressed meanwhile
    if (a.state !== 'running' && pianoActive) return;
    const vel = (0.88 + Math.random() * 0.12) / (1 + pianoActive * 0.2); // a busy burst gets quieter, not louder
    if (kind === 'spaceDown') { // a low, round note under the melody
      pianoNote(a, PIANO_SCALE[pianoStep % 5] / 2, t, vel * 1.05, 0.55);
    } else if (kind === 'enterDown') { // a small resolution: lean in from above, settle on the nearest C
      const home = pianoStep <= 2 ? 0 : 5;
      pianoNote(a, PIANO_SCALE[home + (Math.random() < 0.5 ? 1 : 2)], t, vel * 0.9, 0.26);
      if (pianoActive < PIANO_VOICES) pianoNote(a, PIANO_SCALE[home], t + 0.1, vel, 0.6);
      pianoStep = home;
    } else {
      pianoNote(a, PIANO_SCALE[pianoWalk()], t, vel, 0.42);
    }
  }

  const Audio = {
    configure(s) {
      const wasMuted = opts.volume <= 0;
      opts.volume = Math.max(0, s.volume); opts.meow = s.soundMeow; opts.keys = s.soundKeys;
      opts.keySound = s.keySound === 'piano' ? 'piano' : 'clicky';
      if (opts.keys && opts.keySound === 'clicky' && !keyBank && !keyLoading && opts.volume > 0) loadKeyBank(ctx(0)); // ready before the first key
      if (master) master.gain.value = opts.volume;
      if (opts.volume <= 0) {
        if (wasMuted) return;
        for (const el of activeClips) el.pause();
        activeClips.clear();
        if (purrEl) {
          clearInterval(purrFade); purrFade = null;
          purrWant = 0; purrEl.volume = 0; purrEl.pause();
        }
        scheduleSuspend();
      } else if (!opts.meow) this.purr(false);
      else if (wasMuted && purrRequested) this.purr(true);
      else if (purrWant > 0) { purrWant = Math.min(1, opts.volume * 0.55); purrEl.volume = purrWant; }
    },
    key(kind) {
      if (opts.keySound === 'piano') { playPiano(kind); return; }
      playKey(kind === 'spaceDown' || kind === 'enterDown' || kind === 'bkspDown' ? kind : 'down');
    },
    keyUp(kind) {
      if (opts.keySound === 'piano') return; // notes sound on press only
      playKey(kind === 'spaceUp' ? kind : 'up');
    },
    special(kind) {
      playSpecial(kind);
    },
    // real kitten meows (CC0 recordings); each play is pitched a little differently so it never sounds canned
    meow(kind = 'normal') {
      if (!opts.meow || opts.volume <= 0) return;
      const t = performance.now();
      if (t - lastMeow < 220) return;                  // no machine-gun meows
      lastMeow = t;
      const name = kind === 'short' ? (Math.random() < 0.5 ? 'mew1' : 'meow1') : 'meow1';
      const el = clip(name);
      el.preservesPitch = false;
      el.playbackRate = (kind === 'long' ? 0.86 : kind === 'short' ? 1.1 : 1) * (0.94 + Math.random() * 0.14);
      el.volume = Math.min(1, opts.volume * 0.75);
      const done = () => { activeClips.delete(el); scheduleSuspend(); };
      el.onended = el.onerror = done;
      activeClips.add(el);
      scheduleSuspend();
      el.play().catch(done);
    },
    // a real purr loop that fades in and out softly
    purr(on) {
      purrRequested = on;
      if (opts.volume <= 0 || (on ? !opts.meow : !purrEl)) return;
      if (!purrEl) { purrEl = new window.Audio(base + 'purr.ogg'); purrEl.loop = true; purrEl.volume = 0; }
      purrWant = on ? Math.min(1, opts.volume * 0.55) : 0;
      if (on && purrEl.paused) {
        purrEl.play().catch(scheduleSuspend);
        scheduleSuspend();
      }
      if (!purrFade) purrFade = setInterval(() => {
        const v = purrEl.volume + (purrWant - purrEl.volume) * 0.18;
        purrEl.volume = Math.max(0, Math.min(1, Math.abs(v - purrWant) < 0.01 ? purrWant : v));
        if (purrEl.volume === purrWant) {
          clearInterval(purrFade); purrFade = null;
          if (!purrWant) { purrEl.pause(); scheduleSuspend(); }
        }
      }, 40);
    },
    squeak() {
      if (!opts.meow || opts.volume <= 0) return;
      const a = ctx(0.13); const t = a.currentTime;
      const o = a.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(1500, t); o.frequency.exponentialRampToValueAtTime(2600, t + 0.08);
      const g = a.createGain(); g.gain.setValueAtTime(0.2, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
      o.connect(g).connect(master); o.start(t); o.stop(t + 0.13);
    },
    chomp() {
      if (!opts.meow || opts.volume <= 0) return;
      const a = ctx(0.1); const t = a.currentTime;
      const src = a.createBufferSource(); src.buffer = noiseBuffer(a);
      const lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
      const g = a.createGain(); g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
      src.connect(lp).connect(g).connect(master); src.start(t, 0, 0.1);
    },
    hiss() {
      if (!opts.meow || opts.volume <= 0) return;
      const a = ctx(0.95); const t = a.currentTime;
      const src = a.createBufferSource(); src.buffer = noiseBuffer(a);
      const hp = a.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2500;
      const g = a.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 0.08); g.gain.setValueAtTime(0.5, t + 0.5); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
      src.connect(hp).connect(g).connect(master); src.start(t, Math.random() * 0.05); src.stop(t + 0.95);
    },
    pop() {
      if (!opts.meow || opts.volume <= 0) return;
      const a = ctx(0.11); const t = a.currentTime;
      const o = a.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(380 + Math.random() * 60, t); o.frequency.exponentialRampToValueAtTime(900, t + 0.025); o.frequency.exponentialRampToValueAtTime(260, t + 0.08);
      const g = a.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.45, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
      o.connect(g).connect(master); o.start(t); o.stop(t + 0.11);
    },
  };
  root.PawAudio = Audio;
})(typeof window !== 'undefined' ? window : globalThis);
