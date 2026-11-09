import { useCallback, useEffect, useRef, useState } from 'react';
import {
  HelpCircle,
  List as ListIcon,
  LoaderCircle,
  MapPin,
  MousePointer2,
  RefreshCw,
  Sparkles,
  WifiOff,
} from 'lucide-react';
import { api, ApiError } from './lib/api.js';
import { geoKey } from './lib/geo.js';
import { fromMapLngLat, initialZoom, mapPadding, toMapLngLat, zoomForPlace } from './lib/coords.js';
import AuthScreen from './components/AuthScreen.jsx';
import DetailPanel from './components/DetailPanel.jsx';
import GroupPanel from './components/GroupPanel.jsx';
import MapControls from './components/MapControls.jsx';
import MapView from './components/MapView.jsx';
import HelpModal from './components/HelpModal.jsx';
import Logo from './components/Logo.jsx';
import MarkerForm from './components/MarkerForm.jsx';
import PlaceList from './components/PlaceList.jsx';
import PreviewPanel from './components/PreviewPanel.jsx';
import ScopeSwitch from './components/ScopeSwitch.jsx';
import SearchBar from './components/SearchBar.jsx';
import Toast from './components/Toast.jsx';
import UserMenu from './components/UserMenu.jsx';

const SCOPE_KEY = 'eatmap_scope';
const EMPTY_SUMMARY = { want: 0, visited: 0, publicReviews: 0, places: 0 };

function readScope() {
  try {
    const saved = localStorage.getItem(SCOPE_KEY);
    return saved === 'public' || saved === 'group' ? saved : 'mine';
  } catch {
    return 'mine';
  }
}

function BootOverlay() {
  return (
    <div className="boot-overlay">
      <div className="boot-mark">
        <Logo />
        <span className="boot-orbit" aria-hidden="true" />
      </div>
      <div className="boot-status">
        <LoaderCircle size={16} className="spin" />
        正在校准这颗星球…
      </div>
    </div>
  );
}

function StatsPill({ scope, summary, loading }) {
  return (
    <div className="stats-pill" aria-live="polite">
      <span className="stats-title">
        {scope === 'mine' ? '我的足迹' : scope === 'group' ? '小团体足迹' : '公开足迹'}
        {loading && <LoaderCircle size={12} className="spin" />}
      </span>
      {scope === 'mine' ? (
        <span className="stats-values">
          <span className="stat"><i className="dot want" />待玩 <b>{summary.want || 0}</b></span>
          <span className="stat"><i className="dot visited" />已玩 <b>{summary.visited || 0}</b></span>
          <span className="stat"><i className="dot public" />公开 <b>{summary.publicReviews || 0}</b></span>
          {summary.groupShares > 0 && (
            <span className="stat"><i className="dot group" />团体 <b>{summary.groupShares}</b></span>
          )}
        </span>
      ) : scope === 'group' ? (
        <span className="stats-values">
          <span className="stat"><i className="dot group" />地点 <b>{summary.places || 0}</b></span>
          <span className="stat"><i className="dot review" />共享 <b>{summary.groupShares || 0}</b></span>
        </span>
      ) : (
        <span className="stats-values">
          <span className="stat"><i className="dot public" />地点 <b>{summary.places || 0}</b></span>
          <span className="stat"><i className="dot review" />评价 <b>{summary.publicReviews || 0}</b></span>
        </span>
      )}
    </div>
  );
}

function EmptyHint({ scope, onOpenGroups }) {
  return (
    <div className="empty-hint">
      <span className="empty-hint-icon">
        {scope === 'mine' ? <MousePointer2 size={18} /> : <Sparkles size={18} />}
      </span>
      <div>
        <strong>
          {scope === 'mine'
            ? '地图上还没有你的足迹'
            : scope === 'group'
              ? '小团体还没有共享足迹'
              : '还没有人公开足迹'}
        </strong>
        <span>
          {scope === 'mine'
            ? '点一下地图，或者在上方搜索地点，开始你的第一站。'
            : scope === 'group'
              ? '创建或加入一个小团体，再把标记共享给成员。'
              : '把「已玩」公开成评价，别人就能在这里遇见你的推荐。'}
        </span>
        {scope === 'group' && onOpenGroups && (
          <button type="button" className="empty-hint-action" onClick={onOpenGroups}>
            管理小团体
          </button>
        )}
      </div>
    </div>
  );
}

export default function App() {
  const [user, setUser] = useState(null);
  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState('');
  const [map, setMap] = useState(null);
  const [scope, setScope] = useState(readScope);
  const [markers, setMarkers] = useState([]);
  const [summary, setSummary] = useState(EMPTY_SUMMARY);
  const [groups, setGroups] = useState([]);
  const [markersLoading, setMarkersLoading] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [panel, setPanel] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [selectedKey, setSelectedKey] = useState(null);
  const [preview, setPreview] = useState(null);
  const [draft, setDraft] = useState(null);
  const [toast, setToast] = useState(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [installPrompt, setInstallPrompt] = useState(null);
  const [baseProvider, setBaseProvider] = useState('amap');
  const [hintVisible, setHintVisible] = useState(false);

  const groupsReq = useRef(0);
  const detailReq = useRef(0);
  const markersReq = useRef(0);
  const draftSeq = useRef(0);
  const toastTimer = useRef(null);
  const hintTimer = useRef(null);

  const notify = useCallback((message, type = 'success') => {
    clearTimeout(toastTimer.current);
    setToast({ message, type, id: Date.now() + Math.random() });
    toastTimer.current = setTimeout(() => setToast(null), 3400);
  }, []);

  const loadGroups = useCallback(async () => {
    if (!user) {
      setGroups([]);
      return;
    }
    const requestId = ++groupsReq.current;
    try {
      const data = await api.groups();
      if (requestId === groupsReq.current) setGroups(Array.isArray(data.groups) ? data.groups : []);
    } catch (error) {
      if (error.status === 401) setUser(null);
      else notify(error.message || '小团体加载失败。', 'error');
    }
  }, [user, notify]);

  useEffect(() => {
    loadGroups();
  }, [loadGroups]);

  const boot = useCallback(async () => {
    setBooting(true);
    setBootError('');
    try {
      const data = await api.me();
      setUser(data.user);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setUser(null);
      } else {
        setBootError(error.message || '无法连接服务器。');
      }
    } finally {
      setBooting(false);
    }
  }, []);

  useEffect(() => {
    boot();
  }, [boot]);

  useEffect(() => {
    return () => {
      clearTimeout(toastTimer.current);
      clearTimeout(hintTimer.current);
    };
  }, []);

  useEffect(() => {
    if (!user) {
      setMarkers([]);
      setSummary(EMPTY_SUMMARY);
      return undefined;
    }
    let cancelled = false;
    const requestId = ++markersReq.current;
    setMarkersLoading(true);
    api
      .markers(scope)
      .then((data) => {
        if (cancelled || requestId !== markersReq.current) return;
        setMarkers(Array.isArray(data.items) ? data.items : []);
        setSummary({ ...EMPTY_SUMMARY, ...(data.summary || {}) });
      })
      .catch((error) => {
        if (cancelled) return;
        if (error.status === 401) {
          setUser(null);
        } else {
          notify(error.message || '标记加载失败。', 'error');
        }
      })
      .finally(() => {
        if (!cancelled && requestId === markersReq.current) setMarkersLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user, scope, reloadTick, notify]);

  useEffect(() => {
    if (!user) return undefined;
    setHintVisible(true);
    clearTimeout(hintTimer.current);
    hintTimer.current = setTimeout(() => setHintVisible(false), 9000);
    return () => clearTimeout(hintTimer.current);
  }, [user]);

  useEffect(() => {
    const handler = (event) => {
      event.preventDefault();
      setInstallPrompt(event);
    };
    const installed = () => setInstallPrompt(null);
    window.addEventListener('beforeinstallprompt', handler);
    window.addEventListener('appinstalled', installed);
    return () => {
      window.removeEventListener('beforeinstallprompt', handler);
      window.removeEventListener('appinstalled', installed);
    };
  }, []);

  useEffect(() => {
    if (!panel && !helpOpen) return undefined;
    const onKeyDown = (event) => {
      const tag = event.target?.tagName?.toLowerCase();
      if (event.key !== 'Escape' || tag === 'input' || tag === 'textarea') return;
      if (helpOpen) setHelpOpen(false);
      else if (panel !== 'add') closePanel();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
    // closePanel is defined below and intentionally used through a ref-free closure.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panel, helpOpen]);

  const closePanel = useCallback(() => {
    detailReq.current += 1;
    setPanel(null);
    setDetail(null);
    setDetailLoading(false);
    setDetailError('');
    setSelectedKey(null);
    setPreview(null);
    setDraft(null);
    map?.easeTo({ padding: mapPadding(false), duration: 320 });
  }, [map]);

  const flyTo = useCallback(
    (place, options = {}) => {
      if (!map || !place || !Number.isFinite(place.lat) || !Number.isFinite(place.lng)) return;
      const [lng, lat] = toMapLngLat(place.lat, place.lng);
      const zoom = options.zoom ?? zoomForPlace(place);
      map.flyTo({
        center: [lng, lat],
        zoom,
        padding: mapPadding(options.panelOpen !== false),
        duration: 1550,
        essential: true,
      });
    },
    [map]
  );

  const loadDetail = useCallback(
    async (target, { keepPreview = false } = {}) => {
      const key = target.placeKey || target.key;
      if (!key) return;
      const requestId = ++detailReq.current;
      setPanel('detail');
      setDetail(null);
      setDetailLoading(true);
      setDetailError('');
      setDraft(null);
      setSelectedKey(key);
      if (!keepPreview) setPreview(null);
      flyTo(target, { panelOpen: true });
      try {
        const data = await api.place(key);
        if (requestId !== detailReq.current) return;
        setDetail(data);
      } catch (error) {
        if (requestId !== detailReq.current) return;
        setDetailError(error.message || '地点详情加载失败。');
      } finally {
        if (requestId === detailReq.current) setDetailLoading(false);
      }
    },
    [flyTo]
  );

  const handleCopyShare = useCallback(
    async (share) => {
      if (!share?.id) return;
      try {
        const copied = await api.copyMarker(share.id);
        setDetail((current) =>
          current ? { ...current, mine: copied.marker } : current
        );
        notify('已复制到我的标记');
        setReloadTick((tick) => tick + 1);
        const key = detail?.place?.key;
        if (key) {
          try {
            const next = await api.place(key);
            setDetail(next);
          } catch {}
        }
      } catch (error) {
        notify(error.message || '复制失败，请重试。', 'error');
      }
    },
    [detail?.place?.key, notify]
  );

  const handleSelectSearch = useCallback(
    async (place) => {
      const key = place.key || geoKey(place.lat, place.lng);
      const requestId = ++detailReq.current;
      setDraft(null);
      setDetail(null);
      setDetailError('');
      setPreview(place);
      setSelectedKey(key);
      setPanel('preview');
      flyTo(place, { panelOpen: true });
      if (!place.key) return;
      try {
        const data = await api.place(place.key);
        if (requestId !== detailReq.current) return;
        setDetail(data);
        setPreview(null);
        setPanel('detail');
      } catch (error) {
        if (requestId !== detailReq.current) return;
        if (error.status !== 404) {
          // Keep the preview usable even if details cannot be loaded yet.
          notify(error.message || '地点详情加载失败。', 'error');
        }
      }
    },
    [flyTo, notify]
  );

  const handleMapClick = useCallback(
    ({ lat, lng }) => {
      if (!user) return;
      if (panel === 'add') return;
      if (panel) {
        closePanel();
        return;
      }
      const token = ++draftSeq.current;
      const next = {
        token,
        placeKey: geoKey(lat, lng),
        name: '',
        lat,
        lng,
        address: '',
        country: '',
        category: 'other',
        source: 'map',
        status: 'want',
        memo: '',
        isPublic: false,
        reverseLoading: true,
        reverseUnavailable: false,
      };
      detailReq.current += 1;
      setDetail(null);
      setDetailError('');
      setPreview(null);
      setSelectedKey(null);
      setDraft(next);
      setPanel('add');
      map?.easeTo({
        center: toMapLngLat(lat, lng),
        zoom: Math.max(map.getZoom(), 17.5),
        padding: mapPadding(true),
        duration: 600,
      });
      api
        .reverse(lat, lng)
        .then((data) => {
          setDraft((current) => {
            if (!current || current.token !== token) return current;
            return {
              ...current,
              name: current.name || data.name || '',
              address: data.address || '',
              country: data.country || '',
              category: data.category && data.category !== 'other' ? data.category : current.category,
              reverseLoading: false,
              reverseUnavailable: Boolean(data.unavailable),
            };
          });
        })
        .catch(() => {
          setDraft((current) =>
            current && current.token === token
              ? { ...current, reverseLoading: false, reverseUnavailable: true }
              : current
          );
        });
    },
    [user, panel, closePanel, map]
  );

  const handleMarkerSelect = useCallback(
    (marker) => {
      if (panel === 'add') return;
      if (marker.isPreview) {
        setPreview(marker);
        setPanel('preview');
        return;
      }
      loadDetail(marker);
    },
    [loadDetail, panel]
  );

  const startAddFromPreview = useCallback(
    (status) => {
      if (!preview) return;
      setDraft({
        ...preview,
        token: ++draftSeq.current,
        placeKey: preview.key || preview.placeKey || geoKey(preview.lat, preview.lng),
        status,
        memo: '',
        isPublic: false,
        reverseLoading: false,
      });
      setPanel('add');
    },
    [preview]
  );

  const startEdit = useCallback(() => {
    if (!detail?.mine) return;
    setDraft({
      ...detail.mine,
      token: ++draftSeq.current,
      editingId: detail.mine.id,
      reverseLoading: false,
    });
    setPanel('add');
  }, [detail]);

  const handleSaved = useCallback(
    async (marker, isPublic) => {
      const nextScope = isPublic ? 'public' : 'mine';
      setDraft(null);
      setPreview(null);
      setSelectedKey(marker.placeKey);
      setScope(nextScope);
      try {
        localStorage.setItem(SCOPE_KEY, nextScope);
      } catch {}
      setReloadTick((tick) => tick + 1);
      setPanel('detail');
      setDetail(null);
      setDetailLoading(true);
      setDetailError('');
      const sharedCount = Array.isArray(marker.groupIds) ? marker.groupIds.length : 0;
      notify(
        marker.status === 'visited'
          ? isPublic
            ? sharedCount
              ? `已公开，并共享给 ${sharedCount} 个小团体`
              : '已公开为地点评价'
            : sharedCount
              ? `已加入「已玩」，共享给 ${sharedCount} 个小团体`
              : '已加入「已玩」'
          : sharedCount
            ? `已加入「待玩」，共享给 ${sharedCount} 个小团体`
            : '已加入「待玩」'
      );
      try {
        const data = await api.place(marker.placeKey);
        setDetail(data);
        setDetailError('');
        setDetailLoading(false);
      } catch {
        closePanel();
      }
    },
    [closePanel, notify]
  );

  const handleDeleted = useCallback(() => {
    closePanel();
    setReloadTick((tick) => tick + 1);
    notify('标记已删除');
  }, [closePanel, notify]);

  const openGroups = useCallback(() => {
    if (panel === 'add') {
      notify('先保存或取消当前标记，再管理小团体。', 'error');
      return;
    }
    detailReq.current += 1;
    setPanel('groups');
    setDetail(null);
    setDetailLoading(false);
    setDetailError('');
    setSelectedKey(null);
    setPreview(null);
    setDraft(null);
    map?.easeTo({ padding: mapPadding(true), duration: 320 });
  }, [panel, map, notify]);

  const handleGroupsChanged = useCallback(async () => {
    await loadGroups();
    setReloadTick((tick) => tick + 1);
  }, [loadGroups]);

  const openList = useCallback(() => {
    if (panel === 'list') {
      closePanel();
      return;
    }
    if (panel === 'add') {
      notify('先保存或取消当前标记，再看地点列表。', 'error');
      return;
    }
    detailReq.current += 1;
    setPanel('list');
    setDetail(null);
    setDetailLoading(false);
    setDetailError('');
    setSelectedKey(null);
    setPreview(null);
    setDraft(null);
    map?.easeTo({ padding: mapPadding(true), duration: 320 });
  }, [panel, closePanel, map, notify]);

  const handleListSelect = useCallback(
    (item) => {
      if (!item?.placeKey && !item?.key) return;
      loadDetail(item);
    },
    [loadDetail]
  );

  const handleScopeChange = useCallback(
    (next) => {
      if (next === scope) return;
      if (panel === 'list') {
        setScope(next);
        try {
          localStorage.setItem(SCOPE_KEY, next);
        } catch {}
        if (next === 'group' && groups.length === 0) {
          setTimeout(() => openGroups(), 0);
        }
        return;
      }
      closePanel();
      setScope(next);
      try {
        localStorage.setItem(SCOPE_KEY, next);
      } catch {}
      if (next === 'group' && groups.length === 0) {
        setTimeout(() => openGroups(), 0);
      }
    },
    [closePanel, scope, panel, groups.length, openGroups]
  );

  const handleLogout = useCallback(async () => {
    try {
      await api.logout();
    } catch {}
    closePanel();
    setUser(null);
    setMarkers([]);
    setSummary(EMPTY_SUMMARY);
    setGroups([]);
    setHelpOpen(false);
    setInstallPrompt(null);
  }, [closePanel]);

  async function installApp() {
    if (!installPrompt) return;
    installPrompt.prompt();
    try {
      const choice = await installPrompt.userChoice;
      if (choice?.outcome === 'accepted') notify('已添加到桌面');
    } catch {}
    setInstallPrompt(null);
  }

  function resetMap() {
    closePanel();
    map?.flyTo({
      center: toMapLngLat(22, 108),
      zoom: initialZoom(),
      padding: mapPadding(false),
      duration: 1100,
    });
  }

  const getViewport = useCallback(() => {
    if (!map) return null;
    const center = map.getCenter();
    const { lat, lng } = fromMapLngLat(center.lng, center.lat);
    return { lat, lng, zoom: map.getZoom() };
  }, [map]);

  const draftPreview =
    panel === 'add' && draft && !draft.editingId && !preview && !detail
      ? {
          key: draft.placeKey,
          placeKey: draft.placeKey,
          name: draft.name || '新地点',
          isDraft: true,
          lat: draft.lat,
          lng: draft.lng,
          category: draft.category || 'other',
        }
      : null;

  const currentPanel = panel && (
    <div className="panel-layer">
      {panel === 'detail' && (
        <DetailPanel
          detail={detail}
          loading={detailLoading}
          error={detailError}
          currentUsername={user?.username}
          onClose={closePanel}
          onEdit={startEdit}
          onAdd={(status) => {
            const place = detail?.place || preview;
            if (!place) return;
            setDraft({
              ...place,
              token: ++draftSeq.current,
              placeKey: place.key || place.placeKey,
              status,
              memo: '',
              isPublic: false,
              reverseLoading: false,
            });
            setPanel('add');
          }}
          onLocate={() => detail && flyTo(detail.place, { zoom: Math.max(map?.getZoom() || 0, 18), panelOpen: true })}
          onCopyShare={handleCopyShare}
          onRetry={() => {
            const target = detail?.place || { placeKey: selectedKey };
            if (target.placeKey) loadDetail(target);
          }}
        />
      )}
      {panel === 'add' && draft && (
        <MarkerForm
          key={draft.token}
          initial={draft}
          groups={groups}
          onClose={() => {
            if (detail) setPanel('detail');
            else closePanel();
          }}
          onSaved={handleSaved}
          onDeleted={handleDeleted}
        />
      )}
      {panel === 'preview' && preview && (
        <PreviewPanel
          place={preview}
          onAdd={startAddFromPreview}
          onClose={closePanel}
        />
      )}
      {panel === 'list' && (
        <PlaceList
          markers={markers}
          scope={scope}
          loading={markersLoading}
          onClose={closePanel}
          onSelect={handleListSelect}
        />
      )}
      {panel === 'groups' && (
        <GroupPanel
          groups={groups}
          onClose={closePanel}
          onChanged={handleGroupsChanged}
          notify={notify}
        />
      )}
    </div>
  );

  return (
    <div className={`app-shell ${user ? 'is-authed' : 'is-guest'} ${panel ? 'has-panel' : ''}`}>
      <div className="space-bg" aria-hidden="true">
        <div className="space-stars stars-a" />
        <div className="space-stars stars-b" />
        <div className="space-stars stars-c" />
        <div className="space-glow" />
        <div className="space-horizon" />
      </div>

      <MapView
        markers={markers}
        preview={preview || draftPreview}
        selectedKey={selectedKey}
        scope={scope}
        onMarkerSelect={handleMarkerSelect}
        onMapClick={handleMapClick}
        onReady={(instance) => setMap(instance)}
        onBaseChange={setBaseProvider}
      />

      {user && (
        <div className="ui-layer">
          <header className="topbar">
            <div className="topbar-brand">
              <Logo />
            </div>
            <div className="topbar-search">
              <SearchBar onSelect={handleSelectSearch} getViewport={getViewport} baseProvider={baseProvider} />
            </div>
            <div className="topbar-right">
              <ScopeSwitch scope={scope} onChange={handleScopeChange} />
              <button
                type="button"
                className={`icon-button list-button ${panel === 'list' ? 'active' : ''}`}
                onClick={openList}
                aria-label="地点列表"
                title="地点列表"
              >
                <ListIcon size={18} />
              </button>
              <button
                type="button"
                className="icon-button help-button"
                onClick={() => setHelpOpen(true)}
                aria-label="使用说明"
                title="使用说明"
              >
                <HelpCircle size={18} />
              </button>
              <UserMenu
                user={user}
                onLogout={handleLogout}
                onHelp={() => setHelpOpen(true)}
                onGroups={openGroups}
                installPrompt={installPrompt}
                onInstall={installApp}
              />
            </div>
          </header>

          <div className="bottom-left">
            <StatsPill scope={scope} summary={summary} loading={markersLoading} />
          </div>

          <MapControls map={map} onReset={resetMap} />

          {user && !markersLoading && markers.length === 0 && !panel && (
            <EmptyHint scope={scope} onOpenGroups={openGroups} />
          )}

          <div className={`map-hint ${hintVisible && !panel && markers.length > 0 ? 'show' : ''}`}>
            <MousePointer2 size={14} />
            <span>拖动地图 · 滚轮缩放 · 点击地图留下足迹</span>
          </div>

          <div className="map-attribution">
            {baseProvider === 'osm' ? (
              <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
                © OpenStreetMap contributors
              </a>
            ) : (
              <a href="https://www.amap.com/" target="_blank" rel="noreferrer">© 高德地图</a>
            )}
            <span>·</span>
            <span>POI 高德 / 百度 / OSM</span>
          </div>

          <div className="map-signature" aria-hidden="true">
            <MapPin size={12} />
            <span>{scope === 'mine' ? 'YOUR FOOTPRINTS' : scope === 'group' ? 'GROUP FOOTPRINTS' : 'PUBLIC FOOTPRINTS'}</span>
          </div>

          {currentPanel}
          {helpOpen && <HelpModal onClose={() => setHelpOpen(false)} />}
          <Toast toast={toast} />
        </div>
      )}

      {!user && !booting && !bootError && <AuthScreen onAuth={(nextUser) => {
        setUser(nextUser);
        notify(`欢迎，${nextUser.username}`);
      }} />}

      {booting && <BootOverlay />}

      {bootError && !booting && (
        <div className="boot-overlay boot-error-overlay">
          <div className="boot-error-card">
            <WifiOff size={26} />
            <h2>没能连上服务器</h2>
            <p>{bootError}</p>
            <button type="button" className="primary-button" onClick={boot}>
              <RefreshCw size={17} /> 再试一次
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
