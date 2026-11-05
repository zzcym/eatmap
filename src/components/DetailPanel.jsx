import { useEffect, useState } from 'react';
import {
  Check,
  Clipboard,
  Footprints,
  Heart,
  LoaderCircle,
  MapPin,
  Pencil,
  Sparkles,
  UserRound,
  X,
} from 'lucide-react';
import { formatDate, initialOf, relativeDate } from '../lib/format.js';
import { categoryLabel, formatLatLng } from '../lib/geo.js';
import CategoryIcon from './CategoryIcon.jsx';

function ReviewCard({ review, isMine }) {
  return (
    <article className="review-card">
      <div className="review-avatar">{initialOf(review.username)}</div>
      <div className="review-main">
        <header>
          <strong>{review.username}</strong>
          {isMine && <span className="you-badge">你</span>}
          <time dateTime={review.updatedAt} title={formatDate(review.updatedAt)}>
            {relativeDate(review.updatedAt)}
          </time>
        </header>
        <p>{review.memo || '只留下了足迹，没有写文字。'}</p>
      </div>
    </article>
  );
}

export default function DetailPanel({
  detail,
  loading,
  error,
  currentUsername,
  onClose,
  onEdit,
  onAdd,
  onLocate,
  onRetry,
}) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setCopied(false);
  }, [detail?.place?.key]);

  async function copyCoords() {
    if (!detail) return;
    const text = formatLatLng(detail.place.lat, detail.place.lng);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  }

  if (loading) {
    return (
      <section className="side-panel detail-panel" aria-label="地点详情">
        <header className="panel-header">
          <button type="button" className="icon-button" onClick={onClose} aria-label="关闭">
            <X size={18} />
          </button>
          <div className="panel-header-copy">
            <span className="panel-kicker">LOADING</span>
            <h2>正在打开地点…</h2>
          </div>
        </header>
        <div className="panel-body detail-skeleton">
          <div className="skeleton skeleton-title" />
          <div className="skeleton skeleton-line" />
          <div className="skeleton skeleton-block" />
          <div className="skeleton skeleton-block" />
          <LoaderCircle size={20} className="spin detail-loading-icon" />
        </div>
      </section>
    );
  }

  if (error || !detail) {
    return (
      <section className="side-panel detail-panel" aria-label="地点详情">
        <header className="panel-header">
          <button type="button" className="icon-button" onClick={onClose} aria-label="关闭">
            <X size={18} />
          </button>
          <div className="panel-header-copy">
            <span className="panel-kicker">DETAILS</span>
            <h2>没能打开这个地点</h2>
          </div>
        </header>
        <div className="panel-body panel-error">
          <p>{error || '地点不存在，或已经被删除。'}</p>
          <button type="button" className="primary-button" onClick={onRetry}>
            再试一次
          </button>
        </div>
      </section>
    );
  }

  const { place, mine, reviews } = detail;
  const isVisited = mine?.status === 'visited';
  const isPublic = Boolean(mine?.isPublic);

  return (
    <section className="side-panel detail-panel" aria-label="地点详情">
      <header className="panel-header detail-head">
        <button type="button" className="icon-button" onClick={onClose} aria-label="关闭">
          <X size={18} />
        </button>
        <div className="panel-header-copy">
          <span className="panel-kicker">
            {categoryLabel(place.category)} · DETAILS
          </span>
          <h2>{place.name}</h2>
        </div>
        <span className={`panel-category cat-${place.category || 'other'}`}>
          <CategoryIcon category={place.category} size={18} />
        </span>
      </header>

      <div className="panel-body detail-body">
        <div className="detail-chips">
          {mine ? (
            <span className={`chip ${isVisited ? 'chip-visited' : 'chip-want'}`}>
              {isVisited ? <Footprints size={13} /> : <Heart size={13} />}
              {isVisited ? '已玩' : '待玩'}
            </span>
          ) : (
            <span className="chip chip-muted">
              <UserRound size={13} /> 你还没有标记
            </span>
          )}
          {mine && isVisited && (
            <span className={`chip ${isPublic ? 'chip-public' : 'chip-muted'}`}>
              {isPublic ? <Sparkles size={13} /> : <UserRound size={13} />}
              {isPublic ? '已公开为评价' : '仅自己可见'}
            </span>
          )}
          {reviews.length > 0 && (
            <span className="chip chip-review">
              <Sparkles size={13} /> {reviews.length} 条公开评价
            </span>
          )}
        </div>

        <div className="location-card">
          <div className="location-card-head">
            <span className="location-card-icon"><MapPin size={17} /></span>
            <div>
              <span className="location-card-kicker">具体位置</span>
              <strong>{formatLatLng(place.lat, place.lng)}</strong>
            </div>
            <button
              type="button"
              className="icon-button small"
              onClick={copyCoords}
              aria-label="复制经纬度"
              title="复制经纬度"
            >
              {copied ? <Check size={15} /> : <Clipboard size={15} />}
            </button>
          </div>
          {place.address && <p className="location-address">{place.address}</p>}
          <button type="button" className="locate-link" onClick={onLocate}>
            <MapPin size={13} /> 在地图上定位
          </button>
        </div>

        {mine && (
          <section className="memo-block">
            <header className="section-head">
              <h3>我的备忘录</h3>
              <button type="button" className="text-button" onClick={onEdit}>
                <Pencil size={13} /> 编辑
              </button>
            </header>
            {mine.memo ? (
              <p className="memo-text">{mine.memo}</p>
            ) : (
              <p className="memo-empty">还没有写备忘录。点「编辑」记下想吃的、吃过的。</p>
            )}
            <span className="memo-date">更新于 {formatDate(mine.updatedAt)}</span>
          </section>
        )}

        <section className="reviews-block">
          <header className="section-head">
            <h3>
              公开评价
              {reviews.length > 0 && <span>{reviews.length}</span>}
            </h3>
            <span className="section-hint">点击地点才能看到</span>
          </header>
          {reviews.length === 0 ? (
            <p className="reviews-empty">
              还没有人公开评价这里。
              {mine && isVisited && !isPublic && ' 你可以在编辑里把自己的「已玩」公开。'}
            </p>
          ) : (
            <div className="review-list">
              {reviews.map((review) => (
                <ReviewCard
                  key={review.id}
                  review={review}
                  isMine={review.username === currentUsername}
                />
              ))}
            </div>
          )}
        </section>

        <div className="detail-actions">
          {mine ? (
            <button type="button" className="primary-button" onClick={onEdit}>
              <Pencil size={16} /> 编辑我的标记
            </button>
          ) : (
            <>
              <button type="button" className="secondary-button want" onClick={() => onAdd('want')}>
                <Heart size={16} /> 我也想去
              </button>
              <button type="button" className="primary-button" onClick={() => onAdd('visited')}>
                <Footprints size={16} /> 我也去过
              </button>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
