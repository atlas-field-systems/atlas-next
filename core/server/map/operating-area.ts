import { validate } from '@atlas/protocol';
import { mercatorLatitude, operatingArea, type AdminOperatingArea, type AreaSelection, type OperatingArea } from '../../../shared/map-geometry.ts';
import type { Context, Route } from '../http/routing.ts';
import type { TileCoordinate } from './tile-coordinate.ts';
import type { tileCache } from './tile-cache.ts';
import type { TileDownloadOptions } from './tile-source.ts';
import { tileMaxZoom, type TileKind } from './world-layer.ts';

const empty: AdminOperatingArea = { area: null, progress: { percent: 0, done: 0, failed: 0, total: 0 } };
const vectorTileLimit = 3000;
const vectorByteLimit = 50_000_000;
type AreaTile = TileCoordinate & { kind: TileKind };
type TileResult = 'tile' | 'missing' | 'failed' | 'budget';

type TileRange = { west: number; east: number; north: number; south: number };

function tileRanges({ bounds }: OperatingArea) {
  const ranges: TileRange[][] = [];
  for (let z = 0; z <= tileMaxZoom.terrain; z++) {
    const width = 2 ** z;
    const tile = (fraction: number) => Math.min(width - 1, Math.max(0, Math.floor(fraction * width)));
    const row = (latitude: number) => tile((1 - Math.asinh(Math.tan(latitude * Math.PI / 180)) / Math.PI) / 2);
    const west = tile((bounds.west + 180) / 360);
    const east = tile((bounds.east + 180) / 360);
    const north = row(bounds.north);
    const south = row(bounds.south);
    ranges.push(bounds.west <= bounds.east ? [{ west, east, north, south }]
      : west <= east + 1 ? [{ west: 0, east: width - 1, north, south }]
        : [{ west, east: width - 1, north, south }, { west: 0, east, north, south }]);
  }
  return ranges;
}

function planArea(area: OperatingArea) {
  const ranges = tileRanges(area);
  const counts = ranges.map(zoom => zoom.reduce((sum, { west, east, north, south }) => sum + (east - west + 1) * (south - north + 1), 0));
  const count = (kind: TileKind, maxZoom = tileMaxZoom[kind]) => counts.slice(0, maxZoom + 1).reduce((sum, value) => sum + value, 0);
  function covers({ kind, z, x, y }: AreaTile) {
    return z <= tileMaxZoom[kind] && Boolean(ranges[z]?.some(({ west, east, north, south }) =>
      west <= x && x <= east && north <= y && y <= south));
  }
  return {
    count, covers,
    coversId(id: string) {
      const [kind, z, x, y] = id.split('/');
      return (kind === 'vector' || kind === 'terrain') && covers({ kind, z: Number(z), x: Number(x), y: Number(y) });
    },
    *tiles(kind: TileKind, z: number): Generator<AreaTile> {
      for (const { west, east, north, south } of ranges[z]) {
        for (let x = west; x <= east; x++) {
          for (let y = north; y <= south; y++) yield { kind, z, x, y };
        }
      }
    }
  };
}

function isSelection(body: unknown): body is AreaSelection {
  return validate('setOperatingAreaRequest', body).length === 0;
}

function isAdminArea(body: unknown): body is AdminOperatingArea {
  return validate('adminOperatingAreaResponse', body).length === 0;
}

export function prepareOperatingArea({ cache, adminStatus, prepareTile, diagnostic, sourceMaxZoom }: {
  cache: ReturnType<typeof tileCache>;
  adminStatus: (session: string | undefined) => number;
  prepareTile: (tile: AreaTile, options: TileDownloadOptions) => Promise<TileResult>;
  diagnostic: Context['diagnostic'];
  sourceMaxZoom?: (kind: TileKind, signal: AbortSignal) => Promise<number>;
}) {
  const stored = cache.readArea();
  const parsed: unknown = typeof stored === 'string' ? JSON.parse(stored) : null;
  const saved = parsed && typeof parsed === 'object' && 'preparation' in parsed ? parsed : undefined;
  const preparation = saved?.preparation ?? parsed;
  const remaining = saved && 'vectorBytesRemaining' in saved ? saved.vectorBytesRemaining : undefined;
  const storedBudget = typeof remaining === 'number' && remaining >= 0 && remaining <= vectorByteLimit ? remaining : vectorByteLimit;
  let current = isAdminArea(preparation) ? preparation : empty;
  let plan = current.area ? planArea(current.area) : undefined;
  let controller: AbortController | undefined;
  let work = Promise.resolve();

  function persisted(preparation: AdminOperatingArea, vectorBytesRemaining: number) {
    return JSON.stringify({ preparation, vectorBytesRemaining });
  }

  function prepare(next: AdminOperatingArea, nextPlan: ReturnType<typeof planArea>, vectorBytesRemaining = vectorByteLimit) {
    controller?.abort();
    controller = new AbortController();
    const { signal } = controller;
    const { progress } = next;
    const budget = {
      remaining: vectorBytesRemaining,
      checkpoint(remaining: number) {
        if (!signal.aborted) cache.saveArea(persisted(next, remaining));
      }
    };
    work = work.then(async () => {
      let reportedBudget = false;
      function updatePercent() {
        progress.percent = progress.total ? Math.floor(100 * (progress.done + progress.failed) / progress.total) : 100;
      }
      async function fetchSource(kind: TileKind, maxZoom: number, options: TileDownloadOptions, workers: number) {
        for (let z = 0; !signal.aborted && z <= maxZoom; z++) {
          const tiles = nextPlan.tiles(kind, z);
          async function fetchTiles() {
            for (const tile of tiles) {
              if (signal.aborted) return;
              const result = await prepareTile(tile, options);
              if (signal.aborted) return;
              if (result === 'tile') progress.done++;
              else if (result === 'missing') progress.total--;
              else progress.failed++;
              if (result === 'budget' && !reportedBudget) {
                reportedBudget = true;
                diagnostic('Operating area reached the 50 MB OpenFreeMap download limit. Prepare a smaller area.');
              }
              updatePercent();
            }
          }
          const results = await Promise.allSettled(Array.from({ length: workers }, fetchTiles));
          if (signal.aborted) return;
          const failure = results.find(result => result.status === 'rejected');
          if (failure) throw failure.reason;
        }
      }
      if (signal.aborted) return;
      const [vectorMax, terrainMax] = await Promise.all([
        sourceMaxZoom?.('vector', signal) ?? tileMaxZoom.vector,
        sourceMaxZoom?.('terrain', signal) ?? tileMaxZoom.terrain
      ]);
      if (signal.aborted) return;
      progress.total = nextPlan.count('vector', vectorMax) + nextPlan.count('terrain', terrainMax);
      // The single vector worker can charge each response directly to the shared byte limit.
      const results = await Promise.allSettled([
        fetchSource('vector', vectorMax, { signal, budget }, 1),
        fetchSource('terrain', terrainMax, { signal }, 3)
      ]);
      if (signal.aborted) return;
      const failure = results.find(result => result.status === 'rejected');
      if (failure) {
        progress.failed = progress.total - progress.done;
        progress.percent = 100;
        diagnostic('Could not finish preparing the operating area: ' + String(failure.reason));
      }
      cache.saveArea(persisted(next, budget.remaining));
    }).catch(error => {
      if (!signal.aborted) diagnostic('Could not save operating area progress: ' + String(error));
    });
  }

  function authorize({ req }: Context) {
    const session = req.headers['x-atlas-session'];
    return adminStatus(typeof session === 'string' ? session : undefined);
  }

  const routes: Route[] = [
    { method: 'GET', path: /^\/map\/operating-area$/, handle: ({ reply }) => reply(200, { area: current.area }) },
    { path: /^\/admin\/operating-area$/, handle(context) {
      const { req, reply, withJson } = context;
      const status = authorize(context);
      if (status !== 200) return reply(status, {});
      if (req.method === 'GET') return reply(200, current);
      if (req.method === 'DELETE') {
        cache.replaceArea(null);
        controller?.abort();
        current = empty;
        plan = undefined;
        return reply(204, {});
      }
      if (req.method !== 'PUT') return reply(405, {});
      return withJson(body => {
        const status = authorize(context);
        if (status !== 200) return reply(status, {});
        if (!isSelection(body)) return reply(400, { reasons: validate('setOperatingAreaRequest', body) });
        const area = operatingArea(body);
        if (!area) return reply(400, { error: `Operating area extends beyond the map (±${mercatorLatitude.toFixed(2)}° latitude). Try a smaller side or move the centre.` });
        const nextPlan = planArea(area);
        const vectorCount = nextPlan.count('vector');
        if (vectorCount > vectorTileLimit) return reply(400, {
          error: `Operating area too large: ${vectorCount.toLocaleString('en-US')} OpenFreeMap tiles, limit 3,000. Try a smaller side.`
        });
        const next = { area, progress: { percent: 0, done: 0, failed: 0, total: vectorCount + nextPlan.count('terrain') } };
        cache.replaceArea(persisted(next, vectorByteLimit), nextPlan.coversId);
        current = next;
        plan = nextPlan;
        prepare(next, nextPlan);
        return reply(200, current);
      });
    } }
  ];
  return {
    routes,
    covers: (tile: AreaTile) => plan?.covers(tile) ?? false,
    start() {
      if (!plan || (current.progress.percent === 100 && current.progress.failed === 0)) return;
      current = { area: current.area, progress: { percent: 0, done: 0, failed: 0, total: plan.count('vector') + plan.count('terrain') } };
      prepare(current, plan, storedBudget);
    },
    close() { controller?.abort(); }
  };
}
