interface WorkletOptions<Options> {
  readonly processorOptions?: Options;
}

interface MonoRenderer {
  process(output: Float32Array): void;
}

declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor(options?: WorkletOptions<unknown>);
}
declare function registerProcessor(
  name: string,
  processor: typeof AudioWorkletProcessor,
): void;

export function registerMonoProcessor<
  Options extends { sampleRate: number },
  Renderer extends MonoRenderer,
>(
  name: string,
  configName: string,
  create: (config: Options) => Renderer,
  listen?: (renderer: Renderer, port: MessagePort) => void,
) {
  class Processor extends AudioWorkletProcessor {
    readonly #renderer: MonoRenderer;
    #reportedFirstBlock = false;

    constructor(options?: WorkletOptions<Options>) {
      super(options);
      if (!options?.processorOptions) {
        throw new TypeError(`Missing ${configName} processor configuration`);
      }
      const renderer = create({ ...options.processorOptions, sampleRate });
      this.#renderer = renderer;
      listen?.(renderer, this.port);
      this.port.postMessage({ type: 'ready' });
    }

    process(_inputs: unknown, outputs: readonly Float32Array[][]): boolean {
      const channels = outputs[0];
      const mono = channels?.[0];
      if (!mono) return true;
      try {
        this.#renderer.process(mono);
        for (let i = 1; i < channels.length; i++) channels[i].set(mono);
        if (!this.#reportedFirstBlock) {
          this.#reportedFirstBlock = true;
          this.port.postMessage({ type: 'processed' });
        }
        return true;
      } catch (error) {
        this.port.postMessage({
          type: 'error',
          message: error instanceof Error ? error.message : String(error),
        });
        return false;
      }
    }
  }

  registerProcessor(name, Processor);
}
