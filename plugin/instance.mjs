export function createFactory(controls) {
  return function create(context, { processor, wet = false, tempo = 120 }) {
    const node = new AudioWorkletNode(context, processor, {
      numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2],
      channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'speakers',
      parameterData: { __tempo: tempo },
      processorOptions: { wet: !!wet }
    });
    const parameters = new Map(controls.map(({ key }) => [key, node.parameters.get(key)]));
    const tempoParam = node.parameters.get('__tempo');
    const listeners = new Set();
    const live = typeof context.startRendering !== 'function';
    let disposed = false;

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
      }
    };

    return {
      input: node, output: node, parameters,
      setTempo(bpm, at) { tempoParam.setValueAtTime(bpm, at); },
      // Hallmodulation, Wow und Flutter laufen mit festem, freiem Takt.
      align() {},
      monitor() { return live && !disposed ? monitor : undefined; },
      dispose() {
        if (disposed) return;
        disposed = true;
        node.port.postMessage('dispose');
        node.port.onmessage = null;
        node.disconnect();
        listeners.clear();
      }
    };
  };
}
