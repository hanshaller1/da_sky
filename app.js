/* DA SKY – Bedienoberfläche, Audio-Routing, Live-Input, MIDI, Presets */
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* Speicher nicht verfügbar */ } },
  };

  // ---------- Formatierung ----------
  const fmtS = (s) => s < 1 ? `${Math.round(s * 1000)} ms` : `${s.toFixed(s < 10 ? 2 : 1)} s`;
  const pct = (v) => `${Math.round(v * 100)} %`;
  const bip = (v) => { const x = Math.round((v - 0.5) * 20); return x > 0 ? `+${x}` : `${x}`; };
  const pick = (list) => (v) => list[Math.min(list.length - 1, Math.floor(v * list.length))];

  // ---------- Maschinen ----------
  // decay: [min, max] Sekunden (bei Inverse: Gate-Zeit); p1/p2: Name + Formatierung
  const MACHINES = [
    { name: 'Room', desc: 'Natürlicher Raum, von Kabine bis Studio', decay: [0.2, 4], p1: ['Größe', pct], p2: ['Early Ref.', pct],
      def: { decay: 0.45, predelay: 0.1, mix: 0.35, tone: 0.5, p1: 0.5, p2: 0.6, mod: 0.2 } },
    { name: 'Hall', desc: 'Großer Konzertsaal mit frühen Reflexionen', decay: [0.6, 12], p1: ['Größe', pct], p2: ['Early Ref.', pct],
      def: { decay: 0.5, predelay: 0.25, mix: 0.38, tone: 0.48, p1: 0.6, p2: 0.4, mod: 0.35 } },
    { name: 'Plate', desc: 'Dichte, helle Studio-Platte', decay: [0.4, 8], p1: ['Diffusion', pct], p2: ['Plattengröße', pct],
      def: { decay: 0.5, predelay: 0.2, mix: 0.35, tone: 0.6, p1: 0.7, p2: 0.5, mod: 0.25 } },
    { name: 'Spring', desc: 'Federhall mit Chirp und Drip', decay: [0.4, 6], p1: ['Dwell', pct], p2: ['Federn', pick(['1 Feder', '2 Federn', '3 Federn'])],
      def: { decay: 0.45, predelay: 0, mix: 0.35, tone: 0.55, p1: 0.45, p2: 0.9, mod: 0.2 } },
    { name: 'Swell', desc: 'Automatisches Einblenden jeder Note', decay: [0.6, 12], p1: ['Anstieg', (v) => fmtS(0.06 + 2.9 * v * v)], p2: ['Modus', pick(['Nur Hall', 'Hall + Dry'])],
      def: { decay: 0.55, predelay: 0.1, mix: 0.5, tone: 0.5, p1: 0.5, p2: 0.2, mod: 0.4 } },
    { name: 'Bloom', desc: 'Hall, der langsam aufblüht', decay: [0.8, 16], p1: ['Länge', pct], p2: ['Feedback', pct],
      def: { decay: 0.55, predelay: 0.1, mix: 0.45, tone: 0.5, p1: 0.55, p2: 0.5, mod: 0.4 } },
    { name: 'Nebula', desc: 'Riesige, diffuse Ambient-Wolke', decay: [1, 30], p1: ['Diffusion', pct], p2: ['Drift', pct],
      def: { decay: 0.55, predelay: 0.15, mix: 0.5, tone: 0.45, p1: 0.75, p2: 0.4, mod: 0.45 } },
    { name: 'Choir', desc: 'Hall mit singenden Vokal-Formanten', decay: [0.8, 14], p1: ['Vokal', (v) => { const n = 'AEIOU'; const x = v * 4; const i = Math.min(3, Math.floor(x)); return x - i < 0.15 ? n[i] : x - i > 0.85 ? n[i + 1] : `${n[i]}→${n[i + 1]}`; }], p2: ['Chor-Anteil', pct],
      def: { decay: 0.5, predelay: 0.15, mix: 0.45, tone: 0.5, p1: 0.0, p2: 0.6, mod: 0.5 } },
    { name: 'Shimmer', desc: 'Pitch-Shift in der Rückkopplung', decay: [1, 30], p1: ['Shimmer', pct], p2: ['Intervall', pick(['+1 Oktave', '+Quinte', '+Quarte', '+Okt +Quinte', '+2 Oktaven', '−1 Oktave', '±1 Oktave'])],
      def: { decay: 0.5, predelay: 0.15, mix: 0.45, tone: 0.5, p1: 0.5, p2: 0.0, mod: 0.35 } },
    { name: 'Echoverb', desc: 'Dreikopf-Bandecho in den Hall', decay: [0.5, 10], p1: ['Echo-Zeit', (v) => `${Math.round(60 + 540 * v)} ms`], p2: ['Echo-Feedb.', pct],
      def: { decay: 0.45, predelay: 0, mix: 0.4, tone: 0.45, p1: 0.45, p2: 0.4, mod: 0.45 } },
    { name: 'Inverse', desc: 'Reverse, Gate und Swoosh', decay: [0.08, 1.5], decayLabel: 'Gate', p1: ['Form', pick(['Reverse', 'Gate', 'Swoosh'])], p2: ['Diffusion', pct],
      def: { decay: 0.6, predelay: 0, mix: 0.45, tone: 0.55, p1: 0.0, p2: 0.6, mod: 0.15 } },
    { name: 'Early', desc: 'Nur frühe Reflexionen, für Ortung und Tiefe', decay: [0.1, 1.5], p1: ['Raumgröße', pct], p2: ['Breite', pct],
      def: { decay: 0.4, predelay: 0, mix: 0.35, tone: 0.5, p1: 0.5, p2: 0.7, mod: 0.1 } },
  ];

  const MAIN = ['decay', 'predelay', 'mix', 'tone', 'p1', 'p2', 'mod'];
  const ADV = ['lowEnd', 'lowCut', 'highCut', 'width', 'output'];
  const ADV_DEF = { lowEnd: 0.5, lowCut: 0.18, highCut: 0.85, width: 0.667, output: 0.5 };

  const lowCutHz = (v) => 20 * Math.pow(20, v);
  const highCutHz = (v) => 1500 * Math.pow(13.33, v);
  const outDb = (v) => (v - 0.5) * 24;
  const rtOf = (m, v) => MACHINES[m].decay[0] * Math.pow(MACHINES[m].decay[1] / MACHINES[m].decay[0], v);
  const predelayMs = (v) => 500 * v * v;

  function knobDef(key) {
    const m = state.machine, M = MACHINES[m];
    switch (key) {
      case 'decay': return { label: M.decayLabel || 'Decay', fmt: (v) => fmtS(rtOf(m, v)) };
      case 'predelay': return { label: 'Pre-Delay', fmt: (v) => `${Math.round(predelayMs(v))} ms` };
      case 'mix': return { label: 'Mix', fmt: pct };
      case 'tone': return { label: 'Tone', fmt: bip };
      case 'p1': return { label: M.p1[0], fmt: M.p1[1], param: true };
      case 'p2': return { label: M.p2[0], fmt: M.p2[1], param: true };
      case 'mod': return { label: 'Mod', fmt: pct };
      case 'lowEnd': return { label: 'Low End', fmt: bip };
      case 'lowCut': return { label: 'Low Cut', fmt: (v) => `${Math.round(lowCutHz(v))} Hz` };
      case 'highCut': return { label: 'High Cut', fmt: (v) => { const h = highCutHz(v); return h >= 1000 ? `${(h / 1000).toFixed(1)} kHz` : `${Math.round(h)} Hz`; } };
      case 'width': return { label: 'Breite', fmt: (v) => `${Math.round(v * 150)} %` };
      case 'output': return { label: 'Output', fmt: (v) => { const d = outDb(v); return `${d > 0 ? '+' : ''}${d.toFixed(1)} dB`; } };
    }
    return { label: key, fmt: pct };
  }

  // ---------- Werks-Presets ----------
  const P = (name, machine, o, adv) => ({ name, machine, params: Object.assign({}, MACHINES[machine].def, o), adv: Object.assign({}, ADV_DEF, adv || {}) });
  const FACTORY = [
    P('Kathedrale', 1, { decay: 0.78, predelay: 0.35, mix: 0.42, tone: 0.42, p1: 0.95, p2: 0.45, mod: 0.35 }, { lowEnd: 0.6 }),
    P('Studio Room', 0, { decay: 0.4, predelay: 0.08, mix: 0.3, p1: 0.45, p2: 0.7 }),
    P('Goldplatte', 2, { decay: 0.55, predelay: 0.22, mix: 0.35, tone: 0.62, p1: 0.75 }, { lowEnd: 0.4, lowCut: 0.3 }),
    P('Vocal Plate', 2, { decay: 0.4, predelay: 0.3, mix: 0.3, tone: 0.66, p1: 0.65, p2: 0.35 }, { lowCut: 0.38 }),
    P('Surf Spring', 3, { decay: 0.55, mix: 0.45, tone: 0.6, p1: 0.75, p2: 0.95 }),
    P('Ambient Swell', 4, { decay: 0.62, predelay: 0.15, mix: 0.55, p1: 0.55, p2: 0.8, mod: 0.5 }),
    P('Morgenblüte', 5, { decay: 0.62, predelay: 0.1, mix: 0.5, tone: 0.5, p1: 0.7, p2: 0.65, mod: 0.45 }),
    P('Nebelbank', 6, { decay: 0.6, predelay: 0.2, mix: 0.55, tone: 0.4, p1: 0.8, p2: 0.55, mod: 0.5 }, { lowCut: 0.3 }),
    P('Engelschor', 7, { decay: 0.6, predelay: 0.2, mix: 0.5, p1: 0.0, p2: 0.75, mod: 0.6 }),
    P('Sternenstaub', 8, { decay: 0.6, predelay: 0.2, mix: 0.5, tone: 0.5, p1: 0.55, p2: 0.0, mod: 0.35 }, { lowCut: 0.32 }),
    P('Quintenhimmel', 8, { decay: 0.55, predelay: 0.15, mix: 0.45, p1: 0.45, p2: 0.2, mod: 0.4 }, { lowCut: 0.3 }),
    P('Tape Space', 9, { decay: 0.5, mix: 0.42, tone: 0.42, p1: 0.5, p2: 0.5, mod: 0.6 }),
    P('Reverse Snare', 10, { decay: 0.62, mix: 0.6, p1: 0.0, p2: 0.7 }),
    P('Gated 80s', 10, { decay: 0.45, mix: 0.5, tone: 0.6, p1: 0.5, p2: 0.8 }),
    P('Kleine Kammer', 11, { decay: 0.35, mix: 0.35, p1: 0.35, p2: 0.8 }),
    P('Drone ∞', 6, { decay: 0.95, predelay: 0.3, mix: 0.65, tone: 0.38, p1: 0.85, p2: 0.8, mod: 0.6 }, { lowCut: 0.35, width: 0.9 }),
  ];

  // ---------- Zustand ----------
  const saved = store.get('dasky.state', null);
  const state = {
    machine: 1,
    params: Object.assign({}, MACHINES[1].def),
    adv: Object.assign({}, ADV_DEF),
    memory: {},
    killDry: false, trails: true, freeze: false, bypass: false,
    preset: 0, dirty: false, inGainDb: 0,
  };
  let userPresets = store.get('dasky.presets', []);
  if (!Array.isArray(userPresets)) userPresets = [];
  const allPresets = () => FACTORY.map((p) => ({ ...p, user: false })).concat(userPresets.map((p) => ({ ...p, user: true })));

  if (saved && typeof saved === 'object' && MACHINES[saved.machine]) {
    state.machine = saved.machine;
    Object.assign(state.params, saved.params || {});
    Object.assign(state.adv, saved.adv || {});
    state.memory = saved.memory || {};
    state.killDry = !!saved.killDry; state.trails = saved.trails !== false;
    state.preset = Number.isInteger(saved.preset) ? saved.preset : 0;
    state.dirty = !!saved.dirty;
    state.inGainDb = Number(saved.inGainDb) || 0;
  } else {
    applyPresetData(FACTORY[0]);
  }
  function persist() {
    store.set('dasky.state', {
      machine: state.machine, params: state.params, adv: state.adv, memory: state.memory,
      killDry: state.killDry, trails: state.trails, preset: state.preset, dirty: state.dirty, inGainDb: state.inGainDb,
    });
  }
  function applyPresetData(p) {
    state.machine = p.machine;
    state.params = Object.assign({}, MACHINES[p.machine].def, p.params);
    state.adv = Object.assign({}, ADV_DEF, p.adv || {});
  }

  // ---------- Audio ----------
  let ctx = null, node = null, inBus = null, analyser = null, outBus = null;
  let current = null; // {kind, stop()}
  const demoBuffers = {};
  let fileBuffer = null;

  function engineParams() {
    const m = state.machine, p = state.params, a = state.adv;
    return {
      machine: m, rt: rtOf(m, p.decay), predelayMs: predelayMs(p.predelay), mix: p.mix, tone: p.tone,
      p1: p.p1, p2: p.p2, mod: p.mod, lowEnd: a.lowEnd, lowCutHz: lowCutHz(a.lowCut), highCutHz: highCutHz(a.highCut),
      width: a.width * 1.5, outDb: outDb(a.output), killDry: state.killDry, trails: state.trails,
      freeze: state.freeze, bypass: state.bypass,
    };
  }
  let sendQueued = false;
  function sendParams() {
    persist();
    if (!node || sendQueued) return;
    sendQueued = true;
    requestAnimationFrame(() => { sendQueued = false; node.port.postMessage({ type: 'params', params: engineParams() }); });
  }

  async function loadWorklet(c) {
    const attempts = [];
    if (window.SKY_WORKLET_SRC) {
      attempts.push(() => c.audioWorklet.addModule(URL.createObjectURL(new Blob([window.SKY_WORKLET_SRC], { type: 'text/javascript' }))));
      attempts.push(() => c.audioWorklet.addModule('data:text/javascript;base64,' + btoa(unescape(encodeURIComponent(window.SKY_WORKLET_SRC)))));
    }
    attempts.push(() => c.audioWorklet.addModule('reverb-worklet.js'));
    attempts.push(async () => {
      const t = await (await fetch('reverb-worklet.js')).text();
      return c.audioWorklet.addModule(URL.createObjectURL(new Blob([t], { type: 'text/javascript' })));
    });
    let last;
    for (const a of attempts) { try { await a(); return; } catch (e) { last = e; } }
    throw last || new Error('AudioWorklet konnte nicht geladen werden');
  }

  async function ensureAudio() {
    if (ctx) { if (ctx.state !== 'running') await ctx.resume(); return true; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) { setRead('Dieser Browser unterstützt kein Web Audio.'); return false; }
    ctx = new AC({ latencyHint: 'interactive' });
    if (!ctx.audioWorklet) { setRead('AudioWorklet fehlt in diesem Browser. Bitte aktuelles Chrome, Edge, Firefox oder Safari nutzen.'); return false; }
    try {
      await loadWorklet(ctx);
    } catch (e) {
      setRead('Die Hall-Engine konnte nicht geladen werden. Seite über https:// oder einen lokalen Server öffnen.');
      console.error(e); ctx = null; return false;
    }
    node = new AudioWorkletNode(ctx, 'sky-reverb', {
      numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2],
      channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'speakers',
    });
    inBus = ctx.createGain();
    inBus.gain.value = Math.pow(10, state.inGainDb / 20);
    outBus = ctx.createGain();
    analyser = ctx.createAnalyser();
    analyser.fftSize = 4096; analyser.smoothingTimeConstant = 0.55;
    analyser.minDecibels = -100; analyser.maxDecibels = -20;
    inBus.connect(node); node.connect(outBus); outBus.connect(analyser); outBus.connect(ctx.destination);
    node.port.onmessage = (e) => { if (e.data && e.data.type === 'meter') onMeter(e.data); };
    node.port.postMessage({ type: 'params', params: engineParams() });
    if (ctx.state !== 'running') await ctx.resume();
    $('powerBtn').hidden = true;
    $('display').classList.remove('off');
    updateChips();
    return true;
  }

  function updateChips() {
    if (!ctx) return;
    const cr = $('chipRate');
    cr.textContent = `${(ctx.sampleRate / 1000).toFixed(1)} kHz · 32-Bit-Float`;
    cr.classList.add('live');
    const lat = (ctx.baseLatency || 0) + (ctx.outputLatency || 0);
    const cl = $('chipLat');
    if (lat > 0) { cl.hidden = false; cl.textContent = `Latenz ≈ ${Math.round(lat * 1000)} ms`; }
  }

  function stopCurrent() {
    if (current) { try { current.stop(); } catch (e) { /* bereits gestoppt */ } current = null; }
    setPlayButtons();
  }

  function playBuffer(buf, kind, loop) {
    stopCurrent();
    const src = ctx.createBufferSource();
    src.buffer = buf; src.loop = loop;
    src.connect(inBus);
    src.onended = () => { if (current && current.src === src) { current = null; setPlayButtons(); } };
    src.start();
    current = { kind, src, stop() { src.onended = null; src.stop(); src.disconnect(); } };
    setPlayButtons();
  }

  function setPlayButtons() {
    const set = (btn, playing, label) => {
      btn.classList.toggle('active', playing);
      btn.querySelector('.ico').textContent = playing ? '■' : '▶';
      btn.querySelector('span:last-child').textContent = playing ? 'Stopp' : label;
    };
    set($('demoPlay'), !!current && current.kind === 'demo', 'Abspielen');
    set($('filePlay'), !!current && current.kind === 'file', 'Abspielen');
    const live = !!current && current.kind === 'live';
    $('liveBtn').classList.toggle('active', live);
    $('liveBtn').querySelector('span:last-child').textContent = live ? 'Live-Input beenden' : 'Live-Input aktivieren';
  }

  // ---------- Demo-Synthese ----------
  function makeDemo(kind, sr) {
    const secs = { guitar: 9, keys: 8, drums: 7.5, snare: 3.5 }[kind];
    const len = Math.floor(secs * sr);
    const L = new Float32Array(len), R = new Float32Array(len);
    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 * 2 - 1; };
    const add = (buf, start, data, gain) => { const s = Math.floor(start * sr); for (let i = 0; i < data.length && s + i < len; i++) buf[s + i] += data[i] * gain; };

    const pluck = (f, dur, bright) => {
      const n = Math.floor(dur * sr), out = new Float32Array(n);
      const per = sr / f, N = Math.floor(per), frac = per - N;
      const dl = new Float32Array(N + 2);
      for (let i = 0; i < dl.length; i++) dl[i] = rnd() * 0.5;
      for (let k = 0; k < 3; k++) for (let i = 1; i < dl.length; i++) dl[i] = dl[i] * bright + dl[i - 1] * (1 - bright); // weicher Anschlag
      let idx = 0, prev = 0;
      for (let i = 0; i < n; i++) {
        const a = dl[idx], b = dl[(idx + 1) % dl.length];
        const v = a + (b - a) * frac;
        const y = 0.4985 * (v + prev); prev = v;
        dl[idx] = y; idx = (idx + 1) % (N + 1);
        out[i] = y * (i < 40 ? i / 40 : 1);
      }
      return out;
    };
    const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

    if (kind === 'guitar') {
      const arp = [40, 47, 52, 55, 59, 66, 62, 59, 55, 52, 47, 52];
      const step = 60 / 104 / 2;
      for (let r = 0; r < 1; r++) arp.forEach((m, i) => { const d = pluck(mtof(m), 2.6, 0.55); add(L, 0.1 + i * step, d, 0.5); add(R, 0.1 + i * step + 0.004, d, 0.45); });
      const chord = [40, 47, 52, 55, 59, 66];
      chord.forEach((m, i) => { const d = pluck(mtof(m), 4, 0.6); add(L, 3.6 + i * 0.022, d, 0.4); add(R, 3.6 + i * 0.022 + 0.003, d, 0.38); });
      [64, 66, 71].forEach((m, i) => { const d = pluck(mtof(m), 2.4, 0.5); add(L, 5.4 + i * 0.6, d, 0.45); add(R, 5.4 + i * 0.6, d, 0.45); });
    } else if (kind === 'keys') {
      const ep = (f, dur) => {
        const n = Math.floor(dur * sr), out = new Float32Array(n);
        for (let i = 0; i < n; i++) {
          const t = i / sr, env = Math.exp(-t * 2.2) * Math.min(1, t * 400) * (t > dur - 0.08 ? (dur - t) / 0.08 : 1);
          const idx = 1.8 * Math.exp(-t * 6);
          const mod = Math.sin(2 * Math.PI * f * t) * idx;
          out[i] = env * (Math.sin(2 * Math.PI * f * t + mod) + 0.25 * Math.sin(2 * Math.PI * f * 4 * t) * Math.exp(-t * 14));
        }
        return out;
      };
      const chords = [[48, 55, 59, 62, 64], [45, 52, 55, 59, 62], [41, 48, 52, 55, 60], [43, 50, 53, 57, 59]];
      chords.forEach((c, k) => c.forEach((m, j) => {
        const d = ep(mtof(m), 0.55);
        add(L, 0.15 + k * 1.75, d, 0.11 * (1 - j * 0.06)); add(R, 0.15 + k * 1.75 + 0.006, d, 0.11 * (1 - (4 - j) * 0.06));
      }));
    } else if (kind === 'drums' || kind === 'snare') {
      const kick = () => { const n = Math.floor(0.45 * sr), o = new Float32Array(n); let ph = 0; for (let i = 0; i < n; i++) { const t = i / sr; ph += 2 * Math.PI * (45 + 90 * Math.exp(-t * 30)) / sr; o[i] = Math.sin(ph) * Math.exp(-t * 7) * 0.9 + (i < 60 ? rnd() * 0.3 * (1 - i / 60) : 0); } return o; };
      const snare = () => { const n = Math.floor(0.35 * sr), o = new Float32Array(n); let lp = 0, hp = 0; for (let i = 0; i < n; i++) { const t = i / sr; const nz = rnd(); lp += 0.5 * (nz - lp); hp = nz - lp; o[i] = (hp * 0.6 + lp * 0.25) * Math.exp(-t * 16) + Math.sin(2 * Math.PI * 190 * t) * Math.exp(-t * 28) * 0.5; } return o; };
      const hat = (open) => { const n = Math.floor((open ? 0.3 : 0.06) * sr), o = new Float32Array(n); let p = 0; for (let i = 0; i < n; i++) { const t = i / sr; const nz = rnd(); const h = nz - p; p = nz; o[i] = h * Math.exp(-t * (open ? 12 : 60)) * 0.35; } return o; };
      if (kind === 'snare') {
        const s = snare(); add(L, 0.1, s, 0.8); add(R, 0.1, s, 0.8);
      } else {
        const beat = 60 / 96;
        const K = kick(), S = snare(), H = hat(false), O = hat(true);
        for (let bar = 0; bar < 2; bar++) {
          const b0 = 0.1 + bar * beat * 4;
          [0, 2.5].forEach((x) => { add(L, b0 + x * beat, K, 0.8); add(R, b0 + x * beat, K, 0.8); });
          [1, 3].forEach((x) => { add(L, b0 + x * beat, S, 0.7); add(R, b0 + x * beat, S, 0.7); });
          for (let h = 0; h < 8; h++) { const d = h === 7 ? O : H; add(L, b0 + h * beat / 2, d, 0.5); add(R, b0 + h * beat / 2 + 0.002, d, 0.35); }
        }
      }
    }
    let pk = 0; for (let i = 0; i < len; i++) pk = Math.max(pk, Math.abs(L[i]), Math.abs(R[i]));
    const g = pk > 0 ? 0.7 / pk : 1;
    const buf = ctx.createBuffer(2, len, sr);
    for (let i = 0; i < len; i++) { L[i] *= g; R[i] *= g; }
    buf.copyToChannel(L, 0); buf.copyToChannel(R, 1);
    return buf;
  }

  // ---------- Live-Input ----------
  let liveStream = null;
  const mediaOK = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

  async function listDevices() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
    let devs = [];
    try { devs = await navigator.mediaDevices.enumerateDevices(); } catch (e) { return; }
    const fill = (sel, kind, defLabel) => {
      const prev = sel.value;
      sel.innerHTML = '';
      const o = document.createElement('option'); o.value = ''; o.textContent = defLabel; sel.appendChild(o);
      let n = 0;
      devs.filter((d) => d.kind === kind && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications').forEach((d) => {
        n++;
        const op = document.createElement('option');
        op.value = d.deviceId; op.textContent = d.label || `${kind === 'audioinput' ? 'Eingang' : 'Ausgang'} ${n} (Name nach Freigabe sichtbar)`;
        sel.appendChild(op);
      });
      if ([...sel.options].some((x) => x.value === prev)) sel.value = prev;
    };
    fill($('inDev'), 'audioinput', 'Standard-Eingang');
    fill($('outDev'), 'audiooutput', 'Standard-Ausgang');
  }

  function buildRoutes(nch) {
    const sel = $('inRoute'), prev = sel.value;
    sel.innerHTML = '';
    const add = (v, t) => { const o = document.createElement('option'); o.value = v; o.textContent = t; sel.appendChild(o); };
    for (let c = 0; c + 1 < nch; c += 2) add(`${c}-${c + 1}`, `${c + 1} + ${c + 2} (Stereo)`);
    for (let c = 0; c < nch; c++) add(`${c}`, `${c + 1} (Mono → beide Seiten)`);
    if ([...sel.options].some((x) => x.value === prev)) sel.value = prev;
    else if (nch === 1) sel.value = '0';
  }

  async function startLive() {
    const msg = $('liveMsg');
    if (!mediaOK) {
      msg.className = 'hint err';
      msg.textContent = 'Live-Input ist hier nicht verfügbar. Die Seite muss über https:// laufen und der Browser Mikrofon/Line-In erlauben. In eingebetteten Vorschauen ist der Zugriff gesperrt, dann die GitHub-Pages-Version öffnen.';
      return;
    }
    if (!(await ensureAudio())) return;
    const devId = $('inDev').value;
    const audio = {
      echoCancellation: false, noiseSuppression: false, autoGainControl: false,
      channelCount: { ideal: 8 }, latency: { ideal: 0 }, sampleRate: { ideal: ctx.sampleRate },
    };
    if (devId) audio.deviceId = { exact: devId };
    try {
      stopCurrent();
      liveStream = await navigator.mediaDevices.getUserMedia({ audio });
    } catch (e) {
      msg.className = 'hint err';
      msg.textContent = e && e.name === 'NotAllowedError'
        ? 'Zugriff verweigert. Erlaube den Audio-Eingang in den Seiteneinstellungen des Browsers und versuche es erneut.'
        : e && e.name === 'NotFoundError' ? 'Kein Audio-Eingang gefunden. Ist das Interface bzw. der Syntakt per USB verbunden?'
        : `Eingang konnte nicht geöffnet werden (${e && e.name ? e.name : e}).`;
      return;
    }
    const track = liveStream.getAudioTracks()[0];
    const st = track.getSettings ? track.getSettings() : {};
    const nch = clamp(st.channelCount || 2, 1, 32);
    buildRoutes(nch);
    connectLive(nch);
    await listDevices();
    if (st.deviceId) $('inDev').value = [...$('inDev').options].some((o) => o.value === st.deviceId) ? st.deviceId : $('inDev').value;
    msg.className = 'hint ok';
    msg.textContent = `Aktiv: ${track.label || 'Audio-Eingang'} · ${nch} ${nch > 1 ? 'Kanäle' : 'Kanal'}${st.sampleRate ? ` · ${(st.sampleRate / 1000).toFixed(1)} kHz` : ''}. Mit Kill Dry den Hall parallel zum Direktsignal des Interfaces nutzen.`;
    track.onended = () => { if (current && current.kind === 'live') stopCurrent(); msg.className = 'hint err'; msg.textContent = 'Das Eingangsgerät wurde getrennt.'; };
  }

  function connectLive(nch) {
    if (!liveStream) return;
    if (current && current.kind === 'live') { current.disconnectOnly(); }
    const src = ctx.createMediaStreamSource(liveStream);
    const split = ctx.createChannelSplitter(Math.max(2, nch));
    const merge = ctx.createChannelMerger(2);
    const route = $('inRoute').value || '0-1';
    const [a, b] = route.split('-').map(Number);
    src.connect(split);
    split.connect(merge, a, 0);
    split.connect(merge, Number.isFinite(b) ? b : a, 1);
    merge.connect(inBus);
    const stream = liveStream;
    current = {
      kind: 'live', nch,
      disconnectOnly() { src.disconnect(); split.disconnect(); merge.disconnect(); },
      stop() { this.disconnectOnly(); stream.getTracks().forEach((t) => t.stop()); if (liveStream === stream) liveStream = null; },
    };
    setPlayButtons();
  }

  async function setOutput() {
    const id = $('outDev').value;
    if (!ctx || typeof ctx.setSinkId !== 'function') return;
    try { await ctx.setSinkId(id || ''); updateChips(); } catch (e) {
      $('liveMsg').className = 'hint err'; $('liveMsg').textContent = `Ausgangsgerät konnte nicht gesetzt werden (${e.name || e}).`;
    }
  }

  // ---------- MIDI ----------
  const CC_MAP = [
    [20, 'Decay', 'decay'], [21, 'Pre-Delay', 'predelay'], [22, 'Mix', 'mix'], [23, 'Tone', 'tone'],
    [24, 'Param 1', 'p1'], [25, 'Param 2', 'p2'], [26, 'Mod', 'mod'], [27, 'Low End', 'lowEnd'],
    [28, 'Maschine (0–127 → 12 Typen)', '#machine'], [29, 'Infinite (≥ 64 an)', '#freeze'], [30, 'Bypass (≥ 64 Bypass)', '#bypass'], [31, 'Output', 'output'],
  ];
  function buildMidiUi() {
    const body = $('ccBody');
    CC_MAP.forEach(([cc, label]) => { const tr = document.createElement('tr'); tr.innerHTML = `<td>${cc}</td><td></td>`; tr.lastChild.textContent = label; body.appendChild(tr); });
    const ch = $('midiCh');
    for (let i = 1; i <= 16; i++) { const o = document.createElement('option'); o.value = String(i); o.textContent = String(i); ch.appendChild(o); }
    ch.value = String(store.get('dasky.midiCh', 0));
    ch.addEventListener('change', () => store.set('dasky.midiCh', Number(ch.value)));
  }
  async function startMidi() {
    const msg = $('midiMsg');
    if (!navigator.requestMIDIAccess) { msg.className = 'hint err'; msg.textContent = 'Web MIDI wird von diesem Browser nicht unterstützt. Chrome, Edge oder Firefox nutzen.'; return; }
    let access;
    try { access = await navigator.requestMIDIAccess({ sysex: false }); } catch (e) {
      msg.className = 'hint err'; msg.textContent = 'MIDI-Zugriff wurde verweigert oder ist in dieser Umgebung gesperrt.'; return;
    }
    const bind = () => {
      const names = [];
      access.inputs.forEach((inp) => { inp.onmidimessage = onMidi; names.push(inp.name); });
      msg.className = names.length ? 'hint ok' : 'hint';
      msg.textContent = names.length ? `Verbunden: ${names.join(', ')}` : 'MIDI aktiv, aber kein Eingang gefunden. Gerät per USB anschließen.';
      $('chipMidi').hidden = !names.length;
      $('midiBtn').textContent = 'MIDI aktiv';
    };
    access.onstatechange = bind;
    bind();
  }
  function onMidi(e) {
    const [st, d1, d2] = e.data;
    const type = st & 0xf0, ch = (st & 0x0f) + 1;
    const want = Number($('midiCh').value);
    if (want && ch !== want) return;
    if (type === 0xc0) {
      const list = allPresets();
      if (d1 < list.length) { loadPreset(d1); $('midiLast').textContent = `PC ${d1} → ${list[d1].name} (Kanal ${ch})`; }
      return;
    }
    if (type !== 0xb0) return;
    const row = CC_MAP.find((r) => r[0] === d1);
    if (!row) return;
    const v = d2 / 127, key = row[2];
    if (key === '#machine') setMachine(Math.min(11, Math.floor(v * 12)));
    else if (key === '#freeze') setFreeze(d2 >= 64);
    else if (key === '#bypass') setBypass(d2 >= 64);
    else setParam(key, v, true);
    $('midiLast').textContent = `CC ${d1} = ${d2} → ${row[1]} (Kanal ${ch})`;
  }

  // ---------- Knöpfe ----------
  const SVGNS = 'http://www.w3.org/2000/svg';
  const knobs = {};
  const A0 = -135, A1 = 135;
  const polar = (cx, cy, r, deg) => { const a = (deg - 90) * Math.PI / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; };
  const arc = (cx, cy, r, d0, d1) => {
    const [x0, y0] = polar(cx, cy, r, d0), [x1, y1] = polar(cx, cy, r, d1);
    return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${r} ${r} 0 ${d1 - d0 > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
  };

  function defsSvg() {
    const s = document.createElementNS(SVGNS, 'svg');
    s.setAttribute('width', '0'); s.setAttribute('height', '0'); s.style.position = 'absolute';
    s.innerHTML = `<defs>
      <radialGradient id="knobGrad" cx="40%" cy="30%" r="80%"><stop offset="0" stop-color="#4a5568"/><stop offset="0.6" stop-color="#232c3c"/><stop offset="1" stop-color="#121822"/></radialGradient>
      <radialGradient id="capGrad" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="#e6e9ef"/><stop offset="0.55" stop-color="#9aa3b2"/><stop offset="1" stop-color="#4b5363"/></radialGradient>
    </defs>`;
    document.body.appendChild(s);
  }

  function makeKnob(container, key, group) {
    const cell = document.createElement('div');
    cell.className = 'knob-cell';
    const k = document.createElement('div');
    k.className = 'knob'; k.tabIndex = 0; k.setAttribute('role', 'slider');
    k.setAttribute('aria-valuemin', '0'); k.setAttribute('aria-valuemax', '100');
    k.id = `knob-${key}`;
    const svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.innerHTML = `<path class="track" d="${arc(50, 50, 44, A0, A1)}"/><path class="val"/>
      <circle class="body" cx="50" cy="50" r="34"/>
      ${Array.from({ length: 24 }, (_, i) => { const [x0, y0] = polar(50, 50, 34, i * 15), [x1, y1] = polar(50, 50, 30.5, i * 15); return `<line x1="${x0.toFixed(1)}" y1="${y0.toFixed(1)}" x2="${x1.toFixed(1)}" y2="${y1.toFixed(1)}" stroke="#0a0f18" stroke-width="1.6"/>`; }).join('')}
      <circle class="cap" cx="50" cy="50" r="22"/><line class="ptr" x1="50" y1="50" x2="50" y2="22"/>`;
    k.appendChild(svg);
    const lab = document.createElement('div'); lab.className = 'knob-label';
    const val = document.createElement('div'); val.className = 'knob-value';
    cell.append(k, lab, val);
    container.appendChild(cell);
    const obj = { key, group, cell, el: k, val: svg.querySelector('.val'), ptr: svg.querySelector('.ptr'), lab, out: val };
    knobs[key] = obj;

    const get = () => (group === 'adv' ? state.adv[key] : state.params[key]);
    let drag = null;
    k.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      k.setPointerCapture(e.pointerId);
      drag = { y: e.clientY, x: e.clientX, v: get() };
      e.preventDefault(); k.focus();
    });
    k.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dy = (drag.y - e.clientY) + (e.clientX - drag.x) * 0.5;
      const sens = e.shiftKey ? 900 : 220;
      setParam(key, clamp(drag.v + dy / sens, 0, 1), true);
    });
    const end = () => { drag = null; };
    k.addEventListener('pointerup', end); k.addEventListener('pointercancel', end);
    k.addEventListener('wheel', (e) => { e.preventDefault(); setParam(key, clamp(get() - Math.sign(e.deltaY) * (e.shiftKey ? 0.005 : 0.02), 0, 1), true); }, { passive: false });
    k.addEventListener('dblclick', () => {
      const d = group === 'adv' ? ADV_DEF[key] : MACHINES[state.machine].def[key];
      setParam(key, d, true);
    });
    k.addEventListener('keydown', (e) => {
      const st = e.shiftKey ? 0.005 : 0.02;
      let v = get();
      if (e.key === 'ArrowUp' || e.key === 'ArrowRight') v += st;
      else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') v -= st;
      else if (e.key === 'PageUp') v += 0.1;
      else if (e.key === 'PageDown') v -= 0.1;
      else if (e.key === 'Home') v = 0;
      else if (e.key === 'End') v = 1;
      else return;
      e.preventDefault(); e.stopPropagation();
      setParam(key, clamp(v, 0, 1), true);
    });
    k.addEventListener('focus', () => showParam(key));
    return obj;
  }

  function renderKnob(key) {
    const o = knobs[key]; if (!o) return;
    const v = o.group === 'adv' ? state.adv[key] : state.params[key];
    const def = knobDef(key);
    const deg = A0 + (A1 - A0) * v;
    if (v > 0.002) o.val.setAttribute('d', arc(50, 50, 44, A0, deg)); else o.val.removeAttribute('d');
    o.ptr.setAttribute('transform', `rotate(${deg} 50 50)`);
    o.lab.textContent = def.label;
    o.out.textContent = def.fmt(v);
    o.cell.classList.toggle('param', !!def.param);
    o.el.setAttribute('aria-label', def.label);
    o.el.setAttribute('aria-valuenow', String(Math.round(v * 100)));
    o.el.setAttribute('aria-valuetext', def.fmt(v));
  }
  const renderKnobs = () => MAIN.concat(ADV).forEach(renderKnob);

  function setParam(key, v, fromUser) {
    if (ADV.includes(key)) state.adv[key] = v; else state.params[key] = v;
    if (fromUser) markDirty();
    renderKnob(key);
    showParam(key);
    sendParams();
  }

  // ---------- Display ----------
  let readTimer = 0;
  function setRead(html, sticky) {
    const el = $('lcdRead');
    el.innerHTML = html;
    clearTimeout(readTimer);
    if (!sticky) readTimer = setTimeout(() => { el.textContent = MACHINES[state.machine].desc; }, 2200);
  }
  function showParam(key) {
    const d = knobDef(key);
    const v = ADV.includes(key) ? state.adv[key] : state.params[key];
    const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    setRead(`${esc(d.label.toUpperCase())} <b>${esc(d.fmt(v))}</b>`);
  }
  function renderDisplay() {
    $('lcdMachine').textContent = MACHINES[state.machine].name.toUpperCase();
    const list = allPresets();
    const p = list[state.preset];
    $('lcdPreset').textContent = p ? `${String(state.preset + 1).padStart(2, '0')} ${p.name}${state.dirty ? ' *' : ''}` : 'Ohne Preset';
    $('lcdRead').textContent = MACHINES[state.machine].desc;
    $('flagFreeze').hidden = !state.freeze;
    $('flagBypass').hidden = !state.bypass;
  }

  // ---------- Maschinen-Wahl ----------
  function buildMachines() {
    const wrap = $('machines');
    MACHINES.forEach((m, i) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'mach'; b.setAttribute('role', 'radio');
      b.textContent = m.name; b.title = m.desc; b.dataset.i = String(i);
      b.addEventListener('click', () => { setMachine(i); markDirty(); });
      wrap.appendChild(b);
    });
    wrap.addEventListener('keydown', (e) => {
      if (!['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;
      e.preventDefault(); e.stopPropagation();
      const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1;
      const n = (state.machine + dir + 12) % 12;
      setMachine(n); markDirty();
      wrap.children[n].focus();
    });
  }
  function renderMachines() {
    [...$('machines').children].forEach((b, i) => {
      const on = i === state.machine;
      b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1;
    });
  }
  function setMachine(i) {
    if (i === state.machine) return;
    state.memory[state.machine] = Object.assign({}, state.params);
    state.machine = i;
    state.params = Object.assign({}, MACHINES[i].def, state.memory[i] || {});
    renderMachines(); renderKnobs(); renderDisplay();
    sendParams();
  }

  // ---------- Presets ----------
  function renderPresets() {
    const ol = $('presetList');
    ol.innerHTML = '';
    allPresets().forEach((p, i) => {
      const li = document.createElement('li');
      if (p.user) li.className = 'user';
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'pick';
      if (i === state.preset) b.setAttribute('aria-current', 'true');
      const num = document.createElement('span'); num.className = 'num'; num.textContent = String(i + 1).padStart(2, '0');
      const nm = document.createElement('span'); nm.className = 'pname'; nm.textContent = p.name;
      const mm = document.createElement('span'); mm.className = 'pm'; mm.textContent = MACHINES[p.machine].name;
      b.append(num, nm, mm);
      b.addEventListener('click', () => loadPreset(i));
      li.appendChild(b);
      if (p.user) {
        const del = document.createElement('button');
        del.type = 'button'; del.className = 'del'; del.textContent = '×';
        del.setAttribute('aria-label', `Preset ${p.name} löschen`);
        del.addEventListener('click', () => deletePreset(i - FACTORY.length));
        li.appendChild(del);
      }
      ol.appendChild(li);
    });
  }
  function loadPreset(i) {
    const list = allPresets();
    if (!list.length) return;
    i = ((i % list.length) + list.length) % list.length;
    applyPresetData(list[i]);
    state.preset = i; state.dirty = false;
    renderAll(); sendParams();
    flashLed(i > (state.lastPreset ?? i) ? 'ledNext' : 'ledPrev');
    state.lastPreset = i;
  }
  function markDirty() { if (!state.dirty) { state.dirty = true; renderDisplay(); persist(); } }
  function deletePreset(ui) {
    const removed = userPresets.splice(ui, 1)[0];
    store.set('dasky.presets', userPresets);
    const idx = FACTORY.length + ui;
    if (state.preset === idx) { state.preset = -1; state.dirty = true; } else if (state.preset > idx) state.preset--;
    renderPresets(); renderDisplay(); persist();
    $('presetMsg').textContent = `„${removed.name}“ gelöscht.`;
  }

  // ---------- Fußschalter ----------
  function flashLed(id) { const l = $(id); l.classList.add('dawn'); setTimeout(() => l.classList.remove('dawn'), 220); }
  function setFreeze(on) {
    state.freeze = on;
    $('ledFreeze').classList.toggle('ice', on);
    $('fsFreeze').setAttribute('aria-pressed', String(on));
    renderDisplay(); sendParams();
  }
  function setBypass(on) {
    state.bypass = on;
    $('ledBypass').classList.toggle('on', !on);
    $('fsBypass').setAttribute('aria-pressed', String(on));
    renderDisplay(); sendParams();
  }
  const press = (el) => { el.classList.add('pressed'); setTimeout(() => el.classList.remove('pressed'), 120); };

  // ---------- Meter & Visualisierung ----------
  let mIn = 0, mOut = 0;
  const toPct = (pk) => clamp((20 * Math.log10(pk + 1e-9) + 60) / 60, 0, 1) * 100;
  function onMeter(d) {
    mIn = Math.max(d.in, mIn * 0.8); mOut = Math.max(d.out, mOut * 0.8);
    $('mIn').style.height = `${toPct(mIn)}%`;
    $('mOut').style.height = `${toPct(mOut)}%`;
  }

  const viz = $('viz');
  const vctx = viz.getContext('2d');
  const palette = [];
  (function buildPalette() {
    const stops = [[0, [6, 11, 19]], [0.35, [26, 52, 92]], [0.6, [96, 160, 220]], [0.8, [166, 214, 255]], [0.92, [255, 190, 130]], [1, [255, 236, 214]]];
    for (let i = 0; i < 256; i++) {
      const t = i / 255;
      let k = 0; while (k < stops.length - 2 && t > stops[k + 1][0]) k++;
      const [t0, c0] = stops[k], [t1, c1] = stops[k + 1];
      const f = (t - t0) / (t1 - t0);
      palette.push(`rgb(${c0.map((c, j) => Math.round(c + (c1[j] - c) * f)).join(',')})`);
    }
  })();
  let bins = null, rows = [];
  function sizeViz() {
    const r = viz.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
    if (viz.width === w && viz.height === h) return;
    viz.width = w; viz.height = h;
    vctx.fillStyle = palette[0]; vctx.fillRect(0, 0, w, h);
    drawIdle();
    rows = [];
  }
  function drawIdle() {
    // Ruhebild: stilisierte Abklingkurve
    const w = viz.width, h = viz.height;
    for (let x = 0; x < w; x += 3) {
      const t = x / w;
      for (let y = 0; y < h; y += 3) {
        const f = 1 - y / h;
        const e = Math.exp(-((1 - t) * 3.2) * (0.6 + f * 1.4)) * (0.6 + 0.4 * Math.sin(f * 9 + t * 2) ** 2);
        vctx.fillStyle = palette[Math.floor(clamp(e * 0.65, 0, 1) * 255)];
        vctx.fillRect(x, y, 3, 3);
      }
    }
  }
  const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function frame() {
    requestAnimationFrame(frame);
    if (!analyser) return;
    sizeViz();
    const w = viz.width, h = viz.height;
    if (!bins || bins.length !== analyser.frequencyBinCount) bins = new Uint8Array(analyser.frequencyBinCount);
    analyser.getByteFrequencyData(bins);
    if (!rows.length || rows.length !== h) {
      rows = new Array(h);
      const ny = analyser.context.sampleRate / 2;
      for (let y = 0; y < h; y++) {
        const f = 40 * Math.pow(16000 / 40, 1 - y / (h - 1));
        rows[y] = clamp(Math.round(f / ny * bins.length), 1, bins.length - 1);
      }
    }
    const step = reduceMotion ? 1 : 2;
    vctx.drawImage(viz, -step, 0);
    for (let y = 0; y < h; y += 2) {
      const v = Math.max(bins[rows[y]], bins[rows[Math.min(h - 1, y + 1)]]);
      vctx.fillStyle = palette[v];
      vctx.fillRect(w - step, y, step, 2);
    }
  }

  // ---------- Verkabelung UI ----------
  function renderAll() { renderMachines(); renderKnobs(); renderDisplay(); renderPresets(); }

  function initTabs() {
    const tabs = [...document.querySelectorAll('.tab')];
    const show = (t) => {
      tabs.forEach((x) => { const on = x === t; x.setAttribute('aria-selected', String(on)); x.tabIndex = on ? 0 : -1; $(x.getAttribute('aria-controls')).hidden = !on; });
      store.set('dasky.tab', t.id);
      if (t.id === 'tab-live') listDevices();
    };
    tabs.forEach((t, i) => {
      t.addEventListener('click', () => show(t));
      t.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        const n = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]; n.focus(); show(n);
      });
    });
    const last = $(store.get('dasky.tab', 'tab-demo'));
    show(last && last.classList.contains('tab') ? last : tabs[0]);
  }

  async function toggleDemo() {
    if (current && current.kind === 'demo') { stopCurrent(); return; }
    if (!(await ensureAudio())) return;
    const k = $('demoSel').value;
    if (!demoBuffers[k]) demoBuffers[k] = makeDemo(k, ctx.sampleRate);
    playBuffer(demoBuffers[k], 'demo', true);
  }

  async function loadFile(f) {
    if (!f) return;
    if (!(await ensureAudio())) return;
    $('fileName').textContent = `Lade ${f.name} …`;
    try {
      const ab = await f.arrayBuffer();
      fileBuffer = await ctx.decodeAudioData(ab);
      $('fileName').textContent = `${f.name} · ${fileBuffer.duration.toFixed(1)} s`;
      $('filePlay').disabled = false;
      playBuffer(fileBuffer, 'file', $('fileLoop').checked);
    } catch (e) {
      $('fileName').textContent = 'Datei konnte nicht dekodiert werden. Anderes Format probieren.';
    }
  }

  function init() {
    defsSvg();
    buildMachines();
    const mk = $('mainKnobs'), ak = $('advKnobs');
    MAIN.forEach((k) => makeKnob(mk, k, 'main'));
    ADV.forEach((k) => makeKnob(ak, k, 'adv'));
    buildMidiUi();
    initTabs();

    $('killDry').checked = state.killDry; $('trails').checked = state.trails;
    $('killDry').addEventListener('change', (e) => { state.killDry = e.target.checked; sendParams(); });
    $('trails').addEventListener('change', (e) => { state.trails = e.target.checked; sendParams(); });

    const ig = $('inGain');
    ig.value = String(state.inGainDb);
    const igShow = () => { $('inGainOut').textContent = `${state.inGainDb > 0 ? '+' : ''}${state.inGainDb.toFixed(1)} dB`; };
    igShow();
    ig.addEventListener('input', () => {
      state.inGainDb = Number(ig.value); igShow(); persist();
      if (inBus) inBus.gain.setTargetAtTime(Math.pow(10, state.inGainDb / 20), ctx.currentTime, 0.02);
    });

    $('powerBtn').addEventListener('click', async () => { if (await ensureAudio()) toggleDemo(); });
    $('demoPlay').addEventListener('click', toggleDemo);
    $('demoSel').addEventListener('change', () => { if (current && current.kind === 'demo') { stopCurrent(); toggleDemo(); } });

    $('fileIn').addEventListener('change', (e) => loadFile(e.target.files[0]));
    const drop = $('drop');
    ['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, () => drop.classList.remove('over')));
    drop.addEventListener('drop', (e) => { e.preventDefault(); loadFile(e.dataTransfer.files[0]); });
    $('filePlay').addEventListener('click', async () => {
      if (current && current.kind === 'file') { stopCurrent(); return; }
      if (fileBuffer && await ensureAudio()) playBuffer(fileBuffer, 'file', $('fileLoop').checked);
    });

    $('liveBtn').addEventListener('click', () => { if (current && current.kind === 'live') stopCurrent(); else startLive(); });
    $('devRefresh').addEventListener('click', listDevices);
    $('inDev').addEventListener('change', () => { if (current && current.kind === 'live') startLive(); });
    $('inRoute').addEventListener('change', () => { if (current && current.kind === 'live') connectLive(current.nch); });
    if (!(window.AudioContext && 'setSinkId' in AudioContext.prototype)) $('outDevWrap').hidden = true;
    $('outDev').addEventListener('change', async () => { if (await ensureAudio()) setOutput(); });
    if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) navigator.mediaDevices.addEventListener('devicechange', listDevices);

    $('midiBtn').addEventListener('click', startMidi);

    $('fsPrev').addEventListener('click', () => { press($('fsPrev')); loadPreset(state.preset - 1); });
    $('fsNext').addEventListener('click', () => { press($('fsNext')); loadPreset(state.preset + 1); });
    $('fsFreeze').addEventListener('click', () => { press($('fsFreeze')); setFreeze(!state.freeze); });
    $('fsBypass').addEventListener('click', () => { press($('fsBypass')); setBypass(!state.bypass); });

    $('saveForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = $('presetName').value.trim() || `${MACHINES[state.machine].name} ${userPresets.length + 1}`;
      userPresets.push({ name, machine: state.machine, params: Object.assign({}, state.params), adv: Object.assign({}, state.adv) });
      store.set('dasky.presets', userPresets);
      state.preset = FACTORY.length + userPresets.length - 1; state.dirty = false;
      $('presetName').value = '';
      $('presetMsg').textContent = `„${name}“ gespeichert als Preset ${state.preset + 1}.`;
      renderPresets(); renderDisplay(); persist();
    });

    document.addEventListener('keydown', (e) => {
      const tag = (e.target && e.target.tagName) || '';
      if (/INPUT|SELECT|TEXTAREA/.test(tag) || e.metaKey || e.ctrlKey || e.altKey) return;
      const onControl = e.target && (e.target.classList.contains('knob') || e.target.classList.contains('mach'));
      if (e.code === 'Space' && !/BUTTON|SUMMARY/.test(tag)) { e.preventDefault(); toggleDemo(); }
      else if (e.key === 'f' || e.key === 'F') setFreeze(!state.freeze);
      else if (e.key === 'b' || e.key === 'B') setBypass(!state.bypass);
      else if (!onControl && e.key === 'ArrowLeft') loadPreset(state.preset - 1);
      else if (!onControl && e.key === 'ArrowRight') loadPreset(state.preset + 1);
    });

    $('ledBypass').classList.add('on');
    renderAll();
    sizeViz();
    window.addEventListener('resize', sizeViz);
    requestAnimationFrame(frame);
    if (!mediaOK) {
      $('liveMsg').className = 'hint err';
      $('liveMsg').textContent = 'Live-Input ist in dieser Umgebung gesperrt (kein sicherer Kontext oder eingebettete Vorschau). In der GitHub-Pages-Version funktionieren Interface und Syntakt.';
    }
  }

  init();
})();
