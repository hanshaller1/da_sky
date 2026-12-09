(() => {
  'use strict';
  const { MACHINES, fmtS, pct } = SKY_CONTROLS;
  const groups = [
    ['Hall', ['decay', 'preDelay', 'p1', 'p2', 'mod', 'freeze']],
    ['Klang & Mix', ['tone', 'lowEnd', 'lowCut', 'highCut', 'width', 'mix', 'killDry']]
  ];
  const meterKeys = ['in', 'wet', 'out'];
  const keys = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End'];
  const number = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 });

  function format(value, unit) {
    if (unit === 'time') return fmtS(value);
    if (unit === 'percent') return pct(value);
    if (unit === 'db') return (value > 0 ? '+' : '') + number.format(value) + ' dB';
    if (unit === 'hz') return value >= 1000 ? number.format(value / 1000) + ' kHz' : number.format(value) + ' Hz';
    return number.format(value);
  }

  async function mount() {
    const host = await window.phasefxHost;
    if (!host) return;
    const values = new Map();
    const definitions = new Map(host.manifest.parameters.map(control => [control.key, control]));
    for (const [key, control] of definitions) {
      const current = host.get(key);
      values.set(key, Number.isFinite(current) ? current : control.default);
    }
    const fields = new Map();
    let gesture;

    function beginEdit(id) {
      if (gesture === id) return;
      if (gesture !== undefined) host.endEdit();
      gesture = id;
      host.beginEdit();
    }

    function endEdit(id = gesture) {
      if (gesture === undefined || gesture !== id) return;
      gesture = undefined;
      host.endEdit();
    }

    function show(key, value) {
      values.set(key, value);
      fields.get(key)?.(value);
      if (key === 'machine') {
        for (const dynamic of ['decay', 'p1', 'p2']) fields.get(dynamic)?.(values.get(dynamic));
      }
    }

    function buildField(key) {
      const field = document.createElement('label');
      field.className = 'control';
      const name = document.createElement('span');
      field.append(name);
      const { label, min, max, step, unit, log, options, button } = definitions.get(key);
      name.textContent = key === 'mix' || key === 'killDry' ? label + ' (Insert)' : label;

      function change(value) {
        host.set(key, value);
        show(key, value);
      }

      function commit(id, value) {
        beginEdit(id);
        try { change(value); }
        finally { endEdit(id); }
      }

      if (button) {
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.setAttribute('aria-label', name.textContent);
        fields.set(key, value => {
          const on = value >= 0.5;
          toggle.setAttribute('aria-pressed', String(on));
          toggle.textContent = options[Number(on)].label;
        });
        toggle.addEventListener('click', () => commit(toggle, values.get(key) >= 0.5 ? 0 : 1));
        field.append(toggle);
      } else if (options) {
        const select = document.createElement('select');
        for (const option of options) select.add(new Option(option.label, option.value));
        fields.set(key, value => { select.value = String(value); });
        select.addEventListener('change', () => commit(select, +select.value));
        field.append(select);
      } else {
        const slider = document.createElement('input');
        slider.type = 'range';
        slider.min = log ? 0 : min;
        slider.max = log ? 1 : max;
        slider.step = log ? 0.001 : (step ?? (max - min) / 1000);
        const output = document.createElement('span');
        output.className = 'readout';
        output.setAttribute('aria-hidden', 'true');
        const logRange = log ? Math.log(max / min) : 0;
        fields.set(key, value => {
          const machine = MACHINES[Math.round(values.get('machine'))];
          const machineParam = key === 'p1' || key === 'p2' ? machine[key] : undefined;
          if (machineParam) name.textContent = machineParam[0];
          if (key === 'decay') name.textContent = machine.decayLabel || label;
          slider.value = log ? Math.log(value / min) / logRange : value;
          output.textContent = machineParam ? machineParam[1](value) : format(value, unit);
          slider.setAttribute('aria-valuetext', output.textContent);
        });
        slider.addEventListener('pointerdown', event => {
          if (event.button === 0) beginEdit(event.pointerId);
        });
        slider.addEventListener('keydown', event => {
          if (keys.includes(event.key)) beginEdit(slider);
        });
        slider.addEventListener('keyup', event => {
          if (keys.includes(event.key)) endEdit(slider);
        });
        slider.addEventListener('blur', () => endEdit(slider));
        slider.addEventListener('input', () => {
          const raw = +slider.value;
          const scaled = log ? min * Math.exp(raw * logRange) : raw;
          const value = Math.max(min, Math.min(max, step ? min + Math.round((scaled - min) / step) * step : scaled));
          if (gesture === undefined) commit(slider, value);
          else change(value);
        });
        field.append(slider, output);
      }
      fields.get(key)(values.get(key));
      return field;
    }

    document.getElementById('machine').append(buildField('machine'));
    const controls = document.getElementById('controls');
    for (const [label, group] of groups) {
      const fieldset = document.createElement('fieldset');
      const legend = document.createElement('legend');
      legend.textContent = label;
      fieldset.append(legend, ...group.map(buildField));
      controls.append(fieldset);
    }

    const meters = meterKeys.map(key => document.getElementById('meter-' + key));
    let stopMeter = () => {};
    function showMonitor(monitor) {
      stopMeter();
      meters.forEach(meter => { meter.value = meter.min; });
      stopMeter = monitor?.subscribe(data => {
        if (data?.type !== 'meter') return;
        for (const [index, key] of meterKeys.entries()) {
          const meter = meters[index];
          meter.value = Math.max(meter.min, Math.min(meter.max, 20 * Math.log10(data[key])));
        }
      }) ?? (() => {});
    }

    const stopValues = host.subscribe(show);
    const stopMonitor = host.subscribeMonitor(showMonitor);
    showMonitor(host.monitor());
    window.addEventListener('pointerup', event => endEdit(event.pointerId));
    window.addEventListener('pointercancel', event => endEdit(event.pointerId));
    window.addEventListener('blur', () => endEdit());
    window.addEventListener('pagehide', () => {
      endEdit();
      stopMeter();
      stopValues();
      stopMonitor();
    }, { once: true });
  }
  mount();
})();
