/* DA SKY – gemeinsame Maschinenbeschreibungen für Web-App und Plugin-Fenster */
const SKY_CONTROLS = (() => {
  // ---------- Formatierung ----------
  const fmtS = (s) => s < 1 ? `${Math.round(s * 1000)} ms` : `${s.toFixed(s < 10 ? 2 : 1)} s`;
  const pct = (v) => `${Math.round(v * 100)} %`;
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

  const ADV_DEF = { lowEnd: 0.5, lowCut: 0.18, highCut: 0.85, width: 0.667, output: 0.5 };

  const lowCutHz = (v) => 20 * Math.pow(20, v);
  const highCutHz = (v) => 1500 * Math.pow(13.33, v);
  const outDb = (v) => (v - 0.5) * 24;
  const rtOf = (m, v) => MACHINES[m].decay[0] * Math.pow(MACHINES[m].decay[1] / MACHINES[m].decay[0], v);
  const predelayMs = (v) => 500 * v * v;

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

  return { MACHINES, FACTORY, ADV_DEF, fmtS, pct, lowCutHz, highCutHz, outDb, rtOf, predelayMs };
})();
