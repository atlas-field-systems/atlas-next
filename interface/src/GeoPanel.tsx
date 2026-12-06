import { useEffect, useState, useSyncExternalStore } from 'react';
import type { GeoEditor, GeoEditorState, GeoTool } from './geo-drawing';
import { geoLabel, type GeoFeature } from './geo-features';

const idle: GeoEditorState = { active: false, canUndo: false, canRedo: false, length: 0 };
const subscribeIdle = () => () => {};
const getIdle = () => idle;
const tools: { kind: GeoTool; label: string; hint: string }[] = [
  { kind: 'point', label: 'Point', hint: 'Click the map to place the point.' },
  { kind: 'line', label: 'Line', hint: 'Place vertices, then finish.' },
  { kind: 'area', label: 'Area', hint: 'Place vertices, then finish.' },
  { kind: 'rectangle', label: 'Rectangle', hint: 'Place the center and a corner, then finish.' },
  { kind: 'circle', label: 'Circle', hint: 'Place the center and a point on the edge, then finish.' },
  { kind: 'arrow', label: 'Arrow', hint: 'Place the tail and tip, then finish.' }
];
const metres = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });

export function GeoPanel({ features, unreadable, selectedId, select, editor, connected }: {
  features: GeoFeature[];
  unreadable: ReadonlyMap<string, string>;
  selectedId: string | null;
  select: (id: string | null) => void;
  editor: GeoEditor | null;
  connected: boolean;
}) {
  const state = useSyncExternalStore(editor?.subscribe ?? subscribeIdle, editor?.getState ?? getIdle);
  const selected = features.find(row => row.featureId === selectedId);
  const [name, setName] = useState('');
  const [hint, setHint] = useState('');
  useEffect(() => { setName(selected?.geometry.name ?? ''); }, [selected?.featureId, selected?.geometry.name]);
  useEffect(() => () => editor?.cancel(), [editor]);
  const drawing = state.active;
  return <section className="geo-panel">
    <label className="geo-name">Feature name
      <input placeholder="Optional" value={name} onChange={event => {
        setName(event.target.value);
        if (drawing) editor?.setName(event.target.value);
      }} />
    </label>
    {drawing ? <>
      <p>{hint || 'Place vertices on the map.'}</p>
      {state.length > 0 && <p aria-label="Drawing measurements">
        {metres.format(state.length)} m
        {state.area !== undefined && state.area >= 0 && <> · {metres.format(state.area)} m²</>}
      </p>}
      <div className="geo-actions">
        <button disabled={!state.canUndo} onClick={() => editor?.undo()}>Undo</button>
        <button disabled={!state.canRedo} onClick={() => editor?.redo()}>Redo</button>
        <button disabled={!connected} onClick={() => void editor?.finish()}>Finish</button>
        <button onClick={() => {
          editor?.cancel();
          setName(selected?.geometry.name ?? '');
        }}>Cancel</button>
      </div>
    </> : selected ? <>
      <p>{selected.geometry.kind} · {selected.geometry.vertices.length} {selected.geometry.vertices.length === 1 ? 'vertex' : 'vertices'}</p>
      <div className="geo-actions">
        <button disabled={!connected || !editor} onClick={() => {
          setHint('Drag a vertex, then finish to save.');
          editor?.edit(selected.featureId, name.trim());
        }}>Edit geometry</button>
        <button disabled={!connected || !editor} onClick={() => void editor?.remove(selected.featureId)}>Delete</button>
        <button onClick={() => { select(null); setName(''); }}>New feature</button>
      </div>
    </> : <>
      <div className="geo-actions geo-tools">{tools.map(({ kind, label, hint }) =>
        <button key={kind} disabled={!connected || !editor} onClick={() => {
          setHint(hint);
          editor?.start(kind, name.trim() || undefined);
        }}>{label}</button>
      )}</div>
      <p className="geo-hint">Choose a shape, then click the map.</p>
    </>}
    {state.error && <p className="warning" role="alert">{state.error}</p>}
    <ul aria-label="Geo features">{features.map(row =>
      <li key={row.featureId}><button className={'asset-row' + (row === selected ? ' is-selected' : '')}
        aria-pressed={row === selected} disabled={drawing} onClick={() => select(row.featureId)}>
        <span><b>{geoLabel(row)}</b><small>{row.geometry.kind}</small>
          {unreadable.has(row.featureId) && <small className="warning">{unreadable.get(row.featureId)}</small>}</span>
      </button></li>
    )}</ul>
    {!features.length && !drawing && <p>No Geo features yet</p>}
  </section>;
}
