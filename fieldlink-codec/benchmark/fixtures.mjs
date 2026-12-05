import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

function fixture(name) {
  return JSON.parse(gunzipSync(readFileSync(new URL(name, import.meta.url))).toString('utf8'));
}

export const records = fixture('./corpus.json.gz');
export const literalSizes = fixture('./literal-sizes.json.gz');
// #147's literal decoder rounds bounded measurements and returns availability in Protocol order.
export const expectedRecords = structuredClone(records);
for (const [i, fields] of Object.entries(fixture('./literal-decoded-fields.json.gz'))) {
  Object.assign(expectedRecords[i].payload, fields);
}

export const modelDirectory = process.env.ATLAS_NEURAL_MODEL_DIR ??
  fileURLToPath(new URL('../.model', import.meta.url));
// A configured path and a partially installed profile must fail visibly.
export const skipModel = process.env.ATLAS_NEURAL_MODEL_DIR === undefined &&
  !['frozen.bin', 'tokenizer.json'].some(file => existsSync(join(modelDirectory, file))) &&
  'run uv run --script fieldlink-codec/fetch-model.py to test the neural profile';
