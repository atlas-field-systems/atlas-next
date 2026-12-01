import type { GeoTIFFImage } from 'geotiff';
import { geoidColumns, geoidRows, type geoidCell } from './map-geometry.ts';

export function validateGeoidGrid(image: GeoTIFFImage) {
  const [west, north] = image.getOrigin();
  if (image.getWidth() !== geoidColumns || image.getHeight() !== geoidRows || image.pixelIsArea() || west !== -180 || north !== 90)
    throw new Error('Unexpected EGM2008 grid');
}

export async function readGeoidCorners(image: GeoTIFFImage, { column, row }: ReturnType<typeof geoidCell>, signal?: AbortSignal) {
  const read = (west: number, width: number) => image.readRasters({
    window: [west, row, west + width, row + 2], interleave: true, samples: [0], signal
  });
  if (column === geoidColumns - 1) {
    const [west, east] = await Promise.all([read(column, 1), read(0, 1)]);
    return [west[0], east[0], west[1], east[1]];
  }
  const window = await read(column, 2);
  return [window[0], window[1], window[2], window[3]];
}
