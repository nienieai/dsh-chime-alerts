# 贡献指南

先谢谢你有兴趣改这个插件。下面是最少的约定，照着做能让评审快很多。

## 代码结构

| 文件 | 说什么 |
|---|---|
| `lib/index.js` | 静态安装入口（ESM），把宿主半挂到 Cordis |
| `lib/host.js` | 宿主半源码：事件检测、本地端点、系统音 / 系统通知、设置落盘 |
| `dynamic/host.body.js` | 由 `lib/host.js` 生成的可粘贴函数体（**勿手改**，`npm run body` 重建） |
| `lib/client.js` | 动态版客户端：整个 apply 函数体，经 `cordis_define` 的 `code.client` 粘贴 |
| `lib/client.web.js` | 静态版客户端：`ModuleLoader` 懒加载工厂，与动态版同一套页面与逻辑 |
| `tools/` | 测试、语法与一致性检查、生成物脚本、假 DOM / 假 React |
| `locale/` | 插件列表里的标题与简介（8 种语言） |
| `icon.svg` | 插件管理器卡片与详情页的图标（36×36、透明底、不自绘 tile） |
| `docs/` | 文档（实现细节见 [TECHNICAL.md](docs/TECHNICAL.md)） |

没有打包步骤：源码即产物。`dynamic/host.body.js` 与 `.chunks/*.txt` 是生成物，`npm run check` 会校验它们与源码同步，改完记得重建（见下）。

## 开发循环

```bash
git clone https://github.com/nienieai/dsh-chime-alerts.git
cd dsh-chime-alerts
git checkout dev
git pull
git checkout -b fix/my-change

npm run check                     # 语法 + 版本 + 生成物 + i18n 覆盖
node tools/test-client.mjs        # 改了 lib/client.js
node tools/test-client-web.mjs    # 改了 lib/client.web.js
node tools/test-host.mjs          # 改了 lib/host.js

dsh plugin --profile desktop add link:$(pwd)
```

- 改 `lib/client.js` / `lib/client.web.js`：**重启 DSH Host**（客户端包在 Host 启动时装载，只刷新页面不够）；
- 改 `lib/host.js`：先 `npm run body` 重建 `dynamic/host.body.js`，再重启 DSH Host；
- 改了上面任何源码，`npm run chunks` 重建 `.chunks/`（动态安装要粘贴的两段文本），否则 `npm run check` 会报 STALE。

手工冒烟清单（每次改动至少过一遍相关的）：

1. 设置 → 声音提醒：导航项显示铃铛，10 张事件卡都能切；
2. 总开关、网页响铃开关、每个事件的「关 / 响铃 / 通知」与通知等级；
3. 网页音试听出声；宿主开着时，宿主音试听与「测试通知」有声 / 有 toast；
4. 改一个音量或音色，刷新页面后仍在；
5. 工作区静音后标题旁出现琥珀斜杠铃铛，取消后消失；
6. 诊断行：界面语言、动态 / 静态版本号、工作区行数 / 匹配 / 显示计数正常；
7. 插件页里本插件显示琥珀铃铛（改过 `icon.svg` 时）。

## 分支与提交

| 分支 | 用途 |
|---|---|
| `main` | 只放已发布版本（带 annotated tag），同时也是默认分支 |
| `dev` | 日常开发线，所有改动先到这里 |

流程：从 `dev` 拉分支（`feat/…`、`fix/…`、`docs/…`）→ 推上去 → 对 `dev` 开 PR → 合并后删掉该分支。维护者也走这条路。

**注意 base**：仓库默认分支是 `main`，GitHub 新建 PR 时 base 会默认选 `main`，要手动改成 `dev`。`main` 只接收发版的 `--no-ff` 合并。

- 提交信息用 `type(scope): subject`，例如 `fix(settings): keep the drawn menu inside the viewport`；
- 一个提交做一件事，文档与行为分开提交更好评审；
- 改用户可见行为时同步 `CHANGELOG.md`（写在当前未发布版本下）。

## 发版（维护者）

完整步骤见 [docs/TECHNICAL.md 第 10 节](docs/TECHNICAL.md#10-分支与发版流程)（改版本号 → 合 `dev` 到 `main` → 打 tag → 推 → `npm publish`）。两条经验写在这里备用：

- 核对线上版本看 `npm view dsh-chime-alerts dist-tags`。`npm view … version` 会把历史版本逐行列出来，不能用来判断当前发布的是哪个；
- 同一版本不能发两次——要补发只能提升版本号（或 72 小时内 unpublish）。

## 文档规则

- 用户向内容（README、INSTALL）写人话，不堆术语；实现细节放 `docs/TECHNICAL.md`。
- 界面文案支持 DSH 的 8 种语言：中文是源文、英文是字典键、其余语言查表、缺译回落英文。改文案要同时补 `MESSAGES` 里的 6 张表（`ja` / `es` / `fr` / `de` / `ru` / `pt`），`node tools/test-i18n.mjs` 会拦漏译。
- 插件列表里的标题与简介在 `locale/*.json` 的 `meta`，8 份都要改。
- 截图取自真实界面，工作区名称替换为示例名。
- 中文以外的界面文案由 AI Agent 翻译；发现用词不妥欢迎直接改或提 Issue。

## 许可证

提交代码即表示同意以 [MIT](LICENSE) 许可发布。引用第三方代码时，请在文档里补上来源与许可证。
