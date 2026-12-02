import { createCRNeuromodulationRenderer } from '../dsp/cr-neuromodulation';
import { registerMonoProcessor } from './mono-processor';

registerMonoProcessor(
  'cr-neuromodulation',
  'CR Neuromodulation',
  createCRNeuromodulationRenderer,
  (renderer, port) => {
    port.onmessage = ({
      data,
    }: MessageEvent<{ type: string; frequencyHz: number }>) => {
      if (data?.type === 'set-tinnitus-frequency')
        renderer.setTinnitusFrequency(data.frequencyHz);
    };
  },
);
