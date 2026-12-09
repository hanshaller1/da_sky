/* DA SKY – gemeinsame Darstellung von Drehreglern und Spektrum */
const SKY_PEDAL = (() => {
  'use strict';

  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  const SVGNS = 'http://www.w3.org/2000/svg';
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

  function makeKnobFace(container, key) {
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
    return { cell, el: k, val: svg.querySelector('.val'), ptr: svg.querySelector('.ptr'), lab, out: val };
  }

  function paintKnobFace(o, v, def) {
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

  function createSpectrum(viz, idle = true) {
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
    let bins = null, rows = [], source;
    function sizeViz() {
      const r = viz.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
      if (viz.width === w && viz.height === h) return;
      viz.width = w; viz.height = h;
      vctx.fillStyle = palette[0]; vctx.fillRect(0, 0, w, h);
      if (idle) drawIdle();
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
    function draw(analyser) {
      sizeViz();
      const w = viz.width, h = viz.height;
      if (!bins || bins.length !== analyser.frequencyBinCount) bins = new Uint8Array(analyser.frequencyBinCount);
      analyser.getByteFrequencyData(bins);
      if (source !== analyser) { source = analyser; rows = []; }
      if (!rows.length || rows.length !== h) {
        rows = new Array(h);
        const ny = analyser.context.sampleRate / 2;
        for (let y = 0; y < h; y++) {
          const f = 40 * Math.pow(16000 / 40, 1 - y / Math.max(1, h - 1));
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

    function clear() {
      sizeViz();
      vctx.fillStyle = palette[0];
      vctx.fillRect(0, 0, viz.width, viz.height);
    }

    return { resize: sizeViz, draw, clear };
  }

  return { defsSvg, makeKnobFace, paintKnobFace, createSpectrum };
})();
