/*
 * DA SKY – gemeinsamer Hallkern
 *
 * Signalfluss je Sample:
 *   Eingang → Onset-Detektor → Pre-Delay → Maschinen-Vorstufe (Swell / Echo / Bloom)
 *   → Early Reflections → Eingangs-Diffusion (Allpass-Kaskade)
 *   → 8-Kanal-FDN (Hadamard-Matrix, modulierte Hermite-Delays, In-Loop-Allpass,
 *     Zweiband-Decay, HF-Dämpfung) → Maschinen-Nachstufe (Choir / Shimmer / Inverse / Spring)
 *   → Wet-EQ (Tone-Shelf, Low/High-Cut) → Stereobreite → Dry/Wet-Mix
 */
'use strict';

const TAU = Math.PI * 2;

// Maschinen – Reihenfolge identisch mit machines.js
const ROOM = 0, HALL = 1, PLATE = 2, SPRING = 3, SWELL = 4, BLOOM = 5,
  NEBULA = 6, CHOIR = 7, SHIMMER = 8, ECHO = 9, INVERSE = 10, EARLY = 11;

const NL = 8;
const BASE_MS = [31.3, 37.9, 41.7, 47.3, 53.1, 59.9, 67.1, 73.7];
const AP_MS = [4.7, 5.9, 6.7, 7.9, 8.9, 9.7, 11.3, 12.1];
const LFO_HZ = [0.53, 0.61, 0.71, 0.47, 0.67, 0.59, 0.77, 0.43];
const DIFF_MS_L = [4.77, 3.59, 12.73, 9.31, 23.9, 37.1];
const DIFF_MS_R = [4.31, 3.83, 13.41, 8.87, 26.3, 41.9];
const BLOOM_MS_L = [41, 59, 73, 97];
const BLOOM_MS_R = [43, 61, 79, 101];
const OUT_L = [1, 0.6, -1, 0.3, 1, -0.6, -1, -0.3];
const OUT_R = [0.3, 1, 0.6, -1, -0.3, 1, -0.6, -1];
const OUT_NORM = 1 / Math.sqrt(OUT_L.reduce((s, v) => s + v * v, 0));
const INJ = [1, 0, -1, 0, 1, 0, -1, 0]; // L in gerade Leitungen
const INJ_R = [0, 1, 0, -1, 0, 1, 0, -1]; // R in ungerade
const HAD = 1 / Math.sqrt(8);

// Formanten (Hz) für Choir: a e i o u
const VOWELS = [
  [650, 1080, 2650],
  [400, 1700, 2600],
  [290, 1870, 2800],
  [400, 800, 2600],
  [350, 600, 2700],
];
const FORMANT_GAIN = [1, 0.55, 0.3];

// Shimmer-Intervalle (Halbtöne); zweiter Wert optional
const SHIM_INTERVALS = [[12], [7], [5], [12, 19], [24], [-12], [12, -12]];

const SPRING_STAGES = 26;
const SPRING_MS = [36.7, 43.1, 51.3];
// Sicherheitsabstand für Mischungen und Filter hinter den internen Speichern.
const SLEEP_STATE_THRESHOLD = 1e-8;

function isQuietState(sample) { return Math.abs(sample) < SLEEP_STATE_THRESHOLD; }

class DelayLine {
  constructor(len) {
    let n = 4;
    while (n < len + 8) n <<= 1;
    this.buf = new Float32Array(n);
    this.mask = n - 1;
    this.w = 0;
  }
  write(x) { this.buf[this.w] = x; this.w = (this.w + 1) & this.mask; }
  recentIsQuiet(frames) {
    const end = this.w + this.buf.length;
    for (let i = end - Math.min(frames, this.buf.length); i < end; i++) {
      if (!isQuietState(this.buf[i & this.mask])) return false;
    }
    return true;
  }
  // d >= 1 ; tap(1) = zuletzt geschriebenes Sample
  tap(d) { return this.buf[(this.w - d) & this.mask]; }
  lin(d) {
    const i = d | 0, f = d - i, b = this.buf, m = this.mask, w = this.w;
    const a = b[(w - i) & m];
    return a + (b[(w - i - 1) & m] - a) * f;
  }
  // Hermite-Interpolation, d >= 2
  cubic(d) {
    const i = d | 0, f = d - i, b = this.buf, m = this.mask, w = this.w;
    const xm1 = b[(w - i + 1) & m], x0 = b[(w - i) & m], x1 = b[(w - i - 1) & m], x2 = b[(w - i - 2) & m];
    const c1 = 0.5 * (x1 - xm1);
    const c2 = xm1 - 2.5 * x0 + 2 * x1 - 0.5 * x2;
    const c3 = 0.5 * (x2 - xm1) + 1.5 * (x0 - x1);
    return ((c3 * f + c2) * f + c1) * f + x0;
  }
}

class Allpass {
  constructor(maxLen) { this.d = new DelayLine(maxLen); this.len = 1; }
  run(x, g) {
    const z = this.d.tap(this.len);
    const w = x + g * z;
    this.d.write(w);
    return z - g * w;
  }
}

class Biquad {
  constructor() { this.b0 = 1; this.b1 = 0; this.b2 = 0; this.a1 = 0; this.a2 = 0; this.z1 = 0; this.z2 = 0; }
  isQuiet() { return isQuietState(this.z1) && isQuietState(this.z2); }
  set(type, f, q, db, sr) {
    f = Math.min(Math.max(f, 10), sr * 0.45);
    const w0 = TAU * f / sr, c = Math.cos(w0), s = Math.sin(w0);
    const al = s / (2 * q), A = Math.pow(10, db / 40), sA = 2 * Math.sqrt(A) * al;
    let b0, b1, b2, a0, a1, a2;
    switch (type) {
      case 'lp': b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; break;
      case 'hp': b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; break;
      case 'bp': b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; break;
      case 'hs':
        b0 = A * ((A + 1) + (A - 1) * c + sA); b1 = -2 * A * ((A - 1) + (A + 1) * c); b2 = A * ((A + 1) + (A - 1) * c - sA);
        a0 = (A + 1) - (A - 1) * c + sA; a1 = 2 * ((A - 1) - (A + 1) * c); a2 = (A + 1) - (A - 1) * c - sA; break;
      default: // 'ls'
        b0 = A * ((A + 1) - (A - 1) * c + sA); b1 = 2 * A * ((A - 1) - (A + 1) * c); b2 = A * ((A + 1) - (A - 1) * c - sA);
        a0 = (A + 1) + (A - 1) * c + sA; a1 = -2 * ((A - 1) + (A + 1) * c); a2 = (A + 1) + (A - 1) * c - sA;
    }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0;
  }
  run(x) {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }
}

// Granularer Pitch-Shifter (zwei Grains, sin²-Fenster, leistungs­komplementär)
class Shifter {
  constructor(sr) {
    this.win = Math.floor(sr * 0.068);
    this.d = new DelayLine(this.win + 8);
    this.ph = 0;
    this.step = 0;
  }
  setSemis(st) { this.step = (Math.pow(2, st / 12) - 1) / this.win; }
  advancePhase(frames) {
    const phase = this.ph - this.step * frames;
    this.ph = phase - Math.floor(phase);
  }
  run(x) {
    let p = this.ph - this.step;
    p -= Math.floor(p);
    this.ph = p;
    let q = p + 0.5; if (q >= 1) q -= 1;
    const s1 = Math.sin(Math.PI * p), s2 = Math.sin(Math.PI * q);
    const y = this.d.lin(2 + p * this.win) * s1 * s1 + this.d.lin(2 + q * this.win) * s2 * s2;
    this.d.write(x);
    return y;
  }
}

// Federhall: je Kanal bis zu 3 Federn mit dispersiver Allpass-Kaskade im Feedback
class SpringTank {
  constructor(sr) {
    this.sr = sr;
    this.lines = [];
    this.st = [];
    this.lp1 = new Float64Array(6); this.lp2 = new Float64Array(6); this.hp = new Float64Array(6);
    this.fbOut = new Float64Array(6);
    this.len = new Float64Array(6); this.g = new Float64Array(6);
    for (let i = 0; i < 6; i++) {
      this.lines.push(new DelayLine(Math.ceil(sr * 0.08)));
      this.st.push(new Float64Array(SPRING_STAGES * 2));
    }
    this.n = 2; this.a = 0.58; this.cLp = 0.5; this.cHp = 0.01; this.drive = 1;
    this.ph = 0; this.phInc = TAU * 0.9 / sr; this.modD = 0;
    this.oL = 0; this.oR = 0;
    this.inHpL = new Biquad(); this.inHpR = new Biquad();
    this.inHpL.set('hp', 160, 0.7, 0, sr); this.inHpR.set('hp', 160, 0.7, 0, sr);
  }
  set(rt, n, toneHz, drive, mod, freeze) {
    const sr = this.sr;
    this.n = n;
    this.drive = drive;
    this.cLp = 1 - Math.exp(-TAU * toneHz / sr);
    this.cHp = 1 - Math.exp(-TAU * 70 / sr);
    this.modD = mod * 0.0004 * sr;
    for (let i = 0; i < 6; i++) {
      const k = i % 3, ch = i < 3 ? 0 : 1;
      this.len[i] = SPRING_MS[k] * (1 + 0.031 * ch) * sr / 1000;
      const loop = this.len[i] + SPRING_STAGES * 1.2;
      this.g[i] = freeze ? 0.9995 : Math.min(0.995, Math.pow(10, -3 * loop / (rt * sr)));
    }
  }
  recentIsQuiet(frames) {
    if (!this.inHpL.isQuiet() || !this.inHpR.isQuiet()) return false;
    for (let ch = 0; ch < 2; ch++) {
      for (let k = 0; k < this.n; k++) {
        const i = ch * 3 + k;
        if (!this.lines[i].recentIsQuiet(frames) || !this.st[i].every(isQuietState) ||
            !isQuietState(this.lp1[i]) || !isQuietState(this.lp2[i]) || !isQuietState(this.hp[i])) return false;
      }
    }
    return true;
  }
  run(xl, xr) {
    const n = this.n, a = this.a;
    this.ph += this.phInc; if (this.ph > TAU) this.ph -= TAU;
    const md = this.modD * Math.sin(this.ph);
    const inL = Math.tanh(this.inHpL.run(xl) * this.drive) / this.drive;
    const inR = Math.tanh(this.inHpR.run(xr) * this.drive) / this.drive;
    let oL = 0, oR = 0;
    for (let ch = 0; ch < 2; ch++) {
      const xin = ch === 0 ? inL : inR;
      for (let k = 0; k < n; k++) {
        const i = ch * 3 + k;
        const line = this.lines[i];
        let y = line.cubic(this.len[i] + (k & 1 ? -md : md) + 4);
        // dispersive Kaskade (Chirp)
        const s = this.st[i];
        for (let j = 0; j < SPRING_STAGES * 2; j += 2) {
          const out = a * y + s[j] - a * s[j + 1];
          s[j] = y; s[j + 1] = out; y = out;
        }
        // Tiefpass 2x, Hochpass gegen DC
        this.lp1[i] += this.cLp * (y - this.lp1[i]);
        this.lp2[i] += this.cLp * (this.lp1[i] - this.lp2[i]);
        this.hp[i] += this.cHp * (this.lp2[i] - this.hp[i]);
        const v = this.lp2[i] - this.hp[i];
        line.write(xin * 0.55 + v * this.g[i]);
        if (ch === 0) oL += v; else oR += v;
      }
    }
    const norm = 0.9 / Math.sqrt(n);
    this.oL = oL * norm; this.oR = oR * norm;
  }
}

export const skyDefaults = {
  machine: HALL, rt: 3, predelayMs: 20, mix: 0.4, tone: 0.5, p1: 0.5, p2: 0.5, mod: 0.4,
  lowEnd: 0.5, lowCutHz: 60, highCutHz: 16000, width: 1, killDry: false, freeze: false,
};

export function machineChoice(machine, key, value) {
  if (key === 'p1' && machine === INVERSE) return value < 0.34 ? 0 : value < 0.67 ? 1 : 2;
  if (key !== 'p2') return undefined;
  if (machine === SWELL) return Number(value > 0.5);
  if (machine === SPRING) return Math.min(2, Math.floor(value * 3));
  if (machine === SHIMMER) return Math.min(SHIM_INTERVALS.length - 1, Math.floor(value * SHIM_INTERVALS.length));
}

export class SkyReverbCore {
  constructor(sr, params = skyDefaults) {
    this.sr = sr;
    // FDN
    this.lines = []; this.aps = [];
    for (let i = 0; i < NL; i++) {
      this.lines.push(new DelayLine(Math.ceil(sr * 0.36)));
      this.aps.push(new Allpass(Math.ceil(sr * 0.045)));
    }
    this.curLen = new Float64Array(NL); this.tgtLen = new Float64Array(NL);
    this.g = new Float64Array(NL); this.gLow = new Float64Array(NL);
    this.lowSt = new Float64Array(NL); this.hfSt = new Float64Array(NL);
    this.ph = new Float64Array(NL); this.phInc = new Float64Array(NL);
    this.ph2 = new Float64Array(NL); this.ph2Inc = new Float64Array(NL);
    this.y = new Float64Array(NL); this.fb = new Float64Array(NL);
    for (let i = 0; i < NL; i++) {
      this.ph[i] = TAU * i / NL; this.ph2[i] = TAU * ((i * 3) % NL) / NL;
      this.phInc[i] = TAU * LFO_HZ[i] / sr;
      this.ph2Inc[i] = TAU * LFO_HZ[i] * 0.21 / sr;
    }
    // Diffusoren
    this.difL = []; this.difR = [];
    for (let i = 0; i < 6; i++) {
      this.difL.push(new Allpass(Math.ceil(sr * 0.075)));
      this.difR.push(new Allpass(Math.ceil(sr * 0.075)));
    }
    // Pre-Delay
    this.pdL = new DelayLine(Math.ceil(sr * 0.52)); this.pdR = new DelayLine(Math.ceil(sr * 0.52));
    this.pdCur = 0;
    // Early Reflections
    this.er = new DelayLine(Math.ceil(sr * 0.32));
    this.erT = new Int32Array(32); this.erPL = new Float64Array(32); this.erPR = new Float64Array(32); this.erN = 0;
    // Bloom
    this.blL = []; this.blR = [];
    for (let i = 0; i < 4; i++) { this.blL.push(new Allpass(Math.ceil(sr * 0.2))); this.blR.push(new Allpass(Math.ceil(sr * 0.2))); }
    this.blFbL = new DelayLine(Math.ceil(sr * 0.05)); this.blFbR = new DelayLine(Math.ceil(sr * 0.05));
    this.blLpL = 0; this.blLpR = 0;
    // Shimmer
    this.shA = new Shifter(sr); this.shB = new Shifter(sr);
    this.shHp = new Biquad(); this.shLp = new Biquad();
    this.shHp.set('hp', 280, 0.7, 0, sr); this.shLp.set('lp', 7500, 0.7, 0, sr);
    this.shOut = 0; this.shTwo = false; this.shEnv = 0;
    // Choir
    this.fL = [new Biquad(), new Biquad(), new Biquad()]; this.fR = [new Biquad(), new Biquad(), new Biquad()];
    this.choirPh = 0; this.vowelPos = 0;
    // Echo (Bandecho, 3 Köpfe)
    this.tape = new DelayLine(Math.ceil(sr * 1.9));
    this.tapeLp = new Biquad(); this.tapeHp = new Biquad();
    this.tapeLp.set('lp', 3800, 0.6, 0, sr); this.tapeHp.set('hp', 110, 0.6, 0, sr);
    this.tapeFb = 0; this.tapeT = sr * 0.35; this.tapeTCur = sr * 0.35; this.wowPh = 0; this.flPh = 0;
    // Feder
    this.spring = new SpringTank(sr);
    // Wet-EQ
    this.toneL = new Biquad(); this.toneR = new Biquad();
    this.lcL = new Biquad(); this.lcR = new Biquad();
    this.hcL = new Biquad(); this.hcR = new Biquad();
    // Detektor / Hüllkurven
    this.envF = 0; this.envS = 0; this.armed = true; this.sinceTrig = 1e9;
    this.aFa = 1 - Math.exp(-1 / (0.0005 * sr)); this.aFr = 1 - Math.exp(-1 / (0.02 * sr));
    this.aSa = 1 - Math.exp(-1 / (0.04 * sr)); this.aSr = 1 - Math.exp(-1 / (0.4 * sr));
    this.swT = 1e9; this.swG = 1;
    this.invT = 1e9; this.invE = 0; this.invOpen = false;
    // Smoothers
    this.feed = 1; this.dryG = 1; this.wetG = 0.5; this.outG = 1; this.widthS = 1;
    this.dn = 1e-18;
    this.meterCount = 0; this.pkIn = 0; this.pkOut = 0; this.pkWet = 0;

    this.p = { ...skyDefaults, ...params };
    this.tOut = 1;
    this.update(true);
  }

  clear() {
    for (const l of this.lines) l.buf.fill(0);
    for (const a of this.aps) a.d.buf.fill(0);
    this.lowSt.fill(0); this.hfSt.fill(0);
    for (const a of this.difL) a.d.buf.fill(0);
    for (const a of this.difR) a.d.buf.fill(0);
    this.tape.buf.fill(0);
  }

  sleepWindowSamples() {
    const m = this.m, sr = this.sr;
    // Der Pitch-Shifter speist eine zweite Rückführung parallel zur FDN-Matrix.
    // Die Begrenzung seines Zweigs belegt keine Dämpfung der gesamten Schleife.
    if (this.p.freeze || (m === SHIMMER && this.shAmt > 0) ||
        (m === BLOOM && this.blFb >= 1) || (m === ECHO && this.tapeFb >= 1)) return Infinity;

    // Zusätzlich zur längsten Signalkette müssen alle aktiven Ringpuffer
    // einmal leise überschrieben sein. Längere Taps können sonst alte Daten lesen.
    let ring = Math.max(this.pdL.buf.length, this.lines[0].buf.length);
    let loop = 0;
    for (let i = 0; i < NL; i++) {
      if (this.g[i] >= 1 || this.g[i] * this.gLow[i] >= 1) return Infinity;
      loop = Math.max(loop, Math.max(this.curLen[i], this.tgtLen[i]) +
        this.modD + 2 * this.driftD + 2 + this.aps[i].len);
    }
    const preDelay = Math.max(this.pdCur, this.pdTgt) + 2;
    let path = preDelay + loop;
    for (let i = 0; i < this.nDiff; i++) path += Math.max(this.difL[i].len, this.difR[i].len);
    if (this.erOn) path += this.erT[this.erN - 1];
    if (m === BLOOM) {
      // Rückweg über beide Kanäle samt Allpass-Kaskaden.
      path += Math.round(sr * 0.031) + Math.round(sr * 0.037);
      for (let i = 0; i < 4; i++) path += this.blL[i].len + this.blR[i].len;
      ring = Math.max(ring, this.blL[0].d.buf.length);
    } else if (m === ECHO) {
      path += Math.max(this.tapeTCur, this.tapeT) + sr * (0.0018 + 0.00018) + 5;
      ring = Math.max(ring, this.tape.buf.length);
    } else if (m === SPRING) {
      const spring = this.spring;
      for (let k = 0; k < spring.n; k++) {
        if (spring.g[k] >= 1 || spring.g[3 + k] >= 1) return Infinity;
        path = Math.max(path, preDelay + spring.len[3 + k] + spring.modD + 6 + SPRING_STAGES);
      }
      ring = Math.max(ring, spring.lines[0].buf.length);
    } else if (m === SHIMMER) {
      path += this.shA.win + 4;
      ring = Math.max(ring, this.shA.d.buf.length);
    }
    return Math.max(sr * 0.1, ring, path);
  }

  recentStateIsQuiet(frames) {
    // Pegel im DSP auch bei Mix = 0, geschlossenem Inverse-Gate oder
    // Auslöschung zwischen Leitungen prüfen. Das Pre-Delay enthält den Eingang.
    for (let i = 0; i < NL; i++) {
      if (!this.lines[i].recentIsQuiet(frames) || !this.aps[i].d.recentIsQuiet(frames) ||
          !isQuietState(this.lowSt[i]) || !isQuietState(this.hfSt[i])) return false;
    }
    for (let i = 0; i < this.nDiff; i++) {
      if (!this.difL[i].d.recentIsQuiet(frames) || !this.difR[i].d.recentIsQuiet(frames)) return false;
    }
    if (this.erOn && !this.er.recentIsQuiet(frames)) return false;
    if (!this.toneL.isQuiet() || !this.toneR.isQuiet() || !this.lcL.isQuiet() || !this.lcR.isQuiet() ||
        !this.hcL.isQuiet() || !this.hcR.isQuiet()) return false;

    switch (this.m) {
      case SPRING: return this.spring.recentIsQuiet(frames);
      case SWELL: return this.swT >= this.swRise;
      case BLOOM:
        for (let i = 0; i < 4; i++) {
          if (!this.blL[i].d.recentIsQuiet(frames) || !this.blR[i].d.recentIsQuiet(frames)) return false;
        }
        return isQuietState(this.blLpL) && isQuietState(this.blLpR) &&
          this.blFbL.recentIsQuiet(frames) && this.blFbR.recentIsQuiet(frames);
      case CHOIR:
        for (let i = 0; i < 3; i++) {
          if (!this.fL[i].isQuiet() || !this.fR[i].isQuiet()) return false;
        }
        return true;
      case SHIMMER:
        return this.shA.d.recentIsQuiet(frames) && (!this.shTwo || this.shB.d.recentIsQuiet(frames)) &&
          this.shLp.isQuiet() && this.shHp.isQuiet() && isQuietState(this.shOut);
      case ECHO: return this.tape.recentIsQuiet(frames) && this.tapeLp.isQuiet() && this.tapeHp.isQuiet();
      case INVERSE: return this.invT >= this.invGate && this.envF <= 0.006;
      default: return true;
    }
  }

  advanceSilence(frames) {
    const m = this.m, seconds = frames / this.sr;
    for (let i = 0; i < NL; i++) {
      this.ph[i] = (this.ph[i] + this.phInc[i] * frames) % TAU;
      if (this.driftD > 0) this.ph2[i] = (this.ph2[i] + this.ph2Inc[i] * frames) % TAU;
      this.curLen[i] = this.tgtLen[i];
    }
    if (m === ECHO) {
      this.wowPh = (this.wowPh + TAU * 0.55 * seconds) % TAU;
      this.flPh = (this.flPh + TAU * 6.3 * seconds) % TAU;
      this.tapeTCur = this.tapeT;
    } else if (m === CHOIR) {
      this.choirPh = (this.choirPh + TAU * 0.11 * seconds) % TAU;
    } else if (m === SPRING) {
      this.spring.ph = (this.spring.ph + this.spring.phInc * frames) % TAU;
    } else if (m === SHIMMER) {
      this.shA.advancePhase(frames);
      if (this.shTwo) this.shB.advancePhase(frames);
      this.shEnv *= (1 - 0.00005) ** frames;
    } else if (m === SWELL) {
      this.swT += frames;
      this.swG = 1 - (1 - this.swG) * (1 - 0.02) ** frames;
    } else if (m === INVERSE) {
      this.invT += frames;
      this.invE *= (1 - 0.004) ** frames;
    }
    this.sinceTrig += frames;
    this.envF *= (1 - this.aFr) ** frames;
    this.envS *= (1 - this.aSr) ** frames;
    this.armed ||= this.envF < this.envS * 1.15;
    this.pdCur = this.pdTgt;
    this.feed = this.tFeed; this.dryG = this.tDry; this.wetG = this.tWet;
    this.outG = this.tOut; this.widthS = this.tWidth;
    if (frames % 2) this.dn = -this.dn;
    this.meterCount += frames;
  }

  nextEarlyRandom() {
    this.erSeed = (this.erSeed * 1664525 + 1013904223) >>> 0;
    return this.erSeed / 4294967296;
  }

  update(first) {
    const p = this.p, sr = this.sr, m = p.machine | 0;
    let size = 1, erLvl = 0, erLen = 0.05, nTaps = 0, inDiff = 0.7, apG = 0.5, diffScale = 1, nDiff = 4,
      dampMul = 1, modScale = 1, tankLvl = 1, drift = 0, rtTank = p.rt, spread = 1;
    switch (m) {
      case ROOM: size = 0.3 + 0.5 * p.p1; erLvl = 1.1 * p.p2; erLen = 0.012 + 0.05 * size; nTaps = 14; inDiff = 0.62; apG = 0.42; modScale = 0.5; break;
      case HALL: size = 0.85 + 1.45 * p.p1; erLvl = 0.85 * p.p2; erLen = 0.025 + 0.055 * size; nTaps = 16; inDiff = 0.7; apG = 0.55; break;
      case PLATE: size = 0.5 + 0.65 * p.p2; inDiff = 0.6 + 0.2 * p.p1; apG = 0.38 + 0.32 * p.p1; dampMul = 1.5; break;
      case SPRING: size = 0.45; tankLvl = 0.1; inDiff = 0.5; rtTank = Math.min(p.rt, 1.2); break;
      case SWELL: size = 1.35; erLvl = 0.25; erLen = 0.06; nTaps = 10; inDiff = 0.72; apG = 0.55; break;
      case BLOOM: size = 1.5; inDiff = 0.75; apG = 0.6; modScale = 1.1; break;
      case NEBULA: size = 2.5; inDiff = 0.6 + 0.22 * p.p1; apG = 0.5 + 0.22 * p.p1; nDiff = 6; diffScale = 1.5; drift = p.p2; modScale = 1.25; break;
      case CHOIR: size = 1.4; inDiff = 0.72; apG = 0.55; modScale = 1.5; break;
      case SHIMMER: size = 1.6; inDiff = 0.72; apG = 0.58; modScale = 0.9; break;
      case ECHO: size = 1.2; inDiff = 0.68; apG = 0.5; break;
      case INVERSE: size = 1.0; inDiff = 0.5 + 0.3 * p.p2; apG = 0.4 + 0.25 * p.p2; rtTank = Math.max(1.4, p.rt * 3); break;
      case EARLY: size = 0.5 + 0.4 * p.p1; erLvl = 1.25; erLen = 0.02 + 0.14 * p.p1; nTaps = 24; tankLvl = 0.28; inDiff = 0.6; spread = 0.3 + 0.7 * p.p2; break;
    }
    this.m = m; this.erLvl = erLvl; this.inDiff = inDiff; this.apG = apG; this.nDiff = nDiff;
    this.tankLvl = tankLvl; this.erOn = nTaps > 0;
    this.modD = p.mod * 0.0016 * sr * modScale;
    this.driftD = drift * 0.0045 * sr;

    // Leitungslängen & Allpässe
    for (let i = 0; i < NL; i++) {
      this.tgtLen[i] = BASE_MS[i] * size * sr / 1000;
      this.aps[i].len = Math.max(2, Math.round(AP_MS[i] * Math.min(size, 1.8) * sr / 1000));
      if (first) this.curLen[i] = this.tgtLen[i];
    }
    for (let i = 0; i < 6; i++) {
      this.difL[i].len = Math.max(2, Math.round(DIFF_MS_L[i] * diffScale * sr / 1000));
      this.difR[i].len = Math.max(2, Math.round(DIFF_MS_R[i] * diffScale * sr / 1000));
    }
    // Zweiband-Decay
    const le = p.lowEnd;
    const lowMult = le < 0.5 ? 0.35 + 1.3 * le : 1 + (le - 0.5) * 1.6;
    const fr = !!p.freeze;
    for (let i = 0; i < NL; i++) {
      const L = this.tgtLen[i] + this.aps[i].len;
      if (fr) { this.g[i] = 0.99985; this.gLow[i] = 1; continue; }
      const g = Math.min(0.9995, Math.pow(10, -3 * L / (rtTank * sr)));
      const gl = Math.min(0.9995, Math.pow(10, -3 * L / (rtTank * lowMult * sr)));
      this.g[i] = g; this.gLow[i] = gl / g;
    }
    this.cLow = 1 - Math.exp(-TAU * 260 / sr);
    const dampHz = Math.min(19000, 1800 * Math.pow(2, p.tone * 3.5) * dampMul);
    this.cHf = fr ? 1 : 1 - Math.exp(-TAU * dampHz / sr);

    // Early Reflections (deterministisch aus Seed je Maschine)
    if (nTaps) {
      this.erSeed = 1234 + m * 977;
      let sum = 0;
      for (let k = 0; k < nTaps; k++) {
        const t = 0.0015 + (erLen - 0.0015) * Math.pow((k + this.nextEarlyRandom()) / nTaps, 1.35);
        const amp = Math.exp(-2.6 * t / erLen) * (0.55 + 0.45 * this.nextEarlyRandom()) *
          (this.nextEarlyRandom() < 0.5 ? -1 : 1);
        const pan = 0.5 + (this.nextEarlyRandom() - 0.5) * spread;
        this.erT[k] = Math.max(1, Math.round(t * sr));
        this.erPL[k] = amp * Math.cos(pan * Math.PI / 2);
        this.erPR[k] = amp * Math.sin(pan * Math.PI / 2);
        sum += amp * amp;
      }
      const norm = 0.9 / Math.sqrt(sum);
      for (let k = 0; k < nTaps; k++) { this.erPL[k] *= norm; this.erPR[k] *= norm; }
    }
    this.erN = nTaps;

    // Maschinen-spezifisch
    this.swRise = (0.06 + 2.9 * p.p1 * p.p1) * sr;
    this.swBoth = machineChoice(SWELL, 'p2', p.p2) === 1;
    this.blScale = 0.4 + 1.4 * p.p1;
    for (let i = 0; i < 4; i++) {
      this.blL[i].len = Math.round(BLOOM_MS_L[i] * this.blScale * sr / 1000);
      this.blR[i].len = Math.round(BLOOM_MS_R[i] * this.blScale * sr / 1000);
    }
    this.blFb = p.p2 * 0.82;
    const iv = SHIM_INTERVALS[machineChoice(SHIMMER, 'p2', p.p2)];
    this.shA.setSemis(iv[0]);
    this.shTwo = iv.length > 1;
    if (this.shTwo) this.shB.setSemis(iv[1]);
    this.shAmt = p.p1 * 0.62;
    this.choirMix = p.p2;
    this.tapeT = (0.06 + 0.54 * p.p1) * sr;
    this.tapeFb = p.p2 * 0.88;
    this.invGate = Math.max(0.05, p.rt) * sr;
    this.invShape = machineChoice(INVERSE, 'p1', p.p1);
    if (m === SPRING) {
      const springs = 1 + machineChoice(SPRING, 'p2', p.p2);
      const tHz = 1500 + 5500 * p.tone;
      this.spring.set(p.rt, springs, tHz, 1 + 7 * p.p1 * p.p1, p.mod, fr);
    }

    // Wet-EQ
    this.toneL.set('hs', 3200, 0.7, (p.tone - 0.5) * 10, sr); this.toneR.set('hs', 3200, 0.7, (p.tone - 0.5) * 10, sr);
    this.lcL.set('hp', p.lowCutHz, 0.7, 0, sr); this.lcR.set('hp', p.lowCutHz, 0.7, 0, sr);
    this.hcL.set('lp', p.highCutHz, 0.7, 0, sr); this.hcR.set('lp', p.highCutHz, 0.7, 0, sr);

    // Zielwerte für Glättung
    this.prepareMix();
    this.tWidth = p.width;
    this.pdTgt = Math.max(0, p.predelayMs) * sr / 1000;
    if (first) {
      this.pdCur = this.pdTgt; this.feed = this.tFeed; this.dryG = this.tDry; this.wetG = this.tWet;
      this.outG = this.tOut; this.widthS = this.tWidth;
    }
  }

  prepareMix() {
    const { mix, killDry, freeze } = this.p;
    this.tDry = killDry ? 0 : Math.min(1, 2 * (1 - mix));
    this.tWet = Math.min(1, 2 * mix);
    this.tFeed = freeze ? 0 : 1;
  }

  setVowel() {
    const v = Math.max(0, Math.min(3.999, this.vowelPos));
    const i = Math.floor(v), f = v - i;
    const sr = this.sr;
    for (let k = 0; k < 3; k++) {
      const hz = VOWELS[i][k] * (1 - f) + VOWELS[i + 1][k] * f;
      this.fL[k].set('bp', hz, 7, 0, sr);
      this.fR[k].set('bp', hz * 1.025, 7, 0, sr);
    }
  }

  render(iL, iR, oL, oR, start = 0, end = oL.length, sanitize = false) {
    const N = end - start;
    const sr = this.sr, m = this.m;
    const lines = this.lines, aps = this.aps, y = this.y, fb = this.fb;
    const g = this.g, gLow = this.gLow, lowSt = this.lowSt, hfSt = this.hfSt;
    const curLen = this.curLen, tgtLen = this.tgtLen, ph = this.ph, phInc = this.phInc, ph2 = this.ph2, ph2Inc = this.ph2Inc;
    const cLow = this.cLow, cHf = this.cHf, apG = this.apG, modD = this.modD, driftD = this.driftD;
    const inDiff = this.inDiff, inDiff2 = inDiff * 0.83, nDiff = this.nDiff;
    const difL = this.difL, difR = this.difR;
    const sm = 0.0025, smLen = 0.00012;
    let pkIn = this.pkIn, pkOut = this.pkOut, pkWet = this.pkWet;

    if (m === CHOIR) {
      this.choirPh += TAU * 0.11 * N / sr; if (this.choirPh > TAU) this.choirPh -= TAU;
      this.vowelPos = this.p.p1 * 4 + Math.sin(this.choirPh) * 0.55 * this.p.mod;
      this.setVowel();
    }

    for (let n = start; n < end; n++) {
      let xl = iL ? iL[n] : 0, xr = iR ? iR[n] : 0;
      if (sanitize) {
        if (!Number.isFinite(xl)) xl = 0;
        if (!Number.isFinite(xr)) xr = 0;
      }
      const ax = Math.abs(xl) > Math.abs(xr) ? Math.abs(xl) : Math.abs(xr);
      if (ax > pkIn) pkIn = ax;

      // Glättung
      this.feed += (this.tFeed - this.feed) * sm;
      this.dryG += (this.tDry - this.dryG) * sm;
      this.wetG += (this.tWet - this.wetG) * sm;
      this.outG += (this.tOut - this.outG) * sm;
      this.widthS += (this.tWidth - this.widthS) * sm;
      this.pdCur += (this.pdTgt - this.pdCur) * 0.0006;

      // Onset-Detektor
      this.envF += (ax - this.envF) * (ax > this.envF ? this.aFa : this.aFr);
      this.envS += (ax - this.envS) * (ax > this.envS ? this.aSa : this.aSr);
      this.sinceTrig++;
      let trig = false;
      if (this.armed && this.envF > 0.006 && this.envF > this.envS * 2.2 && this.sinceTrig > sr * 0.06) {
        trig = true; this.armed = false; this.sinceTrig = 0;
      } else if (!this.armed && this.envF < this.envS * 1.15) this.armed = true;

      // Pre-Delay
      let a = this.pdL.lin(this.pdCur + 1), b = this.pdR.lin(this.pdCur + 1);
      this.pdL.write(xl); this.pdR.write(xr);
      const feed = this.feed;
      a *= feed; b *= feed;
      let dryL = xl, dryR = xr;

      // Swell
      if (m === SWELL) {
        if (trig) this.swT = 0;
        this.swT++;
        const t = this.swT / this.swRise;
        const s = t >= 1 ? 1 : t * t * (3 - 2 * t);
        this.swG += (s - this.swG) * 0.02;
        a *= this.swG; b *= this.swG;
        if (this.swBoth) { dryL *= this.swG; dryR *= this.swG; }
      }

      // Bandecho
      let echoL = 0, echoR = 0;
      if (m === ECHO) {
        this.tapeTCur += (this.tapeT - this.tapeTCur) * 0.00008;
        this.wowPh += TAU * 0.55 / sr; if (this.wowPh > TAU) this.wowPh -= TAU;
        this.flPh += TAU * 6.3 / sr; if (this.flPh > TAU) this.flPh -= TAU;
        const wf = this.p.mod * (Math.sin(this.wowPh) * 0.0018 + Math.sin(this.flPh) * 0.00018) * sr;
        const T = this.tapeTCur + wf;
        const h1 = this.tape.cubic(T * 0.42 + 3), h2 = this.tape.cubic(T * 0.71 + 3), h3 = this.tape.cubic(T + 3);
        let fbv = this.tapeHp.run(this.tapeLp.run(h3)) * this.tapeFb;
        fbv = Math.tanh(fbv * 1.2) / 1.2;
        this.tape.write(Math.tanh((a + b) * 0.5 * 1.1) + fbv);
        echoL = h1 * 0.45 + h3 * 0.8; echoR = h2 * 0.55 + h3 * 0.8;
        a = a * 0.45 + echoL * 0.7; b = b * 0.45 + echoR * 0.7;
      }

      // Early Reflections
      let erL = 0, erR = 0;
      if (this.erOn) {
        const er = this.er, T = this.erT, PL = this.erPL, PR = this.erPR, k2 = this.erN;
        for (let k = 0; k < k2; k++) { const v = er.tap(T[k]); erL += v * PL[k]; erR += v * PR[k]; }
        er.write((a + b) * 0.5);
      }

      let tl = a + erL * 0.3, tr = b + erR * 0.3;

      // Bloom
      if (m === BLOOM) {
        let bl = tl + this.blFbL.tap(Math.round(sr * 0.031)) * this.blFb;
        let br = tr + this.blFbR.tap(Math.round(sr * 0.037)) * this.blFb;
        for (let i = 0; i < 4; i++) { bl = this.blL[i].run(bl, 0.62); br = this.blR[i].run(br, 0.62); }
        this.blLpL += 0.25 * (bl - this.blLpL); this.blLpR += 0.25 * (br - this.blLpR);
        this.blFbL.write(this.blLpR); this.blFbR.write(this.blLpL);
        tl = bl * 0.8; tr = br * 0.8;
      }

      // Shimmer-Rückführung
      if (m === SHIMMER) { tl += this.shOut; tr -= this.shOut * 0.9; }

      // Eingangs-Diffusion
      for (let i = 0; i < nDiff; i++) {
        const gg = i < 2 ? inDiff : inDiff2;
        tl = difL[i].run(tl, gg); tr = difR[i].run(tr, gg);
      }

      // FDN
      this.dn = -this.dn;
      let tankL = 0, tankR = 0;
      for (let i = 0; i < NL; i++) {
        curLen[i] += (tgtLen[i] - curLen[i]) * smLen;
        let p1 = ph[i] + phInc[i]; if (p1 > TAU) p1 -= TAU; ph[i] = p1;
        let d = curLen[i] + modD * Math.sin(p1);
        if (driftD > 0) { let p2 = ph2[i] + ph2Inc[i]; if (p2 > TAU) p2 -= TAU; ph2[i] = p2; d += driftD * (1 + Math.sin(p2)); }
        let s = lines[i].cubic(d);
        // In-Loop-Allpass (Dichte)
        const ap = aps[i], z = ap.d.tap(ap.len), w = s + apG * z;
        ap.d.write(w); s = z - apG * w;
        // Zweiband-Decay + HF-Dämpfung
        const lo = lowSt[i] + cLow * (s - lowSt[i]); lowSt[i] = lo;
        s = s - lo + lo * gLow[i];
        const hf = hfSt[i] + cHf * (s - hfSt[i]) + this.dn; hfSt[i] = hf;
        s = hf * g[i];
        y[i] = s;
        tankL += s * OUT_L[i]; tankR += s * OUT_R[i];
      }
      // Hadamard-Mischung
      for (let i = 0; i < NL; i++) fb[i] = y[i];
      for (let h = 1; h < NL; h <<= 1) {
        for (let i = 0; i < NL; i += h << 1) {
          for (let j = i; j < i + h; j++) { const u = fb[j], v = fb[j + h]; fb[j] = u + v; fb[j + h] = u - v; }
        }
      }
      const il = tl * 0.5, ir = tr * 0.5;
      for (let i = 0; i < NL; i++) lines[i].write(fb[i] * HAD + il * INJ[i] + ir * INJ_R[i]);

      tankL *= OUT_NORM * 0.9; tankR *= OUT_NORM * 0.9;
      let wetL = tankL * this.tankLvl + erL * this.erLvl;
      let wetR = tankR * this.tankLvl + erR * this.erLvl;

      // Maschinen-Nachstufe
      if (m === SPRING) {
        this.spring.run(a, b);
        wetL += this.spring.oL; wetR += this.spring.oR;
      } else if (m === CHOIR) {
        let cl = 0, cr = 0;
        for (let k = 0; k < 3; k++) { cl += this.fL[k].run(tankL) * FORMANT_GAIN[k]; cr += this.fR[k].run(tankR) * FORMANT_GAIN[k]; }
        const cm = this.choirMix;
        wetL = wetL * (1 - cm * 0.85) + cl * 2.6 * cm;
        wetR = wetR * (1 - cm * 0.85) + cr * 2.6 * cm;
      } else if (m === SHIMMER) {
        let sIn = this.shLp.run(this.shHp.run((tankL + tankR) * 0.5));
        let sh = this.shA.run(sIn);
        if (this.shTwo) sh = (sh + this.shB.run(sIn)) * 0.7071;
        sh = Math.tanh(sh * 1.5) / 1.5;
        // Regelung: Rückführung wird zurückgenommen, sobald der Tank laut wird
        const lvl = Math.abs(tankL) + Math.abs(tankR);
        this.shEnv += (lvl - this.shEnv) * (lvl > this.shEnv ? 0.002 : 0.00005);
        const agc = 1 / (1 + Math.max(0, this.shEnv - 0.12) * 9);
        this.shOut = sh * this.shAmt * 1.6 * agc;
        wetL += sh * this.shAmt * 0.35; wetR += sh * this.shAmt * 0.35;
      } else if (m === INVERSE) {
        if (trig) this.invT = 0;
        if (this.invShape === 1 && this.envF > 0.006) this.invT = Math.min(this.invT, 0);
        this.invT++;
        const G = this.invGate, t = this.invT;
        let tgt = 0;
        if (t < G) {
          if (this.invShape === 0) { const r = t / G; tgt = r * Math.sqrt(r); }
          else if (this.invShape === 1) tgt = 1;
          else tgt = Math.sin(Math.PI * t / G);
        }
        const k = tgt > this.invE ? 0.01 : 0.004;
        this.invE += (tgt - this.invE) * k;
        wetL *= this.invE * 1.4; wetR *= this.invE * 1.4;
      } else if (m === ECHO) {
        wetL += echoL * 0.55; wetR += echoR * 0.55;
      }

      // Wet-EQ
      wetL = this.hcL.run(this.lcL.run(this.toneL.run(wetL)));
      wetR = this.hcR.run(this.lcR.run(this.toneR.run(wetR)));
      // Breite (M/S)
      const mid = (wetL + wetR) * 0.5, side = (wetL - wetR) * 0.5 * this.widthS;
      wetL = mid + side; wetR = mid - side;
      const aw = Math.abs(wetL) > Math.abs(wetR) ? Math.abs(wetL) : Math.abs(wetR);
      if (aw > pkWet) pkWet = aw;

      const L = (dryL * this.dryG + wetL * this.wetG) * this.outG;
      const R = (dryR * this.dryG + wetR * this.wetG) * this.outG;
      const ao = this.writeSample(oL, oR, n, L, R);
      if (ao > pkOut) pkOut = ao;
    }

    this.meterCount += N;
    this.pkIn = pkIn; this.pkOut = pkOut; this.pkWet = pkWet;
  }

  writeSample(oL, oR, n, L, R) {
    oL[n] = L;
    if (oR !== oL) oR[n] = R;
    return Math.max(Math.abs(L), Math.abs(R));
  }

  takeMeter(meter) {
    if (this.meterCount < this.sr / 30) return undefined;
    meter ??= { type: 'meter' };
    meter.in = this.pkIn; meter.out = this.pkOut; meter.wet = this.pkWet;
    meter.trig = this.sinceTrig < this.sr * 0.04;
    this.meterCount = 0; this.pkIn = 0; this.pkOut = 0; this.pkWet = 0;
    return meter;
  }
}
