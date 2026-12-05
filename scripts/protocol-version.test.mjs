import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = path => JSON.parse(readFileSync(new URL('../' + path, import.meta.url), 'utf8'));

test('every @atlas/protocol dependency pins the exact Protocol version (ADR-0014)', () => {
  const { version } = read('protocol/package.json');
  const manifests = execFileSync('git', ['ls-files', '*/package.json', '**/package.json'], { encoding: 'utf8' })
    .split('\n').filter(path => path && path !== 'protocol/package.json');
  const pins = manifests.flatMap(path => {
    const manifest = read(path);
    return ['dependencies', 'devDependencies', 'peerDependencies']
      .filter(kind => manifest[kind]?.['@atlas/protocol'] !== undefined)
      .map(kind => ({ path, kind, range: manifest[kind]['@atlas/protocol'] }));
  });
  assert.ok(pins.length >= 3, 'Expected gateway, codec and TUI to depend on Protocol');
  for (const { path, kind, range } of pins) {
    assert.equal(range, version, `${path} ${kind} has @atlas/protocol ${range}; set it to exactly ${version} to match protocol/package.json`);
  }
});
