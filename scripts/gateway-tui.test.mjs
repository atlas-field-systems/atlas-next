import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

test('operator can inspect a disconnected gateway and change settings for restart', t => {
  const dir = mkdtempSync(join(tmpdir(), 'atlas-gateway-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'settings.json');
  const settings = { coreUrl: 'https://localhost:1', apiKey: 'hidden-key', ip: { host: 'localhost', port: 0, secret: 'hidden' } };
  writeFileSync(file, JSON.stringify(settings));
  const editor = join(dir, 'edit');
  writeFileSync(editor, '#!/bin/sh\nsed "$GATEWAY_TEST_EDIT" "$1" > "$1.edited" && cat "$1.edited" > "$1"\n', { mode: 0o700 });
  function run(input, edit = '') {
    const result = spawnSync(process.execPath, ['gateway/cli.ts', file], {
      input, encoding: 'utf8', timeout: 5000,
      env: { ...process.env, EDITOR: editor, VISUAL: '', GATEWAY_TEST_EDIT: edit }
    });
    assert.equal(result.status, 0, result.stderr);
    assert.doesNotMatch(result.stdout, /hidden/);
    return result.stdout;
  }
  const output = run('2\n3\ne\n1\n4\nq\n', 's/localhost/127.0.0.1/g');
  assert.match(output, /Gateway ID.*Core.*IP.*Recent events/s);
  assert.match(output, /No Assets/);
  assert.match(output, /apply on restart/i);
  assert.match(output, /Core.*localhost:1/);
  assert.equal(JSON.parse(readFileSync(file)).ip.host, '127.0.0.1');
  assert.match(run('q\n'), /Core.*127\.0\.0\.1:1/);
  const saved = readFileSync(file, 'utf8');
  assert.match(run('3\ne\nq\n', 's/https:/http:/'), /Settings edit failed/);
  assert.equal(readFileSync(file, 'utf8'), saved);
});
