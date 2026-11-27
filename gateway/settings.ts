import { readFileSync } from 'node:fs';
import { isObject } from './json.ts';

function object(value: unknown): Record<string, unknown> {
  if (!isObject(value)) throw new Error('Expected an object');
  return value;
}
export function readSettings(file: string) {
  const settings = object(JSON.parse(readFileSync(file, 'utf8')));
  const { host, port, secret, toleranceMs = 10000 } = object(settings.ip);
  if (typeof host !== 'string' || typeof port !== 'number' || !Number.isInteger(port) || port < 0 || port > 65535 || typeof secret !== 'string'
      || typeof toleranceMs !== 'number' || !Number.isInteger(toleranceMs) || toleranceMs < 1 || toleranceMs > 2147483647
      || typeof settings.coreUrl !== 'string' || typeof settings.apiKey !== 'string') {
    throw new Error('Invalid gateway settings');
  }
  new URL(settings.coreUrl);
  return { coreUrl: settings.coreUrl, apiKey: settings.apiKey, host, port, secret, toleranceMs };
}
