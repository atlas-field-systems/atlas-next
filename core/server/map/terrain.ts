import sharp from 'sharp';

export type Point = { latitude: number; longitude: number };
export type TerrainSample = { orthometricHeight: number; resolution: number; source: string };
export type TerrainTile = { z: number; x: number; y: number };

export const tileSize = 512;
export const maxTerrainZoom = 24;
export const mercatorLatitude = Math.atan(Math.sinh(Math.PI)) * 180 / Math.PI;
export const equatorialCircumference = 2 * Math.PI * 6378137;

export const tileResolution = (zoom: number) => equatorialCircumference / (2 ** zoom * tileSize);

export function mercator({ latitude, longitude }: Point) {
  const radians = latitude * Math.PI / 180;
  return {
    x: ((longitude + 180) / 360) % 1,
    y: Math.max(0, Math.min(1, (1 - Math.asinh(Math.tan(radians)) / Math.PI) / 2)),
    scale: Math.cos(radians)
  };
}

export async function terrainPixels(bytes: Uint8Array) {
  const { data, info } = await sharp(bytes, { limitInputPixels: tileSize ** 2 }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  if (info.width !== tileSize || info.height !== tileSize || info.channels !== 4)
    throw new Error('Unexpected Terrarium tile dimensions');
  return data;
}

export function terrariumHeight(pixels: Buffer, pixel: number) {
  if (pixels[pixel + 3] !== 0) return pixels[pixel] * 256 + pixels[pixel + 1] + pixels[pixel + 2] / 256 - 32768;
}

export function overzoomTerrain(bytes: Uint8Array, parent: TerrainTile, child: TerrainTile) {
  const scale = 2 ** (child.z - parent.z);
  const left = Math.floor((child.x / scale - parent.x) * tileSize);
  const top = Math.floor((child.y / scale - parent.y) * tileSize);
  const width = Math.max(1, tileSize / scale);
  return sharp(bytes, { limitInputPixels: tileSize ** 2 }).extract({ left, top, width, height: width })
    .resize(tileSize, tileSize, { kernel: 'nearest' }).webp({ lossless: true }).toBuffer();
}
