import type { PlaybackSourceCreateRequest } from './contracts';

export function closeWorklet(node: AudioWorkletNode) {
  node.port.close();
  node.disconnect();
}

export function createWorkletLoader(
  url: string,
  processor: string,
  name: string,
) {
  const loaded = new WeakSet<AudioContext>();
  return async (
    { context, signal, output }: PlaybackSourceCreateRequest,
    options: object,
  ) => {
    signal.throwIfAborted();
    if (!loaded.has(context)) {
      await context.audioWorklet.addModule(url);
      loaded.add(context);
    }
    signal.throwIfAborted();
    const [seed] = crypto.getRandomValues(new Uint32Array(1));
    const node = new AudioWorkletNode(context, processor, {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      processorOptions: { ...options, seed },
    });
    try {
      await waitUntilReady(node, signal, name);
      signal.throwIfAborted();
      node.connect(output);
      return node;
    } catch (error) {
      closeWorklet(node);
      throw error;
    }
  };
}

function waitUntilReady(
  node: AudioWorkletNode,
  signal: AbortSignal,
  name: string,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    function fail(cause: unknown) {
      listeners.abort();
      reject(cause);
    }
    signal.addEventListener('abort', () => fail(signal.reason), options);
    node.addEventListener(
      'processorerror',
      () => fail(new Error(`${name} AudioWorklet processor failed`)),
      options,
    );
    node.port.addEventListener(
      'message',
      ({ data }: MessageEvent<{ type?: string; message?: string } | null>) => {
        if (data?.type === 'ready') {
          listeners.abort();
          resolve();
        } else if (data?.type === 'error') {
          fail(new Error(data.message ?? `${name} processor failed`));
        }
      },
      options,
    );
    node.port.start();
  });
}
