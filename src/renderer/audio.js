/* PawDesk - sounds: real recorded meows and purr (CC0, assets/sounds - see README), small effects synthesized with WebAudio
 * SPDX-License-Identifier: GPL-3.0-only */
(function (root) {
  let ac = null, master = null, purrNode = null;
  const opts = { volume: 0.6, meow: true, keys: false };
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

  const Audio = {
    configure(s) {
      const wasMuted = opts.volume <= 0;
      opts.volume = Math.max(0, s.volume); opts.meow = s.soundMeow; opts.keys = s.soundKeys;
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
    key(accent) {
      if (!opts.keys || opts.volume <= 0) return;
      const a = ctx(0.07);
      const t = a.currentTime;
      const src = a.createBufferSource(); src.buffer = noiseBuffer(a);
      const bp = a.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = (accent ? 1800 : 3200) + Math.random() * 900; bp.Q.value = 3;
      const g = a.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35, t + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
      src.connect(bp).connect(g).connect(master); src.start(t, Math.random() * 0.1, 0.07);
      // low "thock"
      const o = a.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(accent ? 160 : 210, t); o.frequency.exponentialRampToValueAtTime(90, t + 0.05);
      const og = a.createGain(); og.gain.setValueAtTime(0.18, t); og.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
      o.connect(og).connect(master); o.start(t); o.stop(t + 0.07);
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
