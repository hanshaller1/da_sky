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

  return { MACHINES, fmtS, pct };
})();
