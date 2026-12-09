/* DA SKY – AudioWorklet und Ausgangsstufe der Web-App */
import { SkyReverbCore } from './reverb-core.js';

class StandaloneReverb extends SkyReverbCore {
  constructor(rate) {
    super(rate, { outDb: 0, trails: true, bypass: false });
  }

  prepareMix() {
    super.prepareMix();
    const p = this.p;
    if (p.bypass) {
      this.tDry = 1;
      if (!p.trails) this.tWet = 0;
      this.tFeed = 0;
    }
    this.tOut = Math.pow(10, p.outDb / 20);
  }

  writeSample(oL, oR, n, L, R) {
    // Soft-Limiter ab -0.4 dBFS. Der Pegel zeigt den Wert vor dem Limiter.
    const al = Math.abs(L), ar = Math.abs(R);
    if (al > 0.95) L = Math.sign(L) * (0.95 + 0.05 * Math.tanh((al - 0.95) / 0.05));
    if (ar > 0.95) R = Math.sign(R) * (0.95 + 0.05 * Math.tanh((ar - 0.95) / 0.05));
    super.writeSample(oL, oR, n, L, R);
    return al > ar ? al : ar;
  }
}

class SkyReverb extends AudioWorkletProcessor {
  constructor() {
    super();
    this.engine = new StandaloneReverb(sampleRate);
    this.port.onmessage = ({ data }) => {
      if (data?.type === 'params') {
        Object.assign(this.engine.p, data.params);
        this.engine.update(!this.started);
        this.started = true;
      }
      if (data?.type === 'clear') this.engine.clear();
    };
  }

  process(inputs, outputs) {
    const out = outputs[0];
    if (!out?.[0]) return true;
    const [left, right = left] = inputs[0] ?? [];
    this.engine.render(left, right, out[0], out[1] ?? out[0]);
    const meter = this.engine.takeMeter();
    if (meter) this.port.postMessage(meter);
    return true;
  }
}

registerProcessor('sky-reverb', SkyReverb);
