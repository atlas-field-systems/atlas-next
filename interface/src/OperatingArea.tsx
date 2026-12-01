import { useEffect, useState } from 'react';
import { validate } from '../../protocol/index';
import { operatingArea, type AdminOperatingArea, type AreaCentre, type OperatingArea } from '../../core/server/map/operating-area-geometry';
import { coreFetch } from './auth';
import { formatPosition, type MapPreferences } from './preferences';

const adminPath = '/admin/operating-area';

function adminResponse(body: unknown): body is AdminOperatingArea {
  return validate('adminOperatingAreaResponse', body).length === 0;
}

function publicResponse(body: unknown): body is { area: OperatingArea | null } {
  return validate('operatingAreaResponse', body).length === 0;
}

async function requestArea(path: string, init: RequestInit = {}): Promise<unknown> {
  const response = await coreFetch(path, { cache: 'no-store', ...init });
  if (response.status === 204) return;
  const body: unknown = await response.json().catch(() => undefined);
  if (response.ok) return body;
  const error = body && typeof body === 'object' && 'error' in body && typeof body.error === 'string' ? body.error : undefined;
  throw new Error(error ?? `Core returned ${response.status}`);
}

export function useOperatingArea(adminOpen: boolean, outline: boolean) {
  const [snapshot, setSnapshot] = useState<AdminOperatingArea>();
  const [publicArea, setPublicArea] = useState<OperatingArea | null>(null);
  const [picked, setPicked] = useState<AreaCentre>();
  const [sideInput, setSideInput] = useState<string>();
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [readError, setReadError] = useState(false);

  useEffect(() => {
    if (!outline) return;
    const controller = new AbortController();
    const { signal } = controller;
    void requestArea('/map/operating-area', { signal }).then(body => {
      if (!signal.aborted && publicResponse(body)) setPublicArea(body.area);
    }).catch(() => { /* Try again when the outline is enabled. */ });
    return () => controller.abort();
  }, [outline]);

  useEffect(() => {
    if (!adminOpen || busy) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const body = await requestArea(adminPath, { signal: controller.signal });
        if (!adminResponse(body)) throw new Error('Invalid operating area response');
        if (!controller.signal.aborted) {
          setSnapshot(body);
          setPublicArea(body.area);
          setReadError(false);
        }
      } catch {
        if (!controller.signal.aborted) setReadError(true);
      }
      if (!controller.signal.aborted) timer = setTimeout(() => void poll(), 1000);
    }
    void poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [adminOpen, busy]);

  function reset() {
    setPicked(undefined);
    setSideInput(undefined);
    setPicking(false);
    setError('');
  }

  useEffect(() => {
    if (!adminOpen) reset();
  }, [adminOpen]);

  const saved = snapshot?.area;
  const centre = picked ?? saved?.centre;
  const side = sideInput ?? (saved ? String(saved.side / 1000) : '5.1');
  const metres = Number(side) * 1000;
  const hasSize = Number.isFinite(metres) && metres > 0;
  const selection = centre && hasSize ? { centre, side: metres } : undefined;
  const preview = selection && (picked || sideInput !== undefined) ? operatingArea(selection) : undefined;

  async function write(method: 'PUT' | 'DELETE') {
    if (method === 'PUT' && !selection) return;
    setBusy(true);
    setPicking(false);
    setError('');
    try {
      const body = await requestArea(adminPath, {
        method, ...(method === 'PUT' && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(selection) })
      });
      if (method === 'PUT' && !adminResponse(body)) throw new Error('Invalid operating area response');
      const next = adminResponse(body) ? body : { area: null, progress: { percent: 0, done: 0, failed: 0, total: 0 } };
      setSnapshot(next);
      setPublicArea(next.area);
      setReadError(false);
      reset();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not update the operating area');
    } finally {
      setBusy(false);
    }
  }

  return {
    snapshot, centre, side, picking: adminOpen && picking, busy, error, readError,
    visibleArea: adminOpen ? preview ?? saved ?? null : outline ? publicArea : null,
    canPrepare: Boolean(selection && (!saved || picked || sideInput !== undefined || snapshot?.progress.failed)),
    setSide(value: string) { setSideInput(value); setError(''); },
    setPicking,
    pick(point: AreaCentre) {
      setPicked(point);
      setPicking(false);
      setError('');
      return hasSize ? operatingArea({ centre: point, side: metres }) : undefined;
    },
    prepare: () => void write('PUT'),
    clear: () => void write('DELETE')
  };
}

export function OperatingAreaPanel({ area, coordinateFormat }: {
  area: ReturnType<typeof useOperatingArea>; coordinateFormat: MapPreferences['coordinateFormat'];
}) {
  const { snapshot, centre, side, picking, busy, error, readError } = area;
  const progress = snapshot?.area ? snapshot.progress : undefined;
  return <section className="map-settings operating-area-panel">
    <fieldset>
      <legend>Operating area</legend>
      {readError && <p role="status" className="warning">Could not read the operating area. Retrying…</p>}
      {!snapshot && !readError && <p role="status">Checking operating area…</p>}
      {snapshot && !snapshot.area && !centre && <p>No operating area</p>}
      {centre && <dl><dt>Centre</dt><dd>{formatPosition(centre, coordinateFormat)}</dd></dl>}
      <label>Side length (km)<input type="number" min="0" step="any" value={side} disabled={busy}
        onChange={event => area.setSide(event.target.value)} /></label>
      <div className="operating-area-actions">
        <button disabled={busy || picking || !area.canPrepare} onClick={area.prepare}>Prepare</button>
        <button disabled={busy} onClick={() => area.setPicking(!picking)}>{picking ? 'Cancel placement' : 'Edit on map'}</button>
      </div>
      {picking && <p role="status">Click the map to place the centre.</p>}
      {error && <p role="alert" className="warning">{error}</p>}
      {progress && <div className="operating-area-progress">
        <div><span>Tile preparation</span><span>{progress.percent}%</span></div>
        <progress aria-label="Tile preparation" value={progress.percent} max={100} />
        <p>{progress.done} of {progress.total} ready{progress.failed > 0 && <> · <span className="warning">{progress.failed} failed</span></>}</p>
        {progress.percent === 100 && progress.failed > 0 && <p>Retry preparation or choose a smaller side.</p>}
      </div>}
      {snapshot?.area && <button className="clear-operating-area" disabled={busy} onClick={area.clear}>Clear area</button>}
    </fieldset>
  </section>;
}
