import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Footprints,
  Heart,
  LoaderCircle,
  LockKeyhole,
  MapPin,
  Sparkles,
  Trash2,
  UsersRound,
} from 'lucide-react';
import { api } from '../lib/api.js';
import { formatLatLng, geoKey } from '../lib/geo.js';
import CategoryIcon from './CategoryIcon.jsx';

export default function MarkerForm({ initial, groups = [], onClose, onSaved, onDeleted }) {
  const [name, setName] = useState(initial.name || '');
  const [status, setStatus] = useState(initial.status === 'visited' ? 'visited' : 'want');
  const [memo, setMemo] = useState(initial.memo || '');
  const [isPublic, setIsPublic] = useState(Boolean(initial.isPublic));
  const [groupIds, setGroupIds] = useState(
    Array.isArray(initial.groupIds) ? initial.groupIds : []
  );
  const [nameTouched, setNameTouched] = useState(Boolean(initial.name));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const nameRef = useRef(null);
  const editing = Boolean(initial.editingId);

  useEffect(() => {
    if (!nameTouched && initial.name && initial.name !== name) setName(initial.name);
  }, [initial.name, nameTouched, name]);

  useEffect(() => {
    const timer = setTimeout(() => nameRef.current?.focus(), 220);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !busy) onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [busy, onClose]);

  function chooseStatus(next) {
    setStatus(next);
    if (next === 'want') setIsPublic(false);
  }

  async function save(event) {
    event.preventDefault();
    if (busy) return;
    setError('');
    const cleanName = name.trim();
    if (!cleanName) {
      setError('给这个地点起个名字吧。');
      nameRef.current?.focus();
      return;
    }
    setBusy(true);
    try {
      let data;
      if (editing) {
        data = await api.updateMarker(initial.editingId, {
          name: cleanName,
          status,
          memo,
          isPublic: status === 'visited' && isPublic,
          groupIds,
        });
      } else {
        data = await api.saveMarker({
          place: {
            key: initial.placeKey || initial.key || geoKey(initial.lat, initial.lng),
            name: cleanName,
            lat: initial.lat,
            lng: initial.lng,
            address: initial.address || '',
            country: initial.country || '',
            category: initial.category || 'other',
          },
          status,
          memo,
          isPublic: status === 'visited' && isPublic,
          groupIds,
        });
      }
      onSaved(data.marker, status === 'visited' && isPublic);
    } catch (err) {
      setError(err.message || '保存失败，请重试。');
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!editing || deleting) return;
    setDeleting(true);
    setError('');
    try {
      await api.deleteMarker(initial.editingId);
      onDeleted?.();
    } catch (err) {
      setError(err.message || '删除失败，请重试。');
      setConfirmDelete(false);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section className="side-panel form-panel" aria-label={editing ? '编辑标记' : '添加标记'}>
      <header className="panel-header">
        <button type="button" className="icon-button" onClick={onClose} aria-label="返回">
          <ArrowLeft size={18} />
        </button>
        <div className="panel-header-copy">
          <span className="panel-kicker">{editing ? 'EDIT PIN' : 'NEW PIN'}</span>
          <h2>{editing ? '编辑标记' : '标记这个地点'}</h2>
        </div>
        <span className={`panel-category cat-${initial.category || 'other'}`}>
          <CategoryIcon category={initial.category} size={18} />
        </span>
      </header>

      <form className="panel-body marker-form" onSubmit={save}>
        <label className="field">
          <span className="field-label">地点名字</span>
          <span className="field-shell">
            <MapPin size={18} className="field-icon" />
            <input
              ref={nameRef}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setNameTouched(true);
              }}
              placeholder={initial.reverseLoading ? '正在识别地点…' : '例如：那家巷子里的面馆'}
              maxLength={80}
              autoComplete="off"
            />
            <span className="char-count">{name.length}/80</span>
          </span>
        </label>

        <div className="location-preview">
          <span className="location-preview-icon"><MapPin size={15} /></span>
          <div>
            <span className="location-preview-label">具体位置</span>
            <strong>{formatLatLng(initial.lat, initial.lng)}</strong>
            {initial.reverseLoading && <span className="location-preview-muted">正在识别周边地址…</span>}
            {!initial.reverseLoading && initial.address && (
              <span className="location-preview-muted">{initial.address}</span>
            )}
            {!initial.reverseLoading && !initial.address && initial.reverseUnavailable && (
              <span className="location-preview-muted">暂时无法识别地址，可以自己起个名字。</span>
            )}
            {!initial.reverseLoading && !initial.address && !initial.reverseUnavailable &&
              initial.source === 'map' && (
                <span className="location-preview-muted">没有识别到附近地点，自己起个名字吧。</span>
              )}
          </div>
        </div>

        <div className="field">
          <span className="field-label">放进哪一栏？</span>
          <div className="status-choice">
            <button
              type="button"
              className={`status-choice-card want ${status === 'want' ? 'active' : ''}`}
              onClick={() => chooseStatus('want')}
            >
              <span className="status-choice-icon"><Heart size={19} /></span>
              <span>
                <strong>待玩</strong>
                <small>想去，还没去</small>
              </span>
              {status === 'want' && <Check size={16} className="status-choice-check" />}
            </button>
            <button
              type="button"
              className={`status-choice-card visited ${status === 'visited' ? 'active' : ''}`}
              onClick={() => chooseStatus('visited')}
            >
              <span className="status-choice-icon"><Footprints size={19} /></span>
              <span>
                <strong>已玩</strong>
                <small>去过，留下记忆</small>
              </span>
              {status === 'visited' && <Check size={16} className="status-choice-check" />}
            </button>
          </div>
        </div>

        <label className="field">
          <span className="field-label">
            备忘录
            <em>只有你、以及你共享的小团体成员能看到</em>
          </span>
          <span className="field-shell textarea-shell">
            <textarea
              value={memo}
              onChange={(event) => setMemo(event.target.value)}
              placeholder={
                status === 'visited'
                  ? '吃了什么？值得再来吗？下次想点什么…'
                  : '想吃什么？为什么想去？先记下来…'
              }
              maxLength={1000}
              rows={5}
            />
            <span className="char-count textarea-count">{memo.length}/1000</span>
          </span>
        </label>

        <div className={`public-row ${status !== 'visited' ? 'disabled' : ''}`}>
          <span className={`public-row-icon ${isPublic ? 'on' : ''}`}>
            {isPublic ? <Sparkles size={18} /> : <LockKeyhole size={18} />}
          </span>
          <span className="public-row-copy">
            <strong>公开为地点评价</strong>
            <small>
              {status === 'visited'
                ? '其他逛吃者点击这个地点时，会看到你的用户名和备忘录。'
                : '先标记为「已玩」，才能公开评价。'}
            </small>
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={isPublic}
            aria-label="公开为地点评价"
            disabled={status !== 'visited'}
            className={`switch ${isPublic ? 'on' : ''}`}
            onClick={() => setIsPublic((value) => !value)}
          >
            <span />
          </button>
        </div>

        <div className="group-share-block">
          <div className="group-share-head">
            <span className="field-label">
              <UsersRound size={14} /> 共享给小团体
            </span>
            <em>{groups.length ? '成员点开地点可见' : '可选'}</em>
          </div>
          {groups.length > 0 ? (
            <div className="group-choice-list">
              {groups.map((group) => {
                const checked = groupIds.includes(group.id);
                return (
                  <label className={`group-choice ${checked ? 'checked' : ''}`} key={group.id}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setGroupIds((current) =>
                          current.includes(group.id)
                            ? current.filter((id) => id !== group.id)
                            : [...current, group.id]
                        )
                      }
                    />
                    <span className="group-choice-check"><Check size={12} /></span>
                    <span className="group-choice-copy">
                      <strong>{group.name}</strong>
                      <small>ID {group.id} · {group.memberCount} 人</small>
                    </span>
                  </label>
                );
              })}
            </div>
          ) : (
            <p className="group-share-empty">
              还没有小团体。先在右上角头像 → 「小团体」里创建或加入，再回来勾选。
            </p>
          )}
        </div>

        {error && <p className="form-error" role="alert">{error}</p>}

        <div className="form-actions">
          <button type="button" className="ghost-button" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button type="submit" className="primary-button" disabled={busy || !name.trim()}>
            {busy ? <LoaderCircle size={18} className="spin" /> : <Check size={18} />}
            {editing ? '保存修改' : '钉到地图上'}
          </button>
        </div>

        {editing && (
          <div className="delete-zone">
            {!confirmDelete ? (
              <button
                type="button"
                className="delete-link"
                onClick={() => setConfirmDelete(true)}
                disabled={busy}
              >
                <Trash2 size={15} /> 删除这个标记
              </button>
            ) : (
              <div className="delete-confirm">
                <span>确定删除这个标记？</span>
                <button type="button" className="text-danger" onClick={remove} disabled={deleting}>
                  {deleting ? '删除中…' : '确定删除'}
                </button>
                <button type="button" className="text-muted" onClick={() => setConfirmDelete(false)}>
                  取消
                </button>
              </div>
            )}
          </div>
        )}
      </form>
    </section>
  );
}
