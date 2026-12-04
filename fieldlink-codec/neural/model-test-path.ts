import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const modelDirectory = process.env.ATLAS_NEURAL_MODEL_DIR ??
  fileURLToPath(new URL('../.model', import.meta.url));
// A configured path (including CI) and a partially installed profile must fail visibly.
export const skipModel = !process.env.ATLAS_NEURAL_MODEL_DIR &&
  !['frozen.bin', 'tokenizer.json'].some(file => existsSync(join(modelDirectory, file))) &&
  'run uv run --script fieldlink-codec/fetch-model.py to test the neural profile';
