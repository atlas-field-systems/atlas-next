#!/usr/bin/env node
import { runGateway } from './runtime.ts';

const args = process.argv.slice(2);
await runGateway(args.filter(arg => arg !== '--headless')[0], !args.includes('--headless'));
