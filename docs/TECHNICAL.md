# 技术文档 · dsh-chime-alerts

这份文档讲**它是怎么工作的**：两半架构、事件从哪来、端点与鉴权、设置存在哪、各平台怎么发声、测试与发版。想装插件请看 [README](../README.md) 或 [INSTALL.md](INSTALL.md)。

---

## 1. 设计取舍

| 诉求 | 做法 |
|---|---|
| 页面关着也要能提醒 | 一半逻辑在**宿主进程**（`lib/host.js`），它自己发声 / 弹通知，不依赖页面 |
| 网页里要零延迟 | 另一半在**浏览器**（`lib/client.web.js`），Web Audio 合成，不落盘、不联网 |
| 只管一条安装路径 | v0.6.3 起只保留静态安装（Plugin Manager / npm）；动态安装的粘贴体与生成脚本已删除 |
| 用户不被默认打扰 | 宿主提醒默认关；网页只开「需要你知道」的六类 |
| 装到老版本 DSH 上要明确失败 | `engines.node >= 22.19`、`engines.dsh >= 0.2.0-rc.2`，由 DSH 自己校验 |

## 2. 两半架构

```
DSH 宿主进程                             浏览器（DSH web shell）
┌──────────────────────────────┐         ┌───────────────────────────┐
│ lib/index.js  (bundle 入口)  │         │ lib/client.web.js         │
│   └─ lib/host.js             │◄── HTTP │   ├─ 设置页（声音提醒分区）│
│        ├─ 订阅 DSH 内部事件  │  /events│   ├─ Web Audio 合成       │
│        ├─ 5 条本地端点       │  /sysget│   ├─ 网页通知             │
│        └─ 系统音效 / 通知    │  /sysset│   └─ 快照事件检测          │
└──────────────────────────────┘  /sysbeep└───────────────────────────┘
                                   /sysnotify
```

| 文件 | 角色 |
|---|---|
| `lib/index.js` | 宿主入口（`main`），import `host.js` 并调 `createHostPlugin(ctx, nodeIo)` |
| `lib/host.js` | 宿主半：事件订阅、发声、通知、端点、设置落盘（ESM） |
| `lib/client.web.js` | 浏览器半（`exports["./client"]`，由 `dsh-client-modules` 扫描加载） |
| `cordis.patch.yml` | bundle 补丁层，只声明宿主半（`name: dsh-chime-alerts`） |
| `locale/*.json` | 插件列表里的标题与简介（8 种语言） |
| `icon.svg` | 插件管理器卡片与详情页的图标 |

两半**不共享内存**，只通过 HTTP 端点 + 设置文件通信；因此页面刷新只重建浏览器半，宿主状态不受影响。

## 3. 事件从哪来

DSH 没有公开的「提醒事件」API，插件从三处拼出十类事件：

### 3.1 宿主订阅（`lib/host.js`）

| 来源 | 订阅方式 | 产出 |
|---|---|---|
| 会话事件 | `ctx.on('session/event', …)` | 回合完成 `complete`、审批 `approval`、提问 `question`、计划评审 `planreview` |
| 目标状态 | `ctx.on('goal/changed', …)` | `goalblocked`（长期目标被阻塞） |
| Agent 状态 | `ctx.on('agent/status', …)` | `interrupt`（停止 / 出错 / token 上限） |
| 工具调用 | `ctx.on('tools/execute' / 'tools/result', …)` | 提问工具、`exit_plan_mode`、动态插件审批 `pluginapproval` |
| 后台作业 | `jobs.events.subscribe({owners:'all'}, …)` | `jobdone` / `jobfail`；旧版本 DSH 回退到 `jobs.onJobDone` / `jobs.subscribe` |

作业事件有**五种历史形态**（0.1.x 到 0.2.x 的 API 变过），`subscribeJobEvents` 逐个探测；探测结果与最近 80 条原始事件存在诊断环里，出问题先看「诊断信息」。

### 3.2 浏览器快照

`complete` / `subcomplete` / `goalblocked` 由浏览器从会话快照自行判断（`SessionSummary` + 事件数组），宿主不重复下发，避免同一事件双响。

### 3.3 宿主下发队列（`/dsh-chime-alerts/events`）

「需要授权 / Agent 提问 / 计划评审」以及快照拿不到的部分（`pluginapproval`）由宿主检测后入队，浏览器每 1.5s 拉一次：

```json
{ "ok": true, "boot": "<宿主启动标识>", "seq": 42,
  "events": [{ "seq": 41, "kind": "question", "session": "…" }],
  "kinds": ["approval","question","planreview","pluginapproval","jobdone","jobfail"],
  "jobLog": [ … 最近 80 条作业事件，仅供诊断 … ] }
```

- 游标是 `?after=<seq>`，一次最多返回 50 条；
- `boot` 变化 = 宿主重启过，浏览器重置游标；
- 轮询带 in-flight 守卫（请求超时 8s，间隔 1.5s），端点变慢时不会堆积请求。

## 4. 端点

全部由宿主半注册；DSH 的 `webServer` **只按路径派发、不做鉴权**（Host/Origin 校验只在 `/api` 通道上），所以每条路由自己接鉴权。

| 方法 | 路径 | 作用 | 请求体 |
|---|---|---|---|
| GET/HEAD | `/dsh-chime-alerts/sysget` | 读宿主设置 + 平台 + 能力位（`capBeep` / `capNotify` / `dir`） | — |
| POST | `/dsh-chime-alerts/sysset` | 写宿主设置（`hostBeep` / `hostSounds` / `eventModes` / `notifyLevels`） | JSON，≤ 64 KB |
| POST | `/dsh-chime-alerts/sysbeep` | 试听：按事件播一声宿主音 | `{kind, sound?}` |
| POST | `/dsh-chime-alerts/sysnotify` | 试听：按事件弹一条通知 | `{kind, level?}` |
| GET/HEAD | `/dsh-chime-alerts/events?after=<seq>` | 拉取待处理事件 | — |

**准入**（`guard()`）：

1. 有 `connection` 服务 → `ctx.connection.requestRejection({headers})`，返回 401/403 即拒绝（与 DSH `/api` 同语义）；
2. 没有该服务 → 退回保守判定：`Origin` 必须与 `Host` 同源；无 `Origin` 时 `Host` 必须是 loopback 或 webserver 自身 origin。

**限流**：试听端点每事件 700ms、全局 10 次 / 10s（超出 429）；请求体超过 64 KB 直接 413；`sysset` 的 `hostSounds` 只接受白名单值。

## 5. 设置与存储

| 位置 | 键 / 文件 | 内容 |
|---|---|---|
| 浏览器 `localStorage` | `dsh-chime-alerts-v1` | 总开关、三通道开关、防双响、每事件 `{enabled, mode, level, sound, volume, customUrl}`、静音工作区列表 |
| 浏览器 `localStorage` | `dsh-chime-alerts-v1-audiolib` | 上传的自定义音频（data URL，单条 ≤ 3 MB） |
| 宿主磁盘 | `~/.dsh/plugins/dsh-chime-alerts/dsh-chime-alerts-settings.json` | `hostBeep`、`hostSounds`、`hostMuted`（派生兼容字段）、`eventModes`、`notifyLevels` |

宿主设置是「每事件模式」的真源，浏览器只是镜像；`hostMuted[kind] === true` 始终等价于 `eventModes[kind] === 'off'`，旧客户端读写它仍然有效。磁盘 JSON 解析失败时，原文会先另存一份再写新值，不会静默覆盖。

## 6. 发声与通知

| 平台 | 响铃 | 通知 |
|---|---|---|
| Windows | 生成 `.vbs`（WMP 播系统 wav）→ `wscript.exe`，跑完自删 | 生成 `.ps1`（UTF-8 **带 BOM**，否则 PowerShell 5.1 按 ANSI 解析、中文标题乱码）→ `powershell -WindowStyle Hidden`，跑完自删 |
| macOS | `afplay <系统音>` | `osascript -e 'display notification …'` |
| Linux | `canberra-gtk-play -i <主题音>`，失败回退 `paplay <wav>` | `notify-send -u low\|normal\|critical` |

- **通知归属**：Windows toast 的标题栏显示 AUMID 对应的应用名。插件优先借 DSH 的 `electron.app.DeepSeek Harness`，运行时用 `CreateToastNotifier(...).Setting` 判断是否已注册，未注册则回退到 PowerShell 自带 AUMID。
- **等级映射**：`silent` / `normal` / `important` → Windows `<audio silent>` / 默认音 / `scenario="urgent"` + `Reminder`；Linux `-u low/normal/critical`；macOS 静默不带提示音、其余带一声 Glass。
- **能力位**：探测失败（命令不在 PATH、杀软拦截隐藏 PowerShell）时 `capBeep` / `capNotify` 为 false，设置页把对应按钮置灰；负结论只缓存 5s，服务晚挂载能自愈。
- **代码注入防护**：宿主音只接受枚举白名单（平台默认音 + 客户端选项），加载旧设置、写入设置、生成脚本时各校验一次——这些字符串最终会被 `wscript` 执行。

## 7. 防双响

「网页响铃 + 宿主提醒」都开着时，顶部出现防双响开关（默认关）：

- 开启后，若宿主**有能力**接管（`capBeep` / `capNotify` 为 true 且该事件模式不是 `off`），浏览器不再发声；
- 「同一台设备」按页面地址判断：`localhost` / `127.0.0.1` / `::1` 算本机，其余算另一台设备；
- 反向误判（端口转发把远端 `127.0.0.1` 映射到本机）目前无解，见 [TODO.md](TODO.md)。

## 8. 0.6.1 的安全修复（发布说明的一部分）

| 级别 | 问题 | 修复 |
|---|---|---|
| P0 | `/sysset` 对 `hostSounds` 只校验类型 → 值被拼进 `.vbs` 交给 `wscript` 执行，任意网页一次跨站 POST 即可持久化代码执行 | 白名单枚举 + 加载/写入/生成三处校验 |
| P1 | 五条端点零鉴权 | 全部接入 `requestRejection`（或同源 + loopback 兜底） |
| P1 | 试听端点绕过节流，可被刷成通知轰炸 | 700ms / 10 次每 10s 限流 + 64 KB 请求体上限 |
| P1 | 宿主无发声能力时，防双响会压掉唯一能听见的那一声 | 能力位参与判定 |
| P1 | 动态版首个提示音静默丢失（`AudioContext` 处于 suspended） | 移植静态版的「排队 + 手势解锁 + statechange 补响」 |

完整清单见 [CHANGELOG.md](../CHANGELOG.md)。

## 9. 测试与生成物

```sh
npm test       # 310 项断言：tools/test-host.mjs 173 + test-client-web.mjs 137
               #  += tools/test-i18n.mjs（i18n 覆盖）
npm run check  # 语法检查 + 版本一致性 + i18n 覆盖
```

- 测试用 `node:test` 直接跑，无需 DSH 进程：宿主测试用假 `ctx`、假 `webServer` 与假文件系统（全部经 HTTP 端点驱动），客户端测试用 `tools/fake-dom.mjs` 造最小 DOM 与假 React。
- **版本一致性**：设置页页脚那句「静态版 vX.Y.Z」是手写常量，`tools/syntax-check.mjs` 会把它与 `package.json.version` 比对，漏改直接 FAIL（0.6.1 发布前就漏过一次，页脚仍显示 v0.6.0）。
- 没有生成物了（v0.6.3 删掉动态安装后，`dynamic/`、`.chunks/` 与两个生成脚本一并移除）。

## 10. 分支与发版流程

分支结构与 `dsh-tts-studio` 一致：`main` 是发布分支，`dev` 是集成分支。**新改动一律先落到 `dev`，再随发版合进 `main`**；功能分支从 `dev` 拉、合回 `dev` 后删除。`main` 上只做发版那一下。

1. 在 `dev`（或从 `dev` 拉出的 `feat/*` 分支）上开发，确认工作区干净、`npm test` 与 `npm run check` 通过；
2. 改 `package.json` 的 `version`，同时改 `lib/client.web.js` 的 `versionText()`（不改会被 `npm run check` 拦下）；
3. 在 `CHANGELOG.md` 顶上加新版本段落；
4. `dev` 上提交 → 切 `main` 合入 `dev`（发版合并提交写成 `release: vX.Y.Z — 摘要`），打 annotated tag：`git tag -a v0.6.2 -m "v0.6.2"`；
5. `git push origin dev main --tags`；
6. 推 tag 后由 `.github/workflows/publish.yml` 自动发布：`npm publish --provenance`，认证走 npm Trusted Publishing（OIDC）——仓库里不存 token，也不需要 OTP；发出去的是 tarball，`files` 已排除 `tools/`。首次启用要在 npm 包设置的 Trusted Publisher 里加一条（Publisher=`GitHub Actions`、Organization/user=`nienieai`、Repository=`dsh-chime-alerts`、Workflow filename=`publish.yml`、Environment 留空、勾选 `Allow npm publish`）；这些字段建立后不能改，要改只能删掉重建。workflow 会先校验 tag 与 `package.json.version` 一致、跑 `npm run check` 与客户端断言（宿主 173 项依赖 Windows 的 `wscript`/`where`，Linux runner 上不跑），通过后发布并 `gh release create --generate-notes`；失败就抬个补丁版本重来（同版本不能发两次）；
7. 核对发布结果：`npm view dsh-chime-alerts dist-tags` 的 `latest` 与 tag 一致（`npm view … version` 会把历史版本逐行列出来，不能用来判断）；
8. 检查 GitHub 仓库 topics 里仍有 `dsh-plugin`（生态入口靠它）。

npm 上同一版本不能发两次——要补发只能提升版本号（或 72 小时内 unpublish）。

面向贡献者的人话版、开发循环与冒烟清单见 [CONTRIBUTING.md](../CONTRIBUTING.md)。

## 11. 设置页外观（v0.6.2）

结构没变（hero → 通道 chips → 事件分组 → 每行「开关 / 网页音 / 音量 / 宿主提醒」→ 诊断 → 工作区静音），只把外观换成 DSH 设置页那一套 token：

- **分组卡与行**：`border:.5px solid var(--dsw-alias-border-l4)`、`border-radius:12px`、`background:var(--dsw-alias-bg-layer-2)`；行 `border:.5px solid var(--dsw-alias-border-l2)`、`radius:10px`、`background:var(--dsw-alias-bg-layer-1)`、`padding:10px 12px`。分层是页面 layer-1 / 分组 layer-2 / 行内控件 layer-3、输入 layer-1。
- **开关**：DSH primitive 的精确值——`36×20`、`padding:2px`、`border-radius:999px` + `corner-shape:round`，关时轨道 `--dsw-alias-border-l3`、圆点 `--dsw-alias-switch-thumb`，开时轨道 `--dsw-alias-brand-primary`、圆点 `--dsw-alias-label-primary-foreground`，圆点位移 `translate`（沿用 `margin-left:auto`）。**`corner-shape:round` 必须成对写**：DSH 的 `corner-shape.css` 在 `*` 上设了 `superellipse(1.5)`，不写这句胶囊两端会被削平、圆点变圆角方块。
- **三选一**：DSH 的 Segmented——轨道 `layer-3`、`radius:12px`、`padding:2px`；选中块 `layer-1` + `--dsw-elevation-soft`、`radius:8px`。
- **滑条**：4px 槽画在 `input` 自身的 `background` 上，滑块 14px、`radius:50%` + `corner-shape:round`、2px 与行同色的描边。
- **按钮 / 图标键 / 徽章 / chip / 提示**：按钮与图标键 32px、`radius:12px`、底色 `layer-3`（图标键透明、hover 才浮 `--dsw-alias-interactive-bg-hover`）；徽章与 chip 是 `999px` 胶囊 + `corner-shape:round`；悬停提示换成 DSH Tooltip 的薄片（`--dsw-alias-tooltip-bg` / `--dsw-alias-tooltip-label`、`radius:8px`、无阴影）。
- **下拉是自绘的**（`DrawnSelect`，两份客户端各一份）：可见控件是 32px 无边框 chip（`radius:12px`、`layer-3`、hover 浮底色、`focus-visible` 2px 焦点圈、右侧 14px chevron `--dsw-alias-label-caption`，展开转 180°）；菜单 `position:fixed` 挂在组件里（设置面板滚动不会裁掉），`radius:16px`、`background:var(--dsw-menu-surface-fill)` + `backdrop-filter:var(--dsw-menu-backdrop-filter)`、`box-shadow:var(--dsw-elevation-prominent)`、`padding:4px`；每项 `min-height:34px`、`padding:6px 8px`、`radius:12px`、13/20，选中行右侧一枚 14px 勾，禁用项 `opacity:.4`。定位与步进的纯函数是 `selectMenuBox(trigger, viewport, count)`（最宽 360px、右边界对齐、下方不够且上方更宽时翻上去）与 `selectStep(options, from, delta)`（跳过禁用、首尾回绕）。语义：触发键 `role="combobox"` + `aria-expanded` / `aria-activedescendant`，列表 `role="listbox"`、项 `role="option" aria-selected`；键盘 ↑↓ / Home / End / Enter / Space / Esc / Tab，点外部关闭；选中仍走原来的 `onChange`（`sysset` / store 更新逻辑一行没动）。
- **原生 `<select>` 以隐藏值载体保留**：`DrawnSelect` 里仍渲染一个 `<select>`（`.snd-select-native`，`aria-hidden`、`tabindex=-1`、1px 透明、`pointer-events:none`），选项与当前值都同步。这样设置逻辑、表单语义与两套测试对 `select.onChange` 的驱动方式完全不用改；可见 UI 由 chip + 菜单承担。

## 12. 界面语言（i18n，v0.6.2）

与 `dsh-tts-studio` 同一套做法：**中文是源文、英文是字典键、其余语言查表、缺译回落英文**。

- `T(zh, en)`：`LANG === 'zh'` 返回中文；否则从 `MESSAGES[LANG][en]` 取译，取不到就返回 `en`。调用点一行没改。
- 语言来源：`langTag(raw)` 取 DSH locale 的 base tag（`zh-CN` → `zh`，`pt-BR` → `pt`），不在 `LOCALES = ['zh','en','ja','es','fr','de','ru','pt']` 里的回落 `en`；`bindLocale()` 订阅 locale 变化后用它重算 `LANG` 并重注册设置分区。
- `MESSAGES`：`ja` / `es` / `fr` / `de` / `ru` / `pt` 六张，键是 `T()` 的第二参数原文。动态拼接的字符串（如 `enabledCount() + ' / ' + KIND_ORDER.length + T(' events will alert', ' events will alert')`）的英文键在运行时才成形，查不到表时按设计回落英文——与 tts 一致。
- **系统音效名保留原文**（`Ding`、`Chimes`、`Windows Default`、`Basso` 等是 Windows / freedesktop 的资产名），只翻译 `·` 后面的描述；`DeepSeek` / `DSH` / `PowerShell` / `v0.6.2` / `(no-fs)` 等不动。
- 插件元数据：`locale/{zh,en,ja,es,fr,de,ru,pt}.json` 提供插件详情页的 `title` / `description`（对齐 tts 的 `locale/` 机制），`package.json` 的 `exports` 与 `files` 已含 `locale`。
- **测试**：`tools/test-i18n.mjs` 解析两份客户端里的 `MESSAGES` 字面量，断言「`T()` 用到的每个英文键在 6 张表里都有值、没有空值、两份客户端的表逐键相同」；已接进 `npm run check` 与 `npm test`，漏译会直接 FAIL。

## 13. 图标（v0.6.2）

两处图标，来源不同：

- **设置导航图标**：注册 DSH 外壳的 `settings.section.icon` 槽——
  `ctx.slots.inject('settings.section.icon', () => ctx.slots.register({ name:'settings.section.icon', id:'chime-alerts', order:25 }, NavBellIcon))`。
  槽由 `dsh-client-ui-settings-general` 声明为 `{kind:'list', scope:'root', inline:true}`，渲染点是
  `span.navIcon > renderSlot('settings.section.icon', {size:16, active}, {only: row.id, fallback: navIcon(row.id)})`；
  **注册 id 必须与 `settings.section` 的 id 相同**，否则不渲染；组件收到 `size` 与 `active`，外壳拥有按钮、文字与装饰边框。
  `NavBellIcon` 画的是 16 单位描边铃铛（`currentColor`，随主题），svg 上带 `data-chime-nav-icon`。
- **旧 DOM 方案降级为兜底**：`syncNavIcon()` 每次同步先查页面上有没有 `[data-chime-nav-icon]`，有就清掉 `[data-chime-nav]` 标记直接返回；没有（老版本 DSH 没声明该槽）才走 v0.5.10 的「按文字找行 → CSS `::before` 遮罩画铃铛」。之所以必须换：DSH 0.2.2 的行结构是 `button.navCell > span.navIcon(svg) + span.navLabel`，旧实现取 `svg.parentElement` 拿到的是空文字的 `span.navIcon`，条件永不成立 → 导航项一直退回外壳齿轮。
- **插件图标**：包根 `icon.svg`（36×36、透明底、不自绘 tile、自包含，只含本地命名的渐变），经 `package.json` 的 `"./icon": "./icon.svg"` 导出并列入 `files`；插件管理器的卡片、详情与组件行据此显示，缺图时它会给默认美术。琥珀色（`#F2B65C → #DE8A2E`）呼应设置页里已静音标记的 warn 琥珀，与相邻官方插件的蓝色系形成区分。

## 14. 约定

- 只用公开的 `ctx` API 与已探测的 DSH 服务；依赖 DSH 内部事件契约的地方都在代码里写了「旧形态 / 新形态」双分支。
- 浏览器半不发网络请求，只访问本机端点；宿主半不读会话正文，只读事件与元数据。
- 用户可见行为的变化必须进 CHANGELOG；纯重构不需要。
- 文档里的截图取自真实界面，敏感的工作区名会替换为示例名。
