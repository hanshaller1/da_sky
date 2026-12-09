export function createFactory(controls) {
  return function create(context, { processor, wet = false, tempo = 120 }) {
    const node = new AudioWorkletNode(context, processor, {
      numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2],
      channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'speakers',
      parameterData: { __tempo: tempo },
      processorOptions: { wet: !!wet }
    });
    const input = context.createGain();
    input.channelCount = 2;
    input.channelCountMode = 'explicit';
    input.channelInterpretation = 'speakers';
    input.connect(node);

    const parameters = new Map(controls.map(({ key }) => [key, node.parameters.get(key)]));
    const tempoParam = node.parameters.get('__tempo');
    const listeners = new Set();
    const live = typeof context.startRendering !== 'function';
    let disposed = false;
    let analysers;

    function tap(source) {
      const meter = context.createAnalyser();
      meter.fftSize = 4096;
      meter.smoothingTimeConstant = .55;
      meter.minDecibels = -100;
      meter.maxDecibels = -20;
      source.connect(meter);
      return meter;
    }

    if (live) node.port.onmessage = ({ data }) => {
      if (data?.type === 'meter') for (const listener of listeners) listener(data);
    };
    const monitor = {
      subscribe(listener) {
        if (disposed) return () => {};
        if (!listeners.size) node.port.postMessage({ type: 'monitor', enabled: true });
        listeners.add(listener);
        return () => {
          if (listeners.delete(listener) && !listeners.size) node.port.postMessage({ type: 'monitor', enabled: false });
        };
      },
      analysers() {
        if (disposed) return;
        return analysers ??= { in: tap(input), out: tap(node) };
      }
    };

    return {
      input, output: node, parameters,
      setTempo(bpm, at) { tempoParam.setValueAtTime(bpm, at); },
      // Hallmodulation, Wow und Flutter laufen mit festem, freiem Takt.
      align() {},
      monitor() { return live && !disposed ? monitor : undefined; },
      dispose() {
        if (disposed) return;
        disposed = true;
        node.port.postMessage('dispose');
        node.port.onmessage = null;
        input.disconnect();
        node.disconnect();
        analysers?.in.disconnect();
        analysers?.out.disconnect();
        analysers = undefined;
        listeners.clear();
      }
    };
  };
}
