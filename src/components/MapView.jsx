import { useEffect, useRef, useState } from 'react';
import { Map as MapLibreMap, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { feature } from 'topojson-client';
import worldTopology from '../data/countries-110m.json';
import { fromMapLngLat, initialZoom, toMapLngLat } from '../lib/coords.js';
import MapMarkers from './MapMarkers.jsx';

setWorkerUrl(workerUrl);

const COUNTRIES = feature(worldTopology, worldTopology.objects.countries);

const SATELLITE_TILES = [1, 2, 3, 4].map(
  (n) =>
    `https://webst0${n}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=6&x={x}&y={y}&z={z}`
);
const ROAD_TILES = [1, 2, 3, 4].map(
  (n) =>
    `https://webrd0${n}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}`
);

const MAP_STYLE = {
  version: 8,
  sources: {
    satellite: {
      type: 'raster',
      tiles: SATELLITE_TILES,
      tileSize: 256,
      maxzoom: 18,
      attribution: '© 高德地图',
    },
    road: {
      type: 'raster',
      tiles: ROAD_TILES,
      tileSize: 256,
      maxzoom: 18,
      attribution: '© 高德地图',
    },
    countries: {
      type: 'geojson',
      data: COUNTRIES,
    },
  },
  layers: [
    {
      id: 'background',
      type: 'background',
      paint: { 'background-color': 'rgba(0,0,0,0)' },
    },
    {
      id: 'satellite',
      type: 'raster',
      source: 'satellite',
      paint: {
        'raster-opacity': ['step', ['zoom'], 1, 6.4, 0],
        'raster-brightness-max': 1,
        'raster-contrast': 0.05,
        'raster-saturation': 0,
        'raster-fade-duration': 0,
      },
    },
    {
      id: 'country-borders',
      type: 'line',
      source: 'countries',
      paint: {
        'line-color': 'rgba(126, 240, 220, 0.3)',
        'line-width': 0.65,
        'line-opacity': [
          'interpolate',
          ['linear'],
          ['zoom'],
          0,
          0.4,
          4,
          0.28,
          6.4,
          0,
        ],
      },
    },
    {
      id: 'road',
      type: 'raster',
      source: 'road',
      paint: {
        'raster-opacity': ['step', ['zoom'], 0, 6.4, 1],
        'raster-fade-duration': 0,
      },
    },
  ],
};

export default function MapView({
  markers = [],
  preview = null,
  selectedKey = null,
  scope = 'mine',
  onMarkerSelect,
  onMapClick,
  onReady,
}) {
  const containerRef = useRef(null);
  const shellRef = useRef(null);
  const mapRef = useRef(null);
  const handlersRef = useRef({});
  const [map, setMap] = useState(null);
  const [ready, setReady] = useState(false);

  handlersRef.current = { onMapClick };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    const mapInstance = new MapLibreMap({
      container,
      style: MAP_STYLE,
      center: toMapLngLat(22, 108),
      zoom: initialZoom(),
      minZoom: 0,
      maxZoom: 19,
      pitch: 0,
      bearing: 0,
      attributionControl: false,
      canvasContextAttributes: { alpha: true, antialias: true },
      dragRotate: true,
      touchZoomRotate: true,
    });
    mapRef.current = mapInstance;
    if (import.meta.env.DEV) window.__eatmapMap = mapInstance;

    const shell = shellRef.current;
    const updateMode = () => {
      const street = mapInstance.getZoom() >= 6.4;
      shell?.classList.toggle('street-mode', street);
      shell?.classList.toggle('globe-mode', !street);
    };

    const onLoad = () => {
      try {
        mapInstance.setProjection({ type: 'globe' });
      } catch {}
      updateMode();
      setReady(true);
      setMap(mapInstance);
      onReady?.(mapInstance);
    };

    const onClick = (event) => {
      if (event.defaultPrevented) return;
      const { lat, lng } = fromMapLngLat(event.lngLat.lng, event.lngLat.lat);
      handlersRef.current.onMapClick?.({ lat, lng });
    };

    const onError = (event) => {
      const message = event?.error?.message || '';
      if (!message || message.includes('Failed to fetch')) return;
      console.warn('[map]', message);
    };

    mapInstance.on('load', onLoad);
    mapInstance.on('click', onClick);
    mapInstance.on('zoom', updateMode);
    mapInstance.on('error', onError);

    const resizeObserver = new ResizeObserver(() => {
      mapInstance.resize();
      updateMode();
    });
    resizeObserver.observe(container);
    updateMode();

    return () => {
      resizeObserver.disconnect();
      mapInstance.off('load', onLoad);
      mapInstance.off('click', onClick);
      mapInstance.off('zoom', updateMode);
      mapInstance.off('error', onError);
      onReady?.(null);
      setMap(null);
      setReady(false);
      mapRef.current = null;
      mapInstance.remove();
    };
    // Map is created once per mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="map-shell globe-mode" ref={shellRef}>
      <div className="map-canvas" ref={containerRef} />
      <MapMarkers
        map={map}
        ready={ready}
        markers={markers}
        preview={preview}
        selectedKey={selectedKey}
        scope={scope}
        onSelect={onMarkerSelect}
        onPreviewSelect={onMarkerSelect}
      />
    </div>
  );
}
