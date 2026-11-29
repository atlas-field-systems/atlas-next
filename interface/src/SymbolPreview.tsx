import { useEffect, useRef } from 'react';
import { createViewport } from '@ridgeline/map';
import { Marker, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { renderSymbol } from 'sidc-kit';
import { basemap } from './basemap';
import catalog from './symbol-catalog.json';
import './symbol-preview.css';

export default function SymbolPreview() {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!host.current) return;
    setWorkerUrl(workerUrl);
    const viewport = createViewport({
      container: host.current, basemap, camera: { center: [-74.006, 40.716], zoom: 13 }
    });
    const map = viewport.map;
    const markers = catalog.map(({ name, sidc }) => {
      const sample = document.createElement('figure');
      sample.className = 'symbol-sample';
      sample.title = name + '\n' + sidc;
      const icon = document.createElement('img');
      icon.alt = '';
      icon.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(renderSymbol(sidc, { size: 42 }).svg);
      const label = document.createElement('figcaption');
      label.textContent = name;
      sample.append(icon, label);
      return new Marker({ element: sample, anchor: 'center' });
    });

    // Lay the samples out at the current scale, then leave them anchored while the map pans or zooms.
    const layout = () => {
      map.resize();
      const { clientWidth: width, clientHeight: height } = map.getContainer();
      const columns = width < 600 ? 3 : width < 900 ? 4 : 5;
      const rows = Math.ceil(markers.length / columns);
      markers.forEach((marker, i) => {
        const x = width * (i % columns + 0.5) / columns;
        const y = (height - 24) * (Math.floor(i / columns) + 0.5) / rows;
        marker.setLngLat(map.unproject([x, y])).addTo(map);
      });
    };
    layout();
    const observer = new ResizeObserver(layout);
    observer.observe(map.getContainer());
    return () => {
      observer.disconnect();
      markers.forEach(marker => marker.remove());
      viewport.destroy();
    };
  }, []);

  return <main className="symbol-preview">
    <header><strong>SIDC Kit</strong><span>{catalog.length} catalog symbols</span><a href="/map">Back to Assets</a></header>
    <section ref={host} aria-label="SIDC Kit symbol preview map"/>
  </main>;
}
