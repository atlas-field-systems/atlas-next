import { protocolVersion } from '@atlas/protocol';

export function versionMismatch(peer: 'Program' | 'Asset', received: string | string[] | undefined) {
  if (received === protocolVersion) return;
  return { error: `${peer} Protocol version mismatch: expected ${protocolVersion}, received ${received ?? '(missing)'}` };
}
