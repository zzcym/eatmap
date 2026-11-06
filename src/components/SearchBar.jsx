import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  Clock3,
  LoaderCircle,
  Search,
  X,
} from 'lucide-react';
import { api } from '../lib/api.js';
import { categoryLabel } from '../lib/geo.js';
import { truncate } from '../lib/format.js';
import CategoryIcon from './CategoryIcon.jsx';

const RECENT_KEY = 'eatmap_recent_searches';

function readRecent() {
  try {
    const value = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(value) ? value.slice(0, 5) : [];
  } catch {
    return [];
  }
}

export default function SearchBar({ onSelect, disabled = false, getViewport, baseProvider = 'amap' }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [warning, setWarning] = useState('');
  const [provider, setProvider] = useState('');
  const [error, setError] = useState('');
  const [activeIndex, setActiveIndex] = useState(-1);
  const [recent, setRecent] = useState(readRecent);
  const rootRef = useRef(null);
  const inputRef = useRef(null);
  const abortRef = useRef(null);
  const listId = useId();

  const trimmed = query.trim();
  const showingRecent = !trimmed && recent.length > 0;
  const visibleItems = trimmed ? results : recent;

  useEffect(() => {
    function onPointerDown(event) {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, []);

  useEffect(() => {
    function onKeyDown(event) {
      const tag = event.target?.tagName?.toLowerCase();
      if (event.key === '/' && tag !== 'input' && tag !== 'textarea' && !disabled) {
        event.preventDefault();
        inputRef.current?.focus();
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [disabled]);

  useEffect(() => {
    if (!trimmed) {
      abortRef.current?.abort();
      setResults([]);
      setLoading(false);
      setWarning('');
      setError('');
      setProvider('');
      setActiveIndex(-1);
      return;
    }
    const controller = new AbortController();
    abortRef.current?.abort();
    abortRef.current = controller;
    setLoading(true);
    setResults([]);
    setActiveIndex(-1);
    setError('');
    const timer = setTimeout(async () => {
      try {
        const data = await api.search(trimmed, controller.signal, getViewport?.());
        setResults(Array.isArray(data.results) ? data.results : []);
        setProvider(data.provider || '');
        setWarning(data.warning || '');
        setActiveIndex(-1);
      } catch (err) {
        if (err.name !== 'AbortError') {
          setResults([]);
          setError(err.message || '搜索失败，请重试。');
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 280);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [trimmed, getViewport]);

  const choose = useCallback(
    (place) => {
      if (!place) return;
      setQuery(place.name || '');
      setOpen(false);
      setActiveIndex(-1);
      inputRef.current?.blur();
      const next = [
        place,
        ...recent.filter((item) => {
          if (place.key && item.key) return item.key !== place.key;
          return item.name !== place.name || item.lat !== place.lat || item.lng !== place.lng;
        }),
      ].slice(0, 5);
      setRecent(next);
      try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      } catch {}
      onSelect?.(place);
    },
    [onSelect, recent]
  );

  function onKeyDown(event) {
    if (event.key === 'Escape') {
      setOpen(false);
      inputRef.current?.blur();
      return;
    }
    if (!open) setOpen(true);
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((index) => Math.min(index + 1, visibleItems.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((index) => Math.max(index - 1, 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const item = visibleItems[activeIndex] || visibleItems[0];
      if (item) choose(item);
    }
  }

  const dropdownOpen = open && (trimmed || showingRecent);

  return (
    <div className={`search-root ${dropdownOpen ? 'is-open' : ''}`} ref={rootRef}>
      <div className="search-shell">
        <Search size={18} className="search-icon" aria-hidden="true" />
        <input
          ref={inputRef}
          value={query}
          disabled={disabled}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
            setActiveIndex(-1);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          placeholder="搜索城市、景点、餐厅、店铺…"
          aria-label="搜索地点"
          aria-expanded={dropdownOpen}
          aria-controls={listId}
          aria-autocomplete="list"
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="search"
        />
        {loading && <LoaderCircle size={17} className="spin search-loading" />}
        {!loading && query && (
          <button
            type="button"
            className="search-clear"
            onClick={() => {
              setQuery('');
              setResults([]);
              setOpen(true);
              inputRef.current?.focus();
            }}
            aria-label="清空搜索"
          >
            <X size={15} />
          </button>
        )}
        {!query && <span className="search-key">/</span>}
      </div>

      {dropdownOpen && (
        <div className="search-dropdown" id={listId} role="listbox">
          {showingRecent && (
            <div className="search-section-label">
              <Clock3 size={13} /> 最近搜索
            </div>
          )}
          {trimmed && loading && results.length === 0 && (
            <div className="search-placeholder">
              <LoaderCircle size={17} className="spin" />
              正在地图上找…
            </div>
          )}
          {trimmed && !loading && results.length === 0 && !error && (
            <div className="search-placeholder">
              <span className="search-placeholder-title">没有找到这个地点</span>
              <span>换个说法试试，比如「上海 火锅」；也可以直接点地图标记。</span>
            </div>
          )}
          {error && (
            <div className="search-placeholder error">
              <span className="search-placeholder-title">搜索暂时不可用</span>
              <span>{error}</span>
            </div>
          )}
          {warning && !error && <div className="search-warning">{warning}</div>}
          {visibleItems.map((place, index) => (
            <button
              type="button"
              key={`${place.key || place.name}-${place.lat}-${place.lng}-${index}`}
              role="option"
              aria-selected={index === activeIndex}
              className={`search-result ${index === activeIndex ? 'active' : ''}`}
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => choose(place)}
              onMouseEnter={() => setActiveIndex(index)}
            >
              <span className={`search-result-icon cat-${place.category || 'other'}`}>
                <CategoryIcon category={place.category} size={17} />
              </span>
              <span className="search-result-copy">
                <span className="search-result-name">
                  {truncate(place.name, 28)}
                  {place.source === 'saved' && <em>已收藏</em>}
                </span>
                <span className="search-result-meta">
                  {place.address || categoryLabel(place.category)}
                </span>
              </span>
              <span className="search-result-type">{categoryLabel(place.category)}</span>
            </button>
          ))}
          {trimmed && visibleItems.length > 0 && (
            <div className="search-provider">
              POI：
              {provider.startsWith('amap')
                ? '高德地图官方'
                : provider === 'photon+baidu'
                  ? 'OpenStreetMap + 百度'
                  : provider.startsWith('baidu')
                    ? '百度地图'
                    : 'OpenStreetMap'}
              {' · '}底图：{baseProvider === 'osm' ? '© OpenStreetMap' : '© 高德地图'}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
