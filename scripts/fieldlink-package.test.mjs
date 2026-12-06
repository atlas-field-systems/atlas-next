import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { expectedRecords, modelDirectory, skipModel } from '../fieldlink-codec/benchmark/fixtures.mjs';
import vectors from '../fieldlink-codec/neural/tail-vectors.json' with { type: 'json' };

test('a packed Fieldlink codec works outside the workspace', async t => {
  const cwd = mkdtempSync(join(tmpdir(), 'atlas-fieldlink-package-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  // check:node and test:node build the package first.
  const tarball = execFileSync('npm', ['pack', '-w', '@atlas/fieldlink-codec', '--ignore-scripts',
    '--silent', '--pack-destination', cwd], { encoding: 'utf8' }).trim();
  writeFileSync(join(cwd, 'package.json'), '{"private":true}');
  execFileSync('npm', ['install', '--offline', '--no-audit', '--no-fund', './' + tarball], { cwd });
  await t.test('round-trips a static area', () => {
    const output = execFileSync(process.execPath, ['--input-type=module', '-e', `
      import { encode, decode } from '@atlas/fieldlink-codec';
      const corners = [[0, 0], [1, 0], [1, 1]].map(([latitude, longitude]) => ({latitude, longitude}));
      const record = {kind: 'observation', payload: {sensor: 'camera', detectedKind: 'unknown',
        observedAt: '2026-01-01T00:00:00.000Z', measurement: {type: 'area', corners}}};
      console.log(JSON.stringify(decode(encode(record)).payload.measurement.corners));
    `], { cwd, encoding: 'utf8' });
    assert.deepEqual(JSON.parse(output), [{ latitude: 0, longitude: 0 }, { latitude: 1, longitude: 0 }, { latitude: 1, longitude: 1 }]);
  });
  await t.test('decodes a frozen neural frame', { skip: skipModel }, () => {
    execFileSync(process.execPath, ['--input-type=module', '-e', `
      import assert from 'node:assert/strict';
      import { loadNeuralCodec } from '@atlas/fieldlink-codec';
      const codec = loadNeuralCodec(process.argv[1]);
      const frame = Buffer.from(${JSON.stringify(vectors['57'])}, 'hex');
      assert.deepEqual(codec.decode(frame), ${JSON.stringify(expectedRecords[57])});
    `, resolve(modelDirectory)], { cwd });
  });
});
