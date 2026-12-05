import { Reader, Writer } from '../bits.ts';
import { gamma, type CompactNeuralCode } from './profile.ts';

const extended = 63;
export const maxNeuralTokens = 104;

export function writeNeuralText(writer: Writer, { tokenCount, compactBits }: CompactNeuralCode) {
  writer.uint(1, 1);
  writer.uint(Math.min(tokenCount, extended), 6);
  if (tokenCount >= extended) {
    for (const bit of gamma(tokenCount - extended)) writer.uint(Number(bit), 1);
  }
  for (const bit of compactBits) writer.uint(Number(bit), 1);
  writer.uint(1, 1); // End marker separates arithmetic bits from byte padding.
}

export function readNeuralText(reader: Reader): CompactNeuralCode {
  let tokenCount = reader.uint(6);
  if (tokenCount === extended) {
    let width = 0;
    while (!reader.uint(1)) {
      width++;
      if (extended + 2 ** width - 1 > maxNeuralTokens) {
        throw new Error(`Neural token count exceeds ${maxNeuralTokens}`);
      }
    }
    tokenCount += 2 ** width - 1 + reader.uint(width);
    if (tokenCount > maxNeuralTokens) throw new Error(`Neural token count exceeds ${maxNeuralTokens}`);
  }
  let tail = '';
  while (reader.remaining) tail += reader.uint(1);
  const marker = tail.lastIndexOf('1');
  if (marker < 0 || tail.length - marker > 8) throw new Error('Invalid neural end marker');
  return { tokenCount, compactBits: tail.slice(0, marker) };
}
