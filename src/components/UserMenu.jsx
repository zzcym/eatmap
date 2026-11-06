import { useEffect, useRef, useState } from 'react';
import {
  Download,
  HelpCircle,
  LogOut,
  Smartphone,
  Sparkles,
  UsersRound,
} from 'lucide-react';
import { initialOf } from '../lib/format.js';

export default function UserMenu({ user, onLogout, onHelp, onGroups, installPrompt, onInstall }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event) => {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div className="user-menu" ref={rootRef}>
      <button
        type="button"
        className={`avatar-button ${open ? 'open' : ''}`}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label="账户菜单"
      >
        <span className="avatar">{initialOf(user.username)}</span>
        <span className="avatar-name">{user.username}</span>
      </button>

      {open && (
        <div className="user-dropdown">
          <div className="user-dropdown-head">
            <span className="avatar avatar-lg">{initialOf(user.username)}</span>
            <div>
              <strong>{user.username}</strong>
              <span>你的逛吃星球</span>
            </div>
          </div>
          <div className="menu-divider" />
          {installPrompt && (
            <button type="button" className="menu-item" onClick={onInstall}>
              <Download size={16} />
              安装到桌面
              <span className="menu-hint">随时打开</span>
            </button>
          )}
          {!installPrompt && (
            <div className="menu-tip">
              <Smartphone size={16} />
              <span>手机浏览器里「添加到主屏幕」，就能像 App 一样打开。</span>
            </div>
          )}
          <button type="button" className="menu-item" onClick={() => { setOpen(false); onGroups?.(); }}>
            <UsersRound size={16} />
            小团体
            <span className="menu-hint">创建 / 加入</span>
          </button>
          <button type="button" className="menu-item" onClick={onHelp}>
            <HelpCircle size={16} />
            使用说明
            <Sparkles size={14} className="menu-end" />
          </button>
          <div className="menu-divider" />
          <button type="button" className="menu-item danger" onClick={onLogout}>
            <LogOut size={16} />
            退出登录
          </button>
        </div>
      )}
    </div>
  );
}
