const TEMPO = '__tempo';
const MAX_SEGMENTS = 8;
const INPUT_THRESHOLD = 1e-7;
const OUTPUT_THRESHOLD = 1e-6;
const INPUT_SIGNAL = 1;
const INPUT_INVALID = 2;
const coreKeys = { decay: 'rt', preDelay: 'predelayMs', lowCut: 'lowCutHz', highCut: 'highCutHz' };

function valueAt(values, sample, control) {
  const value = values.length === 1 ? values[0] : values[sample];
  if (!Number.isFinite(value)) return control.default;
  const clamped = Math.max(control.min, Math.min(control.max, value));
  return control.event ? Math.round(clamped) : clamped;
}

function toCore(key, value) {
  if (key === 'preDelay') return value * 1000;
  if (key === 'tone') return value / 10 + 0.5;
  if (key === 'lowEnd') return value < 1 ? (value - .35) / 1.3 : .5 + (value - 1) / 1.6;
  return value;
}

function inputStatus(channels) {
  let status = 0;
  const count = channels?.length ?? 0;
  for (let ch = 0; ch < count; ch++) {
    const samples = channels[ch];
    for (let i = 0; i < samples.length; i++) {
      const sample = samples[i];
      if (!Number.isFinite(sample)) status |= INPUT_INVALID;
      else if (Math.abs(sample) > INPUT_THRESHOLD) status |= INPUT_SIGNAL;
    }
  }
  return status;
}

function outputIsQuiet(channels) {
  for (let ch = 0; ch < channels.length; ch++) {
    const samples = channels[ch];
    for (let i = 0; i < samples.length; i++) {
      if (!(Math.abs(samples[i]) < OUTPUT_THRESHOLD)) return false;
    }
  }
  return true;
}

export function registerSkyPlugin(parameters) {
  const controls = parameters.map(control => ({
    ...control,
    coreKey: coreKeys[control.key] ?? control.key,
    jump: control.log ? (control.max / control.min) ** .01 : (control.max - control.min) * .01,
  }));
  const machineControl = controls.find(({ key }) => key === 'machine');

  class SkyPlugin extends AudioWorkletProcessor {
    static get parameterDescriptors() {
      return [
        ...controls.map(({ key, min, max, default: initial }) => ({
          name: key, minValue: min, maxValue: max, defaultValue: initial, automationRate: 'a-rate'
        })),
        { name: TEMPO, defaultValue: 120, minValue: 20, maxValue: 400, automationRate: 'k-rate' }
      ];
    }

    constructor({ processorOptions } = {}) {
      super();
      const wet = !!processorOptions?.wet;
      this.controls = wet ? controls.filter(({ key, role }) => key !== 'killDry' && role !== 'mix') : controls;
      this.values = wet ? { mix: 1, killDry: 1 } : {};
      for (const control of this.controls) this.values[control.coreKey] = undefined;
      this.engine = new SkyReverbCore(sampleRate);
      this.started = false;
      this.quietFrames = 0;
      this.sleepWindow = Infinity;
      this.sleeping = false;
      this.metering = false;
      this.meter = { type: 'meter', in: 0, out: 0, wet: 0, trig: false };
      this.disposed = false;
      this.port.onmessage = ({ data }) => {
        if (data === 'dispose' || data?.type === 'dispose') {
          this.disposed = true;
          this.port.onmessage = null;
          this.port.close();
        } else if (data?.type === 'monitor') this.metering = !!data.enabled;
      };
    }

    nextBoundary(parameters, start, end) {
      const machine = valueAt(parameters.machine, start, machineControl);
      for (let c = 0; c < this.controls.length; c++) {
        const control = this.controls[c];
        const values = parameters[control.key];
        if (values.length < 2) continue;
        let previous = valueAt(values, start, control);
        let choice = machineChoice(machine, control.key, previous);
        for (let i = start + 1; i < end; i++) {
          const value = valueAt(values, i, control);
          const jump = control.log
            ? Math.max(value, previous) > Math.min(value, previous) * control.jump
            : Math.abs(value - previous) > (control.event ? 0 : control.jump);
          const nextChoice = choice === undefined ? undefined : machineChoice(machine, control.key, value);
          if (jump || choice !== nextChoice) {
            end = i;
            break;
          }
          previous = value;
          choice = nextChoice;
        }
      }
      return end;
    }

    updateTargets(parameters, start) {
      let changed = false;
      for (let c = 0; c < this.controls.length; c++) {
        const control = this.controls[c];
        const value = toCore(control.key, valueAt(parameters[control.key], start, control));
        if (this.values[control.coreKey] === value) continue;
        this.values[control.coreKey] = value;
        changed = true;
      }
      if (changed || !this.started) {
        Object.assign(this.engine.p, this.values);
        this.engine.update(!this.started);
        // Der erste Block beginnt direkt mit der eingestellten Echozeit.
        if (!this.started) this.engine.tapeTCur = this.engine.tapeT;
        this.started = true;
        this.sleepWindow = this.engine.sleepWindowSamples();
      }
      return changed;
    }

    sendMeter() {
      const meter = this.engine.takeMeter(this.meter);
      if (meter && this.metering) this.port.postMessage(meter);
    }

    process(inputs, outputs, parameters) {
      if (this.disposed) return false;
      const input = inputs[0], output = outputs[0];
      const outL = output?.[0], outR = output?.[1] ?? outL;
      if (!outL) return true;
      const frames = outL.length;
      const status = inputStatus(input);
      const inL = input?.[0], inR = input?.[1] ?? inL;
      let start = 0;
      let end = this.nextBoundary(parameters, start, frames);
      let changed = this.updateTargets(parameters, start);
      // Änderungen können eingefrorene Speicher einer anderen Maschine
      // wieder hörbar machen. In diesem Block läuft die normale DSP.
      if (this.sleeping && !status && !changed && end === frames) {
        for (let ch = 0; ch < output.length; ch++) output[ch].fill(0);
        this.engine.advanceSilence(frames);
        this.sendMeter();
        return true;
      }
      if (this.sleeping) this.quietFrames = 0;
      this.sleeping = false;
      for (let segment = 1; start < frames; segment++) {
        this.engine.render(inL, inR, outL, outR, start, end, !!(status & INPUT_INVALID));
        start = end;
        if (start === frames) break;
        end = segment + 1 < MAX_SEGMENTS ? this.nextBoundary(parameters, start, frames) : frames;
        if (this.updateTargets(parameters, start)) changed = true;
      }
      if (!status && !changed && this.sleepWindow < Infinity &&
          outputIsQuiet(output) && this.engine.recentStateIsQuiet(frames)) {
        this.quietFrames += frames;
        this.sleeping = this.quietFrames > this.sleepWindow;
      } else {
        this.quietFrames = 0;
      }
      this.sendMeter();
      return true;
    }
  }

  registerProcessor(PHASEFX_PROCESSOR, SkyPlugin);
}
