// PROTOTYPE, throwaway (issue #110). Everything we compare the Atlas codec against.
import zlib from 'node:zlib';
import { Encoder } from 'cbor-x';
import { encode as msgpackEncode, decode as msgpackDecode } from '@msgpack/msgpack';
import protobuf from 'protobufjs';
import { records, recordTypes, type Field, type RecordType } from './schema.ts';

export type Codec = {
  encode: (type: RecordType, record: unknown) => Uint8Array;
  decode: (type: RecordType, bytes: Uint8Array) => unknown;
};
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
const utf8 = (s: string) => new TextEncoder().encode(s);
const json = (r: unknown) => utf8(JSON.stringify(r));
const parse = (b: Uint8Array): unknown => JSON.parse(text(b));

const zstdParams = (level: number) => ({ params: {
  [zlib.constants.ZSTD_c_compressionLevel]: level,
  [zlib.constants.ZSTD_c_contentSizeFlag]: 0, [zlib.constants.ZSTD_c_checksumFlag]: 0, [zlib.constants.ZSTD_c_dictIDFlag]: 0,
} });

export function jsonCodecs(dictionary: Buffer): Record<string, Codec> {
  return {
    'JSON (pretty)': { encode: (_, r) => utf8(JSON.stringify(r, null, 2)), decode: (_, b) => parse(b) },
    'JSON (minified)': { encode: (_, r) => json(r), decode: (_, b) => parse(b) },
    'gzip': { encode: (_, r) => zlib.gzipSync(json(r), { level: 9 }), decode: (_, b) => parse(zlib.gunzipSync(b)) },
    'deflate (raw)': { encode: (_, r) => zlib.deflateRawSync(json(r), { level: 9 }), decode: (_, b) => parse(zlib.inflateRawSync(b)) },
    'brotli': {
      encode: (_, r) => zlib.brotliCompressSync(json(r), { params: {
        [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_TEXT,
        [zlib.constants.BROTLI_PARAM_LGWIN]: 10 } }),
      decode: (_, b) => parse(zlib.brotliDecompressSync(b)),
    },
    'zstd': { encode: (_, r) => zlib.zstdCompressSync(json(r), zstdParams(19)), decode: (_, b) => parse(zlib.zstdDecompressSync(b)) },
    'deflate + dictionary': {
      encode: (_, r) => zlib.deflateRawSync(json(r), { level: 9, dictionary }),
      decode: (_, b) => parse(zlib.inflateRawSync(b, { dictionary })),
    },
    'zstd + dictionary': {
      encode: (_, r) => zlib.zstdCompressSync(json(r), { ...zstdParams(19), dictionary }),
      decode: (_, b) => parse(zlib.zstdDecompressSync(b, { dictionary })),
    },
  };
}

const cbor = new Encoder({ useRecords: false, mapsAsObjects: true });
export const binaryCodecs: Record<string, Codec> = {
  'CBOR': { encode: (_, r) => cbor.encode(r), decode: (_, b) => cbor.decode(b) },
  'MessagePack': { encode: (_, r) => msgpackEncode(r), decode: (_, b) => msgpackDecode(b) },
};

// Protocol Buffers: a .proto generated from schema.ts, written the way a careful person would:
// uint32 for enums, sint64 milliseconds for time, oneof for unions, proto3 `optional` for
// optional scalars so presence survives. Context mode sends IDs as uint32 aliases.
export function protobufCodec(idsAsAliases: boolean): Codec & { proto: string } {
  const messages: string[] = [];
  const safe = (s: string) => s.replace(/[^A-Za-z0-9]/g, '_');
  const message = (name: string, field: Field & { t: 'obj' }, skip?: string): string => {
    const lines: string[] = [];
    let n = 1;
    for (const [key, sub] of Object.entries(field.fields)) {
      if (key === skip) continue;
      const opt = field.optional?.includes(key) && !['obj', 'union'].includes(sub.t) ? 'optional ' : '';
      lines.push(`  ${opt}${typeOf(`${name}_${safe(key)}`, sub)} ${safe(key)} = ${n++};`);
    }
    messages.push(`message ${name} {\n${lines.join('\n')}\n}`);
    return name;
  };
  const typeOf = (name: string, field: Field): string => {
    switch (field.t) {
      case 'num': return 'double';
      case 'enum': return 'uint32';
      case 'bool': return 'bool';
      case 'id': return idsAsAliases ? 'uint32' : 'string';
      case 'text': return 'string';
      case 'time': return 'sint64';
      case 'arr': return `repeated ${typeOf(name, field.item)}`;
      case 'obj': return message(name, field);
      case 'union': {
        const cases = Object.entries(field.cases).map(([tag, c], i) => `    ${message(`${name}_${safe(tag)}`, c, field.tag)} ${safe(tag)} = ${i + 1};`);
        messages.push(`message ${name} {\n  oneof ${field.tag}_ {\n${cases.join('\n')}\n  }\n}`);
        return name;
      }
    }
  };
  for (const type of recordTypes) typeOf(`R_${type}`, records[type]);
  const proto = `syntax = "proto3";\n${messages.join('\n')}\n`;
  const root = protobuf.parse(proto, { keepCase: true }).root;

  type Obj = Record<string, unknown>;
  const toProto = (field: Field, v: unknown): unknown => {
    switch (field.t) {
      case 'enum': return field.values.indexOf(v as string);
      case 'time': return Date.parse(v as string);
      case 'arr': return (v as unknown[]).map(x => toProto(field.item, x));
      case 'union': {
        const tag = (v as Obj)[field.tag] as string;
        return { [safe(tag)]: toProto(field.cases[tag], v) };
      }
      case 'obj': return Object.fromEntries(Object.entries(field.fields)
        .filter(([k]) => k in (v as Obj)).map(([k, sub]) => [safe(k), toProto(sub, (v as Obj)[k])]));
      default: return v;
    }
  };
  const fromProto = (field: Field, v: unknown, present: boolean): unknown => {
    switch (field.t) {
      case 'num': return present ? v : 0;
      case 'bool': return present ? v : false;
      case 'enum': return field.values[present ? (v as number) : 0];
      case 'time': return new Date(present ? Number(v) : 0).toISOString();
      case 'id': return idsAsAliases ? (present ? v : 0) : v;
      case 'text': return v;
      case 'arr': return ((v as unknown[] | undefined) ?? []).map(x => fromProto(field.item, x, true));
      case 'union': {
        const [tag, c] = Object.entries(field.cases).find(([t]) => (v as Obj)[safe(t)] != null)!;
        return { [field.tag]: tag, ...(fromProto(c, (v as Obj)[safe(tag)], true) as Obj) };
      }
      case 'obj': {
        const o = (v ?? {}) as Obj;
        const out: Obj = {};
        for (const [k, sub] of Object.entries(field.fields)) {
          const has = o[safe(k)] != null;
          if (field.optional?.includes(k) && !has) continue;
          out[k] = fromProto(sub, o[safe(k)], has);
        }
        return out;
      }
    }
  };
  return {
    proto,
    encode: (type, record) => {
      const T = root.lookupType(`R_${type}`);
      return T.encode(T.fromObject(toProto(records[type], record) as Obj)).finish();
    },
    decode: (type, bytes) => {
      const T = root.lookupType(`R_${type}`);
      return fromProto(records[type], T.toObject(T.decode(bytes), { longs: Number, arrays: true }), true);
    },
  };
}
