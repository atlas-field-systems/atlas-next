import { Fragment, useEffect, useRef, useState } from 'react';
import { assetName, feedKey, observationName, observationLabels, type ObservationType, type Asset, type Observation } from './picture';
import { coreFetch } from './auth';
import { isObservation, isObservationArea } from '../../protocol/index';
import { hasObservationMaker } from '../../shared/picture-replica';
import { isRecord } from '../../shared/record';
import type { CoordinateFormat } from '@ridgeline/map';
import { formatPosition } from './preferences';

// Each part is one reading; the feed keeps a part on one line when it fits.
function measurementParts({ measurement }: Observation['payload'], coordinateFormat: CoordinateFormat = 'dd'): string[] {
  switch (measurement.type) {
    case 'point': return ['Point', formatPosition({ latitude: measurement.latitude, longitude: measurement.longitude }, coordinateFormat)];
    case 'bearing': return ['Bearing', `${measurement.azimuth.value}° ± ${measurement.azimuth.error}°`, 'distance unknown'];
    case 'bearing-range': return ['Bearing + range', `${measurement.azimuth.value}° ± ${measurement.azimuth.error}°`, `${measurement.range.value} ± ${measurement.range.error} m`];
    case 'range': return ['Range only', `${measurement.range.value} ± ${measurement.range.error} m`];
    case 'area': return ['Area', `${measurement.corners.length} corners`];
  }
}

// The feed shows the UTC time of day. A selected report adds a line with the full
// timestamp, which also stays in the tooltip and dateTime.
function clockTime(observedAt: string) {
  return observedAt.slice(11, 19) + ' UTC';
}

async function download(id: string) {
  const response = await coreFetch('/objects/' + encodeURIComponent(id) + '/file');
  if (!response.ok) throw new Error('Object unavailable');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(await response.blob());
  link.download = id;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function observationHistoryRows(value: unknown): Observation[] {
  if (!Array.isArray(value) || !value.every((row: unknown): row is Observation =>
    isRecord(row) && typeof row.observationId === 'string' &&
    hasObservationMaker(row) && isObservation(row.payload) &&
    (row.area === undefined || isObservationArea(row.area))
  )) throw new Error('Invalid Observation in history');
  return value;
}

function ThreadHistory({ row, coordinateFormat }: { row: Observation; coordinateFormat: CoordinateFormat }) {
  const [samples, setSamples] = useState<Observation[]>([]);
  const [error, setError] = useState(false);
  const refresh = useRef<() => void>(() => {});
  const query = new URLSearchParams({ threadId: row.payload.threadId ?? '' });
  if (row.assetId) query.set('assetId', row.assetId);
  else if (row.pluginId) query.set('pluginId', row.pluginId);
  const path = '/observations/history?' + query;
  useEffect(() => {
    const controller = new AbortController();
    let loading = false;
    let pending = false;
    async function load() {
      // Picture updates during a fetch share one follow-up refresh.
      pending = true;
      if (loading) return;
      loading = true;
      do {
        pending = false;
        try {
          const response = await coreFetch(path, { signal: controller.signal });
          if (!response.ok) throw new Error('History unavailable');
          const history = observationHistoryRows(await response.json());
          if (!controller.signal.aborted) {
            setSamples(history);
            setError(false);
          }
        } catch {
          if (!controller.signal.aborted) setError(true);
        }
      } while (pending && !controller.signal.aborted);
      loading = false;
    }
    refresh.current = () => { void load(); };
    return () => controller.abort();
  }, [path]);
  useEffect(() => refresh.current(), [row]);
  return <section className="observation-history" aria-label="Thread history">
    <strong>Thread history</strong>
    {error ? <p role="alert">History unavailable</p> : samples.length ? <ol>
      {samples.map(sample => <li key={sample.observationId}>
        <time dateTime={sample.payload.observedAt} title={sample.payload.observedAt}>{clockTime(sample.payload.observedAt)}</time>
        <span>{measurementParts(sample.payload, coordinateFormat).join(' · ')}</span>
      </li>)}
    </ol> : <p>Loading history…</p>}
  </section>;
}

export function ObservationFeed({ rows, assets, unreadable, hidden, toggle, preview, selected, select, coordinateFormat = 'dd' }: {
  rows: Observation[]; assets: Asset[]; hidden: ReadonlySet<ObservationType>; toggle: (type: ObservationType) => void;
  unreadable: ReadonlyMap<string, string>;
  preview: (id: string | null) => void; selected: string | null; select: (id: string | null) => void;
  coordinateFormat?: CoordinateFormat;
}) {
  const [error, setError] = useState('');
  useEffect(() => {
    if (selected) document.getElementById('observation-row-' + selected)?.scrollIntoView({ block: 'nearest' });
  }, [selected]);
  return <>
    <fieldset className="selection-setting observation-legend"><legend>Map visibility</legend>
      {(Object.keys(observationLabels) as ObservationType[]).map(type =>
        <label key={type}><input type="checkbox" checked={!hidden.has(type)} onChange={() => toggle(type)} /><span aria-hidden="true" className={'shape-key '+type} />{observationLabels[type]}</label>
      )}
    </fieldset>
    {error && <p role="alert">{error}</p>}
    {!rows.length && <p className="empty">No observations yet</p>}
    <ul className="observation-feed" aria-label="Observation feed">{rows.map(row => {
      const asset = assets.find(item => item.assetId === row.assetId);
      const key = feedKey(row);
      const active = selected === key;
      const { measurement } = row.payload;
      const warning = unreadable.get(row.observationId);
      return <li key={key}>
        <button id={'observation-row-' + key} className={'asset-row' + (active ? ' is-selected' : '')} aria-pressed={active}
          onPointerEnter={() => preview(key)} onPointerLeave={() => preview(null)}
          onFocus={() => preview(key)} onBlur={() => preview(null)}
          onClick={() => select(active ? null : key)}>
          <span aria-hidden="true" className={'shape-key ' + measurement.type} />
          <span className="observation-text"><b>{observationName(row)}</b>
          {warning && <small className="warning">{warning}</small>}
          <small>{measurementParts(row.payload, coordinateFormat).map((part, index) =>
            <Fragment key={index}>{index > 0 && ' · '}<span className="reading">{part}</span></Fragment>)}</small>
          <small>{asset ? assetName(asset) : row.assetId ? 'Asset ' + row.assetId : 'Plugin ' + row.pluginId}
            {' · '}{row.payload.sensor}</small>
          {active && <small className="detail">Observed · {row.payload.observedAt.replace('T', ' ').replace('Z', ' UTC')}</small>}
          {active && 'observer' in measurement && <>
            <small className="detail">Observer · {formatPosition(measurement.observer, coordinateFormat)}</small>
            <small className="detail">Observer altitude · {measurement.observer.altitude.value} m WGS84</small>
          </>}
          {'elevation' in measurement && measurement.elevation && <small>
            Elevation · {measurement.elevation.value}° ± {measurement.elevation.error}°
          </small>}
          {active && row.payload.threadId && <small className="detail">Thread · {row.payload.threadId}</small>}
          {active && row.payload.confidence !== undefined && <small className="detail">Confidence · {Math.round(row.payload.confidence * 100)}%</small>}
          {active && row.payload.detectedKind !== 'unknown' && row.payload.description && <small className="detail">{row.payload.description}</small>}
          {/* Last in reading order so the accessible name starts with the report; CSS places it on the title row. */}
          <time className="observation-time" dateTime={row.payload.observedAt} title={row.payload.observedAt}>{clockTime(row.payload.observedAt)}</time></span>
        </button>
        {active && row.payload.threadId && <ThreadHistory row={row} coordinateFormat={coordinateFormat} />}
        {active && row.payload.objectId && <button onClick={() => {
          if (row.payload.objectId) void download(row.payload.objectId).catch(() => setError('Object unavailable'));
        }}>Download Object</button>}
      </li>;
    })}</ul>
  </>;
}
