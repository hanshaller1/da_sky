/* DA SKY – Effektpedal im PHASE-Fenster */
(async () => {
  'use strict';
  const host = await window.phasefxHost;
  if (!host) return;

  const $ = id => document.getElementById(id);
  const clamp = (v, min = 0, max = 1) => Math.min(max, Math.max(min, v));
  const { MACHINES, FACTORY, ADV_DEF, fmtS, pct, lowCutHz, highCutHz, rtOf, predelayMs } = SKY_CONTROLS;
  const { defsSvg, makeKnobFace, paintKnobFace, createSpectrum } = SKY_PEDAL;
  const mainKeys = ['decay', 'preDelay', 'mix', 'tone', 'p1', 'p2', 'mod'];
  const advancedKeys = ['lowEnd', 'lowCut', 'highCut', 'width'];
  const send = host.placement === 'send';
  const inactive = key => send && (key === 'mix' || key === 'killDry');
  const spec = new Map(host.manifest.parameters.map(control => [control.key, control]));
  const values = {};
  for (const [key, { default: initial }] of spec) {
    const value = host.get(key);
    values[key] = Number.isFinite(value) ? value : initial;
  }

  const knobs = new Map();
  let activeEdit, presetEdit, closed = false;
  let renderFrame = 0, signalFrame = 0, presetFrame = 0, wheelEnd = 0, readTimer = 0;
  let readKey;
  function endEdit(id = activeEdit) {
    if (activeEdit === undefined || activeEdit !== id) return;
    activeEdit = undefined;
    host.endEdit();
  }

  function edit(entries, id) {
    if (closed || (presetEdit && presetEdit !== id)) return false;
    const next = [];
    for (const [key, value] of entries) {
      if (inactive(key) || !Number.isFinite(value)) continue;
      const { min, max, options } = spec.get(key);
      const clamped = clamp(value, min, max);
      const nearest = options?.reduce((best, option) =>
        Math.abs(option.value - clamped) < Math.abs(best - clamped) ? option.value : best, options[0].value);
      const resolved = nearest ?? clamped;
      if (resolved !== values[key]) next.push([key, resolved]);
    }
    if (!next.length) return false;
    const gesture = id ?? Symbol();
    if (activeEdit !== gesture) {
      endEdit();
      host.beginEdit();
      activeEdit = gesture;
    }
    try {
      for (const [key, value] of next) {
        values[key] = value;
        host.set(key, value);
      }
    } finally {
      if (id === undefined) endEdit(gesture);
    }
    scheduleRender();
    return true;
  }

  const lowEndFactor = value => value < 0.5 ? 0.35 + 1.3 * value : 1 + (value - 0.5) * 1.6;
  function patchValues(machine, params, advanced) {
    return {
      machine, decay: rtOf(machine, params.decay), preDelay: predelayMs(params.predelay) / 1000,
      mix: params.mix, tone: (params.tone - 0.5) * 10, p1: params.p1, p2: params.p2, mod: params.mod,
      lowEnd: lowEndFactor(advanced.lowEnd), lowCut: lowCutHz(advanced.lowCut),
      highCut: highCutHz(advanced.highCut), width: advanced.width * 1.5
    };
  }

  function knobScale(key) {
    const control = spec.get(key);
    if (key !== 'decay') return control;
    const [min, max] = MACHINES[values.machine].decay;
    return { min, max, log: true };
  }

  function knobPosition(key) {
    const { min, max, log } = knobScale(key);
    const value = values[key];
    if (inactive(key)) return 1;
    if (key === 'preDelay') return clamp(Math.sqrt(value / max));
    if (key === 'lowEnd') return clamp(value < 1 ? (value - .35) / 1.3 : .5 + (value - 1) / 1.6);
    return clamp(log ? Math.log(value / min) / Math.log(max / min) : (value - min) / (max - min));
  }

  function knobValue(key, position) {
    const { min, max, log } = knobScale(key);
    const n = clamp(position);
    if (key === 'preDelay') return max * n * n;
    if (key === 'lowEnd') return lowEndFactor(n);
    return log ? min * (max / min) ** n : min + (max - min) * n;
  }

  const formatHz = value => value >= 1000 ? (value / 1000).toFixed(1) + ' kHz' : Math.round(value) + ' Hz';
  function knobInfo(key) {
    const machine = MACHINES[values.machine];
    const value = values[key];
    if (key === 'p1' || key === 'p2') {
      const [label, format] = machine[key];
      // The DSP's choice thresholds for Inverse and Swell differ from the
      // evenly spaced labels used by the standalone app's continuous knobs.
      const display = machine.name === 'Inverse' && key === 'p1'
        ? ['Reverse', 'Gate', 'Swoosh'][value < .34 ? 0 : value < .67 ? 1 : 2]
        : machine.name === 'Swell' && key === 'p2' ? (value > .5 ? 'Hall + Dry' : 'Nur Hall') : format(value);
      return { label, display, param: true };
    }
    const { label, unit } = spec.get(key);
    if (key === 'decay') return { label: machine.decayLabel || label, display: fmtS(value) };
    if (key === 'preDelay') return { label, display: Math.round(value * 1000) + ' ms' };
    if (key === 'tone') return { label, display: (value > 0 ? '+' : '') + value.toFixed(1) + ' dB' };
    if (key === 'lowEnd') return { label: 'Low End', display: pct(value) };
    if (key === 'width') return { label: 'Breite', display: pct(value) };
    if (inactive(key)) return { label, display: '100 % Wet' };
    return { label, display: unit === 'hz' ? formatHz(value) : pct(value) };
  }

  function showReadout(key) {
    readKey = key;
    clearTimeout(readTimer);
    readTimer = setTimeout(() => { readKey = undefined; scheduleRender(); }, 2200);
    scheduleRender();
  }

  function addKnob(container, key) {
    const face = makeKnobFace(container, key);
    knobs.set(key, face);
    const knob = face.el;
    if (inactive(key)) {
      face.cell.classList.add('inactive');
      knob.tabIndex = -1;
      knob.setAttribute('aria-disabled', 'true');
      return;
    }
    let drag;
    const move = (position, gesture) => {
      edit([[key, knobValue(key, position)]], gesture);
      showReadout(key);
    };
    knob.addEventListener('pointerdown', event => {
      if (event.button !== 0 || drag) return;
      knob.setPointerCapture(event.pointerId);
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, position: knobPosition(key) };
      event.preventDefault();
      knob.focus();
    });
    knob.addEventListener('pointermove', event => {
      if (!drag || drag.id !== event.pointerId) return;
      const travel = drag.y - event.clientY + (event.clientX - drag.x) * .5;
      if (travel) move(drag.position + travel / (event.shiftKey ? 900 : 220), drag);
    });
    knob.addEventListener('lostpointercapture', event => {
      if (!drag || drag.id !== event.pointerId) return;
      endEdit(drag);
      drag = undefined;
    });
    const wheel = Symbol(), keyboard = Symbol();
    knob.addEventListener('wheel', event => {
      event.preventDefault();
      if (drag || !event.deltaY) return;
      move(knobPosition(key) - Math.sign(event.deltaY) * (event.shiftKey ? .005 : .02), wheel);
      if (activeEdit === wheel) {
        clearTimeout(wheelEnd);
        wheelEnd = setTimeout(() => endEdit(wheel), 160);
      }
    }, { passive: false });
    knob.addEventListener('dblclick', () => {
      const machine = values.machine;
      edit([[key, patchValues(machine, MACHINES[machine].def, ADV_DEF)[key]]]);
      showReadout(key);
    });
    const steps = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 5, PageDown: -5 };
    knob.addEventListener('keydown', event => {
      let position = knobPosition(key);
      if (event.key === 'Home') position = 0;
      else if (event.key === 'End') position = 1;
      else if (Object.hasOwn(steps, event.key)) {
        const step = event.key.startsWith('Page') ? .02 : event.shiftKey ? .005 : .02;
        position += steps[event.key] * step;
      } else return;
      event.preventDefault();
      event.stopPropagation();
      move(position, keyboard);
    });
    knob.addEventListener('keyup', event => {
      if (Object.hasOwn(steps, event.key) || event.key === 'Home' || event.key === 'End') endEdit(keyboard);
    });
    knob.addEventListener('blur', () => endEdit(keyboard));
    knob.addEventListener('focus', () => showReadout(key));
  }

  const machineList = $('machines');
  const machineButtons = MACHINES.map((machine, i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'mach';
    button.setAttribute('role', 'radio');
    button.textContent = machine.name;
    button.title = machine.desc;
    button.addEventListener('click', () => {
      readKey = undefined;
      edit([['machine', i]]);
    });
    machineList.append(button);
    return button;
  });
  machineList.addEventListener('keydown', event => {
    if (!['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    const dir = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1;
    const i = (values.machine + dir + MACHINES.length) % MACHINES.length;
    readKey = undefined;
    edit([['machine', i]]);
    machineButtons[i].focus();
  });

  defsSvg();
  mainKeys.forEach(key => addKnob($('mainKnobs'), key));
  advancedKeys.forEach(key => addKnob($('advKnobs'), key));
  const preset = $('preset');
  FACTORY.forEach(({ name }, i) => preset.add(new Option(name, i)));
  preset.addEventListener('change', async () => {
    if (preset.value === '' || presetEdit) return;
    const { machine, params, adv } = FACTORY[+preset.value];
    const entries = Object.entries(patchValues(machine, params, adv));
    const gesture = Symbol();
    preset.value = '';
    preset.disabled = true;
    presetEdit = gesture;
    readKey = undefined;
    try {
      if (host.placement !== 'insert') {
        edit(entries, gesture);
        return;
      }
      // Track FX writes like the current PHASE panel. Let its view commit each
      // value before the next write so P-Lock mode keeps every lock.
      for (const [key, value] of entries) {
        if (closed) break;
        if (!edit([[key, value]], gesture)) continue;
        for (let frame = 0; frame < 4 && host.get(key) !== values[key]; frame++) {
          await new Promise(resolve => {
            presetFrame = requestAnimationFrame(resolve);
          });
        }
      }
    } finally {
      endEdit(gesture);
      presetEdit = undefined;
      preset.disabled = false;
    }
  });
  const freeze = $('freeze');
  freeze.addEventListener('click', () => edit([['freeze', 1 - values.freeze]]));
  const killDry = $('killDry');
  killDry.disabled = inactive('killDry');
  killDry.closest('label').classList.toggle('inactive', killDry.disabled);
  killDry.addEventListener('change', () => edit([['killDry', Number(killDry.checked)]]));
  document.addEventListener('keydown', event => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || /^(INPUT|SELECT|TEXTAREA)$/.test(event.target.tagName)) return;
    if (event.key === 'f' || event.key === 'F') edit([['freeze', 1 - values.freeze]]);
  });

  function scheduleRender() {
    if (!renderFrame) renderFrame = requestAnimationFrame(render);
  }

  function render() {
    renderFrame = 0;
    for (const [key, face] of knobs) {
      const { label, display, param } = knobInfo(key);
      paintKnobFace(face, knobPosition(key), { label, param, fmt: () => display });
    }
    machineButtons.forEach((button, i) => {
      button.setAttribute('aria-checked', String(i === values.machine));
      button.tabIndex = i === values.machine ? 0 : -1;
    });
    const machine = MACHINES[values.machine];
    const isFrozen = Boolean(values.freeze);
    freeze.setAttribute('aria-pressed', String(isFrozen));
    $('flagFreeze').hidden = !isFrozen;
    $('ledFreeze').classList.toggle('ice', isFrozen);
    killDry.checked = killDry.disabled || Boolean(values.killDry);
    $('lcdMachine').textContent = machine.name.toUpperCase();
    const lcd = $('lcdRead');
    if (readKey) {
      const { label, display } = knobInfo(readKey);
      const value = document.createElement('b');
      value.textContent = display;
      lcd.replaceChildren(label.toUpperCase() + ' ', value);
    } else lcd.textContent = machine.desc;
  }

  const location = host.location || 'PHASE';
  $('place').textContent = send ? location + ' · Nur Hall' : location;
  $('lcdPreset').textContent = send ? 'SEND · WET' : 'STEREO REVERB';
  $('unhosted').hidden = true;
  document.querySelector('.hosted').hidden = false;

  const spectrum = createSpectrum($('viz'), false);
  const inputMeter = $('mIn'), outputMeter = $('mOut');
  function watchMonitor(monitor) {
    cancelAnimationFrame(signalFrame);
    spectrum.clear();
    inputMeter.style.height = outputMeter.style.height = '0%';
    const taps = monitor?.analysers?.();
    if (!taps?.in || !taps.out) return;
    const meters = [[taps.in, inputMeter], [taps.out, outputMeter]].map(([analyser, meter]) => ({
      analyser, meter, samples: new Float32Array(analyser.fftSize)
    }));
    function drawSignal() {
      spectrum.draw(taps.out);
      for (const { analyser, meter, samples } of meters) {
        analyser.getFloatTimeDomainData(samples);
        let peak = 0;
        for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
        meter.style.height = clamp((20 * Math.log10(peak + 1e-9) + 60) / 60) * 100 + '%';
      }
      signalFrame = requestAnimationFrame(drawSignal);
    }
    signalFrame = requestAnimationFrame(drawSignal);
  }

  const stopValues = host.subscribe((key, value) => {
    if (!spec.has(key) || !Number.isFinite(value) || values[key] === value) return;
    values[key] = value;
    scheduleRender();
  });
  const stopMonitor = host.subscribeMonitor(watchMonitor);
  watchMonitor(host.monitor());
  render();
  window.addEventListener('pagehide', () => {
    closed = true;
    endEdit();
    stopValues();
    stopMonitor();
    clearTimeout(wheelEnd);
    clearTimeout(readTimer);
    cancelAnimationFrame(renderFrame);
    cancelAnimationFrame(signalFrame);
    cancelAnimationFrame(presetFrame);
  }, { once: true });
})();
