import type { ObservationArea, ObservationHorizontalError, ObservationLinearRing, ObservationPosition } from '@atlas/protocol';

export type HeightLookup = (points: readonly { latitude: number; longitude: number }[]) =>
  Promise<readonly ({ height: number } | undefined)[]>;

export type LocalPoint = [number, number]; // [eastMetres, northMetres]

export const EARTH_RADIUS_M = 6_371_008.8;
export const DEG_TO_RAD = Math.PI / 180;
export const RAD_TO_DEG = 180 / Math.PI;

export function wrapLongitude(longitude: number): number {
  const wrapped = ((longitude + 180) % 360 + 360) % 360 - 180;
  return wrapped === -180 && longitude > 0 ? 180 : wrapped;
}

export function clampLatitude(latitude: number): number {
  return Math.max(-90, Math.min(90, latitude));
}

export function longitudeScale(latitude: number) {
  return Math.max(1e-6, Math.cos(latitude * DEG_TO_RAD));
}

export function localProjection(originLat: number, originLon: number) {
  const cosLat = longitudeScale(originLat);
  return {
    toLocal(latitude: number, longitude: number): LocalPoint {
      const dLon = wrapLongitude(longitude - originLon);
      const east = dLon * DEG_TO_RAD * EARTH_RADIUS_M * cosLat;
      const north = (latitude - originLat) * DEG_TO_RAD * EARTH_RADIUS_M;
      return [east, north];
    },
    toUnwrappedWgs84([east, north]: LocalPoint): [number, number] {
      const lat = clampLatitude(originLat + (north / EARTH_RADIUS_M) * RAD_TO_DEG);
      const lon = originLon + (east / (EARTH_RADIUS_M * cosLat)) * RAD_TO_DEG;
      return [lon, lat];
    },
    toWgs84([east, north]: LocalPoint): ObservationPosition {
      const lat = clampLatitude(originLat + (north / EARTH_RADIUS_M) * RAD_TO_DEG);
      const lon = wrapLongitude(originLon + (east / (EARTH_RADIUS_M * cosLat)) * RAD_TO_DEG);
      return [lon, lat];
    }
  };
}

export type LocalProjection = ReturnType<typeof localProjection>;

export function signedArea(ring: readonly LocalPoint[]): number {
  let sum = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[i + 1];
    sum += x1 * y2 - x2 * y1;
  }
  return sum / 2;
}

export function closeRing(points: readonly LocalPoint[]): LocalPoint[] {
  const deduped: LocalPoint[] = [];
  for (const point of points) {
    const prev = deduped[deduped.length - 1];
    if (!prev || prev[0] !== point[0] || prev[1] !== point[1]) deduped.push([point[0], point[1]]);
  }
  if (deduped.length > 1) {
    const first = deduped[0];
    const last = deduped[deduped.length - 1];
    if (first[0] === last[0] && first[1] === last[1]) deduped.pop();
  }
  if (deduped.length < 3) return [];
  deduped.push([deduped[0][0], deduped[0][1]]);
  return deduped;
}

export function pointInRing(x: number, y: number, ring: readonly LocalPoint[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

export function ellipseAxes(error: ObservationHorizontalError) {
  if (error.type === 'circle') {
    return { semiMajor: error.radius, semiMinor: error.radius, orientationRad: 0 };
  }
  return {
    semiMajor: error.semiMajor,
    semiMinor: error.semiMinor,
    orientationRad: error.orientation * DEG_TO_RAD,
  };
}

function clipHalfPlane(
  polygon: readonly [number, number][],
  inside: (point: [number, number]) => boolean,
  intersect: (a: [number, number], b: [number, number]) => [number, number]
): [number, number][] {
  if (polygon.length === 0) return [];
  const out: [number, number][] = [];
  let prev = polygon[polygon.length - 1];
  let prevIn = inside(prev);
  for (const curr of polygon) {
    const currIn = inside(curr);
    if (currIn) {
      if (!prevIn) out.push(intersect(prev, curr));
      out.push(curr);
    } else if (prevIn) {
      out.push(intersect(prev, curr));
    }
    prev = curr;
    prevIn = currIn;
  }
  return out;
}

function clipRingToLongitudeBand(ring: readonly [number, number][], minLon: number, maxLon: number, shift: number): ObservationLinearRing | undefined {
  const open = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]
    ? ring.slice(0, -1) : ring;
  let clipped = clipHalfPlane(
    open,
    ([x]) => x >= minLon,
    ([x1, y1], [x2, y2]) => [minLon, y1 + ((minLon - x1) / (x2 - x1)) * (y2 - y1)]
  );
  clipped = clipHalfPlane(
    clipped,
    ([x]) => x <= maxLon,
    ([x1, y1], [x2, y2]) => [maxLon, y1 + ((maxLon - x1) / (x2 - x1)) * (y2 - y1)]
  );
  const shifted: ObservationPosition[] = clipped.map(([lon, lat]) => [
    Math.max(-180, Math.min(180, lon + shift)),
    clampLatitude(lat),
  ]);
  const closed = closeRing(shifted);
  if (closed.length < 4 || Math.abs(signedArea(closed)) <= 1e-18) return undefined;
  return closed;
}

// Convert local-plane polygons to RFC 7946 WGS84 GeoJSON, splitting any polygon
// that crosses the antimeridian so no edge spans the globe.
export function polygonsToGeoJson(localPolygons: readonly LocalPoint[][][], projection: LocalProjection): ObservationArea | undefined {
  const geoPolygons: ObservationLinearRing[][] = [];

  for (const localPolygon of localPolygons) {
    const unwrapped = localPolygon.map(ring => ring.map(point => projection.toUnwrappedWgs84(point)));
    const outer = unwrapped[0];
    if (!outer || outer.length < 4) continue;

    let minLon = Infinity;
    let maxLon = -Infinity;
    for (const [lon] of outer) {
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
    }

    if (minLon >= -180 && maxLon <= 180) {
      const closedOuter = closeRing(outer);
      if (closedOuter.length < 4 || Math.abs(signedArea(closedOuter)) <= 1e-18) continue;
      const holes = unwrapped.slice(1)
        .map(hole => closeRing(hole))
        .filter(hole => hole.length >= 4 && Math.abs(signedArea(hole)) > 1e-18);
      geoPolygons.push([closedOuter, ...holes]);
      continue;
    }

    for (const band of [-1, 0, 1]) {
      const bandMin = band * 360 - 180;
      const bandMax = band * 360 + 180;
      if (maxLon <= bandMin || minLon >= bandMax) continue;
      const clippedOuter = clipRingToLongitudeBand(outer, bandMin, bandMax, -band * 360);
      if (!clippedOuter) continue;
      const clippedHoles = unwrapped.slice(1)
        .map(hole => clipRingToLongitudeBand(hole, bandMin, bandMax, -band * 360))
        .filter((hole): hole is ObservationLinearRing => hole !== undefined);
      geoPolygons.push([clippedOuter, ...clippedHoles]);
    }
  }

  if (geoPolygons.length === 0) return undefined;
  return geoPolygons.length === 1
    ? { type: 'Polygon', coordinates: geoPolygons[0] }
    : { type: 'MultiPolygon', coordinates: geoPolygons };
}

function simplifyGridLoop(loop: readonly [number, number][]): [number, number][] {
  if (loop.length <= 4) return [...loop];
  const open = loop.slice(0, -1);
  const kept: [number, number][] = [];
  for (let i = 0; i < open.length; i++) {
    const prev = open[(i - 1 + open.length) % open.length];
    const curr = open[i];
    const next = open[(i + 1) % open.length];
    const dx1 = curr[0] - prev[0];
    const dy1 = curr[1] - prev[1];
    const dx2 = next[0] - curr[0];
    const dy2 = next[1] - curr[1];
    if (dx1 * dy2 - dy1 * dx2 !== 0) kept.push(curr);
  }
  if (kept.length < 3) return [...loop];
  kept.push(kept[0]);
  return kept;
}

// Empty cells touching only at a corner make a hole loop that revisits that corner.
// Split it into simple rings so no served ring touches itself.
function splitAtRepeatedVertices(loop: readonly [number, number][]): [number, number][][] {
  const rings: [number, number][][] = [];
  const path: [number, number][] = [];
  const seen = new Map<string, number>();
  for (const point of loop) {
    const at = seen.get(String(point));
    if (at !== undefined) {
      const ring = path.splice(at);
      for (const visited of ring) seen.delete(String(visited));
      rings.push([...ring, point]);
    }
    seen.set(String(point), path.length);
    path.push(point);
  }
  return rings;
}

export function extractGridPolygons(
  active: ReadonlySet<string>,
  minX: number,
  minY: number,
  dx: number,
  dy: number,
  projection: LocalProjection
): ObservationArea | undefined {
  if (active.size === 0) return undefined;

  type Edge = { from: [number, number]; to: [number, number]; dir: number };
  // Directions: 0=right (+x), 1=up (+y), 2=left (-x), 3=down (-y)
  const edgesByStart = new Map<string, Edge[]>();
  const addEdge = (x1: number, y1: number, x2: number, y2: number, dir: number) => {
    const key = `${x1},${y1}`;
    const list = edgesByStart.get(key) ?? [];
    list.push({ from: [x1, y1], to: [x2, y2], dir });
    edgesByStart.set(key, list);
  };

  for (const key of active) {
    const [ix, iy] = key.split(',').map(Number);
    if (!active.has(`${ix},${iy - 1}`)) addEdge(ix, iy, ix + 1, iy, 0);
    if (!active.has(`${ix + 1},${iy}`)) addEdge(ix + 1, iy, ix + 1, iy + 1, 1);
    if (!active.has(`${ix},${iy + 1}`)) addEdge(ix + 1, iy + 1, ix, iy + 1, 2);
    if (!active.has(`${ix - 1},${iy}`)) addEdge(ix, iy + 1, ix, iy, 3);
  }

  const loops: LocalPoint[][] = [];
  while (edgesByStart.size > 0) {
    const firstKey = edgesByStart.keys().next().value;
    if (firstKey === undefined) break;
    const startEdges = edgesByStart.get(firstKey)!;
    let current = startEdges.pop()!;
    if (startEdges.length === 0) edgesByStart.delete(firstKey);

    const gridLoop: [number, number][] = [current.from];
    const startKey = firstKey;

    for (;;) {
      gridLoop.push(current.to);
      const nextKey = `${current.to[0]},${current.to[1]}`;
      if (nextKey === startKey) break;
      const candidates = edgesByStart.get(nextKey);
      if (!candidates || candidates.length === 0) break;
      // On degree-4 touch vertices, turn left so corner-touching cells stay separate.
      let pick = 0;
      if (candidates.length > 1) {
        const preferred = (current.dir + 1) % 4;
        const idx = candidates.findIndex(edge => edge.dir === preferred);
        if (idx >= 0) pick = idx;
      }
      current = candidates.splice(pick, 1)[0];
      if (candidates.length === 0) edgesByStart.delete(nextKey);
    }

    for (const ring of splitAtRepeatedVertices(gridLoop)) {
      const simplified = simplifyGridLoop(ring);
      if (simplified.length >= 4) {
        loops.push(simplified.map(([gx, gy]) => [minX + gx * dx, minY + gy * dy]));
      }
    }
  }

  const outers: { ring: LocalPoint[]; area: number; holes: LocalPoint[][] }[] = [];
  const holes: LocalPoint[][] = [];
  for (const loop of loops) {
    const area = signedArea(loop);
    if (area > 0) outers.push({ ring: loop, area, holes: [] });
    else if (area < 0) holes.push(loop);
  }
  if (outers.length === 0) return undefined;

  for (const hole of holes) {
    // A hole vertex can touch its outer ring at a corner. Edges are never shared,
    // so an edge midpoint is strictly inside the owner.
    const [[ax, ay], [bx, by]] = hole;
    const hx = (ax + bx) / 2;
    const hy = (ay + by) / 2;
    let owner: (typeof outers)[number] | undefined;
    for (const candidate of outers) {
      if (pointInRing(hx, hy, candidate.ring) && (!owner || candidate.area < owner.area)) {
        owner = candidate;
      }
    }
    if (owner) owner.holes.push(hole);
  }

  const localPolygons = outers.map(outer => [outer.ring, ...outer.holes]);
  return polygonsToGeoJson(localPolygons, projection);
}

export async function safeLookupHeights(
  points: readonly { latitude: number; longitude: number }[],
  lookupHeights: HeightLookup
): Promise<readonly ({ height: number } | undefined)[]> {
  try {
    return await lookupHeights(points);
  } catch {
    return points.map(() => undefined);
  }
}
