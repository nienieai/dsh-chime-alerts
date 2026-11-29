# 第三方声明 / Third-party notices

本插件是 **DSH（DeepSeek Harness）的社区插件**，通过 DSH 公开的插件接口接入（slot 注册、`webServer` 路由、`ctx.locale` 等），不包含 DSH 的任何源码文件。

下列项目被参考或包含少量改编内容；许可证全文附在文末。只提供设计思路、**不含其任何代码**的项目单独列在最后。

## Feather Icons（MIT）

- 仓库：<https://github.com/feather-icons/feather>
- 版权：Copyright (c) 2013-2023 Cole Bemis
- 使用内容：`lib/client.web.js` 里的铃铛路径（`M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9` 与铃舌 `M13.73 21a2 2 0 0 1-3.46 0`），用于设置导航图标、事件行的响铃图标与工作区静音的斜杠铃铛。路径按 24 格坐标原样取用，只调整了描边宽度与斜杠叠加。

## 自绘图标

其余图标（播发 / 发送 / 下拉 chevron / 勾 / 插件 `icon.svg`）为本仓库自己画的几何，不来自任何图标库；插件图标按 DSH 的 artwork 规范（36×36、透明底、不自绘 tile）绘制。

## 参考但未包含代码的项目

- **dsh-plugin-notify-sound**：`lib/client.web.js` 的 `window.__ModuleLoader__.load` 经典脚本封套形态参考了该项目（社区验证过的懒加载写法）。本仓库没有复制其代码，封套使用 DSH 的公开 `ModuleLoader` 接口。
- **dsh-liquid-glass-balance-card**：宿主端点注册的「`webServer` 可能晚于插件挂载 → 监听 `internal/service` 只注册一次」形态参考了该项目；本仓库按 DSH 的公开 `webServer.register` 接口自行实现。

## 运行时不随包分发的系统组件

宿主提醒调用的是使用者机器上已有的系统程序与素材，本仓库不包含、也不分发它们：

| 平台 | 组件 | 许可 |
|---|---|---|
| Windows | `wscript.exe` + Windows Media Player 播放系统 `.wav` 音效（`C:\Windows\Media`） | Windows / Microsoft 的系统许可 |
| Windows | `powershell.exe` + WinRT `ToastNotificationManager` 弹系统通知 | Windows / Microsoft 的系统许可 |
| macOS | `osascript`（`display notification`）、`afplay` 与 `/System/Library/Sounds` | macOS 的系统许可 |
| Linux | `notify-send`（libnotify）、`canberra-gtk-play` 与 freedesktop 声音主题、`paplay` | 各发行版 / freedesktop 项目的许可 |

插件只通过命令行调用这些程序（播放的是使用者系统里已有的音频文件），属于独立程序之间的调用。

## 本项目

本插件以 **MIT** 许可发布，见 [LICENSE](LICENSE)。

---

## Feather Icons 许可证全文

```
The MIT License (MIT)

Copyright (c) 2013-2023 Cole Bemis

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
