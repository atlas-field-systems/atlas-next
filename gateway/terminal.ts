import { createInterface } from 'node:readline';
import { stripVTControlCharacters } from 'node:util';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { publishFile } from '../shared/atomic-file.ts';
import { dirname, join } from 'node:path';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { isRecord } from '../shared/record.ts';
import { readSettings } from './settings.ts';

interface View {
  gatewayId?: string;
  coreUrl: string;
  connected: boolean;
  ipStatus: string;
  assets: { id: string; type: unknown; contact: boolean; tasks?: unknown[] }[];
}

async function editSettings(file: string) {
  const dir = mkdtempSync(join(dirname(file), '.gateway-'));
  const draft = join(dir, 'settings.json');
  try {
    writeFileSync(draft, readFileSync(file), { mode: 0o600 });
    const editor = process.env.VISUAL || process.env.EDITOR || 'vi';
    const child = spawn('sh', ['-c', editor + ' "$1"', 'editor', draft], { stdio: 'inherit' });
    await once(child, 'exit');
    if (child.exitCode !== 0) throw new Error('Editor exited without saving');
    readSettings(draft);
    publishFile(draft, file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function terminal(file: string, snapshot: () => View) {
  const tabs = ['Overview', 'Assets', 'Settings', 'Log'];
  let tab = 'Overview';
  const events = ['Gateway starting'];
  const input = createInterface({ input: process.stdin, terminal: false });
  let editing = false;
  let settingsMessage = '';
  function draw() {
    if (editing) return;
    const view = snapshot();
    const lines = [tabs.map((name, i) => (i + 1) + ' ' + (tab === name ? '[' + name + ']' : name)).join(' | ')];
    if (tab === 'Overview') {
      lines.push('Gateway ID: ' + (view.gatewayId ?? 'unregistered'),
        'Core: ' + (view.connected ? 'in contact' : 'out of contact') + ' ' + view.coreUrl,
        'IP: ' + view.ipStatus, 'Recent events', ...events.slice(-5));
    } else if (tab === 'Assets') {
      if (!view.assets.length) lines.push('No Assets');
      for (const asset of view.assets) {
        lines.push([asset.id, 'IP', asset.type, asset.contact ? 'in contact' : 'out of contact'].join(' | '));
        if (!asset.tasks?.length) lines.push('Tasks (last known): ' + (asset.tasks ? 'none' : 'unknown'));
        else {
          lines.push('Tasks (last known)');
          for (const entry of asset.tasks) {
            if (!isRecord(entry) || !isRecord(entry.task) || !isRecord(entry.task.command)) continue;
            const { taskId, command, state, reason } = entry.task;
            lines.push([taskId, command.name, state, reason].filter(Boolean).join(' | '));
          }
        }
      }
    } else if (tab === 'Settings') {
      try {
        const saved = readSettings(file);
        lines.push('Core: ' + saved.coreUrl, 'IP: ' + saved.host + ':' + saved.port,
          'Contact tolerance: ' + saved.toleranceMs + ' ms');
      } catch {
        lines.push('Cannot read saved settings. Check the file format and settings values.');
      }
      lines.push('e Edit settings file. Changes apply on restart.');
      if (settingsMessage) lines.push(settingsMessage);
    } else lines.push(...events);
    if (process.stdout.isTTY) process.stdout.write('\x1b[2J\x1b[H');
    console.log(lines.map(line => stripVTControlCharacters(line).replace(/\p{Cc}/gu, ' ')).join('\n'));
    process.stdout.write('Select tab or q to quit> ');
  }
  function record(message: string) {
    events.push(new Date().toISOString() + ' ' + message);
    if (events.length > 200) events.shift();
    draw();
  }
  async function interact() {
    for await (const line of input) {
      if (line === 'q') break;
      if (tab === 'Settings' && line === 'e') {
        editing = true;
        input.pause();
        try { await editSettings(file); settingsMessage = 'Settings saved. Changes apply on restart.'; }
        catch { settingsMessage = 'Settings edit failed. Check the file format and settings values.'; }
        finally { input.resume(); }
        record(settingsMessage);
        editing = false;
      } else tab = tabs[Number(line) - 1] ?? tab;
      draw();
    }
    process.exit(0);
  }
  void interact();
  draw();
  return record;
}
