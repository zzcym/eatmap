import { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  ChevronRight,
  List as ListIcon,
  Search,
  X,
} from 'lucide-react';
import { categoryLabel } from '../lib/geo.js';
import { formatDate, relativeDate } from '../lib/format.js';
import CategoryIcon from './CategoryIcon.jsx';

const TYPE_ORDER = ['food', 'sight', 'shop', 'stay', 'place', 'other'];
const STATUS_LABELS = { want: '待玩', visited: '已玩' };
const SCOPE_LABELS = { mine: '我的足迹', group: '小团体足迹', public: '公开足迹' };

function normalise(value) {
  return String(value || '').toLocaleLowerCase('zh-CN');
}

function addressParts(item) {
  return String(item.address || '')
    .split('·')
    .map((part) => part.trim())
    .filter(Boolean);
}

function regionFor(item) {
  const country = String(item.country || '').trim();
  const parts = addressParts(item);
  const address = String(item.address || '');
  if (country === '中国' || /中国$/.test(country)) {
    const province = parts.find((part) =>
      /(省|自治区|特别行政区)$/.test(part)
    );
    if (province) return province;
    const direct = address.match(
      /(北京市|上海市|天津市|重庆市|香港特别行政区|澳门特别行政区)/
    );
    if (direct) return direct[1];
    const city = parts.find((part) => /市$/.test(part));
    if (city) return city;
    return parts[0] || '中国';
  }
  if (country) return country;
  return parts[0] || '其他地区';
}

function typeFor(item) {
  const category = String(item.category || 'other');
  return TYPE_ORDER.includes(category) ? category : 'other';
}

function statusFor(item) {
  return item.status === 'want' || item.myStatus === 'want' ? 'want' : 'visited';
}

function peopleFor(item) {
  return Math.max(1, Number(item.peopleCount || item.publicCount || item.groupCount || 1));
}

function markedFor(item) {
  return Date.parse(item.markedAt || item.createdAt || item.lastUpdated || '') || 0;
}

function updatedFor(item) {
  return Date.parse(item.lastUpdated || item.updatedAt || item.createdAt || '') || 0;
}

export default function PlaceList({
  markers = [],
  scope = 'mine',
  loading = false,
  onClose,
  onSelect,
}) {
  const [groupMode, setGroupMode] = useState('region');
  const [sort, setSort] = useState('recent');
  const [category, setCategory] = useState('all');
  const [status, setStatus] = useState('all');
  const [query, setQuery] = useState('');

  const categories = useMemo(() => {
    const present = new Set(markers.map(typeFor));
    return ['all', ...TYPE_ORDER.filter((item) => present.has(item))];
  }, [markers]);

  const filtered = useMemo(() => {
    const needle = normalise(query.trim());
    const list = markers.filter((item) => {
      if (category !== 'all' && typeFor(item) !== category) return false;
      if (scope !== 'public' && status !== 'all' && statusFor(item) !== status) return false;
      if (needle) {
        const haystack = `${item.name || ''} ${item.address || ''} ${item.country || ''}`;
        if (!normalise(haystack).includes(needle)) return false;
      }
      return true;
    });
    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sort === 'people') {
        return peopleFor(b) - peopleFor(a) || markedFor(b) - markedFor(a);
      }
      if (sort === 'oldest') return markedFor(a) - markedFor(b);
      if (sort === 'updated') return updatedFor(b) - updatedFor(a);
      if (sort === 'name') {
        return String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN');
      }
      return markedFor(b) - markedFor(a);
    });
    return sorted;
  }, [markers, category, status, scope, query, sort]);

  const grouped = useMemo(() => {
    const buckets = new Map();
    for (const item of filtered) {
      const key = groupMode === 'type' ? typeFor(item) : regionFor(item);
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(item);
    }
    const entries = [...buckets.entries()].map(([key, items]) => ({
      key,
      label: groupMode === 'type' ? categoryLabel(key) : key,
      items,
    }));
    entries.sort((a, b) => {
      if (groupMode === 'type') {
        return TYPE_ORDER.indexOf(a.key) - TYPE_ORDER.indexOf(b.key);
      }
      return b.items.length - a.items.length || a.label.localeCompare(b.label, 'zh-CN');
    });
    return entries;
  }, [filtered, groupMode]);

  const hasFilters = category !== 'all' || status !== 'all' || Boolean(query.trim());

  function resetFilters() {
    setCategory('all');
    setStatus('all');
    setQuery('');
  }

  return (
    <section className="side-panel list-panel" aria-label="地点列表">
      <header className="panel-header">
        <button type="button" className="icon-button" onClick={onClose} aria-label="关闭">
          <X size={18} />
        </button>
        <div className="panel-header-copy">
          <span className="panel-kicker">PLACES · {SCOPE_LABELS[scope] || ''}</span>
          <h2>地点列表</h2>
        </div>
        <span className="panel-category cat-list">
          <ListIcon size={18} />
        </span>
      </header>

      <div className="list-controls">
        <div className="list-summary">
          <span>{SCOPE_LABELS[scope] || '当前范围'}</span>
          <strong>{filtered.length} 个地点</strong>
        </div>

        <div className="list-mode-row">
          <div className="mini-segmented" role="group" aria-label="分组方式">
            <button
              type="button"
              className={groupMode === 'region' ? 'active' : ''}
              aria-pressed={groupMode === 'region'}
              onClick={() => setGroupMode('region')}
            >
              按区域
            </button>
            <button
              type="button"
              className={groupMode === 'type' ? 'active' : ''}
              aria-pressed={groupMode === 'type'}
              onClick={() => setGroupMode('type')}
            >
              按类型
            </button>
          </div>
          <label className="list-sort">
            <ArrowUpDown size={13} />
            <select value={sort} onChange={(event) => setSort(event.target.value)}>
              <option value="recent">最近标记</option>
              <option value="oldest">最早标记</option>
              <option value="people">标记人数</option>
              <option value="updated">最近更新</option>
              <option value="name">名称 A-Z</option>
            </select>
          </label>
        </div>

        <label className="list-search">
          <Search size={14} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="筛选名称或地址"
            maxLength={60}
          />
        </label>

        <div className="list-filter-row" role="group" aria-label="类型筛选">
          {categories.map((item) => (
            <button
              type="button"
              key={item}
              className={`list-filter ${category === item ? 'active' : ''}`}
              aria-pressed={category === item}
              onClick={() => setCategory(item)}
            >
              {item === 'all' ? '全部' : categoryLabel(item)}
            </button>
          ))}
        </div>

        {scope !== 'public' && (
          <div className="list-filter-row" role="group" aria-label="状态筛选">
            {[
              ['all', '全部状态'],
              ['want', '待玩'],
              ['visited', '已玩'],
            ].map(([value, label]) => (
              <button
                type="button"
                key={value}
                className={`list-filter ${status === value ? 'active' : ''}`}
                aria-pressed={status === value}
                onClick={() => setStatus(value)}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="list-scroll">
        {loading ? (
          <div className="list-loading">
            <span className="list-skeleton" />
            <span className="list-skeleton" />
            <span className="list-skeleton" />
          </div>
        ) : grouped.length === 0 ? (
          <div className="list-empty">
            <ListIcon size={23} />
            <strong>{hasFilters ? '没有符合筛选的地点' : '当前范围还没有地点'}</strong>
            <span>
              {hasFilters
                ? '换个类型、状态或关键词试试。'
                : scope === 'mine'
                  ? '点一下地图，或者搜索地点，开始第一站。'
                  : scope === 'group'
                    ? '把小团体共享打开，成员的地点会出现在这里。'
                    : '还没有人公开「已玩」地点。'}
            </span>
            {hasFilters && (
              <button type="button" className="list-reset" onClick={resetFilters}>
                清除筛选
              </button>
            )}
          </div>
        ) : (
          grouped.map((group) => (
            <section className="list-group" key={group.key}>
              <header className="list-group-head">
                <span>{group.label}</span>
                <b>{group.items.length}</b>
              </header>
              <div className="list-items">
                {group.items.map((item) => {
                  const itemStatus = statusFor(item);
                  const people = peopleFor(item);
                  const markedAt = item.markedAt || item.createdAt || item.lastUpdated;
                  return (
                    <button
                      type="button"
                      className="list-item"
                      key={item.placeKey || item.id}
                      onClick={() => onSelect?.(item)}
                    >
                      <span className={`list-item-icon cat-${typeFor(item)}`}>
                        <CategoryIcon category={typeFor(item)} size={16} />
                      </span>
                      <span className="list-item-copy">
                        <span className="list-item-name">
                          {item.name}
                          <em className={`list-status ${itemStatus}`}>
                            {STATUS_LABELS[itemStatus]}
                          </em>
                        </span>
                        <span className="list-item-meta">
                          {item.address || regionFor(item)}
                        </span>
                      </span>
                      <span className="list-item-side">
                        <span className="list-item-people">
                          {people > 1 ? `${people} 人` : '1 人'}
                        </span>
                        <time dateTime={markedAt} title={formatDate(markedAt)}>
                          {relativeDate(markedAt)}
                        </time>
                      </span>
                      <ChevronRight size={14} className="list-item-chevron" />
                    </button>
                  );
                })}
              </div>
            </section>
          ))
        )}
      </div>
    </section>
  );
}
