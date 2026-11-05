import gcoord from './vendor/gcoord/index.js';

export function bd09mcToWgs84(x, y) {
  const [lng, lat] = gcoord.transform([Number(x), Number(y)], gcoord.BD09MC, gcoord.WGS84);
  return { lat, lng };
}

export function gcj02ToWgs84(lng, lat) {
  const [wgsLng, wgsLat] = gcoord.transform(
    [Number(lng), Number(lat)],
    gcoord.GCJ02,
    gcoord.WGS84
  );
  return { lat: wgsLat, lng: wgsLng };
}

export function wgs84ToGcj02(lat, lng) {
  const [gcjLng, gcjLat] = gcoord.transform(
    [Number(lng), Number(lat)],
    gcoord.WGS84,
    gcoord.GCJ02
  );
  return { lat: gcjLat, lng: gcjLng };
}

export function wgs84ToBd09mc(lat, lng) {
  const [x, y] = gcoord.transform(
    [Number(lng), Number(lat)],
    gcoord.WGS84,
    gcoord.BD09MC
  );
  return { x, y };
}

export function inChina(lat, lng) {
  return lat >= 3 && lat <= 54 && lng >= 73 && lng <= 136;
}
