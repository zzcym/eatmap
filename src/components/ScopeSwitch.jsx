import { Globe2, UserRound } from 'lucide-react';

export default function ScopeSwitch({ scope, onChange }) {
  return (
    <div className="scope-switch" role="group" aria-label="地图范围">
      <button
        type="button"
        className={scope === 'mine' ? 'active' : ''}
        aria-pressed={scope === 'mine'}
        onClick={() => onChange('mine')}
        title="只显示我自己的标记"
      >
        <UserRound size={15} />
        <span>我的足迹</span>
      </button>
      <button
        type="button"
        className={scope === 'public' ? 'active' : ''}
        aria-pressed={scope === 'public'}
        onClick={() => onChange('public')}
        title="显示所有公开的已玩地点"
      >
        <Globe2 size={15} />
        <span>大家公开</span>
      </button>
      <span className={`scope-glider ${scope}`} aria-hidden="true" />
    </div>
  );
}
