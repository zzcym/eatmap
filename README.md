# 逛吃地图 · Eat & Wander

一颗可以随手转动的地球，也是一张能一直放大到街道的逛吃地图。

## 功能

- 360° 可旋转、可缩放的三维地球；缩放到城市后自动切换为街道级高德底图
- 支持从全球一直放大到街道/店铺级别（18 级高清街道，最大可到 19 级）
- 手动点击地图标记地点
- 搜索城市、景点、餐厅、店铺后，地图自动转向并放大到对应位置
- 「待玩 / 已玩」两类标记，不同颜色区分
- 每个地点都可以写备忘录，随时修改
- 注册 / 登录（用户名 + 自设密码；会话 30 天）
- 「已玩」可以公开为地点评价；多个用户公开同一个地点时，地图上聚合为一个地点，点击详情才能看到全部评价和精确位置
- 小团体：按 6 位团体 ID 创建/加入，可把任意标记和备忘录共享给指定小团体
- 右上角切换「我的 / 小团体 / 大家」三个范围
- 地点列表：按当前范围展示所有地点，支持按区域/类型分组，按标记时间、标记人数、最近更新、名称排序，以及类型/状态筛选
- 国外地点支持中文地标名或英文名搜索（巴黎、东京塔、Eiffel Tower、Shibuya 等）
- 响应式桌面 + 手机布局，PWA 可添加到主屏幕

## 线上地址

**https://tmword.xyz/eatmap/**

手机浏览器打开后，可通过浏览器菜单「添加到主屏幕」当作 App 使用。

扫码图：<https://tmword.xyz/eatmap/eatmap-qr.png>

## 技术栈

- 前端：React 19 + Vite 8 + MapLibre GL JS
- 后端：原生 Node.js HTTP server + `node:sqlite`；仅一个纯 JS 坐标转换依赖 `gcoord`（已 vendor 到 `server/vendor`）
- 低缩放地球：高德卫星影像 + 矢量国界
- 国内街道底图：高德栅格街道图，前端做深色化处理
- 国外街道底图：OpenStreetMap 栅格瓦片（`a.tile.openstreetmap.fr`），自动切换并做深色化处理
- 国内 POI 搜索：高德官方 Web 服务 POI（优先），配额用尽或失败时自动回退百度地图
- 全球地点搜索：Photon（OpenStreetMap）+ 百度；中文地标名会先映射成英文地标/城市再查 Photon，避免只命中国内同名店铺
- 地图投影：低缩放用 globe，高缩放自动切到 mercator，避免国外栅格瓦片在高缩放 globe 下出现黑块
- 坐标：数据库统一存 WGS84；高德底图显示 GCJ-02；百度 POI 从 BD-09MC 转回 WGS84
- 部署：systemd + Caddy 反向代理，挂载在现有 `tmword.xyz` 域名下的 `/eatmap/` 路径

## 地点列表

点顶部搜索栏右侧的列表按钮：

- 列表自动跟随当前范围（我的 / 小团体 / 大家）
- 可按区域（国内到省/市，国外到国家）或类型（吃喝/景点/商店/住宿/城市/其他）分组
- 排序：最近标记、最早标记、标记人数、最近更新、名称 A-Z
- 筛选：类型、待玩/已玩、名称或地址关键词
- 点任意地点会关掉列表并打开该地点的详情，同时把地图飞过去

## 小团体怎么用

1. 点右上角头像 → 「小团体」，输入名字创建，得到一个 6 位团体 ID。
2. 把 ID 发给朋友；朋友在同一页面输入 ID 加入。
3. 编辑任意标记时，在「共享给小团体」里勾选团体；成员切换到「小团体」范围，就能看到这个点和备忘录。
4. 成员点开共享地点后，可以「复制到我的标记」，会复制状态和备忘录，但不会自动再次共享；需要的话再编辑勾选。
5. 在「小团体」列表点退出。团长退出时，如果还有成员，会自动把团长转给最早加入的成员；如果自己是最后一人，则解散团体。退出后，自己共享给该团体的标记会撤回。
6. 共享只对成员生效；不共享的标记仍然只有自己可见。

数据表：

- `groups`：团体 ID、名称、创建者
- `group_members`：成员关系与角色
- `marker_groups`：标记与团体的共享关系

## 本地开发

```bash
npm install

# 终端 1：后端（127.0.0.1:3010）
npm run server

# 终端 2：前端（http://127.0.0.1:5173/eatmap/）
npm run dev
```

Vite 会把 `/eatmap/api` 代理到本地后端。

## 构建 / 部署

```bash
npm run build
```

服务器目录结构：

```
/opt/eatmap/
  server/server.mjs
  server/geo.mjs
  server/vendor/gcoord/   # 纯 JS 坐标转换
  public/                 # dist 构建产物
  data/eatmap.db          # SQLite 数据库（持久化）
```

部署命令（从本机）：

```bash
tar -czf - -C server . | ssh root@your-server 'rm -rf /opt/eatmap/server/* && tar -xzf - -C /opt/eatmap/server'
tar -czf - -C dist .   | ssh root@your-server 'rm -rf /opt/eatmap/public/* && tar -xzf - -C /opt/eatmap/public'
ssh root@your-server 'chown -R eatmap:eatmap /opt/eatmap && systemctl restart eatmap'
```

Caddy 片段见 `deploy/Caddyfile.snippet`，systemd 单元见 `deploy/eatmap.service`。

## 高德 POI Key

服务器上创建 `/etc/eatmap.env`（只允许 root 读取）：

```bash
sudo sh -c 'umask 077; printf "AMAP_KEY=你的高德Web服务Key\n" > /etc/eatmap.env'
sudo systemctl restart eatmap
```

服务单元通过 `EnvironmentFile=-/etc/eatmap.env` 读取。未配置、Key 失效或额度用尽时，搜索会自动回退到百度 POI。建议在高德控制台把 Key 的 IP 白名单限制为服务器 IP。

## 独立子域名入口（可选）

如果希望用 `https://wheretoeat.tmword.xyz/` 访问，而不是 `https://tmword.xyz/eatmap/`：

1. 在 `tmword.xyz` 的 DNS 中添加 A 记录：

   ```text
   主机记录：wheretoeat
   记录类型：A
   记录值：你的服务器IP
   TTL：600
   ```

2. 把 `deploy/Caddyfile.subdomain` 的内容合并到 `/etc/caddy/Caddyfile`，执行 `systemctl reload caddy`。
3. Caddy 会自动申请证书；根路径会重写到 `/eatmap/`，地址栏保持 `https://wheretoeat.tmword.xyz/`。

子域名通常随主域名备案，不需要单独购买域名或新增备案。

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3010` | 后端监听端口 |
| `HOST` | `127.0.0.1` | 监听地址 |
| `DATA_DIR` | `./data` | SQLite 数据目录 |
| `DIST_DIR` | `./dist` | 前端构建目录 |
| `COOKIE_SECURE` | `auto` | `auto` 根据 `X-Forwarded-Proto` 判断；也可设 `1` / `0` |
| `AMAP_KEY` | 空 | 高德 Web 服务 Key；配置后优先用高德官方 POI，失败/超额自动回退百度 |

## 数据备份

```bash
ssh root@your-server \
  'cp /opt/eatmap/data/eatmap.db /opt/eatmap/data/eatmap-$(date +%F).db'
```

SQLite 使用 WAL；在线复制数据库时建议先 `sqlite3 /opt/eatmap/data/eatmap.db ".backup ..."`，或直接复制 `eatmap.db` 以及同目录的 `-wal` / `-shm` 文件。

## 隐私说明

- 待玩标记、未公开的已玩备忘录只有本人可见。
- 共享给小团体的标记和备忘录只对对应团体的成员可见；团体 ID 相当于邀请码，请只发给可信任的人。
- 公开评价会显示用户名与备忘录文字；地点在地图上只显示名称，点击详情后才显示精确坐标和全部评价。
- 地点详情接口对「既不是本人标记、也没有公开评价、也不在你所在小团体共享范围内」的地点返回 404，避免泄露私有地点。

## 地图数据说明

- 底图瓦片来自高德地图的公开栅格服务，页面已标注「© 高德地图」。
- 国内 POI 搜索优先走高德官方 Web 服务接口，配额用尽或接口失败时自动回退百度地图；搜索下拉框会标注实际来源。
- 国外地点搜索使用 Photon/OpenStreetMap，并用百度做补充；国外中文地标名会先映射成英文再搜索。
- 国外街道底图使用 OpenStreetMap 瓦片（页面标注 © OpenStreetMap contributors）；国内仍使用高德底图。
- 高德/百度公开接口适合个人自用；如果需要商用或大规模访问，请切换到各自开放平台的正式 API/Key，并在服务端配置。
- 同一地点可能同时命中百度和 OpenStreetMap，前端会做名称 + 距离去重。
