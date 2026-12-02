// Proposed source representation. A recognized reason may carry the exact suffix,
// including punctuation. Code zero carries arbitrary free text.
import { Reader, Writer } from './bits.ts';
import { readStaticText, writeStaticText, type TextMode } from './text-codec.ts';

const phrases = ['', 'battery below return threshold', 'obstacle in path', 'low battery', 'link lost',
  'timeout', 'sensor offline', 'manual cancellation', 'navigation unavailable', 'safety interlock',
  'command unsupported', 'storage full', 'motor fault', 'weather limit', 'no clearance', 'invalid waypoint'];
export type Reason = {code: number; detail?: string};

export function packReason(s: string): Reason {
  for (let code = 1; code < phrases.length; code++) {
    const phrase = phrases[code];
    if (s === phrase) return {code};
    if (s.startsWith(phrase) && /^[\s,.:;(]/u.test(s.slice(phrase.length))) return {code, detail:s.slice(phrase.length)};
  }
  return {code:0, detail:s};
}
export function unpackReason(reason: Reason) {
  return phrases[reason.code] + (reason.detail ?? '');
}
export function writeReason(w: Writer, reason: Reason, mode: TextMode) {
  if (!Number.isInteger(reason.code) || !(reason.code in phrases)) throw new Error('unknown reason code');
  w.uint(reason.code,4);
  if (reason.code === 0 && reason.detail === undefined) throw new Error('missing free text');
  if (reason.code !== 0) w.bit(+(reason.detail !== undefined));
  if (reason.detail !== undefined) writeStaticText(w, mode, reason.detail);
}
export function readReason(r: Reader, mode: TextMode): Reason {
  const code = r.uint(4);
  return code === 0 || r.bit() ? {code,detail:readStaticText(r,mode)} : {code};
}
