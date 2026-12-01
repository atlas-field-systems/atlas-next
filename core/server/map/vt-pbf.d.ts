declare module 'vt-pbf' {
  export function fromGeojsonVt(layers: Record<string, import('geojson-vt').LegacyTile>, options: { version: number }): Uint8Array;
}
