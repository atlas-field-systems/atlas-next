import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function gatewayContactTimeout(dataDir: string, configured?: number): number {
  const path = join(dataDir, 'settings.json');
  const stored: unknown = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : undefined;
  const timeout = configured ?? (stored === undefined ? 30_000
    : stored && typeof stored === 'object' && 'gatewayContactTimeoutMs' in stored ? stored.gatewayContactTimeoutMs : undefined);
  if (typeof timeout !== 'number' || !Number.isInteger(timeout) || timeout < 1 || timeout > 2147483647) {
    throw new RangeError('gatewayContactTimeoutMs must be a positive timer duration');
  }
  if (configured !== undefined) writeFileSync(path, JSON.stringify({ gatewayContactTimeoutMs: timeout }) + '\n');
  return timeout;
}
