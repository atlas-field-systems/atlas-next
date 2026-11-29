import { useEffect, useState } from 'react';
import { isTileTemplate } from './basemap';
import type { MapPreferences } from './preferences';

export function Settings({ preferences, update, onSignOut }: {
  preferences: MapPreferences;
  update: (change: Partial<MapPreferences>) => void;
  onSignOut?: () => void;
}) {
  const [customTileUrl, setCustomTileUrl] = useState(preferences.customTileUrl);
  useEffect(() => setCustomTileUrl(preferences.customTileUrl), [preferences.customTileUrl]);
  return <section className="map-settings">
    <fieldset>
      <legend>Selection</legend>
      {([['corners', 'Corner marks'], ['outline', 'Silhouette outline']] as const).map(([value, label]) =>
        <label key={value}><input type="radio" name="selection-treatment" checked={preferences.selectionTreatment === value}
          onChange={() => update({ selectionTreatment: value })} />{label}</label>)}
    </fieldset>
    <fieldset>
      <legend>Basemap</legend>
      {([['topographic', 'Topographic'], ['dark', 'Plain dark'], ['custom', 'Custom tiles']] as const).map(([value, label]) =>
        <label key={value}><input type="radio" name="basemap" checked={preferences.basemap === value}
          onChange={() => update({ basemap: value })} />{label}</label>)}
      {preferences.basemap === 'custom' && <>
        <input aria-label="Custom tile URL" placeholder="https://tiles/{z}/{x}/{y}.png"
        value={customTileUrl} onChange={event => setCustomTileUrl(event.target.value)}
        onBlur={() => {
          if (isTileTemplate(customTileUrl.trim())) update({ customTileUrl: customTileUrl.trim() });
        }} />
        {customTileUrl && !isTileTemplate(customTileUrl.trim()) && <small className="warning">Use a tile URL with {'{z}'}, {'{x}'}, and {'{y}'}.</small>}
      </>}
    </fieldset>
    <fieldset>
      <legend>Map view</legend>
      <label><input type="checkbox" checked={preferences.projection === 'globe'}
        onChange={event => update({ projection: event.target.checked ? 'globe' : 'flat' })} />Globe</label>
      <label><input type="checkbox" checked={preferences.terrain}
        onChange={event => update({ terrain: event.target.checked })} />3D terrain</label>
      <label><input type="checkbox" checked={preferences.showAircraft3d}
        onChange={event => update({ showAircraft3d: event.target.checked })} />3D aircraft</label>
      <label><input type="checkbox" checked={preferences.cameraTerrainVisibility} disabled={!preferences.showAircraft3d}
        onChange={event => update({ cameraTerrainVisibility: event.target.checked })} />Live camera terrain visibility</label>
    </fieldset>
    <fieldset>
      <legend>Map labels</legend>
      <label><input type="checkbox" checked={preferences.showAssetLabels}
        onChange={event => update({ showAssetLabels: event.target.checked })} />Asset names</label>
    </fieldset>
    <fieldset>
      <legend>Coordinates</legend>
      {([['dd', 'Decimal degrees'], ['ddm', 'Degrees and decimal minutes'], ['dms', 'Degrees, minutes, seconds']] as const).map(([value, label]) =>
        <label key={value}><input type="radio" name="coordinate-format" checked={preferences.coordinateFormat === value}
          onChange={() => update({ coordinateFormat: value })} />{label}</label>)}
    </fieldset>
    {onSignOut && <button className="settings-signout" onClick={onSignOut}>Sign out</button>}
  </section>;
}
