import { constants, type Stats } from 'node:fs';
import { open } from 'node:fs/promises';
import { GeoTIFF } from 'geotiff';

export function missingFile(error: unknown) {
  if (error instanceof Error && 'code' in error &&
    (error.code === 'ENOENT' || error.code === 'ENOTDIR' || error.code === 'EISDIR')) return undefined;
  throw error;
}

export async function withLocalGeoTiff<T>(path: string, read: (tiff: GeoTIFF) => Promise<T>,
  matches: (stat: Stats) => boolean = () => true) {
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK).catch(missingFile);
  if (!file) return;
  try {
    const stat = await file.stat();
    if (!stat.isFile()) throw new Error('Expected a GeoTIFF file');
    if (!matches(stat)) return;
    const tiff = await GeoTIFF.fromSource({
      fileSize: stat.size,
      close: () => file.close(),
      async fetchSlice({ offset, length }) {
        const data = new ArrayBuffer(Math.max(0, Math.min(length, stat.size - offset)));
        const { bytesRead } = await file.read(new Uint8Array(data), 0, data.byteLength, offset);
        return { offset, length: bytesRead, data: bytesRead === data.byteLength ? data : data.slice(0, bytesRead) };
      },
      fetch(slices) {
        return Promise.all(slices.map(slice => this.fetchSlice(slice).then(result => result.data)));
      }
    });
    return await read(tiff);
  } finally {
    await file.close();
  }
}
