import { useEffect, useRef, useState } from 'react';
import { Marker, type Map as ViewportMap } from 'maplibre-gl';
import { assetName, feedKey, observationLabels, type ObservationType, observationRows, type Asset, type Observation } from './picture';
import { coreFetch, coreUrl } from './auth';
import type { CoordinateFormat } from '@ridgeline/map';
import { formatPosition } from './preferences';

function pointMarker(row: Observation, map: ViewportMap) {
  const point = row.payload.measurement;
  if (point.type !== 'point') return;
  const element = document.createElement('span');
  element.className = 'observation-point';
  element.setAttribute('aria-hidden', 'true');
  return new Marker({ element }).setLngLat([point.longitude, point.latitude]).addTo(map);
}

function measurementSummary({ measurement }: Observation['payload'], coordinateFormat: CoordinateFormat = 'dd') {
  switch (measurement.type) {
    case 'point': return `Point · ${formatPosition({ latitude: measurement.latitude, longitude: measurement.longitude }, coordinateFormat)}`;
    case 'bearing': return `Bearing · ${measurement.azimuth.value}° ± ${measurement.azimuth.error}° · distance unknown`;
    case 'bearing-range': return `Bearing + range · ${measurement.azimuth.value}° ± ${measurement.azimuth.error}° · ${measurement.range.value} ± ${measurement.range.error} m`;
    case 'range': return `Range only · ${measurement.range.value} ± ${measurement.range.error} m`;
    case 'area': return `Area · ${measurement.corners.length} corners`;
  }
}

export function ObservationPoints({ map, rows }: { map: ViewportMap | null; rows: Observation[] }) {
  const markers = useRef(new Map<string, Marker>());
  useEffect(() => {
    const current = markers.current;
    return () => { for (const marker of current.values()) marker.remove(); current.clear(); };
  }, [map]);
  useEffect(() => {
    if (!map) return;
    const visible = new Set(rows.map(row => row.observationId));
    for (const [id, marker] of markers.current) {
      if (!visible.has(id)) { marker.remove(); markers.current.delete(id); }
    }
    for (const row of rows) {
      if (markers.current.has(row.observationId)) continue;
      const marker = pointMarker(row, map);
      if (marker) markers.current.set(row.observationId, marker);
    }
  }, [map, rows]);
  return null;
}

async function download(id: string) {
  const response = await coreFetch('/objects/' + encodeURIComponent(id) + '/file');
  if (!response.ok) throw new Error('Attachment unavailable');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(await response.blob());
  link.download = id;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function ThreadHistory({ row, coordinateFormat }: { row: Observation; coordinateFormat: CoordinateFormat }) {
  const [samples, setSamples] = useState<Observation[]>([]);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const url = coreUrl('/observations/history');
      url.searchParams.set('threadId', row.payload.threadId ?? '');
      if (row.assetId) url.searchParams.set('assetId', row.assetId);
      else if (row.pluginId) url.searchParams.set('pluginId', row.pluginId);
      const response = await coreFetch(url.pathname + url.search, { signal: controller.signal });
      if (!response.ok) throw new Error('History unavailable');
      const history = observationRows(await response.json());
      if (!controller.signal.aborted) {
        setSamples(history);
        setError(false);
      }
    }
    void load().catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [row]);
  return <section className="observation-history" aria-label="Thread history">
    <strong>Thread history</strong>
    {error ? <p role="alert">History unavailable</p> : samples.length ? <ol>
      {samples.map(sample => <li key={sample.observationId}>
        <time dateTime={sample.payload.observedAt}>{sample.payload.observedAt}</time>
        <span>{measurementSummary(sample.payload, coordinateFormat)}</span>
      </li>)}
    </ol> : <p>Loading history…</p>}
  </section>;
}

export function ObservationFeed({ rows, assets, hidden, toggle, preview, selected, select, coordinateFormat = 'dd' }: {
  rows: Observation[]; assets: Asset[]; hidden: ReadonlySet<ObservationType>; toggle: (type: ObservationType) => void;
  preview: (id: string | null) => void; selected: string | null; select: (id: string | null) => void;
  coordinateFormat?: CoordinateFormat;
}) {
  const [error, setError] = useState('');
  return <>
    <fieldset className="selection-setting observation-legend"><legend>Map visibility</legend>
      {(Object.keys(observationLabels) as ObservationType[]).map(type =>
        <label key={type}><input type="checkbox" checked={!hidden.has(type)} onChange={() => toggle(type)} /><span aria-hidden="true" className={'shape-key '+type} />{observationLabels[type]}</label>
      )}
    </fieldset>
    {error && <p role="alert">{error}</p>}
    {!rows.length && <p className="empty">No observations yet</p>}
    <ul aria-label="Observation feed">{rows.map(row => {
      const asset = assets.find(item => item.assetId === row.assetId);
      const key = feedKey(row);
      const active = selected === key;
      const { measurement } = row.payload;
      return <li key={key}>
        <button className={'asset-row' + (active ? ' is-selected' : '')} aria-pressed={active}
          onPointerEnter={() => preview(key)} onPointerLeave={() => preview(null)}
          onFocus={() => preview(key)} onBlur={() => preview(null)}
          onClick={() => select(active ? null : key)}>
          <span><b>{row.payload.detectedKind === 'unknown' ? row.payload.description ?? 'Unknown' : row.payload.detectedKind}</b><small>{measurementSummary(row.payload, coordinateFormat)}</small><small>{asset ? assetName(asset) : row.assetId ? 'Asset ' + row.assetId.slice(0,8) : 'Plugin ' + row.pluginId?.slice(0,8)}</small>
          <small>{row.payload.sensor} · <time dateTime={row.payload.observedAt}>{row.payload.observedAt.replace('T', ' ').replace('Z', ' UTC')}</time></small>
          {active && 'observer' in measurement && <>
            <small>Observer · {formatPosition(measurement.observer, coordinateFormat)}</small>
            <small>Observer altitude · {measurement.observer.altitude.value} ± {measurement.observer.altitude.error} m WGS84</small>
          </>}
          {active && 'elevation' in measurement && measurement.elevation && <small>
            Elevation · {measurement.elevation.value}° ± {measurement.elevation.error}°
          </small>}
          {active && row.payload.threadId && <small>Thread · {row.payload.threadId}</small>}
          {active && row.payload.confidence !== undefined && <small>Confidence · {Math.round(row.payload.confidence * 100)}%</small>}
          {active && row.payload.detectedKind !== 'unknown' && row.payload.description && <small>{row.payload.description}</small>}</span>
        </button>
        {active && row.payload.threadId && <ThreadHistory row={row} coordinateFormat={coordinateFormat} />}
        {active && row.payload.objectId && <button onClick={() => {
          if (row.payload.objectId) void download(row.payload.objectId).catch(() => setError('Attachment unavailable'));
        }}>Download attachment</button>}
      </li>;
    })}</ul>
  </>;
}
