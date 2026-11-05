import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Eye,
  EyeOff,
  Globe2,
  LoaderCircle,
  LockKeyhole,
  MapPin,
  Sparkles,
  UserRound,
} from 'lucide-react';
import { api } from '../lib/api.js';
import Logo from './Logo.jsx';

export default function AuthScreen({ onAuth }) {
  const [mode, setMode] = useState('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const inputRef = useRef(null);

  useEffect(() => {
    const timer = setTimeout(() => inputRef.current?.focus(), 450);
    return () => clearTimeout(timer);
  }, [mode]);

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setError('');
    const name = username.trim();
    if (!name || !password) {
      setError('用户名和密码都要填一下。');
      return;
    }
    setBusy(true);
    try {
      const data =
        mode === 'login'
          ? await api.login(name, password)
          : await api.register(name, password);
      onAuth(data.user);
    } catch (err) {
      setError(err.message || '出了点问题，请再试一次。');
    } finally {
      setBusy(false);
    }
  }

  function switchMode(next) {
    setMode(next);
    setError('');
  }

  return (
    <div className="auth-screen">
      <div className="auth-vignette" />
      <div className="auth-layout">
        <section className="auth-story">
          <Logo />
          <div className="auth-story-main">
            <p className="eyebrow">
              <Sparkles size={14} />
              你的私人逛吃星球
            </p>
            <h1>
              把想吃的、吃过的，
              <br />
              都钉在这颗星球上。
            </h1>
            <p className="auth-lead">
              一颗可以随手转动、一直放大到街道的地球。记录待玩与已玩，写下备忘录，也可以把「已玩」公开成地点评价，
              给同样在路上的逛吃者一点灵感。
            </p>
            <div className="auth-features">
              <span><Globe2 size={15} /> 360° 地球</span>
              <span><MapPin size={15} /> 待玩 / 已玩</span>
              <span><Sparkles size={15} /> 公开评价</span>
            </div>
          </div>
          <p className="auth-footnote">Made for slow travel &amp; good meals.</p>
        </section>

        <section className="auth-card-wrap">
          <div className="auth-mobile-brand">
            <Logo />
          </div>
          <div className="auth-card">
            <div className="auth-card-top">
              <p className="auth-kicker">WELCOME ABOARD</p>
              <h2>{mode === 'login' ? '回到你的地图' : '开一张新地图'}</h2>
              <p>
                {mode === 'login'
                  ? '登录后继续你的逛吃清单。'
                  : '自己起个名字、设个密码，就可以出发。'}
              </p>
            </div>

            <div className="auth-tabs" role="tablist" aria-label="登录或注册">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                className={mode === 'login' ? 'active' : ''}
                onClick={() => switchMode('login')}
              >
                登录
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'register'}
                className={mode === 'register' ? 'active' : ''}
                onClick={() => switchMode('register')}
              >
                注册
              </button>
              <span className={`auth-tab-glider ${mode}`} aria-hidden="true" />
            </div>

            <form onSubmit={submit} className="auth-form" noValidate>
              <label className="field">
                <span className="field-label">用户名</span>
                <span className="field-shell">
                  <UserRound size={18} className="field-icon" />
                  <input
                    ref={inputRef}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="给自己取个名字"
                    autoComplete="username"
                    maxLength={20}
                    spellCheck={false}
                  />
                </span>
              </label>

              <label className="field">
                <span className="field-label">密码</span>
                <span className="field-shell">
                  <LockKeyhole size={18} className="field-icon" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === 'register' ? '至少 6 个字符' : '输入密码'}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    maxLength={128}
                  />
                  <button
                    type="button"
                    className="field-action"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? '隐藏密码' : '显示密码'}
                    tabIndex={-1}
                  >
                    {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </span>
              </label>

              {error && <p className="form-error" role="alert">{error}</p>}

              <button type="submit" className="primary-button auth-submit" disabled={busy}>
                {busy ? (
                  <LoaderCircle size={18} className="spin" />
                ) : (
                  <>
                    {mode === 'login' ? '进入地图' : '注册并进入'}
                    <ArrowRight size={18} />
                  </>
                )}
              </button>
            </form>

            <p className="auth-privacy">
              {mode === 'register'
                ? '注册即登录。待玩和未公开的备忘录只有你自己能看到。'
                : '公开评价会显示你的用户名，其余内容只属于你。'}
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
