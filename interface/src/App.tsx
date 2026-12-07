import { Fragment, useMemo, useRef, useState } from 'react';
import { AssetMap, type AssetMapHandle } from './AssetMap';
import { assetSymbolUrl } from './asset-symbols';
import { aircraftStatusText, type AircraftStatus } from './aircraft';
import { type ObservationType, assetName, feedKey, pictureRecordLabels, usePicture,
  type DisplayAsset, type DisplayedUnreadableRecord } from './picture';
import { observationMarkerPosition } from '../../shared/observation-area/marker-position.ts';
import { otherReports } from '../../shared/picture-replica.ts';

import { useTaskQueue, type TaskControls } from './task-queue';
import { GeoPanel } from './GeoPanel';
import type { GeoEditor } from './geo-drawing';
import { ObservationFeed } from './Observations';
import { Settings } from './Settings';
import { formatPosition, useMapPreferences, type MapPreferences } from './preferences';
import { AssetControls } from './AssetControls';
import { AssetList } from './AssetList';
import { commandNames, type Task } from './task-picture';
import { TaskQueuePanel } from './TaskQueuePanel';
import { OperatingAreaPanel, useOperatingArea } from './OperatingArea';
import { LostConnectionMessage, Notice } from './Notice';

const navigation = [
  ['list', 'Assets', 'M3 7h18v10H3z M7 12h10'],
  ['tracks', 'Tracks', 'M3 18l6-8 5 3 7-9'],
  ['geo', 'Geo features', 'M4 7l9-4 7 7-4 10-12-3z'],
  ['observations', 'Observations', 'M2 12q10-14 20 0-10 14-20 0z M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0'],
  ['settings', 'Settings', 'M3 7h8m5 0h5M3 17h3m5 0h10M11 4v6m-5 4v6'],
  ['admin', 'Admin', 'M12 3l8 3v5c0 4.5-3 7.5-8 10-5-2.5-8-5.5-8-10V6z M8.5 12l2.5 2.5 4.5-5']
] as const;

type Panel = typeof navigation[number][0] | 'details' | 'unreadable';

function contact(asset: DisplayAsset) {
  if (asset.inContact == null) return { label: 'Contact unknown', tone: '' };
  return asset.inContact ? { label: 'In contact', tone: 'contact-ok' } : { label: 'Out of contact', tone: 'warning' };
}

function AssetDetails({
  asset,
  onBack,
  cameraRange,
  onCameraRange,
  failure,
  coordinateFormat,
  waypoints,
  heightUnavailable,
  unreadable
}: {
  asset: DisplayAsset;
  onBack: () => void;
  cameraRange?: number;
  onCameraRange: (range: number | undefined) => void;
  failure?: Task;
  coordinateFormat: MapPreferences['coordinateFormat'];
  waypoints: TaskControls;
  heightUnavailable: boolean;
  unreadable?: string;
}) {
  const { position, battery, camera, settings } = asset.reports;
  const link = contact(asset);
  return (
    <section className="asset-details">
      <button className="back-button" onClick={onBack}>
        ‹ &nbsp; All Assets
      </button>
      {asset.description && <img className="detail-symbol" src={assetSymbolUrl(asset.description.type)} alt="" />}
      <h2>{assetName(asset)}</h2>
      <p className={link.tone}>{link.label}</p>
      {unreadable && <p className="warning">{unreadable}</p>}
      {failure && <p className="warning">{commandNames[failure.command.name]} failed · {failure.reason}
        {waypoints.unreadable.tasks.has(failure.taskId) && ' · Task unreadable'}</p>}
      <dl>
        <dt>Battery</dt>
        <dd>{battery ? Math.round(battery.percent) + '%' : 'Unreported'}</dd>
        <dt>Position</dt>
        <dd>{position ? formatPosition(position, coordinateFormat) : 'Unreported'}</dd>
        <dt>Altitude</dt>
        <dd>{position ? position.altitude + ' m' : 'Unreported'}</dd>
        <dt>Heading</dt>
        <dd>{position ? position.heading + '°' : 'Unreported'}</dd>
        {camera && <>
          <dt>Camera bearing</dt><dd>{camera.bearing}°</dd>
          <dt>Camera elevation</dt><dd>{camera.elevation}°</dd>
          <dt>Camera FOV</dt><dd>{camera.fovX}° × {camera.fovY}°</dd>
        </>}
        {!asset.description && settings?.pause !== undefined && <>
          <dt>Pause</dt><dd>{settings.pause ? 'Paused' : 'Ready'}</dd>
        </>}
        {otherReports(asset.reports).map(([kind, value]) => (
          <Fragment key={kind}>
            <dt className="raw-report">{kind}</dt>
            <dd className="raw-report">{JSON.stringify(value)}</dd>
          </Fragment>
        ))}
      </dl>
      {heightUnavailable && <p className="detail-note"><span aria-hidden="true">●</span> {aircraftStatusText['height-unavailable']}</p>}
      {camera && <label className="camera-range">Camera display range (m)
        <input key={asset.assetId} type="number" min="0.01" step="any" placeholder="Unconfigured" defaultValue={cameraRange}
          onBlur={event => {
            const input = event.currentTarget;
            if (input.validity.valid) onCameraRange(input.value === '' ? undefined : input.valueAsNumber);
          }}
          onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
      </label>}
      <AssetControls asset={asset} controls={waypoints} />
      {(Boolean(asset.description?.commands.length) || waypoints.unreadable.taskQueues.has(asset.assetId) ||
        Boolean(waypoints.byAsset.get(asset.assetId)?.order.length)) && (
        <TaskQueuePanel asset={asset} controls={waypoints} coordinateFormat={coordinateFormat} />
      )}
      <small>Asset ID</small>
      <code>{asset.assetId}</code>
    </section>
  );
}

export default function App({ isAdmin, onSignOut }: { isAdmin: boolean; onSignOut?: () => void }) {
  const { preferences, update } = useMapPreferences();
  const basemap = useMemo(() => ({ kind: preferences.basemap, customTileUrl: preferences.customTileUrl }),
    [preferences.basemap, preferences.customTileUrl]);
  const { assets, displayAssets, observations, geoFeatures, tasks, taskQueues, status, error, lastUpdatedAt,
    unreadable, unreadableById, unreadableMessage } = usePicture();
  const stalePicture = status !== 'connected' && lastUpdatedAt !== undefined;
  const unreadableAssets = unreadableById.assets;
  const taskQueue = useTaskQueue(tasks, taskQueues, status === 'connected', unreadableById);
  // The map owns the selected aircraft's status; Asset details repeats its warning next to the telemetry.
  const [aircraftStatus, setAircraftStatus] = useState<AircraftStatus>();
  // One thing is selected at a time: an Asset, a Geo feature or an Observation.
  const [selection, setSelection] = useState<{ kind: 'asset' | 'geo' | 'observation'; id: string } | null>(null);
  function select(kind: 'asset' | 'geo' | 'observation', id: string | null) {
    setSelection(current => id ? { kind, id } : current?.kind === kind ? null : current);
  }
  const selectAsset = (id: string | null) => id ? select('asset', id) : setSelection(null);
  const selected = selection?.kind === 'asset' ? displayAssets.find(asset => asset.assetId === selection.id) : undefined;
  const selectedId = selected?.assetId ?? null;
  const configuredRange = selected ? preferences.cameraRanges[selected.assetId] : undefined;
  const cameraRange = typeof configuredRange === 'number' ? configuredRange
    : Boolean(import.meta.env.ATLAS_SIMULATION) ? 500 : undefined;
  function setCameraRange(range: number | undefined) {
    if (!selected) return;
    const cameraRanges = { ...preferences.cameraRanges };
    if (range === undefined) delete cameraRanges[selected.assetId];
    else cameraRanges[selected.assetId] = range;
    update({ cameraRanges });
  }
  if (selection?.kind === 'asset' && !selected && status === 'connected') setSelection(null);
  const [panel, setPanel] = useState<Panel | null>('list');
  const affectedAssets = useMemo(() => displayAssets.filter(asset => unreadableAssets.has(asset.assetId)), [displayAssets, unreadableAssets]);
  if (panel === 'unreadable' && !unreadable.length) setPanel('list');
  const area = useOperatingArea(isAdmin && panel === 'admin', preferences.showOperatingArea);
  const [hiddenTypes, setHiddenTypes] = useState<ReadonlySet<ObservationType>>(new Set());
  function toggleObservation(type: ObservationType) {
    setHiddenTypes(previous => {
      const next = new Set(previous);
      if (next.has(type)) next.delete(type);
      else next.add(type);
      return next;
    });
  }
  const [preview, setPreview] = useState<string | null>(null);
  const observation = selection?.kind === 'observation' ? selection.id : null;
  const geoId = selection?.kind === 'geo' ? selection.id : null;
  function showObservation(key: string | null) {
    select('observation', key);
    if (key) setPanel('observations');
  }
  const [geoEditor, setGeoEditor] = useState<GeoEditor | null>(null);
  function showGeo(id: string | null) {
    select('geo', id);
    if (id) setPanel('geo');
  }
  const activeMenu = panel === 'details' || panel === 'unreadable' ? 'list' : panel;
  const picturePanel = activeMenu === 'list' || activeMenu === 'geo' || activeMenu === 'observations';
  const visibleObservations = useMemo(() => observations.filter(row => !hiddenTypes.has(row.payload.measurement.type) ||
            (selectedId && row.assetId === selectedId) ||
            (panel === 'observations' && (feedKey(row) === preview || feedKey(row) === observation))),
    [observations, hiddenTypes, selectedId, panel, preview, observation]);
  const focusedObservations = useMemo(() => panel === 'observations'
    ? [preview, observation].filter(value => value !== null) : [], [panel, preview, observation]);
  const [visible, setVisible] = useState<readonly string[]>();
  const map = useRef<AssetMapHandle>(null);
  const failed = useMemo(() => {
    // Core lists Tasks in submission order. A newer Task supersedes an old failure.
    const result = new Map<string, Task>();
    for (const { task } of tasks) {
      if (task.state === 'failed') result.set(task.assetId, task);
      else result.delete(task.assetId);
    }
    return result;
  }, [tasks]);
  const attentionIds = useMemo(() => new Set([...failed.keys(), ...unreadableAssets.keys()]), [failed, unreadableAssets]);
  const unreadableItems = useMemo(() => {
    if (!unreadable.length) return [];
    const onMap = {
      assets: new Set(assets.filter(asset => asset.reports.position).map(asset => asset.assetId)),
      tasks: new Set(assets.flatMap(asset => asset.reports.position
        ? (taskQueue.controls.routes[asset.assetId] ?? []).map(waypoint => waypoint.id) : [])),
      taskQueues: new Set<string>(),
      observations: new Set(observations.map(row => row.observationId)),
      geoFeatures: new Set(geoFeatures.map(row => row.featureId))
    };
    return unreadable.map((issue, index) => {
      const { collection, id, location } = issue;
      const position = location && (id === undefined || !onMap[collection].has(id))
        ? location.kind === 'measurement' ? observationMarkerPosition(location.measurement) : location
        : undefined;
      return {
        issue, position, key: JSON.stringify([collection, id ?? index]),
        label: 'Unreadable ' + pictureRecordLabels[collection] + (id ? ' · ' + id : '')
      };
    });
  }, [unreadable, assets, observations, geoFeatures, taskQueue.controls.routes]);
  const listedIssues = unreadableItems.filter(({ issue }) =>
    issue.collection !== 'assets' || !affectedAssets.some(asset => asset.assetId === issue.id));
  const panelTitle = panel === 'unreadable' && listedIssues.length ? 'Unreadable items'
    : navigation.find(([key]) => key === activeMenu)?.[1];
  function inspect(id: string) {
    select('asset', id);
    setPanel('details');
  }
  function centerAsset(id: string) {
    const fallback = unreadableItems.find(({ issue }) => issue.collection === 'assets' && issue.id === id)?.position;
    if (fallback) map.current?.centerOn(fallback);
    else map.current?.centerOnAsset(id);
  }
  function issueAction(issue: DisplayedUnreadableRecord) {
    const { collection, id } = issue;
    if (collection === 'observations') {
      const report = observations.find(row => row.observationId === id);
      if (report) return () => showObservation(feedKey(report));
    }
    if (collection === 'geoFeatures' && id && geoFeatures.some(row => row.featureId === id)) return () => showGeo(id);
    const assetId = collection === 'tasks' ? issue.record.task?.assetId ?? issue.assetId : issue.assetId;
    if (assetId && assets.some(asset => asset.assetId === assetId)) {
      const order = taskQueue.controls.byAsset.get(assetId)?.order;
      if (collection === 'taskQueues' || (collection === 'tasks' &&
        (order?.some(({ task }) => task.taskId === id) || failed.get(assetId)?.taskId === id))) {
        return () => inspect(assetId);
      }
    }
  }
  return (
    <main className={'shell' + (panel ? ' panel-open' : '')}>
      <header>
        <strong>ΛTLAS</strong>
        {Boolean(import.meta.env.ATLAS_SIMULATION) && <span className="sim-label">Simulator</span>}
        {Boolean(import.meta.env.ATLAS_SIMULATION) && (
          <a className="symbol-link" href="/map?symbols">Symbol preview</a>
        )}
        <span role="status" title={error} className={'core-status' + (status === 'connected' ? ' is-connected' : ' warning')}>
          <span aria-hidden="true">●</span>{' '}
          {status === 'connected'
            ? 'Core connected'
            : status === 'connecting'
              ? 'Connecting to Core'
              : 'Reconnecting to Core'}
        </span>
      </header>
      {(stalePicture || unreadableMessage || unreadable.length > 0) && <Notice>
        {stalePicture && <LostConnectionMessage lastUpdatedAt={lastUpdatedAt} />}
        {unreadableMessage && <p>Picture stream message unreadable</p>}
        {unreadable.length > 0 && <button onClick={() => setPanel('unreadable')}>
          {unreadable.length === 1 ? '1 item has' : unreadable.length + ' items have'} unreadable data
        </button>}
      </Notice>}
      <nav aria-label="Map navigation">
        {navigation.filter(([key]) => key !== 'admin' || isAdmin).map(([key, label, path]) => (
          <button
            key={key}
            className={key === 'settings' ? 'settings-nav' : undefined}
            aria-label={label}
            title={label}
            aria-expanded={activeMenu === key}
            onClick={() => {
              setPreview(null);
              select('observation', null);
              if (key === activeMenu) setPanel(null);
              else setPanel(key === 'list' && selected ? 'details' : key);
            }}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d={path} />
            </svg>
            <span>{label}</span>
          </button>
        ))}
      </nav>
      {panel && (
        <aside aria-label={panelTitle + ' panel'} className={stalePicture && picturePanel ? 'picture-stale' : undefined}>
          <div className="panel-head">
            <h1>{panelTitle}</h1>
            <button aria-label="Close panel" onClick={() => setPanel(null)}>
              ×
            </button>
          </div>
          {panel === 'tracks' && <p className="empty">Track display is in development.</p>}
          {panel === 'geo' && (
            <GeoPanel editor={geoEditor} features={geoFeatures} unreadable={unreadableById.geoFeatures} selectedId={geoId}
              select={showGeo} connected={status === 'connected'} />
          )}
          {panel === 'observations' && (
            <ObservationFeed coordinateFormat={preferences.coordinateFormat} rows={observations} assets={assets}
              unreadable={unreadableById.observations} hidden={hiddenTypes}
              toggle={toggleObservation} preview={setPreview} selected={observation} select={showObservation} />
          )}
          {panel === 'settings' && <Settings preferences={preferences} update={update} onSignOut={onSignOut} />}
          {panel === 'admin' && isAdmin && <OperatingAreaPanel area={area} coordinateFormat={preferences.coordinateFormat} />}
          {panel === 'details' && selected && (
            <AssetDetails waypoints={taskQueue.controls} asset={selected} coordinateFormat={preferences.coordinateFormat}
              cameraRange={cameraRange} onCameraRange={setCameraRange}
              failure={failed.get(selected.assetId)} onBack={() => setPanel('list')}
              heightUnavailable={aircraftStatus === 'height-unavailable'} unreadable={unreadableAssets.get(selected.assetId)} />
          )}
          {panel === 'unreadable' && <button className="back-button" onClick={() => setPanel('list')}>‹ &nbsp; All Assets</button>}
          {panel === 'unreadable' && listedIssues.length > 0 && <ul aria-label="Unreadable items">
            {listedIssues.map(({ issue, label, key, position }) => {
              const open = position ? () => map.current?.centerOn(position) : issueAction(issue);
              return <li key={key} className="unreadable-item warning">
                {open ? <button onClick={open}>{label}</button> : label}
              </li>;
            })}
          </ul>}
          {(panel === 'list' || (panel === 'unreadable' && affectedAssets.length > 0) || (panel === 'details' && !selected)) && (
            <AssetList key={panel} coordinateFormat={preferences.coordinateFormat} visible={visible}
              assets={panel === 'unreadable' ? affectedAssets : displayAssets}
              controls={taskQueue.controls} failed={failed} unreadable={unreadableAssets} selectedId={selectedId} inspect={inspect}
              center={centerAsset} select={selectAsset} />
          )}
        </aside>
      )}
      <section className={'map-area' + (stalePicture ? ' picture-stale' : '')} aria-label="Map">
        {taskQueue.error && (
          <div role="alert" className="route-error">
            {taskQueue.error}{' '}
            <button onClick={taskQueue.dismiss} aria-label="Dismiss error">
              ×
            </button>
          </div>
        )}
        <AssetMap
          operatingArea={area.visibleArea}
          onOperatingAreaPick={area.picking ? area.pick : undefined}
          attentionIds={attentionIds}
          showAssetLabels={preferences.showAssetLabels}
          coordinateFormat={preferences.coordinateFormat}
          projection={preferences.projection}
          terrain={preferences.terrain}
          showAircraft3d={preferences.showAircraft3d}
          cameraTerrainVisibility={preferences.cameraTerrainVisibility}
          selectedCameraRange={cameraRange}
          onAircraftStatus={setAircraftStatus}
          basemapPreference={basemap}
          geoFeatures={geoFeatures}
          unreadableGeoFeatures={unreadableById.geoFeatures}
          selectedGeoId={geoId}
          onGeoSelect={showGeo}
          onGeoOpen={() => { setSelection(null); setPanel('geo'); }}
          onGeoEditor={setGeoEditor}
          observations={visibleObservations}
          unreadableObservations={unreadableById.observations}
          unreadableItems={unreadableItems}
          focusedObservations={focusedObservations}
          selectedObservation={observation}
          onObservationSelect={showObservation}
          ref={map}
          assets={assets}
          waypoints={taskQueue.controls}
          selectedAssetId={selectedId}
          onSelect={selectAsset}
          onOpenAsset={inspect}
          onVisibleAssetIdsChange={setVisible}
        />
      </section>
    </main>
  );
}
