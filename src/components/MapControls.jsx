import { Minus, Plus, RotateCcw } from 'lucide-react';

export default function MapControls({ map, onReset }) {
  function zoomBy(delta) {
    if (!map) return;
    const next = Math.max(0, Math.min(19, map.getZoom() + delta));
    map.easeTo({ zoom: next, duration: 280 });
  }

  function reset() {
    if (onReset) onReset();
    else if (map) map.flyTo({ zoom: 1.9, duration: 900 });
  }

  return (
    <div className="globe-controls" aria-label="地图控制">
      <button type="button" onClick={() => zoomBy(0.8)} aria-label="放大" title="放大">
        <Plus size={17} />
      </button>
      <button type="button" onClick={() => zoomBy(-0.8)} aria-label="缩小" title="缩小">
        <Minus size={17} />
      </button>
      <span className="globe-controls-divider" />
      <button type="button" onClick={reset} aria-label="回到全球视角" title="回到全球视角">
        <RotateCcw size={16} />
      </button>
    </div>
  );
}
