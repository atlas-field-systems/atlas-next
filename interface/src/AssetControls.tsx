import { validateAssetReport } from '@atlas/protocol';
import type { DisplayAsset } from './picture';
import type { NonPositionCommand, TaskControls } from './task-queue';
import './asset-controls.css';

import { commandNames } from './task-picture';

function isNonPositionCommand(value: string): value is NonPositionCommand {
  return value === 'return-home' || value === 'takeoff' || value === 'land';
}

export function AssetControls({ asset, controls }: { asset: DisplayAsset; controls: TaskControls }) {
  const { description } = asset;
  if (!description) return null;
  const commands = description.commands.filter(isNonPositionCommand);
  const requested = asset.requestedSettings?.find(setting => setting.name === 'pause');
  const reportedPause = asset.reports.settings?.pause;
  const supportsPause = 'kind' in validateAssetReport(description, 'setting', { name: 'pause', value: true });
  const paused = requested?.value ?? (reportedPause === true);
  const awaitingPause = requested?.awaitingAsset === true;
  const disabled = !controls.connected || asset.inContact !== true || controls.busy ||
    controls.byAsset.get(asset.assetId)?.core.stale === true;

  if (!commands.length && !supportsPause) return null;

  return (
    <section className="asset-controls" aria-label="Asset controls">
      {commands.length > 0 && (
        <div className="command-controls">
          <h3>Commands</h3>
          <div className="command-buttons">
            {commands.map(command => (
              <button key={command} disabled={disabled}
                onClick={() => controls.command(asset.assetId, command)}>
                {commandNames[command]}
              </button>
            ))}
          </div>
        </div>
      )}
      {supportsPause && (
        <div className="setting-control">
          <div>
            <h3>Pause</h3>
            <small role="status">{awaitingPause ? 'Awaiting Asset' : paused ? 'Paused' : 'Ready'}</small>
          </div>
          <button disabled={disabled || awaitingPause}
            onClick={() => controls.setSetting(asset.assetId, 'pause', !paused)}>
            {paused ? 'Resume' : 'Pause'}
          </button>
        </div>
      )}
    </section>
  );
}
