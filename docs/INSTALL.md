# 安装与排错 · dsh-chime-alerts

## 前提

- 已装好 **DeepSeek Harness**（桌面端或 Web 端都可）。
- **Node ≥ 22.19**（由 DSH 自身决定，插件沿用）。包内声明了 `engines.dsh >= 0.2.0-rc.2`，装到更老的 DSH 上会被拒绝。
- 下文命令里的 `<profile>` 换成你自己的 profile 名：桌面端一般是 `desktop`（`dsh profile list` 可查），纯 Web 部署常见 `web`。

## 方式一：让 DSH 自己装（推荐，需要创造模式）

不用记命令、不用找目录、也不用管启用开关。把 DSH 的模式切到 **创造模式**（模式选择器里；日常任务用「标准模式」，改 DSH 自己时用「创造模式」），新建一个会话，把下面这段话原样发过去：

> 帮我装一下 DSH 插件 dsh-chime-alerts（npm 包名 dsh-chime-alerts）：装到当前 profile 并启用，然后告诉我装完要不要刷新页面或重启 DSH，以及第一次怎么让提醒出声。

它会完成安装、打开开关，并按需要提示刷新页面或重启 DSH。

- 已经克隆了仓库：把那句话里的包名换成目录，例如「把本地目录 `C:\Embedded\K230\dsh-chime-alerts` 装成 DSH 插件并启用」。
- 创造模式需要 Host 提供可编辑的 profile；模式菜单里显示「暂时不可用」时，改用下面任一方式。

## 方式二：从插件页安装

1. 打开 DSH → **插件**；
2. 点 **添加插件**，选中仓库目录**本身**（含 `package.json` 的那一层，不是它的上级）；
3. 装完在列表里把开关打开；
4. **刷新页面**（宿主部分的改动要**重启 DSH** 才生效）。

## 方式三：从 npm

```bash
dsh plugin --profile desktop add dsh-chime-alerts
```

- 想固定版本：`dsh plugin --profile desktop add dsh-chime-alerts@0.6.2`。
- 纯 Web 部署把 `--profile desktop` 换成 `--profile web`。
- `dsh plugin --profile <name> <pnpm 参数>` 只是把参数转给 pnpm，**装完不等于启用**；启用状态来自 profile 的 `dsh.profile.bundles`，到「插件」页把开关打开即可。
- 安装完重开 DSH；如果「设置」里没有「声音提醒」，先确认插件确实在列表里且是开着的。

## 方式四：克隆 + link

```bash
git clone https://github.com/nienieai/dsh-chime-alerts.git
cd dsh-chime-alerts
dsh plugin --profile desktop add link:.
```

改代码后不需要重装：改浏览器部分刷新页面，改宿主部分重启 DSH。

## 怎么算装好了

- 「插件」页里它是开启状态；
- 侧栏「设置」里多出「声音提醒」，导航项是铃铛，打开是十张事件卡；
- 插件页的卡片/详情显示琥珀色铃铛图标。

## 卸载

```bash
dsh plugin --profile desktop remove dsh-chime-alerts
```

- 也可以只在「插件」页关掉开关（保留依赖，不再加载）。
- 宿主提醒的配置留在 `~/.dsh/plugins/dsh-chime-alerts/`（Windows：`%USERPROFILE%\.dsh\plugins\dsh-chime-alerts`）；不需要就整个目录删掉。
- 网页部分的设置存在浏览器 `localStorage`，卸载不会自动清；想彻底清理可在浏览器控制台执行 `localStorage.removeItem('dsh-chime-alerts-v1')` 与 `localStorage.removeItem('dsh-chime-alerts-v1-audiolib')`。

## 排错

| 现象 | 检查顺序 |
|---|---|
| 设置里没有「声音提醒」 | 插件列表里是否有它、开关是否打开、是否刷新过页面；再看 profile 的 `package.json`：`dependencies` 有 `dsh-chime-alerts`、`dsh.profile.bundles` 里也列了它 |
| 创造模式下 DSH 说装不了 | 模式菜单里「创造模式」是否可用；不可用就用插件页或命令行方式 |
| 页面里不响 | 顶部总开关 → 该事件卡片的网页响铃开关 → 浏览器标签是否被静音 → 音量滑杆是否 0 |
| 宿主提醒没动静 | 卡片里是否显式选了「响铃」或「通知」；「诊断信息」里的 `capBeep` / `capNotify` 是否为 true |
| Windows 杀毒软件报警 | 「通知」通道会隐藏调用 PowerShell（WinRT 桥）；放行一次，或改用「响铃」 |
| 通知栏标题显示别的应用 | Windows toast 借 AUMID：DSH 注册过就显示「DeepSeek Harness」，否则回落 PowerShell 自带 AUMID（不影响功能） |
| 装完一直不加载 | 重启 DSH；再不行 `pnpm install`（在 profile 目录）后重启 |
| 升级 DSH 后不响 | 事件契约可能变了：跑 `npm test`，并看「诊断信息」里的匹配计数 |
| 设置页页脚版本号对不上 | 运行 `npm run check`：它会把页脚版本与 `package.json.version` 比对 |

需要更细的实现说明见 [TECHNICAL.md](TECHNICAL.md)；安全问题见 [SECURITY.md](../SECURITY.md)。
