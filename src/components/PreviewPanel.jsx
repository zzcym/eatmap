import { Footprints, Heart, MapPin, Sparkles, X } from 'lucide-react';
import { categoryLabel } from '../lib/geo.js';
import CategoryIcon from './CategoryIcon.jsx';

export default function PreviewPanel({ place, onAdd, onClose }) {
  if (!place) return null;
  return (
    <section className="side-panel preview-panel" aria-label="搜索地点">
      <header className="panel-header">
        <button type="button" className="icon-button" onClick={onClose} aria-label="关闭">
          <X size={18} />
        </button>
        <div className="panel-header-copy">
          <span className="panel-kicker">SEARCH RESULT</span>
          <h2>{place.name}</h2>
        </div>
        <span className={`panel-category cat-${place.category || 'other'}`}>
          <CategoryIcon category={place.category} size={18} />
        </span>
      </header>
      <div className="panel-body preview-body">
        <div className="preview-badge">
          <Sparkles size={15} />
          地图已经飞到这里
        </div>
        <div className="preview-address">
          <MapPin size={17} />
          <div>
            <span>{categoryLabel(place.category)}</span>
            <p>{place.address || '搜索结果的周边地址暂不可用，可以标记后自己命名。'}</p>
          </div>
        </div>
        <p className="preview-question">要把它放进哪一栏？</p>
        <div className="preview-actions">
          <button type="button" className="preview-choice want" onClick={() => onAdd('want')}>
            <span><Heart size={20} /></span>
            <strong>待玩</strong>
            <small>先记下，改天去</small>
          </button>
          <button type="button" className="preview-choice visited" onClick={() => onAdd('visited')}>
            <span><Footprints size={20} /></span>
            <strong>已玩</strong>
            <small>去过，写点回忆</small>
          </button>
        </div>
        <button type="button" className="text-button preview-close" onClick={onClose}>
          先不标记，继续逛逛
        </button>
      </div>
    </section>
  );
}
