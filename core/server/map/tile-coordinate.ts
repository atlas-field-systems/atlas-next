export type TileCoordinate = { z: number; x: number; y: number };

export function tileAtZoom(tile: TileCoordinate, z: number): TileCoordinate {
  const scale = 2 ** (tile.z - z);
  return { z, x: Math.floor(tile.x / scale), y: Math.floor(tile.y / scale) };
}
