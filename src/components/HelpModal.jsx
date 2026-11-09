import { useEffect } from 'react';
import {
  ArrowRight,
  Globe2,
  List as ListIcon,
  MapPin,
  MousePointer2,
  Search,
  Sparkles,
  UsersRound,
  X,
} from 'lucide-react';

const STEPS = [
  {
    icon: Globe2,
    title: '转动这颗地球',
    body: '按住拖动可以 360° 旋转，滚轮或双指缩放。它会自己慢慢转，想去哪里就停在哪里。',
  },
  {
    icon: MousePointer2,
    title: '点一下，留个足迹',
    body: '点击地图上任意位置，或搜索城市、景点、餐厅。选中搜索结果后，地图会自动飞过去，并一直放大到街道级。搜店铺时先把地图移到城市附近，附近门店会优先出现；国外地点可以直接搜中文名或英文名。',
  },
  {
    icon: MapPin,
    title: '待玩与已玩',
    body: '给地点选择「待玩」或「已玩」，写下只属于你的备忘录；随时可以改。',
  },
  {
    icon: ListIcon,
    title: '用列表看全部地点',
    body: '点顶部的列表按钮，可以按当前范围查看所有地点。支持按区域或类型分组，按标记时间、标记人数、最近更新或名称排序，也可以筛选类型和状态。',
  },
  {
    icon: Sparkles,
    title: '把好吃的公开',
    body: '「已玩」可以公开为地点评价。地图上只显示地点名字，点击地点后才看得到具体位置和大家写的评价。',
  },
  {
    icon: UsersRound,
    title: '和熟人一起逛',
    body: '在头像菜单里创建或加入一个小团体，把团体 ID 发给朋友。编辑标记时勾选小团体，成员就能在「小团体」范围里看到这个点和你写的备忘录，也可以一键复制成自己的标记。不想待了就在团体列表里退出。',
  },
];

export default function HelpModal({ onClose }) {
  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="help-modal" role="dialog" aria-modal="true" aria-labelledby="help-title">
        <button type="button" className="icon-button modal-close" onClick={onClose} aria-label="关闭">
          <X size={18} />
        </button>
        <p className="eyebrow"><Search size={14} /> HOW IT WORKS</p>
        <h2 id="help-title">逛吃地图怎么用</h2>
        <p className="help-lead">一张地图，装下所有想去的和吃过的。</p>
        <div className="help-steps">
          {STEPS.map((step, index) => {
            const Icon = step.icon;
            return (
              <div className="help-step" key={step.title}>
                <span className="help-step-icon"><Icon size={18} /></span>
                <div>
                  <h3><span>{String(index + 1).padStart(2, '0')}</span>{step.title}</h3>
                  <p>{step.body}</p>
                </div>
              </div>
            );
          })}
        </div>
        <div className="help-switch-note">
          <Sparkles size={15} />
          <span>右上角可以在「我的」「小团体」「大家」三个范围之间切换。</span>
        </div>
        <button type="button" className="primary-button help-start" onClick={onClose}>
          开始逛吃
          <ArrowRight size={17} />
        </button>
      </div>
    </div>
  );
}
