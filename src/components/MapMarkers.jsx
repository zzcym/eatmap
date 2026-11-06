import { useEffect, useRef } from 'react';
import { LngLat, Marker } from 'maplibre-gl';
import { toMapLngLat } from '../lib/coords.js';
import { truncate } from '../lib/format.js';

const LABEL_HEIGHT = 25;

function itemStatus(item, scope) {
  if (item.isPreview) return 'preview';
  if (item.myStatus === 'want') return 'want';
  return item.status === 'want' ? 'want' : 'visited';
}

function createPin() {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = 'map-marker';
  element.innerHTML = '';

  const label = document.createElement('span');
  label.className = 'map-pin-label';
  const name = document.createElement('span');
  name.className = 'map-pin-name';
  const count = document.createElement('span');
  count.className = 'map-pin-count';
  label.append(name, count);

  const stem = document.createElement('span');
  stem.className = 'map-pin-stem';

  const dot = document.createElement('span');
  dot.className = 'map-pin-dot';
  const core = document.createElement('span');
  core.className = 'map-pin-core';
  dot.append(core);

  element.append(label, stem, dot);
  element.addEventListener('pointerdown', (event) => event.stopPropagation());
  element.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    const item = element.__item;
    if (!item) return;
    if (item.isPreview) element.__onPreviewSelect?.(item);
    else element.__onSelect?.(item);
  });
  return element;
}

function updatePin(element, item, scope, selected) {
  const status = itemStatus(item, scope);
  const isPublic = scope === 'public' && !item.isPreview;
  const isGroup = scope === 'group' && !item.isPreview;
  const count = Number(item.publicCount || item.groupCount || 0);
  const classes = [
    'maplibregl-marker',
    'map-marker',
    `pin-${status}`,
    item.isPreview ? 'pin-preview' : '',
    isPublic ? 'pin-public' : '',
    isGroup ? 'pin-group' : '',
    selected ? 'is-selected' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const previousName = element.__name;
  const previousCount = element.__count;
  element.className = classes;
  element.__item = item;
  element.style.pointerEvents = item.isDraft ? 'none' : 'auto';
  element.title = item.name;
  element.setAttribute(
    'aria-label',
    `${item.name}${
      count > 1
        ? isGroup
          ? `，${count} 位成员共享`
          : `，${count} 条公开评价`
        : ''
    }`
  );
  const name = element.querySelector('.map-pin-name');
  const counter = element.querySelector('.map-pin-count');
  const nextName = truncate(item.name, 16);
  if (name.textContent !== nextName) name.textContent = nextName;
  if (previousName !== item.name || previousCount !== count) element.__labelDirty = true;
  element.__name = item.name;
  element.__count = count;
  if (count > 1) {
    counter.textContent = String(count);
    counter.style.display = 'inline-flex';
  } else {
    counter.textContent = '';
    counter.style.display = 'none';
  }
}

export default function MapMarkers({
  map,
  ready,
  markers = [],
  preview = null,
  selectedKey = null,
  scope = 'mine',
  onSelect,
  onPreviewSelect,
}) {
  const recordsRef = useRef(new Map());
  const handlersRef = useRef({});
  handlersRef.current = { onSelect, onPreviewSelect };

  useEffect(() => {
    if (!map || !ready) return undefined;
    const records = recordsRef.current;
    const items = [
      ...markers,
      ...(preview
        ? [
            {
              ...preview,
              overlayId: 'preview',
              isPreview: true,
              status: 'preview',
              name: preview.name || '搜索位置',
            },
          ]
        : []),
    ];
    const wanted = new Set(items.map((item) => item.overlayId || item.placeKey));

    for (const item of items) {
      const id = item.overlayId || item.placeKey;
      if (!id) continue;
      const selected = Boolean(
        selectedKey && (item.placeKey === selectedKey || item.key === selectedKey)
      );
      let record = records.get(id);
      if (!record) {
        const element = createPin();
        const marker = new Marker({ element, anchor: 'bottom', offset: [0, 7] })
          .setLngLat(toMapLngLat(item.lat, item.lng))
          .addTo(map);
        record = {
          marker,
          element,
          item,
          lngLat: new LngLat(...toMapLngLat(item.lat, item.lng)),
          labelWidth: 0,
        };
        records.set(id, record);
      } else {
        record.item = item;
        record.lngLat = new LngLat(...toMapLngLat(item.lat, item.lng));
        record.marker.setLngLat(record.lngLat);
      }
      record.marker.setOffset([0, 7]);
      record.element.__onSelect = (value) => handlersRef.current.onSelect?.(value);
      record.element.__onPreviewSelect = (value) =>
        handlersRef.current.onPreviewSelect?.(value);
      updatePin(record.element, item, scope, selected);
      if (record.element.__labelDirty) {
        record.labelWidth = 0;
        record.element.__labelDirty = false;
      }
      if (!record.marker.getElement().parentElement) record.marker.addTo(map);
    }

    for (const [id, record] of records) {
      if (wanted.has(id)) continue;
      record.marker.remove();
      records.delete(id);
    }

    return undefined;
  }, [map, ready, markers, preview, selectedKey, scope]);

  useEffect(() => {
    if (!map || !ready) return undefined;
    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        updateLayout(map, recordsRef.current);
      });
    };
    map.on('render', schedule);
    map.on('move', schedule);
    map.on('resize', schedule);
    map.on('idle', schedule);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      map.off('render', schedule);
      map.off('move', schedule);
      map.off('resize', schedule);
      map.off('idle', schedule);
    };
  }, [map, ready, markers, preview, selectedKey, scope]);

  return null;
}

function updateLayout(map, records) {
  const width = map.getCanvas().clientWidth;
  const height = map.getCanvas().clientHeight;
  const entries = [];

  for (const record of records.values()) {
    const { element } = record;
    let occluded = false;
    try {
      const transform = map.transform || map._camera?.transform;
      occluded = Boolean(
        transform?.isLocationOccluded?.({
          lng: record.lngLat.lng,
          lat: record.lngLat.lat,
        })
      );
    } catch {}
    let point;
    try {
      point = map.project(record.lngLat);
    } catch {
      continue;
    }
    const outside =
      point.x < -90 || point.x > width + 90 || point.y < -90 || point.y > height + 90;
    const visible = !occluded && !outside;
    element.style.visibility = visible ? 'visible' : 'hidden';
    if (!visible) {
      element.classList.remove('label-collapsed');
      continue;
    }

    const label = element.querySelector('.map-pin-label');
    if (label && !record.labelWidth) record.labelWidth = label.offsetWidth || 110;
    const labelWidth = record.labelWidth || 110;
    const half = labelWidth / 2 + 8;
    let shift = 0;
    if (point.x < half) shift = half - point.x;
    else if (point.x > width - half) shift = width - half - point.x;
    if (label) label.style.setProperty('--label-shift', `${Math.round(shift)}px`);

    const isSelected = element.classList.contains('is-selected');
    const isHovered = element.matches(':hover');
    const isPreview = record.item.isPreview;
    const priority =
      (isHovered ? 3000 : 0) +
      (isSelected ? 2000 : 0) +
      (isPreview ? 1500 : 0) +
      (Number(record.item.publicCount || record.item.groupCount || 0) > 1 ? 500 : 0) +
      (record.item.status === 'visited' ? 200 : 100);
    entries.push({
      element,
      point,
      labelWidth,
      shift,
      priority,
      isSelected,
      isHovered,
    });
  }

  entries.sort((a, b) => b.priority - a.priority);
  const placed = [];
  for (const entry of entries) {
    let chosen = null;
    for (const extra of [0, 34, 68]) {
      const top = entry.point.y - 40 - extra;
      if (top < 6) continue;
      const left = entry.point.x + entry.shift - entry.labelWidth / 2;
      const rect = {
        left: left - 2,
        right: left + entry.labelWidth + 2,
        top: top - 2,
        bottom: top + LABEL_HEIGHT + 2,
      };
      const overlaps = placed.some(
        (other) =>
          rect.left < other.right &&
          rect.right > other.left &&
          rect.top < other.bottom &&
          rect.bottom > other.top
      );
      if (!overlaps) {
        chosen = { top, extra, rect };
        break;
      }
    }
    const collapsed = !chosen && !entry.isHovered && !entry.isSelected;
    entry.element.style.setProperty('--pin-extra', `${chosen?.extra ?? 0}px`);
    entry.element.classList.toggle('label-collapsed', collapsed);
    if (chosen) placed.push(chosen.rect);
    entry.element.style.zIndex = String(
      10 + Math.round(entry.priority / 10) + (entry.isHovered ? 100 : 0)
    );
  }
}
