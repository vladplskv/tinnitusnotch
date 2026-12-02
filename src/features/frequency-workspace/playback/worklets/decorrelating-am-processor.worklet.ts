import {
  createPaper2025V1Renderer,
  PAPER_2025_V1_CONTRACT,
} from '../dsp/paper-2025-v1';
import { registerMonoProcessor } from './mono-processor';

registerMonoProcessor(
  'decorrelating-am-paper-2025-v1',
  PAPER_2025_V1_CONTRACT,
  createPaper2025V1Renderer,
);
