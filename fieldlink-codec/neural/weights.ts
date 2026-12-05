import { createHash } from 'node:crypto';
import { closeSync, fstatSync, openSync, readFileSync, readSync } from 'node:fs';
import { join } from 'node:path';
import profile from './profile.json' with { type: 'json' };

export function readVerifiedTokenizer(directory: string) {
  const name = 'tokenizer.json';
  const bytes = readFileSync(join(directory, name));
  verifyHash(bytes, name);
  return bytes;
}

function mismatch(name: string) {
  return new Error('Fieldlink neural profile SHA-256 mismatch for ' + name);
}

function verifyHash(bytes: Uint8Array, name: 'frozen.bin' | 'tokenizer.json') {
  const expected = name === 'frozen.bin' ? profile.frozen : profile.files[name];
  if (createHash('sha256').update(bytes).digest('hex') !== expected) throw mismatch(name);
}

export function readVerifiedWeights(directory: string, destination: Uint8Array) {
  const name = 'frozen.bin';
  const fd = openSync(join(directory, name), 'r');
  try {
    if (fstatSync(fd).size !== destination.length) throw mismatch(name);
    let offset = 0;
    while (offset < destination.length) {
      const length = readSync(fd, destination, offset, destination.length - offset, null);
      if (length === 0) throw mismatch(name);
      offset += length;
    }
    if (readSync(fd, Buffer.alloc(1)) !== 0) throw mismatch(name);
    verifyHash(destination, name);
  } finally {
    closeSync(fd);
  }
}
