export function formatCoordinate(value, axis) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  const positive = axis === 'lat' ? 'N' : 'E';
  const negative = axis === 'lat' ? 'S' : 'W';
  return `${Math.abs(number).toFixed(4)}° ${number >= 0 ? positive : negative}`;
}

export function formatLatLng(lat, lng) {
  return `${formatCoordinate(lat, 'lat')} · ${formatCoordinate(lng, 'lng')}`;
}

export function geoKey(lat, lng) {
  return `geo:${Number(lat).toFixed(4)},${Number(lng).toFixed(4)}`;
}

export function categoryLabel(category) {
  const labels = {
    food: '吃喝',
    sight: '景点',
    place: '城市',
    country: '国家',
    shop: '小店',
    stay: '住宿',
    other: '地点',
  };
  return labels[category] || labels.other;
}
