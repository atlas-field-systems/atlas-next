import { parseCoordinate } from '@ridgeline/map';
import { useState } from 'react';

/** Jumps the map to typed coordinates in any format Ridgeline parses. */
export function CoordinateEntry({ onGo }: { onGo: (center: ReturnType<typeof parseCoordinate>) => void }) {
  const [error, setError] = useState('');
  return <form className="map-coordinate-entry" onSubmit={event => {
    event.preventDefault();
    const input = new FormData(event.currentTarget).get('coordinates');
    if (typeof input !== 'string') return;
    try {
      onGo(parseCoordinate(input));
      setError('');
    } catch {
      setError('Enter longitude, latitude.');
    }
  }}>
    <input name="coordinates" aria-label="Go to coordinates" placeholder="Longitude, latitude" required
      onChange={() => setError('')} />
    <button type="submit">Go</button>
    {error && <small role="alert">{error}</small>}
  </form>;
}
