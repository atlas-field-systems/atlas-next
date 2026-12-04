import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function coreSettings(dataDir: string, configured?: number) {
  const path = join(dataDir, 'settings.json');
  const stored: unknown = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) throw new Error("Invalid Core settings");
  const open = "open" in stored ? stored.open : false;
  if (typeof open !== "boolean") throw new Error("open must be a boolean");
  const timeout = configured ?? ("gatewayContactTimeoutMs" in stored ? stored.gatewayContactTimeoutMs : 30_000);
  if (typeof timeout !== 'number' || !Number.isInteger(timeout) || timeout < 1 || timeout > 2147483647) {
    throw new RangeError('gatewayContactTimeoutMs must be a positive timer duration');
  }
  const mapCacheBytes = 'mapCacheBytes' in stored ? stored.mapCacheBytes : 20_000_000_000;
  if (typeof mapCacheBytes !== 'number' || !Number.isSafeInteger(mapCacheBytes) || mapCacheBytes < 0) {
    throw new RangeError('mapCacheBytes must be a nonnegative integer');
  }
  if (configured !== undefined) writeFileSync(path, JSON.stringify({ ...stored, gatewayContactTimeoutMs: timeout }) + '\n');
  const idCounterFloors = 'idCounterFloors' in stored ? stored.idCounterFloors : {};
  return { open, timeoutMs: timeout, mapCacheBytes, idCounterFloors };
}
