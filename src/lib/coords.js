import gcoord from 'gcoord';

export function toMapLngLat(lat, lng) {
  const [mapLng, mapLat] = gcoord.transform(
    [Number(lng), Number(lat)],
    gcoord.WGS84,
    gcoord.GCJ02
  );
  return [mapLng, mapLat];
}

export function fromMapLngLat(lng, lat) {
  const [wgsLng, wgsLat] = gcoord.transform(
    [Number(lng), Number(lat)],
    gcoord.GCJ02,
    gcoord.WGS84
  );
  return { lat: wgsLat, lng: wgsLng };
}

export function zoomForPlace(place) {
  if (place?.zoom) return Number(place.zoom);
  if (place?.category === 'place') return 12;
  if (place?.category === 'country') return 5;
  if (place?.category === 'sight') return 17.5;
  return 18;
}

export function initialZoom() {
  if (typeof window === 'undefined') return 1.9;
  return window.innerWidth <= 820 ? 1.35 : 1.9;
}

export function mapPadding(open) {
  if (!open) return { top: 0, right: 0, bottom: 0, left: 0 };
  if (typeof window === 'undefined') return { top: 0, right: 450, bottom: 0, left: 0 };
  if (window.innerWidth <= 820) {
    return {
      top: 70,
      right: 0,
      bottom: Math.min(400, Math.round(window.innerHeight * 0.46)),
      left: 0,
    };
  }
  return {
    top: 0,
    right: Math.min(460, Math.round(window.innerWidth * 0.32)),
    bottom: 0,
    left: 0,
  };
}


