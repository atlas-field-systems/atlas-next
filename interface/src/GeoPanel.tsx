import { useEffect, useState, useSyncExternalStore } from 'react';
import type { GeoEditor } from './geo-drawing';
import { geoLabel, type GeoFeature, type GeoKind } from './geo-features';

const idle = { active: false, error: undefined };
const subscribeIdle = () => () => {};
const getIdle = () => idle;
const tools: { kind: GeoKind; label: string }[] = [
  { kind: 'point', label: 'Point' }, { kind: 'line', label: 'Line' }, { kind: 'area', label: 'Area' }
];

export function GeoPanel({ features, selectedId, select, editor, connected }: {
  features: GeoFeature[];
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
      <div className="geo-actions">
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
    </> : <div className="geo-actions">{tools.map(({ kind, label }) =>
      <button key={kind} disabled={!connected || !editor} onClick={() => {
        setHint(kind === 'point' ? 'Click the map to place the point.' : 'Click the map to place vertices, then finish.');
        editor?.start(kind, name.trim() || undefined);
      }}>{label}</button>
    )}</div>}
    {state.error && <p className="warning" role="alert">{state.error}</p>}
    <ul aria-label="Geo features">{features.map(row =>
      <li key={row.featureId}><button className={'asset-row' + (row === selected ? ' is-selected' : '')}
        aria-pressed={row === selected} disabled={drawing} onClick={() => select(row.featureId)}>
        <span><b>{geoLabel(row)}</b><small>{row.geometry.kind}</small></span>
      </button></li>
    )}</ul>
    {!features.length && !drawing && <p>No Geo features yet</p>}
  </section>;
}
