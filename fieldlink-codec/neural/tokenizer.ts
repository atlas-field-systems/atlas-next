import classes from './token-classes.json' with { type: 'json' };
import { verifiedFile } from './weights.ts';

type TokenizerFile = {
  added_tokens: { content: string; id: number }[];
  model: { vocab: Record<string, number>; merges: string[] };
};

const digits = new RegExp('([' + classes.digit + '])', 'u');
const { letter, number, space } = classes;
const pieces = new RegExp("'s|'t|'re|'ve|'m|'ll|'d| ?[" + letter + ']+| ?[' + number + ']+| ?[^' +
  space + letter + number + ']+|[' + space + ']+(?![^' + space + '])|[' + space + ']+', 'gu');

// ByteLevel BPE maps the visible Latin-1 bytes to themselves and the rest above 255.
let next = 256;
const alphabet = Array.from({ length: 256 }, (_, b) =>
  String.fromCharCode((b >= 33 && b <= 126) || (b >= 161 && b <= 172) || b >= 174 ? b : next++));
const bytes = new Map(alphabet.map((symbol, byte) => [symbol, byte]));

export function loadTokenizer(directory: string) {
  const file = JSON.parse(verifiedFile(directory, 'tokenizer.json').toString('utf8')) as TokenizerFile;
  const vocab = new Map(Object.entries(file.model.vocab));
  const spelling: string[] = [];
  let maxTokenBytes = 0;
  for (const [token, id] of vocab) {
    spelling[id] = token;
    maxTokenBytes = Math.max(maxTokenBytes, token.length);
  }
  const rank = new Map(file.model.merges.map((pair, i) => [pair, i]));
  const specials = new Map(file.added_tokens.map(({ content, id }) => [content, id]));
  const specialPattern = new RegExp('(' + [...specials.keys()].map(s => s.replaceAll('|', '\\|')).join('|') + ')');
  const utf8 = new TextEncoder();
  function merge(piece: string, ids: number[], maxTokens: number) {
    let symbols = Array.from(utf8.encode(piece), b => alphabet[b]);
    while (symbols.length > 1) {
      let best = Infinity;
      for (let j = 1; j < symbols.length; j++) {
        best = Math.min(best, rank.get(symbols[j - 1] + ' ' + symbols[j]) ?? Infinity);
      }
      if (best === Infinity) break;
      const joined = [];
      for (let i = 0; i < symbols.length; i++) {
        if (i + 1 < symbols.length && rank.get(symbols[i] + ' ' + symbols[i + 1]) === best) {
          joined.push(symbols[i] + symbols[++i]);
        } else joined.push(symbols[i]);
      }
      symbols = joined;
    }
    if (symbols.length > maxTokens - ids.length) return false;
    for (const symbol of symbols) {
      const id = vocab.get(symbol);
      if (id === undefined) return false; // Some UTF-8 lead bytes are absent from the frozen vocabulary.
      ids.push(id);
    }
    return true;
  }
  return {
    encode(text: string, maxTokens = Infinity) {
      // ByteLevel spells one symbol per UTF-8 byte. UTF-16 length is a cheap lower
      // bound on byte length, even for a single word that would need a large BPE merge.
      if (maxTokens === 0 || text.length > maxTokens * maxTokenBytes) return undefined;
      if (!text.isWellFormed()) return undefined; // Lower tiers carry the existing UTF-16 escape.
      const ids: number[] = [];
      for (const part of text.split(specialPattern)) {
        const special = specials.get(part);
        if (special !== undefined) {
          if (ids.length === maxTokens) return undefined;
          ids.push(special);
          continue;
        }
        for (const segment of part.split(digits)) {
          for (const [piece] of segment.matchAll(pieces)) {
            if (ids.length === maxTokens || !merge(piece, ids, maxTokens)) return undefined;
          }
        }
      }
      return ids;
    },
    decode(ids: number[]) {
      const raw: number[] = [];
      for (const id of ids) for (const symbol of spelling[id]) raw.push(bytes.get(symbol)!);
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Uint8Array.from(raw));
    },
  };
}
