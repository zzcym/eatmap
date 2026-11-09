import { useState } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  LoaderCircle,
  LogIn,
  LogOut,
  Plus,
  UsersRound,
  X,
} from 'lucide-react';
import { api } from '../lib/api.js';

export default function GroupPanel({ groups = [], onClose, onChanged, notify }) {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState('');
  const [createdCode, setCreatedCode] = useState('');
  const [confirmLeave, setConfirmLeave] = useState('');
  const [leaving, setLeaving] = useState('');

  async function create(event) {
    event.preventDefault();
    if (busy) return;
    const clean = name.trim();
    if (!clean) {
      setError('给小团体起个名字吧。');
      return;
    }
    setBusy('create');
    setError('');
    try {
      const data = await api.createGroup(clean);
      setName('');
      setCreatedCode(data.group.id);
      notify?.(`小团体「${data.group.name}」已创建`);
      await onChanged?.();
    } catch (err) {
      setError(err.message || '创建失败，请重试。');
    } finally {
      setBusy('');
    }
  }

  async function join(event) {
    event.preventDefault();
    if (busy) return;
    const id = code.trim().toUpperCase();
    if (!id) {
      setError('输入小团体 ID 才能加入。');
      return;
    }
    setBusy('join');
    setError('');
    try {
      const data = await api.joinGroup(id);
      setCode('');
      setCreatedCode(data.group.id);
      notify?.(data.joined ? `已加入「${data.group.name}」` : `你已经在「${data.group.name}」里了`);
      await onChanged?.();
    } catch (err) {
      setError(err.message || '加入失败，请检查 ID。');
    } finally {
      setBusy('');
    }
  }

  async function leave(group) {
    if (leaving || busy) return;
    setLeaving(group.id);
    setError('');
    try {
      const data = await api.leaveGroup(group.id);
      setConfirmLeave('');
      if (data.dissolved) {
        notify?.('小团体已解散');
      } else if (data.newOwner) {
        notify?.(`已退出，团长已转给 ${data.newOwner}`);
      } else {
        notify?.(`已退出「${data.group}」`);
      }
      await onChanged?.();
    } catch (err) {
      setError(err.message || '退出失败，请重试。');
    } finally {
      setLeaving('');
    }
  }

  async function copyCode(value) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(value);
      setTimeout(() => setCopied(''), 1600);
    } catch {}
  }

  return (
    <section className="side-panel group-panel" aria-label="小团体">
      <header className="panel-header">
        <button type="button" className="icon-button" onClick={onClose} aria-label="关闭">
          <X size={18} />
        </button>
        <div className="panel-header-copy">
          <span className="panel-kicker">GROUPS</span>
          <h2>小团体</h2>
        </div>
        <span className="panel-category cat-group">
          <UsersRound size={18} />
        </span>
      </header>

      <div className="panel-body group-body">
        <p className="group-intro">
          创建一个小团体，把 ID 发给朋友；他们加入后，就能看到你选择共享的标记和备忘录，
          也可以复制成自己的标记。没有共享的标记仍然只有自己可见。
        </p>

        {createdCode && (
          <div className="group-created">
            <span className="group-created-icon"><KeyRound size={16} /></span>
            <div>
              <span>把这个 ID 发给朋友</span>
              <strong>{createdCode}</strong>
            </div>
            <button
              type="button"
              className="icon-button small"
              onClick={() => copyCode(createdCode)}
              aria-label="复制团体 ID"
              title="复制团体 ID"
            >
              {copied === createdCode ? <Check size={15} /> : <Copy size={15} />}
            </button>
          </div>
        )}

        <form className="group-form" onSubmit={create}>
          <span className="field-label">创建小团体</span>
          <div className="group-form-row">
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="例如：周末逛吃搭子"
              maxLength={30}
              autoComplete="off"
            />
            <button type="submit" className="primary-button compact" disabled={busy === 'create'}>
              {busy === 'create' ? <LoaderCircle size={16} className="spin" /> : <Plus size={16} />}
              创建
            </button>
          </div>
        </form>

        <form className="group-form" onSubmit={join}>
          <span className="field-label">加入已有小团体</span>
          <div className="group-form-row">
            <input
              value={code}
              onChange={(event) => setCode(event.target.value.toUpperCase())}
              placeholder="输入 6 位团体 ID"
              maxLength={8}
              autoComplete="off"
              className="group-code-input"
            />
            <button type="submit" className="secondary-button compact" disabled={busy === 'join'}>
              {busy === 'join' ? <LoaderCircle size={16} className="spin" /> : <LogIn size={16} />}
              加入
            </button>
          </div>
        </form>

        {error && <p className="form-error" role="alert">{error}</p>}

        <div className="group-list-head">
          <span className="field-label">我的小团体</span>
          <span>{groups.length}</span>
        </div>

        {groups.length === 0 ? (
          <p className="group-empty">还没有加入任何小团体。创建一个，或者向朋友要一个 ID。</p>
        ) : (
          <div className="group-list">
            {groups.map((group) => {
              const owner = group.role === 'owner';
              const lastOwner = owner && group.memberCount <= 1;
              return (
                <div className="group-row" key={group.id}>
                  <article className="group-card">
                    <span className="group-card-icon"><UsersRound size={17} /></span>
                    <div className="group-card-main">
                      <strong>{group.name}</strong>
                      <span>
                        {group.memberCount} 位成员
                        {owner ? ' · 我创建的' : ''}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="group-code"
                      onClick={() => copyCode(group.id)}
                      title="复制团体 ID"
                    >
                      {copied === group.id ? <Check size={13} /> : <Copy size={13} />}
                      {group.id}
                    </button>
                    <button
                      type="button"
                      className="group-leave"
                      onClick={() => setConfirmLeave(group.id)}
                      aria-label={lastOwner ? '解散小团体' : '退出小团体'}
                      title={lastOwner ? '解散小团体' : owner ? '退出并转让团长' : '退出小团体'}
                      disabled={Boolean(leaving)}
                    >
                      <LogOut size={14} />
                    </button>
                  </article>
                  {confirmLeave === group.id && (
                    <div className="group-leave-confirm">
                      <span>
                        {lastOwner
                          ? '你是最后一位成员，退出会解散这个小团体。'
                          : owner
                            ? '退出后团长会转给最早加入的成员，你共享的标记会从团体移除。'
                            : '退出后，你共享给这个小团体的标记会一并移除。'}
                      </span>
                      <div className="group-leave-actions">
                        <button
                          type="button"
                          className="text-danger"
                          onClick={() => leave(group)}
                          disabled={leaving === group.id}
                        >
                          {leaving === group.id ? '退出中…' : lastOwner ? '确定解散' : '确定退出'}
                        </button>
                        <button
                          type="button"
                          className="text-muted"
                          onClick={() => setConfirmLeave('')}
                          disabled={Boolean(leaving)}
                        >
                          取消
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <p className="group-footnote">
          共享方式：编辑任意标记，在「共享给小团体」里勾选。成员点开地点，就能看到标记和备忘录。
          点右侧退出按钮可离开团体；团长退出会自动转让或解散。
        </p>
      </div>
    </section>
  );
}
