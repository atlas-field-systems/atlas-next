import { useState } from 'react';
import { formatPosition, type MapPreferences } from './preferences';
import { assetSymbolUrl } from './asset-symbols';
import { assetName, type DisplayAsset } from './picture';
import { commandNames, type Task } from './task-picture';
import type { TaskControls } from './task-queue';

// max-lines: 100
export function AssetList({ coordinateFormat, assets, selectedId, visible, failed, unreadable, controls, select, inspect, center }: {
  coordinateFormat: MapPreferences['coordinateFormat'];
  assets: readonly DisplayAsset[];
  selectedId: string | null;
  visible?: readonly string[];
  failed: ReadonlyMap<string, Task>;
  unreadable: ReadonlyMap<string, string>;
  controls: TaskControls;
  select: (id: string) => void;
  inspect: (id: string) => void;
  center: (id: string) => void;
}) {
  const [query, setQuery] = useState('');
  const { connected } = controls;
  function needsAttention(asset: DisplayAsset) {
    return asset.inContact === false || failed.has(asset.assetId);
  }
  function summary(asset: DisplayAsset) {
    const failure = failed.get(asset.assetId);
    const stopped = failure && (commandNames[failure.command.name] + ' failed' + (failure.reason ? ' · ' + failure.reason : ''));
    if (asset.inContact === false) return ['Out of contact', stopped].filter(Boolean).join(' · ');
    if (stopped) return stopped;
    const active = controls.byAsset.get(asset.assetId)?.order[0];
    if (active) {
      const state = active.requests.cancelRequested ? 'Cancel requested' : active.task.state;
      return commandNames[active.task.command.name] + ' · ' + state;
    }
    if (asset.inContact == null) return 'Contact unknown';
    const pos = asset.reports.position;
    return pos ? formatPosition(pos, coordinateFormat) : 'In contact';
  }
  const rows = assets.filter(asset => assetName(asset).toLowerCase().includes(query.toLowerCase())).sort(
    (a, b) => Number(needsAttention(b)) - Number(needsAttention(a)) || assetName(a).localeCompare(assetName(b))
  );
  return <>
    <input
      type="search"
      aria-label="Search Assets"
      placeholder="Search Assets"
      value={query}
      onChange={(event) => setQuery(event.target.value)}
    />
    <ul>
      {rows.map((asset, i) => {
        const active = asset.assetId === selectedId;
        const offMap = Boolean(asset.description && visible && !visible.includes(asset.assetId));
        const warning = unreadable.get(asset.assetId);
        const shownTask = failed.get(asset.assetId) ?? controls.byAsset.get(asset.assetId)?.order[0]?.task;
        const taskWarning = shownTask && controls.unreadable.tasks.get(shownTask.taskId);
        return (
          <li
            key={asset.assetId}
            className={
              i > 0 && needsAttention(rows[i - 1]) && !needsAttention(asset) ? 'divider' : ''
            }
          >
            <button
              className={
                'asset-row' +
                (active ? ' is-selected' : '') +
                (offMap ? ' outside' : '')
              }
              aria-pressed={active}
              onClick={() => select(asset.assetId)}
              onDoubleClick={() => center(asset.assetId)}
            >
              {asset.description && <img src={assetSymbolUrl(asset.description.type)} alt="" />}
              <span>
                <b>{assetName(asset)}</b>
                <small className={needsAttention(asset) ? 'warning' : ''}>
                  {summary(asset)}
                </small>
                {warning && <small className="warning">{warning}</small>}
                {taskWarning && <small className="warning">{taskWarning}</small>}
                {offMap && <span className="off-map">Off map</span>}
              </span>
            </button>
            <button
              className={'inspect' + (active ? ' is-active' : '')}
              aria-label={'Inspect ' + assetName(asset)}
              title="Inspect Asset"
              onClick={() => inspect(asset.assetId)}
            >
              ›
            </button>
          </li>
        );
      })}
    </ul>
    {!rows.length && (
      <p className="empty">
        {query
          ? 'No matching Assets'
          : connected
            ? 'No Assets in this run'
            : 'Waiting for Core'}
      </p>
    )}
  </>;
}
