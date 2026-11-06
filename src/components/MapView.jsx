import { useEffect, useRef, useState } from 'react';
import { LoaderCircle } from 'lucide-react';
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
const OSM_TILES = ['https://a.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png'];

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
    osm: {
      type: 'raster',
      tiles: OSM_TILES,
      tileSize: 256,
      maxzoom: 19,
      attribution: '© OpenStreetMap contributors',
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
    {
      id: 'osm',
      type: 'raster',
      source: 'osm',
      paint: {
        'raster-opacity': 0,
        'raster-fade-duration': 0,
      },
    },
  ],
};

const CHINA = COUNTRIES.features.find((item) => item.properties?.name === 'China');

function pointInRing(lng, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    const intersects =
      yi > lat !== yj > lat &&
      lng < ((xj - xi) * (lat - yi)) / (yj - yi || 1e-12) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function pointInPolygon(lng, lat, polygon) {
  if (!pointInRing(lng, lat, polygon[0])) return false;
  for (let i = 1; i < polygon.length; i += 1) {
    if (pointInRing(lng, lat, polygon[i])) return false;
  }
  return true;
}

function isInChina(lat, lng) {
  if (!CHINA) return lat >= 18 && lat <= 54 && lng >= 73 && lng <= 135;
  const geometry = CHINA.geometry;
  const polygons =
    geometry.type === 'MultiPolygon' ? geometry.coordinates : [geometry.coordinates];
  return polygons.some((polygon) => pointInPolygon(lng, lat, polygon));
}

export default function MapView({
  markers = [],
  preview = null,
  selectedKey = null,
  scope = 'mine',
  onMarkerSelect,
  onMapClick,
  onReady,
  onBaseChange,
}) {
  const containerRef = useRef(null);
  const shellRef = useRef(null);
  const mapRef = useRef(null);
  const handlersRef = useRef({});
  const [map, setMap] = useState(null);
  const [ready, setReady] = useState(false);
  const [base, setBase] = useState('amap');
  const [osmReady, setOsmReady] = useState(true);

  handlersRef.current = { onMapClick, onBaseChange };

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
    let lastBase = '';
    let projection = 'globe';
    let osmTimer = 0;
    let osmSince = 0;
    const updateMode = () => {
      const zoom = mapInstance.getZoom();
      const street = zoom >= 6.4;
      const nextProjection = street ? 'mercator' : 'globe';
      if (nextProjection !== projection) {
        projection = nextProjection;
        try {
          mapInstance.setProjection({ type: nextProjection });
          mapInstance.triggerRepaint();
        } catch {}
      }
      const center = mapInstance.getCenter();
      const world = fromMapLngLat(center.lng, center.lat);
      const foreign = street && !isInChina(world.lat, world.lng);
      shell?.classList.toggle('street-mode', street);
      shell?.classList.toggle('globe-mode', !street);
      shell?.classList.toggle('foreign-mode', foreign);
      const roadOpacity = foreign ? 0 : ['step', ['zoom'], 0, 6.4, 1];
      const osmOpacity = foreign ? 1 : 0;
      const satelliteOpacity = foreign ? 0.6 : ['step', ['zoom'], 1, 6.4, 0];
      try {
        mapInstance.setPaintProperty('satellite', 'raster-opacity', satelliteOpacity);
        mapInstance.setPaintProperty('road', 'raster-opacity', roadOpacity);
        mapInstance.setPaintProperty('osm', 'raster-opacity', osmOpacity);
      } catch {}
      const nextBase = foreign ? 'osm' : 'amap';
      if (nextBase !== lastBase) {
        lastBase = nextBase;
        setBase(nextBase);
        if (nextBase === 'osm') {
          setOsmReady(false);
          osmSince = Date.now();
          clearTimeout(osmTimer);
          osmTimer = setTimeout(() => setOsmReady(true), 10000);
        } else {
          setOsmReady(true);
          clearTimeout(osmTimer);
        }
        handlersRef.current.onBaseChange?.(nextBase);
        mapInstance.triggerRepaint();
      }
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

    const onIdle = () => {
      try {
        if (osmSince && Date.now() - osmSince < 700) return;
        if (mapInstance.areTilesLoaded()) {
          setOsmReady(true);
          clearTimeout(osmTimer);
        }
      } catch {}
    };
    mapInstance.on('load', onLoad);
    mapInstance.on('idle', onIdle);
    mapInstance.on('click', onClick);
    mapInstance.on('zoom', updateMode);
    mapInstance.on('move', updateMode);
    mapInstance.on('error', onError);

    const resizeObserver = new ResizeObserver(() => {
      mapInstance.resize();
      updateMode();
    });
    resizeObserver.observe(container);
    updateMode();

    return () => {
      resizeObserver.disconnect();
      clearTimeout(osmTimer);
      mapInstance.off('load', onLoad);
      mapInstance.off('idle', onIdle);
      mapInstance.off('click', onClick);
      mapInstance.off('zoom', updateMode);
      mapInstance.off('move', updateMode);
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
      {base === 'osm' && !osmReady && (
        <div className="map-loading" aria-live="polite">
          <LoaderCircle size={18} className="spin" />
          正在加载 OpenStreetMap…
        </div>
      )}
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
