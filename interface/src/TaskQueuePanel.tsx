import type { Asset } from './picture';
import type { TaskControls } from './task-queue';
import type { CoordinateFormat } from '@ridgeline/map';
import { formatPosition } from './preferences';

import { commandNames } from './task-picture';

export function TaskQueuePanel({ asset, controls, coordinateFormat = 'dd' }: { asset: Asset; controls: TaskControls; coordinateFormat?: CoordinateFormat }) {
  const view = controls.byAsset.get(asset.assetId);
  const disabled = !controls.connected || !asset.inContact || controls.busy || view?.core.stale;
  return (
    <section className="route-queue" aria-label="Task queue">
      <h3>Task queue</h3>
      {view?.core.awaitingAsset && <p role="status">Awaiting Asset</p>}
      {!view?.order.length && <p>No active or queued Tasks</p>}
      <ol>{view?.order.map(({ task, requests }, index) => {
        const { command } = task;
        const number = index + 1;
        const slot = view.core.wanted.indexOf(task.taskId);
        const reported = view.core.queue.indexOf(task.taskId);
        return <li key={task.taskId}>
          <strong>{number}</strong>
          <div>
            <b>{commandNames[command.name]}</b>
            <small>{requests.cancelRequested ? 'Cancel requested' : task.state === 'running' ? 'Running' :
              task.state === 'queued' ? 'Queued' : 'Pending'}</small>
            {command.name === 'move-to' && <small>{formatPosition({ latitude: command.latitude, longitude: command.longitude }, coordinateFormat)}
              {command.altitude !== undefined && ' · ' + command.altitude + ' m'}</small>}
            {view.core.awaitingAsset && slot >= 0 && <small>{reported < 0 ? 'Not yet reported' : 'Reported queue position ' + (reported + 1)}</small>}
          </div>
          <div className="task-actions">
            {slot >= 0 && <>
              <button disabled={disabled || slot === 0} aria-label={'Move Task ' + number + ' up'} onClick={() => controls.reorder(asset.assetId, task.taskId, -1)}>↑</button>
              <button disabled={disabled || slot === view.core.wanted.length - 1} aria-label={'Move Task ' + number + ' down'} onClick={() => controls.reorder(asset.assetId, task.taskId, 1)}>↓</button>
            </>}
            <button disabled={disabled || requests.cancelRequested} aria-label={'Cancel Task ' + number}
              onClick={() => controls.cancel(task.taskId)}>×</button>
          </div>
        </li>;
      })}</ol>
    </section>
  );
}
