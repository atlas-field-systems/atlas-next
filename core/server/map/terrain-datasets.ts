import { createHash } from 'node:crypto';
import type { Stats } from 'node:fs';
import type { StyleSpecification } from '@maplibre/maplibre-gl-style-spec';
import { lstat, mkdir, readdir } from 'node:fs/promises';
import { extname, join } from 'node:path';
import type { GeoTIFF, GeoTIFFImage } from 'geotiff';
import type { TileCoordinate } from './tile-coordinate.ts';
import { missingFile, withLocalGeoTiff } from './local-geotiff.ts';
import {
  mapterhornWins, maxTerrainZoom, mercator, terrainWebp, tileResolution, tileSize,
  type composeTerrainTile, type Point, type TerrainSample
} from './terrain.ts';
import { WEB_MERCATOR_CIRCUMFERENCE_M, mercatorLatitude } from '../../../shared/geodesy.ts';

type Grid = { index: number; width: number; height: number; dx: number; dy: number };
type Dataset = {
  path: string; version: string; source: string; attribution: string;
  west: number; north: number; east: number; south: number;
  resolution: number; grid: Grid; overviews: Grid[]; nodata: number | null;
};
type CatalogEntry = { version: string; dataset: Dataset | undefined };

const versionOf = (stat: Stats) => [stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join('/');
const halfWorld = WEB_MERCATOR_CIRCUMFERENCE_M / 2;

function gridFor(image: GeoTIFFImage, index: number, widthMetres: number, heightMetres: number): Grid {
  const width = image.getWidth();
  const height = image.getHeight();
  if (!width || !height || image.getSamplesPerPixel() !== 1 || !image.isTiled ||
    image.getTileWidth() > tileSize || image.getTileHeight() > tileSize)
    throw new Error('Expected a single-band GeoTIFF with blocks of at most 512 by 512 pixels');
  return { index, width, height, dx: widthMetres / width, dy: heightMetres / height };
}

async function readDataset(tiff: GeoTIFF, path: string, name: string, version: string): Promise<Dataset> {
  const image = await tiff.getImage();
  const directory = image.getFileDirectory();
  const projection: unknown = image.getGeoKeys()?.ProjectedCSTypeGeoKey;
  if (projection !== 3857 || !image.pixelIsArea() || directory.getValue('ModelTransformation') !== undefined)
    throw new Error('Expected a north-up EPSG:3857 raster with area pixels');
  const [tiepoint] = await image.getTiePoints();
  if (!tiepoint) throw new Error('Missing terrain tiepoint');
  const [dx, dy] = image.getResolution();
  const west = tiepoint.x - tiepoint.i * dx;
  const north = tiepoint.y - tiepoint.j * dy;
  if (![west, north, dx, dy].every(Number.isFinite) || dx <= 0 || dy >= 0)
    throw new Error('Invalid terrain origin or pixel size');
  const widthMetres = image.getWidth() * dx;
  const heightMetres = image.getHeight() * -dy;
  const grid = gridFor(image, 0, widthMetres, heightMetres);
  const overviews = [grid];
  const imageCount = await tiff.getImageCount();
  for (let index = 1; index < imageCount; index++) {
    const overview = await tiff.getImage(index);
    if (overview.getFileDirectory().getValue('NewSubfileType') === 1)
      overviews.push(gridFor(overview, index, widthMetres, heightMetres));
  }
  overviews.sort((a, b) => Math.max(a.dx, a.dy) - Math.max(b.dx, b.dy));
  const smallest = overviews.at(-1);
  if (!smallest || Math.max(smallest.width, smallest.height) > tileSize)
    throw new Error('Expected internal overviews down to at most 512 by 512 pixels');
  const copyright = await directory.loadValue('Copyright');
  return {
    path, version, source: name.slice(0, -extname(name).length),
    attribution: typeof copyright === 'string' ? copyright.replaceAll('\0', ' ').trim() : '',
    west, north, east: west + widthMetres, south: north - heightMetres,
    resolution: Math.max(grid.dx, grid.dy), grid, overviews, nodata: image.getGDALNoData()
  };
}

function hasHeight(dataset: Dataset, height: number) {
  return Number.isFinite(height) && height !== dataset.nodata && height >= -32768 && height < 32768 - 1 / 512;
}

function covers(dataset: Dataset, x: number, y: number) {
  return x >= dataset.west && x < dataset.east && y <= dataset.north && y > dataset.south;
}

async function tilePatch(tiff: GeoTIFF, dataset: Dataset, tile: TileCoordinate) {
  const step = tileResolution(tile.z);
  const west = tile.x * tileSize * step - halfWorld;
  const north = halfWorld - tile.y * tileSize * step;
  const grid = dataset.overviews.find(grid => Math.min(grid.dx, grid.dy) * 2 >= step) ?? dataset.overviews.at(-1);
  if (!grid) return;
  const columns = Array.from({ length: tileSize }, (_, col) => Math.floor((west + (col + 0.5) * step - dataset.west) / grid.dx));
  const rows = Array.from({ length: tileSize }, (_, row) => Math.floor((dataset.north - north + (row + 0.5) * step) / grid.dy));
  const left = Math.max(0, columns[0]);
  const top = Math.max(0, rows[0]);
  const right = Math.min(grid.width, columns[tileSize - 1] + 1);
  const bottom = Math.min(grid.height, rows[tileSize - 1] + 1);
  if (left >= right || top >= bottom) return;
  const image = await tiff.getImage(grid.index);
  const values = await image.readRasters({ window: [left, top, right, bottom], interleave: true });
  return { columns, rows, left, top, right, bottom, values };
}

function escapeText(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

// max-lines: 157
export function terrainDatasets(directory: string, diagnostic: (message: string) => void, signal: AbortSignal) {
  let files = new Map<string, CatalogEntry>();
  let datasets: Dataset[] = [];
  let scanning: Promise<void> | undefined;
  const unreadable = new WeakSet<Dataset>();

  async function scan() {
    await mkdir(directory, { recursive: true });
    const names = await readdir(directory, { withFileTypes: true });
    const next = new Map<string, CatalogEntry>();
    for (const entry of names) {
      if (signal.aborted) return;
      if (!entry.isFile() || !/^\.tiff?$/i.test(extname(entry.name))) continue;
      const path = join(directory, entry.name);
      const stat = await lstat(path).catch(missingFile);
      if (!stat?.isFile()) continue;
      const version = versionOf(stat);
      const existing = files.get(path);
      if (existing?.version === version) {
        next.set(path, existing);
        continue;
      }
      const dataset = await withLocalGeoTiff(path, tiff => readDataset(tiff, path, entry.name, version),
        stat => versionOf(stat) === version).catch((error: unknown) => {
        diagnostic(`Could not load terrain dataset ${entry.name}: ${String(error)}`);
        return undefined;
      });
      next.set(path, { version, dataset });
    }
    files = next;
    datasets = [...files.values()].flatMap(file => file.dataset ? [file.dataset] : [])
      .sort((a, b) => a.resolution - b.resolution || (a.path < b.path ? -1 : 1));
  }

  function refresh() {
    return scanning ??= scan().catch((error: unknown) => {
      diagnostic('Could not read terrain datasets: ' + String(error));
    }).finally(() => { scanning = undefined; });
  }

  async function snapshot() {
    await scanning;
    return datasets;
  }

  function read<T>(dataset: Dataset, action: (tiff: GeoTIFF) => Promise<T>) {
    return withLocalGeoTiff(dataset.path, action, stat => versionOf(stat) === dataset.version).catch((error: unknown) => {
      if (!unreadable.has(dataset)) diagnostic(`Could not read terrain dataset ${dataset.source}: ${String(error)}`);
      unreadable.add(dataset);
    });
  }

  async function samples(points: readonly Point[]) {
    const result = Array.from<TerrainSample | undefined>({ length: points.length });
    const positions = points.flatMap((point, index) => {
      if (Math.abs(point.latitude) > mercatorLatitude) return [];
      const { x, y, scale } = mercator(point);
      return [{ x: x * WEB_MERCATOR_CIRCUMFERENCE_M - halfWorld, y: halfWorld - y * WEB_MERCATOR_CIRCUMFERENCE_M, scale, index }];
    });
    for (const dataset of await snapshot()) {
      const pending = positions.filter(point => !result[point.index] && covers(dataset, point.x, point.y));
      if (!pending.length) continue;
      const { grid } = dataset;
      const pixels = pending.map(point => ({
        ...point, column: Math.floor((point.x - dataset.west) / grid.dx), row: Math.floor((dataset.north - point.y) / grid.dy)
      }));
      await read(dataset, async tiff => {
        const image = await tiff.getImage();
        const tileWidth = image.getTileWidth();
        const tileHeight = image.getTileHeight();
        const groups = Map.groupBy(pixels, ({ column, row }) => `${Math.floor(column / tileWidth)}/${Math.floor(row / tileHeight)}`);
        for (const group of groups.values()) {
          const left = Math.min(...group.map(point => point.column));
          const top = Math.min(...group.map(point => point.row));
          const right = Math.max(...group.map(point => point.column)) + 1;
          const bottom = Math.max(...group.map(point => point.row)) + 1;
          const heights = await image.readRasters({ window: [left, top, right, bottom], interleave: true });
          for (const { index, column, row, scale } of group) {
            const orthometricHeight = heights[(row - top) * heights.width + column - left];
            if (hasHeight(dataset, orthometricHeight))
              result[index] = { orthometricHeight, resolution: dataset.resolution * scale, source: dataset.source };
          }
        }
      });
    }
    return result;
  }

  async function render(tile: TileCoordinate, loadBase: () => ReturnType<typeof composeTerrainTile>) {
    const width = tileResolution(tile.z) * tileSize;
    const west = tile.x * width - halfWorld;
    const north = halfWorld - tile.y * width;
    const candidates = (await snapshot()).filter(dataset =>
      dataset.east > west && dataset.west < west + width && dataset.south < north && dataset.north > north - width);
    const base = await loadBase();
    if (!candidates.length) return base && (base.exact ?? terrainWebp(base.pixels));
    const pixels = base?.pixels ?? Buffer.alloc(tileSize ** 2 * 4);
    const filled = new Uint8Array(tileSize ** 2);
    let changed = false;
    for (const dataset of candidates) {
      const patch = await read(dataset, tiff => tilePatch(tiff, dataset, tile));
      if (!patch) continue;
      for (let row = 0; row < tileSize; row++) {
        const y = patch.rows[row];
        if (y < patch.top || y >= patch.bottom) continue;
        for (let column = 0; column < tileSize; column++) {
          const x = patch.columns[column];
          if (x < patch.left || x >= patch.right) continue;
          const index = row * tileSize + column;
          const rgba = index * 4;
          const baseZoom = (base?.zooms[index] ?? 0) - 1;
          if (filled[index] || (baseZoom >= 0 && mapterhornWins(baseZoom, dataset.resolution))) continue;
          const height = patch.values[(y - patch.top) * patch.values.width + x - patch.left];
          if (!hasHeight(dataset, height)) continue;
          const encoded = Math.round((height + 32768) * 256);
          pixels[rgba] = encoded >>> 16;
          pixels[rgba + 1] = (encoded >>> 8) & 255;
          pixels[rgba + 2] = encoded & 255;
          pixels[rgba + 3] = 255;
          filled[index] = 1;
          changed = true;
        }
      }
    }
    if (changed) return terrainWebp(pixels);
    return base && (base.exact ?? terrainWebp(pixels));
  }

  async function style(body: StyleSpecification): Promise<StyleSpecification> {
    const active = await snapshot();
    const terrain = body.sources.terrain;
    if (!active.length || terrain?.type !== 'raster-dem' || !terrain.tiles) return body;

    const credits = new Set(terrain.attribution ? [terrain.attribution] : []);
    const hash = createHash('sha256');
    for (const dataset of active) {
      if (dataset.attribution) credits.add(escapeText(dataset.attribution));
      hash.update(JSON.stringify([dataset.path, dataset.version]));
    }
    const revision = hash.digest('hex');
    // A different tile URL invalidates tiles that MapLibre and Ridgeline already hold.
    const tiles = terrain.tiles.map(path => path + (path.includes('?') ? '&' : '?') + 'revision=' + revision);
    const datasetZoom = Math.ceil(Math.log2(tileResolution(0) / active[0].resolution));
    const maxzoom = Math.min(maxTerrainZoom, Math.max(terrain.maxzoom ?? 0, datasetZoom));
    return { ...body, sources: { ...body.sources, terrain: { ...terrain, tiles, maxzoom, attribution: [...credits].join(' | ') } } };
  }

  return {
    start() {
      void refresh();
      // Poll the mounted directory so a missed filesystem notification cannot leave stale terrain active.
      const timer = setInterval(() => { void refresh(); }, 500).unref();
      signal.addEventListener('abort', () => clearInterval(timer), { once: true });
    },
    samples, render, style
  };
}
