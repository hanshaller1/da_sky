const TEMPO = '__tempo';
const MAX_SEGMENTS = 8;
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

function finiteChannel(samples) {
  if (samples && !samples.every(Number.isFinite)) return samples.map(value => Number.isFinite(value) ? value : 0);
  return samples;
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
      this.engine = null;
      this.metering = false;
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
      for (const control of this.controls) {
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
      for (const control of this.controls) {
        const value = toCore(control.key, valueAt(parameters[control.key], start, control));
        if (this.values[control.coreKey] === value) continue;
        this.values[control.coreKey] = value;
        changed = true;
      }
      if (!this.engine) {
        this.engine = new SkyReverbCore(sampleRate, this.values);
        // Bei Offline-Start gilt auch die Echozeit sofort. Die Web-App
        // behält ihre bisherige Rampe ausgehend von 350 ms.
        this.engine.tapeTCur = this.engine.tapeT;
      } else if (changed) {
        Object.assign(this.engine.p, this.values);
        this.engine.update(false);
      }
    }

    process(inputs, outputs, parameters) {
      if (this.disposed) return false;
      const [left, right = left] = inputs[0] ?? [];
      const [outL, outR] = outputs[0] ?? [];
      if (!outL) return true;
      const inL = finiteChannel(left);
      const inR = right === left ? inL : finiteChannel(right);
      let start = 0;
      for (let segment = 1; start < outL.length; segment++) {
        const end = segment < MAX_SEGMENTS
          ? this.nextBoundary(parameters, start, outL.length)
          : outL.length;
        this.updateTargets(parameters, start);
        this.engine.render(inL, inR, outL, outR ?? outL, start, end);
        start = end;
      }
      const meter = this.engine.takeMeter();
      if (meter && this.metering) this.port.postMessage(meter);
      return true;
    }
  }

  registerProcessor(PHASEFX_PROCESSOR, SkyPlugin);
}
