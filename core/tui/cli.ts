#!/usr/bin/env node
import { createInterface } from 'node:readline/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { Installation } from './lifecycle.ts';

const atlas = new Installation(process.env.ATLAS_HOME ?? join(homedir(), '.atlas'));
const terminal = createInterface({ input: process.stdin, output: process.stdout, terminal: false });
const ask = (label: string) => terminal.question(label + '> ');
const plugin = () => ask('Plugin name');
const actions = {
  'Install Core': () => atlas.install(),
  'Start Core': () => atlas.start(),
  'Stop Core': () => atlas.stop(),
  'Update Core': () => atlas.update(),
  'Set Core contact timeout': async () => atlas.setCoreTimeout(Number(await ask('Milliseconds'))),
  'Set Core mode for next start': async () => {
    const mode = await ask('open or closed');
    if (mode !== 'open' && mode !== 'closed') throw new Error('Choose open or closed');
    atlas.setCoreOpen(mode === 'open');
  },
  'Create first Admin': async () => {
    const username = await ask('Username');
    const showInput = () => execFileSync('stty', ['echo'], { stdio: 'inherit' });
    // Ctrl-C would otherwise exit with typing still hidden.
    const interrupted = () => { showInput(); process.exit(130); };
    execFileSync('stty', ['-echo'], { stdio: 'inherit' });
    process.once('SIGINT', interrupted);
    let password: string;
    try { password = await ask('Password'); }
    finally { process.off('SIGINT', interrupted); showInput(); console.log(); }
    atlas.setupAdmin(username, password);
  },
  'Install Plugin': async () => atlas.installPlugin(await plugin(), await ask('Docker image')),
  'Remove Plugin': async () => atlas.removePlugin(await plugin()),
  'Start Plugin': async () => atlas.startPlugin(await plugin()),
  'Stop Plugin': async () => atlas.stopPlugin(await plugin()),
  'Set Plugin settings': async () => atlas.setPluginSettings(await plugin(), JSON.parse(await ask('Settings JSON')))
};
try {
  const menu = Object.entries(actions);
  while (true) {
    console.log('Core: ' + await atlas.status());
    console.log(menu.map(([name], i) => (i + 1) + '. ' + name).join('\n'));
    const choice = await ask('Select or q to quit');
    if (choice === 'q') break;
    const action = menu[Number(choice) - 1];
    if (!action) continue;
    try { await action[1](); console.log('Done'); }
    catch (error) { console.error(error instanceof Error ? error.message : error); }
  }
} finally { terminal.close(); }
