/**
 * dsh-chime-alerts — Client 半体（静态 Web 版，经典脚本 + 模块工厂）
 *
 * 以 window.__ModuleLoader__.load 注册的懒加载 CJS 工厂（与 dsh-plugin-notify-sound
 * 相同的社区验证形态）。与动态版（lib/client.js，经 harness 桥拉取宿主事件）不同，
 * 静态版没有 host.call 桥，改为直接订阅 DSH 客户端运行时快照自行检测：
 *
 *   1. sessions.list 快照：
 *      - running true→false 且 origin ≠ 'subagent' → complete（回合结束；快照无
 *        reason 字段，无法区分 interrupted，静态版将其并入 complete）
 *      - running true→false 且 origin === 'subagent' → subcomplete（按 parentId
 *        链归属到非子代理祖先，深度上限 4）
 *      - projectionValues.goal.phase 进入 'blocked' → goalblocked
 *   2. 快照已丢失信号、必须由宿主转发的六类：
 *      - 需要授权 / Agent 提问 / 计划评审：pendingInteraction 不在 SessionSummary
 *        内（由 dsh-client-ui-session 单独维护，只经 slot 的
 *        useSessionPendingInteraction prop 暴露）
 *      - 插件授权：完全不产生会话快照
 *      - 后台任务完成 / 失败：jobsBySession 自 DSH 0.1.7 起不在 SessionListState
 *        内（作业列表迁到独立的 jobs 快照，见 dsh-client-ui-jobs），旧的快照自检
 *        分支恒为空、静默失效，v0.5.8 移除
 *      这六类由**宿主半检测后经 /dsh-chime-alerts/events?after=N 增量下发**，
 *      浏览器轮询播放（见 pollHostEvents）。宿主只对这六类入队，其余走快照自检，
 *      不会双响。
 *
 * 配置持久化：浏览器 localStorage（键 dsh-chime-alerts-v1，与动态版同键，直接继承
 * 既有设置；hostBeep/hostSounds/hostMuted 等宿主侧字段在静态版不适用，被忽略）。
 * 自定义音频以 data URL 存入 localStorage（键 dsh-chime-alerts-v1-audiolib），
 * 替代动态版的宿主磁盘音频库。
 *
 * v0.5.4：宿主设置 HTTP 请求（/dsh-chime-alerts/sysget|sysset）加 8s 超时兜底，
 * 端点异常挂起时设置页不会被拖住。
 * v0.5.5：宿主蜂鸣开启时每个事件展开「宿主音」行（选宿主音 / 单独静音 / 宿主试听），
 * 与动态版 UI 对齐；设置页底部标注版本号便于确认页面是否已加载新代码。
 * v0.5.6：修复设置页重渲染 bug——useVersion 的 setState 闭包捕获初值（恒 setState(1)），
 * 第一次重渲染后 React 吞掉后续全部 bump：切换开关后 UI 不再响应（"卡住/切不动"根因）。
 * 改为函数式更新 setState(x => x + 1)（与动态版一致）。
 * v0.5.8：四类事件的检测路径改由宿主 /events 端点转发，修掉依赖
 *   SessionSummary.pendingInteraction 的失效检测。
 */
window.__ModuleLoader__.load({
  id: 'dsh-chime-alerts',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    var React = require('react')

    /* ---------------- 样式（一次注入，HMR 重载去重） ---------------- */
    var CSS = [
      ".snd-page{display:flex;flex-direction:column;gap:11px;font-size:13px;color:var(--dsw-alias-label-primary,#e7e9f0);padding-bottom:8px}",
      ".snd-grow{flex:1}",
      ".snd-hero{border:1.5px solid color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 20%,transparent);border-radius:13px;background:transparent;padding:11px 12px;display:flex;flex-direction:column;gap:9px}",
      ".snd-hero-top{display:flex;align-items:center;gap:10px}",
      ".snd-title{font-weight:700;font-size:13px}",
      ".snd-sub{font-size:11px;color:var(--dsw-alias-label-secondary,#9aa3b8)}",
      ".snd-chips{display:flex;gap:7px;flex-wrap:wrap}",
      ".snd-chip{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--dsw-alias-border-l2,rgba(120,132,160,.3));border-radius:999px;background:color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 4%,transparent);padding:4px 10px 4px 8px;font-size:11.5px;cursor:pointer;color:var(--dsw-alias-label-primary,#e7e9f0);font-family:inherit}",
      ".snd-chip-dot{width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-label-tertiary,#adb2b8);flex:none}",
      ".snd-chip-state{color:var(--dsw-alias-label-secondary,#9aa3b8);font-size:10.5px}",
      ".snd-chip.on{background:color-mix(in srgb,var(--dsw-alias-state-business-primary,#4d6bfe) 16%,transparent);border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary,#4d6bfe) 55%,transparent)}",
      ".snd-chip.on .snd-chip-dot{background:var(--dsw-alias-state-business-primary,#4d6bfe);box-shadow:0 0 0 3px color-mix(in srgb,var(--dsw-alias-state-business-primary,#4d6bfe) 18%,transparent)}",
      ".snd-chip.dis{opacity:.5;cursor:default}",
      ".snd-bulk{display:flex;gap:7px;flex-wrap:wrap;align-items:center}",
      ".snd-grp{border:1px solid var(--dsw-alias-border-l2,rgba(120,132,160,.3));border-radius:12px;overflow:hidden;background:transparent}",
      ".snd-grp-hd{display:flex;align-items:center;gap:7px;padding:7px 10px;cursor:pointer;user-select:none;background:color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 7%,transparent)}",
      ".snd-grp-caret{color:var(--dsw-alias-label-secondary,#9aa3b8);transition:transform .15s ease;display:inline-block;width:11px}",
      ".snd-grp.closed .snd-grp-caret{transform:rotate(-90deg)}",
      ".snd-grp-name{font-size:11.5px;font-weight:600}",
      ".snd-grp-count{font-size:10.5px;color:var(--dsw-alias-label-secondary,#9aa3b8);background:color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 11%,transparent);border-radius:999px;padding:0 6px}",
".snd-grp-note{font-size:11.5px;line-height:1.45;color:var(--dsw-alias-label-tertiary,#8b90a0);padding:4px 10px 0}",
      ".snd-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px;padding:9px}",
      "@media (max-width:680px){.snd-grid{grid-template-columns:1fr}}",
      ".snd-row{display:flex;flex-direction:column;gap:6px;border:1.5px solid color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 20%,transparent);border-radius:10px;background:transparent;padding:8px 9px}",
      ".snd-row.off{opacity:.6}",
      ".snd-row-hd{display:flex;align-items:center;gap:6px}",
      ".snd-row-name{font-weight:600;font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".snd-desc{font-size:10.5px;color:var(--dsw-alias-label-secondary,#9aa3b8);line-height:1.35;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;min-height:28px}",
      ".snd-row-bd{display:flex;align-items:center;gap:5px}",
      ".snd-badge{font-size:9.5px;padding:0 5px;border-radius:5px;background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#f59e0b) 16%,transparent);color:var(--dsw-alias-state-warn-label,#dd8629);border:1px solid color-mix(in srgb,var(--dsw-alias-state-warn-primary,#f59e0b) 35%,transparent);white-space:nowrap}",
      ".snd-switch{flex:none;display:flex;align-items:center;width:36px;height:20px;padding:3px;border:1px solid var(--dsw-alias-border-l2,rgba(120,132,160,.3));border-radius:999px;background:color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 18%,transparent);cursor:pointer;transition:background .15s ease,border-color .15s ease}",
      ".snd-knob{width:14px;height:14px;border-radius:50%;background:var(--dsw-alias-switch-thumb,#fff);box-shadow:0 1px 2px rgba(0,0,0,.28);transition:margin-left .16s ease}",
      ".snd-switch.on{background:var(--dsw-alias-state-business-primary,#4d6bfe);border-color:var(--dsw-alias-state-business-primary,#4d6bfe)}",
      ".snd-switch.on .snd-knob{margin-left:auto}",
      ".snd-switch.dis{opacity:.45;cursor:default}",
      ".snd-select-wrap{position:relative;display:inline-flex;flex:1;min-width:0}",
      ".snd-select{appearance:none;-webkit-appearance:none;width:100%;background:color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 4%,transparent);border:1px solid var(--dsw-alias-border-l2,rgba(120,132,160,.3));border-radius:7px;color:var(--dsw-alias-label-primary,#e7e9f0);font-size:11.5px;height:26px;padding:0 22px 0 7px;cursor:pointer;font-family:inherit}",
      ".snd-row-bd .snd-select-wrap{flex:1}",
      // 原生 select 的「弹出列表」由系统/UA 绘制，只改控件本身不够：
      // 真机上出现过白底白字 + 巨大浮层盖住整页。这里给弹出层显式配色并声明 color-scheme。
      ".snd-select{color-scheme:light}",
      "body[data-ds-dark-theme] .snd-select{color-scheme:dark}",
      ".snd-select option,.snd-select optgroup{background-color:var(--dsw-alias-bg-overlay,#2c2c2e);color:var(--dsw-alias-label-primary,#e7e9f0)}",
      ".snd-select-wrap::after{content:\"\";position:absolute;right:5px;top:50%;width:13px;height:13px;transform:translateY(-50%);background-color:var(--dsw-alias-label-secondary,#9aa3b8);-webkit-mask:url(\"data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20viewBox=%270%200%2024%2024%27%3E%3Cpath%20d=%27M7.41%208.59L12%2013.17l4.59-4.58L18%2010l-6%206-6-6z%27/%3E%3C/svg%3E\") center/contain no-repeat;mask:url(\"data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20viewBox=%270%200%2024%2024%27%3E%3Cpath%20d=%27M7.41%208.59L12%2013.17l4.59-4.58L18%2010l-6%206-6-6z%27/%3E%3C/svg%3E\") center/contain no-repeat;pointer-events:none}",
      ".snd-ib{width:27px;height:27px;padding:0;display:inline-flex;align-items:center;justify-content:center;border:1px solid var(--dsw-alias-border-l2,rgba(120,132,160,.3));border-radius:7px;background:color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 4%,transparent);color:var(--dsw-alias-label-secondary,#9aa3b8);cursor:pointer;flex:none;transition:background .12s ease,color .12s ease}",
      ".snd-ib:hover{color:var(--dsw-alias-label-primary,#e7e9f0);background:color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 11%,transparent)}",
      ".snd-ib svg{width:14px;height:14px;fill:currentColor}",
      ".snd-ib.play svg{width:17px;height:17px;transform:translateX(1px)}",
      ".snd-ib.off{color:var(--dsw-alias-state-warn-label,#dd8629);border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#f59e0b) 45%,transparent)}",
      ".snd-vol{display:flex;align-items:center;gap:6px;margin-top:2px}",
      ".snd-vol input[type=range]{flex:1;min-width:0;accent-color:var(--dsw-alias-state-business-primary,#4d6bfe)}",
      ".snd-vol-val{flex:none;width:30px;text-align:right;font-size:10.5px;color:var(--dsw-alias-label-secondary,#9aa3b8);font-variant-numeric:tabular-nums}",
      ".snd-hostrow{display:flex;align-items:center;gap:4px;padding-top:5px;border-top:1px dashed var(--dsw-alias-border-l2,rgba(120,132,160,.3))}",
      ".snd-host-label{font-size:10px;color:var(--dsw-alias-label-secondary,#9aa3b8);white-space:nowrap;flex:none}",
      ".snd-hostrow .snd-select{height:24px;font-size:11px}",
      ".snd-hostrow .snd-ib{width:24px;height:24px}",
      ".snd-hostrow .snd-ib svg{width:13px;height:13px}",
      ".snd-hostrow .snd-ib.play svg{width:15px;height:15px}",
      ".snd-btn{display:inline-flex;align-items:center;justify-content:center;height:27px;background:color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 4%,transparent);border:1px solid var(--dsw-alias-border-l2,rgba(120,132,160,.3));border-radius:7px;color:var(--dsw-alias-label-primary,#e7e9f0);font-size:11.5px;padding:0 9px;cursor:pointer;transition:background .12s ease;font-family:inherit;white-space:nowrap}",
      ".snd-btn:hover{background:color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 11%,transparent)}",
      ".snd-btn-mini{height:22px;padding:0 7px;font-size:10.5px;border-radius:6px}",
      ".snd-diag{border:1px solid var(--dsw-alias-border-l2,rgba(120,132,160,.3));border-radius:11px;background:color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 4%,transparent)}",
      ".snd-diag-hd{display:flex;align-items:center;gap:7px;padding:7px 10px;cursor:pointer;font-size:11.5px;color:var(--dsw-alias-label-secondary,#9aa3b8)}",
      ".snd-diag.closed .snd-grp-caret{transform:rotate(-90deg)}",
      ".snd-diag-bd{padding:0 10px 10px}",
      ".snd-kv{display:grid;grid-template-columns:96px 1fr;gap:3px 9px;font-size:11px;color:var(--dsw-alias-label-secondary,#9aa3b8)}",
      ".snd-kv-k{color:var(--dsw-alias-label-secondary,#9aa3b8)}",
      ".snd-kv-v{color:var(--dsw-alias-label-primary,#e7e9f0)}",
      ".snd-note{font-size:11px;color:var(--dsw-alias-label-secondary,#9aa3b8);line-height:1.5}",
      ".snd-ws-marks{position:fixed;inset:0;pointer-events:none;z-index:2147482000}",
      ".snd-ws-mark{position:absolute;display:inline-flex;align-items:center;justify-content:center;width:15px;height:15px;color:var(--dsw-alias-state-warn-label,#dd8629);pointer-events:none}",
      ".snd-ws-mark svg{width:14px;height:14px;fill:currentColor;display:block}",
      ".snd-tip{position:fixed;z-index:2147483000;max-width:240px;background:var(--dsw-alias-tooltip-bg,#2c2c2e);color:var(--dsw-alias-label-primary-foreground,#fff);border-radius:6px;padding:4px 8px;font-size:11px;line-height:1.4;box-shadow:0 6px 18px rgba(0,0,0,.35);pointer-events:none;opacity:0;transform:translateY(2px);transition:opacity .12s ease,transform .12s ease;white-space:nowrap;font-family:inherit}",
      ".snd-tip.on{opacity:1;transform:none}",
      '.YDXeBa_projectRow.snd-keep-open.snd-keep-open .YDXeBa_rowActions{display:inline-flex}',
      // 设置导航项图标：由 syncNavIcon() 给行打上 data-chime-nav，图标用描边铃铛遮罩画出来。
      // 旧实现按 `.VOzbGW_navCell:nth-child(5)` 定位（外壳混淆类名 + 序号），外壳一改就整条失效，
      // 页面上只剩默认齿轮且毫无报错——见 README「已知限制」。
      '[data-chime-nav]{display:flex;align-items:center;gap:8px}',
      '[data-chime-nav] > svg{display:none}',
      '[data-chime-nav]::before{content:"";width:16px;height:16px;flex:none;background-color:currentColor;-webkit-mask:url("data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20viewBox=%270%200%2024%2024%27%20fill=%27none%27%20stroke=%27%23000%27%20stroke-width=%272%27%20stroke-linecap=%27round%27%20stroke-linejoin=%27round%27%3E%3Cpath%20d=%27M18%208A6%206%200%200%200%206%208c0%207-3%209-3%209h18s-3-2-3-9%27/%3E%3Cpath%20d=%27M13.73%2021a2%202%200%200%201-3.46%200%27/%3E%3C/svg%3E") center/contain no-repeat;mask:url("data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20viewBox=%270%200%2024%2024%27%20fill=%27none%27%20stroke=%27%23000%27%20stroke-width=%272%27%20stroke-linecap=%27round%27%20stroke-linejoin=%27round%27%3E%3Cpath%20d=%27M18%208A6%206%200%200%200%206%208c0%207-3%209-3%209h18s-3-2-3-9%27/%3E%3Cpath%20d=%27M13.73%2021a2%202%200%200%201-3.46%200%27/%3E%3C/svg%3E") center/contain no-repeat}',
      '/* v0.6.0 */',
      '.snd-page{gap:10px}',
      '.snd-hero{background:transparent;border-radius:13px}',
      '.snd-title{font-size:14px}',
      '.snd-sub{font-size:12px}',
      '.snd-chips{gap:7px}',
      '.snd-chip{padding:5px 12px 5px 11px;font-size:13px}',
      '.snd-chip-state{font-size:12px}',
      '.snd-chip.on{background:color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 11%,transparent);border-color:var(--dsw-alias-border-l2,rgba(120,132,160,.3))}',
      '.snd-chip.on .snd-chip-state{color:var(--dsw-alias-label-secondary,#9aa3b8)}',
      '.snd-chip.on .snd-chip-dot{background:#22c55e;box-shadow:0 0 0 3px color-mix(in srgb,#22c55e 16%,transparent)}',
      '.snd-switch{width:36px;height:20px;padding:3px;border:0;background:color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 18%,transparent)}',
      '.snd-switch.on{background:var(--dsw-alias-label-primary,#e7e9f0);border:0}',
      '.snd-knob{width:14px;height:14px;background:#fff;box-shadow:none}',
      'body[data-ds-dark-theme] .snd-switch .snd-knob,html[data-ds-dark-theme] .snd-switch .snd-knob{background:#adb2b8}',
      'body[data-ds-dark-theme] .snd-switch.on .snd-knob,html[data-ds-dark-theme] .snd-switch.on .snd-knob{background:#151517}',
      '.snd-grid{grid-template-columns:1fr;gap:8px;padding:9px}',
      '.snd-row{padding:8px 9px;gap:6px}',
      '.snd-row-name{font-size:14px}',
      '.snd-desc{font-size:12.5px;min-height:0;-webkit-line-clamp:3}',
      '.snd-line{display:flex;align-items:center;gap:10px;min-height:30px;font-size:13px;color:var(--dsw-alias-label-secondary,#9aa3b8)}',
      '.snd-lbl{flex:none;white-space:nowrap}',
      '.snd-ctl{display:flex;align-items:center;gap:7px;margin-left:auto;flex:none;min-width:0}',
      '.snd-ctl .snd-select-wrap{width:238px;flex:none}',
      '.snd-ctl .snd-vol{width:238px;margin:0}',
      // 通知行的附加说明（Windows 杀软提示）与开启宿主提醒的确认弹窗
      '.snd-detail{display:flex;flex-direction:column;gap:4px}',
      '.snd-dedupe{display:flex;align-items:center;gap:8px;font-size:11.5px;line-height:1.5;color:var(--dsw-alias-label-secondary,#9aa3b8)}',
      '.snd-dedupe-lbl{flex:none;font-weight:600;color:var(--dsw-alias-label-primary,#e7e9f0)}',
      '.snd-dedupe-hint{min-width:0;color:var(--dsw-alias-label-tertiary,#8b90a0)}',
      '.snd-hint{font-size:11.5px;line-height:1.5;color:var(--dsw-alias-label-tertiary,#8b90a0)}',
      '.snd-modal{position:fixed;inset:0;z-index:10000;display:flex;align-items:center;justify-content:center;padding:24px;background:rgba(0,0,0,.45)}',
      '.snd-modal-card{width:min(430px,100%);box-sizing:border-box;border:1px solid var(--dsw-alias-border-l2,rgba(120,132,160,.28));border-radius:13px;background:var(--dsw-alias-bg-overlay,#2c2c2e);padding:16px 16px 12px;display:flex;flex-direction:column;gap:10px;box-shadow:0 12px 32px rgba(0,0,0,.35)}',
      '.snd-modal-title{font-size:14px;font-weight:600;color:var(--dsw-alias-label-primary,#e7e9f0)}',
      '.snd-modal-body{display:flex;flex-direction:column;gap:6px;font-size:12px;line-height:1.6;color:var(--dsw-alias-label-secondary,#a9adba)}',
      '.snd-modal-acts{display:flex;justify-content:flex-end;gap:8px;margin-top:2px}',
      '.snd-btn-accent{background:color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 14%,transparent);color:var(--dsw-alias-label-primary,#e7e9f0);font-weight:600}',
      '.snd-btn-accent:hover{background:color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 20%,transparent)}',
      '.snd-select{height:30px;font-size:13px;border-radius:8px;padding:0 26px 0 10px}',
      '.snd-select-wrap::after{right:8px}',
      '.snd-ib{width:30px;height:30px;border-radius:8px}',
      '.snd-ib svg{width:17px;height:17px}',
      '.snd-ib.play svg{width:17px;height:17px}',
      '.snd-vol{gap:8px}',
      '.snd-vol input[type=range]{height:4px;accent-color:var(--dsw-alias-label-primary,#e7e9f0);cursor:pointer}',
      '.snd-vol-val{width:32px;font-size:12px}',
      '.snd-hostwrap{display:flex;flex-direction:column;gap:6px;padding-top:6px;border-top:1px dashed var(--dsw-alias-border-l2,rgba(120,132,160,.3))}',
      '.snd-seg{display:inline-flex;height:30px;border:1px solid var(--dsw-alias-border-l2,rgba(120,132,160,.3));border-radius:8px;overflow:hidden;background:color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 4%,transparent)}',
      '.snd-seg-btn{display:inline-flex;align-items:center;border:0;background:transparent;color:var(--dsw-alias-label-secondary,#9aa3b8);font-size:13px;padding:0 13px;cursor:pointer;font-family:inherit;transition:background .12s ease}',
      '.snd-seg-btn+.snd-seg-btn{border-left:1px solid var(--dsw-alias-border-l2,rgba(120,132,160,.3))}',
      '.snd-seg-btn:hover{background:color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 11%,transparent)}',
      '.snd-seg-btn.on{background:color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 11%,transparent);color:var(--dsw-alias-label-primary,#e7e9f0)}',
      '.snd-seg-btn.on:hover{background:color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 16%,transparent)}',
      '.snd-switch:hover{background:color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 26%,transparent)}',
      '.snd-switch.on:hover{background:color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 88%,transparent)}',
      '.snd-foot{display:grid;grid-template-columns:56px 1fr;gap:5px 12px;font-size:12.5px;color:var(--dsw-alias-label-secondary,#9aa3b8);border-top:1px solid var(--dsw-alias-border-l1,rgba(120,132,160,.18));padding-top:8px;line-height:1.5}',
      '.snd-foot b{color:var(--dsw-alias-label-primary,#e7e9f0);font-weight:600}',
      // v0.6.2 外观：跟 tts 设置页同一套 DSH 规格（结构不动，只换皮）
      '.snd-grp{border:.5px solid var(--dsw-alias-border-l4,rgba(255,255,255,.16));border-radius:12px;background:var(--dsw-alias-bg-layer-2,#1f1f1f);overflow:hidden}',
      '.snd-grp-hd{padding:10px 12px;background:transparent;border-bottom:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.12))}',
      '.snd-grp-name{font-size:14px;line-height:22px;font-weight:400;color:var(--dsw-alias-label-primary,#f2f3f5)}',
      '.snd-grp-count{font-size:11px;line-height:18px;padding:0 8px;border-radius:999px;corner-shape:round;background:var(--dsw-alias-bg-layer-3,#262626);color:var(--dsw-alias-label-secondary,#9aa0a6)}',
      '.snd-grp-note{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary,#9aa0a6);padding:8px 12px 0}',
      '.snd-grid{gap:8px;padding:8px 12px 12px}',
      '.snd-row{border:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.12));border-radius:10px;background:var(--dsw-alias-bg-layer-1,#141414);padding:10px 12px;gap:6px}',
      '.snd-row.off{opacity:.65}',
      '.snd-row-name{font-size:14px;line-height:22px;font-weight:400}',
      '.snd-desc{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary,#9aa0a6);min-height:0;-webkit-line-clamp:3}',
      '.snd-line{min-height:32px;font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary,#9aa0a6)}',
      '.snd-hostwrap{border-top:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.12))}',
      '.snd-switch{width:36px;height:20px;padding:2px;border:0;border-radius:999px;corner-shape:round;background:var(--dsw-alias-border-l3,#ffffff29)}',
      '.snd-switch.on{background:var(--dsw-alias-brand-primary,#f2f3f5)}',
      '.snd-switch:hover{background:var(--dsw-alias-border-l3,#ffffff29)}',
      '.snd-switch.on:hover{background:var(--dsw-alias-brand-primary,#f2f3f5)}',
      '.snd-knob{width:16px;height:16px;border-radius:50%;corner-shape:round;background:var(--dsw-alias-label-primary-foreground,#1a1a1a);box-shadow:none;transition:margin-left .12s ease}',
      '.snd-switch:not(.on) .snd-knob{background:var(--dsw-alias-switch-thumb,#9aa0a6)}',
      '.snd-select-wrap{position:relative;display:inline-flex;flex:0 0 auto;min-width:120px;max-width:360px;vertical-align:top}',
      '.snd-select-wrap::after{display:none}',
      '.snd-select-native{position:absolute;left:0;top:0;width:1px;height:1px;margin:0;padding:0;border:0;opacity:0;pointer-events:none;overflow:hidden;clip:rect(0 0 0 0)}',
      '.snd-select{box-sizing:border-box;display:inline-flex;align-items:center;gap:6px;width:100%;max-width:100%;height:32px;margin:0;padding:0 8px 0 10px;border:0;border-radius:var(--dsw-radius-md,12px);background:var(--dsw-alias-bg-layer-3,#262626);color:var(--dsw-alias-label-primary,#f2f3f5);font-family:inherit;font-size:13px;line-height:20px;text-align:left;cursor:pointer;outline:none;appearance:none;-webkit-appearance:none}',
      '.snd-select:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,#ffffff14)}',
      '.snd-select:focus-visible{box-shadow:0 0 0 2px var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary,#4d6bfe))}',
      '.snd-select:disabled{opacity:.6;cursor:default}',
      '.snd-select-label{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.snd-select-chev{flex:0 0 auto;display:inline-flex;color:var(--dsw-alias-label-caption,#81858c);transition:transform 120ms ease}',
      '.snd-select[aria-expanded=true] .snd-select-chev{transform:rotate(180deg)}',
      '.snd-hostrow .snd-select,.snd-hostrow .snd-select-wrap{height:auto;width:auto}',
      '.snd-menu{position:fixed;z-index:2147483000;box-sizing:border-box;display:flex;flex-direction:column;padding:4px;overflow-y:auto;border-radius:var(--dsw-radius-lg,16px);background:var(--dsw-menu-surface-fill,var(--dsw-alias-bg-layer-3,#262626));backdrop-filter:var(--dsw-menu-backdrop-filter,none);box-shadow:var(--dsw-elevation-prominent,0 10px 30px rgba(0,0,0,.45))}',
      '.snd-opt{box-sizing:border-box;display:flex;align-items:center;gap:6px;min-height:34px;padding:6px 8px;border-radius:var(--dsw-radius-md,12px);background:transparent;color:var(--dsw-alias-label-primary,#f2f3f5);font-size:13px;line-height:20px;text-align:left;cursor:pointer}',
      '.snd-opt[data-active=true]{background:var(--dsw-alias-interactive-bg-hover,#ffffff14)}',
      '.snd-opt[aria-disabled=true]{opacity:.4;cursor:not-allowed}',
      '.snd-opt-label{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.snd-opt-check{flex:0 0 auto;display:inline-flex;color:var(--dsw-alias-label-primary,#f2f3f5);visibility:hidden}',
      '.snd-opt[aria-selected=true] .snd-opt-check{visibility:visible}',
      '.snd-seg{display:inline-flex;height:32px;padding:2px;gap:2px;border:0;border-radius:var(--dsw-radius-md,12px);background:var(--dsw-alias-bg-layer-3,#262626);overflow:visible}',
      '.snd-seg-btn{display:inline-flex;align-items:center;border:0;border-radius:var(--dsw-radius-sm,8px);background:transparent;color:var(--dsw-alias-label-secondary,#9aa0a6);font-size:13px;line-height:20px;padding:0 12px;cursor:pointer;font-family:inherit}',
      '.snd-seg-btn+.snd-seg-btn{border-left:0}',
      '.snd-seg-btn:hover{background:var(--dsw-alias-interactive-bg-hover,#ffffff14);color:var(--dsw-alias-label-primary,#f2f3f5)}',
      '.snd-seg-btn.on{background:var(--dsw-alias-bg-layer-1,#141414);color:var(--dsw-alias-label-primary,#f2f3f5);box-shadow:var(--dsw-elevation-soft,0 1px 2px rgba(0,0,0,.35))}',
      '.snd-seg-btn.on:hover{background:var(--dsw-alias-bg-layer-1,#141414)}',
      '.snd-vol input[type=range]{flex:1;min-width:0;box-sizing:border-box;height:18px;margin:0;padding:0;appearance:none;-webkit-appearance:none;outline:none;cursor:pointer;background:linear-gradient(var(--dsw-alias-border-l2,rgba(255,255,255,.12)),var(--dsw-alias-border-l2,rgba(255,255,255,.12))) center/100% 4px no-repeat}',
      '.snd-vol input[type=range]::-webkit-slider-runnable-track{height:4px;background:transparent}',
      '.snd-vol input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;box-sizing:border-box;width:14px;height:14px;margin-top:-5px;border:2px solid var(--dsw-alias-bg-layer-1,#141414);border-radius:50%;corner-shape:round;background:var(--dsw-alias-state-business-primary,#4d6bfe)}',
      '.snd-vol input[type=range]::-moz-range-track{height:4px;background:transparent}',
      '.snd-vol input[type=range]::-moz-range-thumb{box-sizing:border-box;width:14px;height:14px;border:2px solid var(--dsw-alias-bg-layer-1,#141414);border-radius:50%;corner-shape:round;background:var(--dsw-alias-state-business-primary,#4d6bfe)}',
      '.snd-vol-val{width:36px;font-size:12px;color:var(--dsw-alias-label-secondary,#9aa0a6)}',
      '.snd-btn{height:32px;border:0;border-radius:var(--dsw-radius-md,12px);background:var(--dsw-alias-bg-layer-3,#262626);color:var(--dsw-alias-label-primary,#f2f3f5);font-size:13px;padding:0 12px}',
      '.snd-btn:hover{background:var(--dsw-alias-interactive-bg-hover,#ffffff14)}',
      '.snd-btn-mini{height:26px;padding:0 9px;font-size:12px;border-radius:var(--dsw-radius-sm,8px)}',
      '.snd-ib{width:32px;height:32px;border:0;border-radius:var(--dsw-radius-md,12px);background:transparent;color:var(--dsw-alias-label-secondary,#9aa0a6)}',
      '.snd-ib:hover{background:var(--dsw-alias-interactive-bg-hover,#ffffff14);color:var(--dsw-alias-label-primary,#f2f3f5)}',
      '.snd-badge{border-radius:999px;corner-shape:round;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.12));background:var(--dsw-alias-bg-layer-3,#262626);color:var(--dsw-alias-label-secondary,#9aa0a6);font-size:11px;line-height:18px;padding:0 8px}',
      '.snd-chip{border-radius:999px;corner-shape:round;border:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.12));background:var(--dsw-alias-bg-layer-1,#141414)}',
      '.snd-chip.on{border-color:transparent;background:var(--dsw-alias-interactive-bg-hover,#ffffff14)}',
      '.snd-foot{border-top:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.12));font-size:12px;line-height:18px}',
      '.snd-tip{border-radius:var(--dsw-radius-sm,8px);background:var(--dsw-alias-tooltip-bg,#2c2c2e);color:var(--dsw-alias-tooltip-label,#fff);font-size:13px;line-height:20px;padding:3px 7px;box-shadow:none}',
      '.snd-modal-card{border:0;border-radius:var(--dsw-radius-xl,20px);background:var(--dsw-alias-bg-layer-2,#1f1f1f);box-shadow:var(--dsw-elevation-prominent,0 10px 30px rgba(0,0,0,.45))}',
      '.snd-btn-accent{background:var(--dsw-alias-brand-primary,#f2f3f5);color:var(--dsw-alias-label-primary-foreground,#1a1a1a);font-weight:600}',
      '.snd-btn-accent:hover{background:var(--dsw-alias-brand-primary,#f2f3f5);opacity:.9}',
    ].join('\n')
    var cssTagId = 'dsh-chime-alerts/style'
    if (typeof document !== 'undefined' && document.querySelector('style[data-plugin-css="' + cssTagId + '"]') === null) {
      var styleTag = document.createElement('style')
      styleTag.dataset.plugin = 'dsh-chime-alerts'
      styleTag.dataset.pluginCss = cssTagId
      styleTag.textContent = CSS
      document.head.appendChild(styleTag)
    }

    // ---- i18n：支持 DSH 的 8 种界面语言（与 dsh-tts-studio 同一套做法）----
    var LOCALES = ['zh', 'en', 'ja', 'es', 'fr', 'de', 'ru', 'pt']
    function langTag(raw) {
      var base = String(raw === undefined || raw === null ? '' : raw).toLowerCase().split(/[-_]/)[0]
      return LOCALES.indexOf(base) >= 0 ? base : 'en'
    }
    var navLang = (typeof navigator !== 'undefined' && navigator.language) ? String(navigator.language) : 'zh'
    var LANG = langTag(navLang)
    // v0.5.10：语言以 DSH locale 服务为准（navigator.language 在「英文界面 + 中文系统」下会误判）
    var localeSvc = null
    function syncLang() {
      try {
        if (localeSvc === null) return
        var snap = localeSvc.getLocale()
        if (snap !== null && snap !== undefined && typeof snap.active === 'string') {
          LANG = langTag(snap.active)
        }
      } catch (err) {}
    }
    // 与 dsh-tts-studio 相同：中文为源文、英文为字典键，缺译回落英文。
    const MESSAGES = {
      ja: {
        ' (master off)': ' (マスターオフ)',
        ' events will alert': ' 件のイベントでアラートが鳴ります',
        ' matched / ': ' 件一致 / ',
        ' rows / ': ' 行 / ',
        ' shown': ' 件表示',
        ' · Sound alert': ' · サウンドアラート',
        'Abrupt · sudden stop': 'Abrupt · 突然の停止',
        'All off': 'すべてオフ',
        'All on': 'すべてオン',
        'Ask · rising pair': 'Ask · 上昇する2音',
        'Background': 'Background',
        'Basso': 'Basso',
        'Beep': 'ビープ',
        'Bell': 'Bell',
        'Blow': 'Blow',
        'Browser sound': 'ブラウザのサウンド',
        'Calendar Notify': 'Calendar Notify',
        'Cancel': 'キャンセル',
        'Channels': 'チャンネル',
        'Chimes': 'Chimes',
        'Collapse': '折りたたむ',
        'Complete': '完了',
        'Could not save to browser storage (quota?): ': 'ブラウザのストレージに保存できませんでした（容量不足？）： ',
        'Critical Stop': 'Critical Stop',
        'Custom sound · ': 'カスタムサウンド · ',
        'Custom sound…': 'カスタムサウンド…',
        'Default': 'デフォルト',
        'Diagnostics': '診断',
        'Ding': 'Ding',
        'Doorbell · quick chime': 'Doorbell · 短いチャイム',
        'Doorbell · slow chime': 'Doorbell · ゆっくりしたチャイム',
        'Dynamic build': '動的ビルド',
        'Dynamic build v0.6.2': '動的ビルド v0.6.2',
        'Email Notify': 'Email Notify',
        'Enable': '有効化',
        'Enable host alerts?': 'ホストのアラートを有効にしますか？',
        'Error': 'エラー',
        'Events seen': '受信イベント',
        'Every event starts at Off (host only; browser sound is unaffected); pick Beep or Notify afterwards.': '各イベントはオフから始まります（ホストのみ。ブラウザのサウンドは影響を受けません）。その後でビープか通知を選んでください。',
        'Exclamation': 'Exclamation',
        'Expand': '展開',
        'Failed to save audio locally (no-fs)': '音声をローカルに保存できませんでした（no-fs）',
        'Fall · quiet descent': 'Fall · 静かな下降',
        'Foreground': 'Foreground',
        'Frog': 'Frog',
        'Glass': 'Glass',
        'Hardware Insert': 'Hardware Insert',
        'Hardware Remove': 'Hardware Remove',
        'Hero': 'Hero',
        'Host alert': 'ホストのアラート',
        'Host alert settings live on host disk; custom audio in the browser (≤3MB).': 'ホストのアラート設定はホストのディスクに保存され、カスタム音声はブラウザ側に保存されます（3MB以下）。',
        'Host beep': 'ホストのビープ',
        'Host boot': 'ホスト起動',
        'Host capability': 'ホストの機能',
        'Host endpoint': 'ホストのエンドポイント',
        'Host sound': 'ホストのサウンド',
        'Human action needed': '対応が必要',
        'If you would rather not, use Beep only: it just plays a sound and never touches system notifications.': '避けたい場合はビープのみを使ってください。ビープは音を鳴らすだけで、システム通知には一切触れません。',
        'Important': '重要',
        'Information': 'Information',
        'Language': '言語',
        'Level': 'レベル',
        'Local storage: ': 'ローカルストレージ： ',
        'Login': 'Login',
        'Logoff': 'Logoff',
        'Logon': 'Logon',
        'Message': 'Message',
        'Muted': 'ミュート',
        'Muted workspaces stay silent; their sidebar rows show a mark.': 'ミュートしたワークスペースは無音のまま、サイドバーの行にマークが付きます。',
        'No double alert': '二重アラートなし',
        'Normal': '通常',
        'Notification permission': '通知の許可',
        'Notify': '通知',
        'Notify goes through the OS notification interface and may be blocked by security software. Allow it once if you trust this plugin.': '通知はOSの通知インターフェースを経由するため、セキュリティソフトにブロックされることがあります。このプラグインを信頼する場合は一度許可してください。',
        'Off': 'オフ',
        'On': 'オン',
        'Other notifications': 'その他の通知',
        'Per event': 'イベントごと',
        'Pick one; beep or notify hands the event to the host. The browser still plays by default — enable dedupe to keep only the host one': 'どちらか1つを選んでください。ビープか通知を選ぶと、イベントはホストに渡されます。ブラウザは既定でも再生されるため、ホスト側だけ残すには重複排除を有効にしてください',
        'Ping': 'Ping',
        'Pop': 'Pop',
        'Preview this browser sound': 'このブラウザのサウンドを試聴',
        'Preview this host sound': 'このホストのサウンドを試聴',
        'Primary notifications': '主要な通知',
        'Purr': 'Purr',
        'Question': 'Question',
        'Recycle': 'Recycle',
        'Reset': 'リセット',
        'Ringout': 'Ringout',
        'Ripple · quiet chime': 'Ripple · 静かなチャイム',
        'Security software may block system notifications; allow it once if you trust this plugin.': 'セキュリティソフトがシステム通知をブロックすることがあります。このプラグインを信頼する場合は一度許可してください。',
        'Send a test notification': 'テスト通知を送信',
        'Settings in the browser, audio on disk; with the page closed only host alerts fire.': '設定はブラウザに、音声はディスクに保存されます。ページを閉じているときは、ホストのアラートだけが鳴ります。',
        'Settled · descending close': 'Settled · 下降して終わる',
        'Silent': '無音',
        'Sosumi': 'Sosumi',
        'Sound Alerts': 'サウンドアラート',
        'Sound alerts': 'サウンドアラート',
        'Static build': '静的ビルド',
        'Static build v0.6.2': '静的ビルド v0.6.2',
        'Storage': 'ストレージ',
        'Stuck · low repeated tones': 'Stuck · 低い音の繰り返し',
        'Submarine': 'Submarine',
        'System Notify': 'System Notify',
        'Tap · single soft note': 'Tap · 単発のやわらかい音',
        'The card switch decides whether it alerts': 'カードのスイッチでアラートの有無が決まります',
        'This page is on another device, so nothing is deduplicated': 'このページは別のデバイスにあるため、重複排除は行われません',
        'This page runs on the host machine — turning it on keeps only the host alert': 'このページはホストマシン上で動作しているため、オンにするとホストのアラートだけが残ります',
        'This workspace is muted (turn it off in Settings → Sound alerts)': 'このワークスペースはミュートされています（設定 → サウンドアラートで解除してください）',
        'Tink': 'Tink',
        'Triumph · crescendo arpeggio': 'Triumph · クレッシェンドのアルペジオ',
        'Turn a channel off and it stops entirely': 'チャンネルをオフにすると完全に停止します',
        'UAC': 'UAC',
        'Volume': '音量',
        'Warning': 'Warning',
        'Web notifications': 'Web通知',
        'Windows Default': 'Windows Default',
        'Windows Ding': 'Windows Ding',
        'Workspace marks': 'ワークスペースのマーク',
        'Workspace mute': 'ワークスペースのミュート',
        'Workspace “': 'ワークスペース「',
        'available': '利用可',
        'beep available': 'ビープ利用可',
        'beep unavailable': 'ビープ利用不可',
        'bound': 'バインド済み',
        'connected /events': '接続済み /events',
        'unavailable': '利用不可',
        'unbound': '未バインド',
        'unknown': '不明',
        '”: ': '」： ',
      },
      es: {
        ' (master off)': ' (maestro desactivado)',
        ' events will alert': ' eventos alertarán',
        ' matched / ': ' coincidencias / ',
        ' rows / ': ' filas / ',
        ' shown': ' mostradas',
        ' · Sound alert': ' · Alerta sonora',
        'Abrupt · sudden stop': 'Abrupt · parada súbita',
        'All off': 'Desactivar todo',
        'All on': 'Activar todo',
        'Ask · rising pair': 'Ask · par ascendente',
        'Background': 'Segundo plano',
        'Basso': 'Basso',
        'Beep': 'Beep',
        'Bell': 'Bell',
        'Blow': 'Blow',
        'Browser sound': 'Sonido del navegador',
        'Calendar Notify': 'Calendar Notify',
        'Cancel': 'Cancelar',
        'Channels': 'Canales',
        'Chimes': 'Chimes',
        'Collapse': 'Contraer',
        'Complete': 'Complete',
        'Could not save to browser storage (quota?): ': 'No se pudo guardar en el almacenamiento del navegador (¿cuota?): ',
        'Critical Stop': 'Critical Stop',
        'Custom sound · ': 'Sonido personalizado · ',
        'Custom sound…': 'Sonido personalizado…',
        'Default': 'Predeterminado',
        'Diagnostics': 'Diagnóstico',
        'Ding': 'Ding',
        'Doorbell · quick chime': 'Doorbell · repique rápido',
        'Doorbell · slow chime': 'Doorbell · repique lento',
        'Dynamic build': 'Compilación dinámica',
        'Dynamic build v0.6.2': 'Compilación dinámica v0.6.2',
        'Email Notify': 'Email Notify',
        'Enable': 'Activar',
        'Enable host alerts?': '¿Activar las alertas del host?',
        'Error': 'Error',
        'Events seen': 'Eventos detectados',
        'Every event starts at Off (host only; browser sound is unaffected); pick Beep or Notify afterwards.': 'Cada evento empieza en Desactivado (solo el host; el sonido del navegador no se ve afectado); después se elige Beep o Notify.',
        'Exclamation': 'Exclamation',
        'Expand': 'Expandir',
        'Failed to save audio locally (no-fs)': 'No se pudo guardar el audio localmente (no-fs)',
        'Fall · quiet descent': 'Fall · descenso suave',
        'Foreground': 'Primer plano',
        'Frog': 'Frog',
        'Glass': 'Glass',
        'Hardware Insert': 'Hardware Insert',
        'Hardware Remove': 'Hardware Remove',
        'Hero': 'Hero',
        'Host alert': 'Alerta del host',
        'Host alert settings live on host disk; custom audio in the browser (≤3MB).': 'La configuración de las alertas del host se guarda en el disco del host; el audio personalizado, en el navegador (≤3MB).',
        'Host beep': 'Pitido del host',
        'Host boot': 'Arranque del host',
        'Host capability': 'Capacidad del host',
        'Host endpoint': 'Endpoint del host',
        'Host sound': 'Sonido del host',
        'Human action needed': 'Requiere acción humana',
        'If you would rather not, use Beep only: it just plays a sound and never touches system notifications.': 'Si se prefiere evitarlo, basta con usar Beep: solo reproduce un sonido y nunca toca las notificaciones del sistema.',
        'Important': 'Importante',
        'Information': 'Information',
        'Language': 'Idioma',
        'Level': 'Nivel',
        'Local storage: ': 'Almacenamiento local: ',
        'Login': 'Login',
        'Logoff': 'Logoff',
        'Logon': 'Logon',
        'Message': 'Message',
        'Muted': 'Silenciado',
        'Muted workspaces stay silent; their sidebar rows show a mark.': 'Los espacios de trabajo silenciados se mantienen en silencio; sus filas de la barra lateral muestran una marca.',
        'No double alert': 'Sin alerta duplicada',
        'Normal': 'Normal',
        'Notification permission': 'Permiso de notificaciones',
        'Notify': 'Notify',
        'Notify goes through the OS notification interface and may be blocked by security software. Allow it once if you trust this plugin.': 'Notify pasa por la interfaz de notificaciones del sistema operativo y el software de seguridad podría bloquearlo. Conviene permitirlo una vez si el plugin es de confianza.',
        'Off': 'Desactivado',
        'On': 'Activado',
        'Other notifications': 'Otras notificaciones',
        'Per event': 'Por evento',
        'Pick one; beep or notify hands the event to the host. The browser still plays by default — enable dedupe to keep only the host one': 'Hay que elegir una sola; beep o notify entregan el evento al host. El navegador sigue sonando de forma predeterminada; con la deduplicación activada solo queda la del host',
        'Ping': 'Ping',
        'Pop': 'Pop',
        'Preview this browser sound': 'Previsualizar este sonido del navegador',
        'Preview this host sound': 'Previsualizar este sonido del host',
        'Primary notifications': 'Notificaciones principales',
        'Purr': 'Purr',
        'Question': 'Question',
        'Recycle': 'Recycle',
        'Reset': 'Restablecer',
        'Ringout': 'Ringout',
        'Ripple · quiet chime': 'Ripple · repique suave',
        'Security software may block system notifications; allow it once if you trust this plugin.': 'El software de seguridad podría bloquear las notificaciones del sistema; conviene permitirlo una vez si el plugin es de confianza.',
        'Send a test notification': 'Enviar una notificación de prueba',
        'Settings in the browser, audio on disk; with the page closed only host alerts fire.': 'La configuración está en el navegador y el audio en el disco; con la página cerrada solo se activan las alertas del host.',
        'Settled · descending close': 'Settled · cierre descendente',
        'Silent': 'Sin sonido',
        'Sosumi': 'Sosumi',
        'Sound Alerts': 'Alertas sonoras',
        'Sound alerts': 'Alertas sonoras',
        'Static build': 'Compilación estática',
        'Static build v0.6.2': 'Compilación estática v0.6.2',
        'Storage': 'Almacenamiento',
        'Stuck · low repeated tones': 'Stuck · tonos graves repetidos',
        'Submarine': 'Submarine',
        'System Notify': 'System Notify',
        'Tap · single soft note': 'Tap · nota suave única',
        'The card switch decides whether it alerts': 'El interruptor de la tarjeta decide si alerta',
        'This page is on another device, so nothing is deduplicated': 'Esta página está en otro dispositivo, así que no se deduplica nada',
        'This page runs on the host machine — turning it on keeps only the host alert': 'Esta página se ejecuta en la máquina del host; al activarlo solo se conserva la alerta del host',
        'This workspace is muted (turn it off in Settings → Sound alerts)': 'Este espacio de trabajo está silenciado (se desactiva en Ajustes → Alertas sonoras)',
        'Tink': 'Tink',
        'Triumph · crescendo arpeggio': 'Triumph · arpegio en crescendo',
        'Turn a channel off and it stops entirely': 'Al desactivar un canal, deja de sonar por completo',
        'UAC': 'UAC',
        'Volume': 'Volumen',
        'Warning': 'Warning',
        'Web notifications': 'Notificaciones web',
        'Windows Default': 'Windows Default',
        'Windows Ding': 'Windows Ding',
        'Workspace marks': 'Marcas de espacios de trabajo',
        'Workspace mute': 'Silencio de espacios de trabajo',
        'Workspace “': 'Espacio de trabajo “',
        'available': 'disponible',
        'beep available': 'pitido disponible',
        'beep unavailable': 'pitido no disponible',
        'bound': 'vinculado',
        'connected /events': 'conectado a /events',
        'unavailable': 'no disponible',
        'unbound': 'sin vincular',
        'unknown': 'desconocido',
        '”: ': '”: ',
      },
      fr: {
        ' (master off)': ' (principal désactivé)',
        ' events will alert': ' événements déclencheront une alerte',
        ' matched / ': ' correspondants / ',
        ' rows / ': ' lignes / ',
        ' shown': ' affichés',
        ' · Sound alert': ' · Alerte sonore',
        'Abrupt · sudden stop': 'Abrupt · arrêt soudain',
        'All off': 'Tout désactiver',
        'All on': 'Tout activer',
        'Ask · rising pair': 'Ask · paire montante',
        'Background': 'Arrière-plan',
        'Basso': 'Basso',
        'Beep': 'Bip',
        'Bell': 'Bell',
        'Blow': 'Blow',
        'Browser sound': 'Son du navigateur',
        'Calendar Notify': 'Notification de calendrier',
        'Cancel': 'Annuler',
        'Channels': 'Canaux',
        'Chimes': 'Chimes',
        'Collapse': 'Réduire',
        'Complete': 'Terminé',
        'Could not save to browser storage (quota?): ': 'Impossible d\'enregistrer dans le stockage du navigateur (quota atteint ?) : ',
        'Critical Stop': 'Arrêt critique',
        'Custom sound · ': 'Son personnalisé · ',
        'Custom sound…': 'Son personnalisé…',
        'Default': 'Par défaut',
        'Diagnostics': 'Diagnostic',
        'Ding': 'Ding',
        'Doorbell · quick chime': 'Doorbell · carillon rapide',
        'Doorbell · slow chime': 'Doorbell · carillon lent',
        'Dynamic build': 'Build dynamique',
        'Dynamic build v0.6.2': 'Build dynamique v0.6.2',
        'Email Notify': 'Notification d\'e-mail',
        'Enable': 'Activer',
        'Enable host alerts?': 'Activer les alertes de l\'hôte ?',
        'Error': 'Erreur',
        'Events seen': 'Événements détectés',
        'Every event starts at Off (host only; browser sound is unaffected); pick Beep or Notify afterwards.': 'Chaque événement démarre sur Désactivé (hôte uniquement ; le son du navigateur n\'est pas concerné) ; choisissez ensuite Bip ou Notifier.',
        'Exclamation': 'Exclamation',
        'Expand': 'Développer',
        'Failed to save audio locally (no-fs)': 'Impossible d\'enregistrer l\'audio localement (no-fs)',
        'Fall · quiet descent': 'Fall · descente douce',
        'Foreground': 'Premier plan',
        'Frog': 'Frog',
        'Glass': 'Glass',
        'Hardware Insert': 'Insertion de matériel',
        'Hardware Remove': 'Retrait de matériel',
        'Hero': 'Hero',
        'Host alert': 'Alerte de l\'hôte',
        'Host alert settings live on host disk; custom audio in the browser (≤3MB).': 'Les réglages des alertes de l\'hôte résident sur le disque de l\'hôte ; l\'audio personnalisé reste dans le navigateur (≤3 Mo).',
        'Host beep': 'Bip de l\'hôte',
        'Host boot': 'Démarrage de l\'hôte',
        'Host capability': 'Capacité de l\'hôte',
        'Host endpoint': 'Point de terminaison de l\'hôte',
        'Host sound': 'Son de l\'hôte',
        'Human action needed': 'Action humaine requise',
        'If you would rather not, use Beep only: it just plays a sound and never touches system notifications.': 'Si vous préférez éviter, utilisez uniquement Bip : il joue simplement un son et ne touche jamais aux notifications système.',
        'Important': 'Important',
        'Information': 'Information',
        'Language': 'Langue',
        'Level': 'Niveau',
        'Local storage: ': 'Stockage local : ',
        'Login': 'Connexion',
        'Logoff': 'Fermeture de session',
        'Logon': 'Ouverture de session',
        'Message': 'Message',
        'Muted': 'Muet',
        'Muted workspaces stay silent; their sidebar rows show a mark.': 'Les espaces de travail muets restent silencieux ; une marque apparaît sur leur ligne dans la barre latérale.',
        'No double alert': 'Pas de double alerte',
        'Normal': 'Normal',
        'Notification permission': 'Autorisation de notification',
        'Notify': 'Notifier',
        'Notify goes through the OS notification interface and may be blocked by security software. Allow it once if you trust this plugin.': 'Notifier passe par l\'interface de notification du système et peut être bloqué par un logiciel de sécurité. Autorisez-le une fois si vous faites confiance à ce plugin.',
        'Off': 'Désactivé',
        'On': 'Activé',
        'Other notifications': 'Autres notifications',
        'Per event': 'Par événement',
        'Pick one; beep or notify hands the event to the host. The browser still plays by default — enable dedupe to keep only the host one': 'Choisissez-en un ; bip ou notifier confie l\'événement à l\'hôte. Le navigateur joue toujours par défaut — activez la déduplication pour ne garder que celui de l\'hôte',
        'Ping': 'Ping',
        'Pop': 'Pop',
        'Preview this browser sound': 'Prévisualiser ce son du navigateur',
        'Preview this host sound': 'Prévisualiser ce son de l\'hôte',
        'Primary notifications': 'Notifications principales',
        'Purr': 'Purr',
        'Question': 'Question',
        'Recycle': 'Corbeille',
        'Reset': 'Réinitialiser',
        'Ringout': 'Ringout',
        'Ripple · quiet chime': 'Ripple · carillon discret',
        'Security software may block system notifications; allow it once if you trust this plugin.': 'Un logiciel de sécurité peut bloquer les notifications système ; autorisez-les une fois si vous faites confiance à ce plugin.',
        'Send a test notification': 'Envoyer une notification de test',
        'Settings in the browser, audio on disk; with the page closed only host alerts fire.': 'Réglages dans le navigateur, audio sur le disque ; page fermée, seules les alertes de l\'hôte se déclenchent.',
        'Settled · descending close': 'Settled · conclusion descendante',
        'Silent': 'Silencieux',
        'Sosumi': 'Sosumi',
        'Sound Alerts': 'Alertes sonores',
        'Sound alerts': 'Alertes sonores',
        'Static build': 'Build statique',
        'Static build v0.6.2': 'Build statique v0.6.2',
        'Storage': 'Stockage',
        'Stuck · low repeated tones': 'Stuck · notes graves répétées',
        'Submarine': 'Submarine',
        'System Notify': 'Notification système',
        'Tap · single soft note': 'Tap · note douce unique',
        'The card switch decides whether it alerts': 'L\'interrupteur de la carte décide si l\'alerte se déclenche',
        'This page is on another device, so nothing is deduplicated': 'Cette page est sur un autre appareil, donc rien n\'est dédupliqué',
        'This page runs on the host machine — turning it on keeps only the host alert': 'Cette page s\'exécute sur la machine hôte — l\'activer ne conserve que l\'alerte de l\'hôte',
        'This workspace is muted (turn it off in Settings → Sound alerts)': 'Cet espace de travail est muet (désactivez-le dans Réglages → Alertes sonores)',
        'Tink': 'Tink',
        'Triumph · crescendo arpeggio': 'Triumph · arpège en crescendo',
        'Turn a channel off and it stops entirely': 'Désactivez un canal et il s\'arrête complètement',
        'UAC': 'UAC',
        'Volume': 'Volume',
        'Warning': 'Avertissement',
        'Web notifications': 'Notifications web',
        'Windows Default': 'Windows Default',
        'Windows Ding': 'Windows Ding',
        'Workspace marks': 'Marques d\'espace de travail',
        'Workspace mute': 'Sourdine des espaces de travail',
        'Workspace “': 'Espace de travail « ',
        'available': 'disponible',
        'beep available': 'bip disponible',
        'beep unavailable': 'bip indisponible',
        'bound': 'lié',
        'connected /events': 'connecté /events',
        'unavailable': 'indisponible',
        'unbound': 'non lié',
        'unknown': 'inconnu',
        '”: ': ' » : ',
      },
      de: {
        ' (master off)': ' (Hauptschalter aus)',
        ' events will alert': ' Ereignisse lösen einen Alarm aus',
        ' matched / ': ' Treffer / ',
        ' rows / ': ' Zeilen / ',
        ' shown': ' angezeigt',
        ' · Sound alert': ' · Klangalarm',
        'Abrupt · sudden stop': 'Abrupt · plötzlicher Stopp',
        'All off': 'Alle aus',
        'All on': 'Alle an',
        'Ask · rising pair': 'Ask · aufsteigendes Paar',
        'Background': 'Background',
        'Basso': 'Basso',
        'Beep': 'Beep',
        'Bell': 'Bell',
        'Blow': 'Blow',
        'Browser sound': 'Browser-Sound',
        'Calendar Notify': 'Calendar Notify',
        'Cancel': 'Abbrechen',
        'Channels': 'Kanäle',
        'Chimes': 'Chimes',
        'Collapse': 'Einklappen',
        'Complete': 'Complete',
        'Could not save to browser storage (quota?): ': 'Speichern im Browser-Speicher fehlgeschlagen (Kontingent?): ',
        'Critical Stop': 'Critical Stop',
        'Custom sound · ': 'Eigener Sound · ',
        'Custom sound…': 'Eigener Sound…',
        'Default': 'Standard',
        'Diagnostics': 'Diagnose',
        'Ding': 'Ding',
        'Doorbell · quick chime': 'Doorbell · kurzes Läuten',
        'Doorbell · slow chime': 'Doorbell · langsames Läuten',
        'Dynamic build': 'Dynamischer Build',
        'Dynamic build v0.6.2': 'Dynamischer Build v0.6.2',
        'Email Notify': 'Email Notify',
        'Enable': 'Aktivieren',
        'Enable host alerts?': 'Host-Alarme aktivieren?',
        'Error': 'Error',
        'Events seen': 'Gesehene Ereignisse',
        'Every event starts at Off (host only; browser sound is unaffected); pick Beep or Notify afterwards.': 'Jedes Ereignis startet auf Aus (nur Host; der Browser-Sound ist nicht betroffen); danach Beep oder Benachrichtigen wählen.',
        'Exclamation': 'Exclamation',
        'Expand': 'Ausklappen',
        'Failed to save audio locally (no-fs)': 'Audio lokal speichern fehlgeschlagen (no-fs)',
        'Fall · quiet descent': 'Fall · leiser Abstieg',
        'Foreground': 'Foreground',
        'Frog': 'Frog',
        'Glass': 'Glass',
        'Hardware Insert': 'Hardware Insert',
        'Hardware Remove': 'Hardware Remove',
        'Hero': 'Hero',
        'Host alert': 'Host-Alarm',
        'Host alert settings live on host disk; custom audio in the browser (≤3MB).': 'Host-Alarm-Einstellungen liegen auf der Host-Festplatte; eigenes Audio im Browser (≤ 3 MB).',
        'Host beep': 'Host-Beep',
        'Host boot': 'Host-Start',
        'Host capability': 'Host-Fähigkeit',
        'Host endpoint': 'Host-Endpunkt',
        'Host sound': 'Host-Sound',
        'Human action needed': 'Eingreifen erforderlich',
        'If you would rather not, use Beep only: it just plays a sound and never touches system notifications.': 'Wer das nicht möchte, nutzt nur Beep: spielt lediglich einen Ton ab und greift nie auf Systembenachrichtigungen zu.',
        'Important': 'Important',
        'Information': 'Information',
        'Language': 'Sprache',
        'Level': 'Stufe',
        'Local storage: ': 'Lokaler Speicher: ',
        'Login': 'Login',
        'Logoff': 'Logoff',
        'Logon': 'Logon',
        'Message': 'Message',
        'Muted': 'Stumm',
        'Muted workspaces stay silent; their sidebar rows show a mark.': 'Stumme Arbeitsbereiche bleiben still; ihre Einträge in der Seitenleiste zeigen eine Markierung.',
        'No double alert': 'Kein doppelter Alarm',
        'Normal': 'Normal',
        'Notification permission': 'Benachrichtigungsberechtigung',
        'Notify': 'Benachrichtigen',
        'Notify goes through the OS notification interface and may be blocked by security software. Allow it once if you trust this plugin.': 'Benachrichtigen läuft über die Benachrichtigungsschnittstelle des Betriebssystems und kann von Sicherheitssoftware blockiert werden. Bei Vertrauen in dieses Plugin einmal erlauben.',
        'Off': 'Aus',
        'On': 'An',
        'Other notifications': 'Andere Benachrichtigungen',
        'Per event': 'Pro Ereignis',
        'Pick one; beep or notify hands the event to the host. The browser still plays by default — enable dedupe to keep only the host one': 'Eines wählen; Beep oder Benachrichtigen übergibt das Ereignis an den Host. Standardmäßig spielt der Browser weiterhin — Deduplizierung aktivieren, um nur den Host-Alarm zu behalten',
        'Ping': 'Ping',
        'Pop': 'Pop',
        'Preview this browser sound': 'Diesen Browser-Sound anhören',
        'Preview this host sound': 'Diesen Host-Sound anhören',
        'Primary notifications': 'Primäre Benachrichtigungen',
        'Purr': 'Purr',
        'Question': 'Question',
        'Recycle': 'Recycle',
        'Reset': 'Zurücksetzen',
        'Ringout': 'Ringout',
        'Ripple · quiet chime': 'Ripple · leises Läuten',
        'Security software may block system notifications; allow it once if you trust this plugin.': 'Sicherheitssoftware kann Systembenachrichtigungen blockieren; bei Vertrauen in dieses Plugin einmal erlauben.',
        'Send a test notification': 'Testbenachrichtigung senden',
        'Settings in the browser, audio on disk; with the page closed only host alerts fire.': 'Einstellungen im Browser, Audio auf der Festplatte; bei geschlossener Seite lösen nur Host-Alarme aus.',
        'Settled · descending close': 'Settled · fallender Ausklang',
        'Silent': 'Lautlos',
        'Sosumi': 'Sosumi',
        'Sound Alerts': 'Klangalarme',
        'Sound alerts': 'Klangalarme',
        'Static build': 'Statischer Build',
        'Static build v0.6.2': 'Statischer Build v0.6.2',
        'Storage': 'Speicher',
        'Stuck · low repeated tones': 'Stuck · tiefe wiederholte Töne',
        'Submarine': 'Submarine',
        'System Notify': 'System Notify',
        'Tap · single soft note': 'Tap · einzelner sanfter Ton',
        'The card switch decides whether it alerts': 'Der Schalter auf der Karte entscheidet, ob ein Alarm ausgelöst wird',
        'This page is on another device, so nothing is deduplicated': 'Diese Seite läuft auf einem anderen Gerät, daher wird nichts dedupliziert',
        'This page runs on the host machine — turning it on keeps only the host alert': 'Diese Seite läuft auf dem Host-Rechner — beim Aktivieren bleibt nur der Host-Alarm',
        'This workspace is muted (turn it off in Settings → Sound alerts)': 'Dieser Arbeitsbereich ist stummgeschaltet (aufheben unter Einstellungen → Klangalarme)',
        'Tink': 'Tink',
        'Triumph · crescendo arpeggio': 'Triumph · anschwellendes Arpeggio',
        'Turn a channel off and it stops entirely': 'Wird ein Kanal ausgeschaltet, endet er vollständig',
        'UAC': 'UAC',
        'Volume': 'Lautstärke',
        'Warning': 'Warning',
        'Web notifications': 'Web-Benachrichtigungen',
        'Windows Default': 'Windows Default',
        'Windows Ding': 'Windows Ding',
        'Workspace marks': 'Markierungen pro Arbeitsbereich',
        'Workspace mute': 'Arbeitsbereich stumm',
        'Workspace “': 'Arbeitsbereich „',
        'available': 'verfügbar',
        'beep available': 'Beep verfügbar',
        'beep unavailable': 'Beep nicht verfügbar',
        'bound': 'gebunden',
        'connected /events': 'verbunden /events',
        'unavailable': 'nicht verfügbar',
        'unbound': 'nicht gebunden',
        'unknown': 'unbekannt',
        '”: ': '“: ',
      },
      ru: {
        ' (master off)': ' (общий выкл.)',
        ' events will alert': ' событий с оповещением',
        ' matched / ': ' совпало / ',
        ' rows / ': ' строк / ',
        ' shown': ' показано',
        ' · Sound alert': ' · Звуковое оповещение',
        'Abrupt · sudden stop': 'Abrupt · резкая остановка',
        'All off': 'Всё выкл.',
        'All on': 'Всё вкл.',
        'Ask · rising pair': 'Ask · восходящая пара',
        'Background': 'Фон',
        'Basso': 'Basso',
        'Beep': 'Сигнал',
        'Bell': 'Bell',
        'Blow': 'Blow',
        'Browser sound': 'Звук браузера',
        'Calendar Notify': 'Calendar Notify',
        'Cancel': 'Отмена',
        'Channels': 'Каналы',
        'Chimes': 'Chimes',
        'Collapse': 'Свернуть',
        'Complete': 'Complete',
        'Could not save to browser storage (quota?): ': 'Не удалось сохранить в хранилище браузера (квота?): ',
        'Critical Stop': 'Critical Stop',
        'Custom sound · ': 'Свой звук · ',
        'Custom sound…': 'Свой звук…',
        'Default': 'По умолчанию',
        'Diagnostics': 'Диагностика',
        'Ding': 'Ding',
        'Doorbell · quick chime': 'Doorbell · быстрый перезвон',
        'Doorbell · slow chime': 'Doorbell · медленный перезвон',
        'Dynamic build': 'Динамическая сборка',
        'Dynamic build v0.6.2': 'Динамическая сборка v0.6.2',
        'Email Notify': 'Email Notify',
        'Enable': 'Включить',
        'Enable host alerts?': 'Включить оповещения хоста?',
        'Error': 'Ошибка',
        'Events seen': 'Замечено событий',
        'Every event starts at Off (host only; browser sound is unaffected); pick Beep or Notify afterwards.': 'Каждое событие начинается с «Выкл.» (только хост; на звук браузера это не влияет); затем выберите «Сигнал» или «Уведомление».',
        'Exclamation': 'Exclamation',
        'Expand': 'Развернуть',
        'Failed to save audio locally (no-fs)': 'Не удалось сохранить звук локально (no-fs)',
        'Fall · quiet descent': 'Fall · тихое нисхождение',
        'Foreground': 'Передний план',
        'Frog': 'Frog',
        'Glass': 'Glass',
        'Hardware Insert': 'Hardware Insert',
        'Hardware Remove': 'Hardware Remove',
        'Hero': 'Hero',
        'Host alert': 'Оповещение хоста',
        'Host alert settings live on host disk; custom audio in the browser (≤3MB).': 'Настройки оповещений хоста хранятся на диске хоста; свой звук — в браузере (≤3 МБ).',
        'Host beep': 'Сигнал хоста',
        'Host boot': 'Загрузка хоста',
        'Host capability': 'Возможности хоста',
        'Host endpoint': 'Эндпоинт хоста',
        'Host sound': 'Звук хоста',
        'Human action needed': 'Нужно действие человека',
        'If you would rather not, use Beep only: it just plays a sound and never touches system notifications.': 'Если не хотите, используйте только «Сигнал»: он просто проигрывает звук и не трогает системные уведомления.',
        'Important': 'Важное',
        'Information': 'Информация',
        'Language': 'Язык',
        'Level': 'Уровень',
        'Local storage: ': 'Локальное хранилище: ',
        'Login': 'Login',
        'Logoff': 'Logoff',
        'Logon': 'Logon',
        'Message': 'Сообщение',
        'Muted': 'Приглушено',
        'Muted workspaces stay silent; their sidebar rows show a mark.': 'Приглушённые рабочие области остаются без звука; в строках боковой панели есть отметка.',
        'No double alert': 'Без двойного оповещения',
        'Normal': 'Обычный',
        'Notification permission': 'Разрешение на уведомления',
        'Notify': 'Уведомление',
        'Notify goes through the OS notification interface and may be blocked by security software. Allow it once if you trust this plugin.': '«Уведомление» идёт через системный интерфейс уведомлений и может блокироваться защитным ПО. Разрешите один раз, если доверяете этому плагину.',
        'Off': 'Выкл.',
        'On': 'Вкл.',
        'Other notifications': 'Другие уведомления',
        'Per event': 'Для каждого события',
        'Pick one; beep or notify hands the event to the host. The browser still plays by default — enable dedupe to keep only the host one': 'Выберите один вариант; «Сигнал» или «Уведомление» передаёт событие хосту. Браузер по умолчанию всё равно проигрывает звук — включите дедупликацию, чтобы осталось только оповещение хоста',
        'Ping': 'Ping',
        'Pop': 'Pop',
        'Preview this browser sound': 'Прослушать этот звук браузера',
        'Preview this host sound': 'Прослушать этот звук хоста',
        'Primary notifications': 'Основные уведомления',
        'Purr': 'Purr',
        'Question': 'Question',
        'Recycle': 'Recycle',
        'Reset': 'Сбросить',
        'Ringout': 'Ringout',
        'Ripple · quiet chime': 'Ripple · тихий перезвон',
        'Security software may block system notifications; allow it once if you trust this plugin.': 'Защитное ПО может блокировать системные уведомления; разрешите один раз, если доверяете этому плагину.',
        'Send a test notification': 'Отправить тестовое уведомление',
        'Settings in the browser, audio on disk; with the page closed only host alerts fire.': 'Настройки в браузере, звук на диске; при закрытой странице срабатывают только оповещения хоста.',
        'Settled · descending close': 'Settled · нисходящее завершение',
        'Silent': 'Без звука',
        'Sosumi': 'Sosumi',
        'Sound Alerts': 'Звуковые оповещения',
        'Sound alerts': 'Звуковые оповещения',
        'Static build': 'Статическая сборка',
        'Static build v0.6.2': 'Статическая сборка v0.6.2',
        'Storage': 'Хранилище',
        'Stuck · low repeated tones': 'Stuck · низкие повторяющиеся тоны',
        'Submarine': 'Submarine',
        'System Notify': 'System Notify',
        'Tap · single soft note': 'Tap · одна мягкая нота',
        'The card switch decides whether it alerts': 'Переключатель на карточке решает, будет ли оповещение',
        'This page is on another device, so nothing is deduplicated': 'Эта страница на другом устройстве, поэтому дедупликация не выполняется',
        'This page runs on the host machine — turning it on keeps only the host alert': 'Эта страница работает на машине-хосте — при включении останется только оповещение хоста',
        'This workspace is muted (turn it off in Settings → Sound alerts)': 'Эта рабочая область приглушена (отключите в разделе «Настройки» → «Звуковые оповещения»)',
        'Tink': 'Tink',
        'Triumph · crescendo arpeggio': 'Triumph · нарастающее арпеджио',
        'Turn a channel off and it stops entirely': 'Отключите канал — и оповещения по нему прекратятся полностью',
        'UAC': 'UAC',
        'Volume': 'Громкость',
        'Warning': 'Предупреждение',
        'Web notifications': 'Веб-уведомления',
        'Windows Default': 'Windows Default',
        'Windows Ding': 'Windows Ding',
        'Workspace marks': 'Метки рабочих областей',
        'Workspace mute': 'Приглушение рабочей области',
        'Workspace “': 'Рабочая область «',
        'available': 'доступно',
        'beep available': 'сигнал доступен',
        'beep unavailable': 'сигнал недоступен',
        'bound': 'привязано',
        'connected /events': 'подключено /events',
        'unavailable': 'недоступно',
        'unbound': 'не привязано',
        'unknown': 'неизвестно',
        '”: ': '»: ',
      },
      pt: {
        ' (master off)': ' (geral desligado)',
        ' events will alert': ' eventos terão alerta',
        ' matched / ': ' correspondidos / ',
        ' rows / ': ' linhas / ',
        ' shown': ' exibidos',
        ' · Sound alert': ' · Alerta sonoro',
        'Abrupt · sudden stop': 'Abrupt · parada súbita',
        'All off': 'Desligar tudo',
        'All on': 'Ligar tudo',
        'Ask · rising pair': 'Ask · par ascendente',
        'Background': 'Background',
        'Basso': 'Basso',
        'Beep': 'Beep',
        'Bell': 'Bell',
        'Blow': 'Blow',
        'Browser sound': 'Som do navegador',
        'Calendar Notify': 'Calendar Notify',
        'Cancel': 'Cancelar',
        'Channels': 'Canais',
        'Chimes': 'Chimes',
        'Collapse': 'Recolher',
        'Complete': 'Concluído',
        'Could not save to browser storage (quota?): ': 'Não foi possível salvar no armazenamento do navegador (cota?): ',
        'Critical Stop': 'Critical Stop',
        'Custom sound · ': 'Som personalizado · ',
        'Custom sound…': 'Som personalizado…',
        'Default': 'Padrão',
        'Diagnostics': 'Diagnóstico',
        'Ding': 'Ding',
        'Doorbell · quick chime': 'Doorbell · carrilhão rápido',
        'Doorbell · slow chime': 'Doorbell · carrilhão lento',
        'Dynamic build': 'Compilação dinâmica',
        'Dynamic build v0.6.2': 'Compilação dinâmica v0.6.2',
        'Email Notify': 'Email Notify',
        'Enable': 'Ativar',
        'Enable host alerts?': 'Ativar alertas do host?',
        'Error': 'Error',
        'Events seen': 'Eventos vistos',
        'Every event starts at Off (host only; browser sound is unaffected); pick Beep or Notify afterwards.': 'Cada evento começa em Desligado (somente no host; o som do navegador não é afetado); escolha Beep ou Notificar depois.',
        'Exclamation': 'Exclamation',
        'Expand': 'Expandir',
        'Failed to save audio locally (no-fs)': 'Falha ao salvar o áudio localmente (no-fs)',
        'Fall · quiet descent': 'Fall · descida discreta',
        'Foreground': 'Foreground',
        'Frog': 'Frog',
        'Glass': 'Glass',
        'Hardware Insert': 'Hardware Insert',
        'Hardware Remove': 'Hardware Remove',
        'Hero': 'Hero',
        'Host alert': 'Alerta do host',
        'Host alert settings live on host disk; custom audio in the browser (≤3MB).': 'As configurações de alerta do host ficam no disco do host; o áudio personalizado, no navegador (≤3MB).',
        'Host beep': 'Bip do host',
        'Host boot': 'Inicialização do host',
        'Host capability': 'Capacidade do host',
        'Host endpoint': 'Endpoint do host',
        'Host sound': 'Som do host',
        'Human action needed': 'Ação humana necessária',
        'If you would rather not, use Beep only: it just plays a sound and never touches system notifications.': 'Se preferir, use apenas Beep: ele só toca um som e nunca mexe nas notificações do sistema.',
        'Important': 'Importante',
        'Information': 'Information',
        'Language': 'Idioma',
        'Level': 'Nível',
        'Local storage: ': 'Armazenamento local: ',
        'Login': 'Login',
        'Logoff': 'Logoff',
        'Logon': 'Logon',
        'Message': 'Message',
        'Muted': 'Silenciado',
        'Muted workspaces stay silent; their sidebar rows show a mark.': 'Workspaces silenciados ficam em silêncio; as linhas deles na barra lateral mostram uma marca.',
        'No double alert': 'Sem alerta duplicado',
        'Normal': 'Normal',
        'Notification permission': 'Permissão de notificação',
        'Notify': 'Notificar',
        'Notify goes through the OS notification interface and may be blocked by security software. Allow it once if you trust this plugin.': 'Notificar passa pela interface de notificações do SO e pode ser bloqueado por softwares de segurança. Permita uma vez se confiar neste plugin.',
        'Off': 'Desligado',
        'On': 'Ligado',
        'Other notifications': 'Outras notificações',
        'Per event': 'Por evento',
        'Pick one; beep or notify hands the event to the host. The browser still plays by default — enable dedupe to keep only the host one': 'Escolha um; Beep ou Notificar entrega o evento ao host. O navegador ainda toca por padrão — ative a deduplicação para manter só o do host',
        'Ping': 'Ping',
        'Pop': 'Pop',
        'Preview this browser sound': 'Pré-ouvir este som do navegador',
        'Preview this host sound': 'Pré-ouvir este som do host',
        'Primary notifications': 'Notificações principais',
        'Purr': 'Purr',
        'Question': 'Question',
        'Recycle': 'Recycle',
        'Reset': 'Redefinir',
        'Ringout': 'Ringout',
        'Ripple · quiet chime': 'Ripple · carrilhão discreto',
        'Security software may block system notifications; allow it once if you trust this plugin.': 'Softwares de segurança podem bloquear notificações do sistema; permita uma vez se confiar neste plugin.',
        'Send a test notification': 'Enviar notificação de teste',
        'Settings in the browser, audio on disk; with the page closed only host alerts fire.': 'Configurações no navegador, áudio no disco; com a página fechada, só os alertas do host disparam.',
        'Settled · descending close': 'Settled · fecho descendente',
        'Silent': 'Silencioso',
        'Sosumi': 'Sosumi',
        'Sound Alerts': 'Alertas sonoros',
        'Sound alerts': 'Alertas sonoros',
        'Static build': 'Compilação estática',
        'Static build v0.6.2': 'Compilação estática v0.6.2',
        'Storage': 'Armazenamento',
        'Stuck · low repeated tones': 'Stuck · tons graves repetidos',
        'Submarine': 'Submarine',
        'System Notify': 'System Notify',
        'Tap · single soft note': 'Tap · nota única suave',
        'The card switch decides whether it alerts': 'O interruptor do cartão decide se ele alerta',
        'This page is on another device, so nothing is deduplicated': 'Esta página está em outro dispositivo, então nada é deduplicado',
        'This page runs on the host machine — turning it on keeps only the host alert': 'Esta página roda na máquina host — ativá-la mantém apenas o alerta do host',
        'This workspace is muted (turn it off in Settings → Sound alerts)': 'Este workspace está silenciado (desative em Configurações → Alertas sonoros)',
        'Tink': 'Tink',
        'Triumph · crescendo arpeggio': 'Triumph · arpejo em crescendo',
        'Turn a channel off and it stops entirely': 'Desligue um canal e ele para por completo',
        'UAC': 'UAC',
        'Volume': 'Volume',
        'Warning': 'Warning',
        'Web notifications': 'Notificações web',
        'Windows Default': 'Windows Default',
        'Windows Ding': 'Windows Ding',
        'Workspace marks': 'Marcas de workspace',
        'Workspace mute': 'Silenciar workspace',
        'Workspace “': 'Workspace “',
        'available': 'disponível',
        'beep available': 'bip disponível',
        'beep unavailable': 'bip indisponível',
        'bound': 'vinculado',
        'connected /events': 'conectado /events',
        'unavailable': 'indisponível',
        'unbound': 'não vinculado',
        'unknown': 'desconhecido',
        '”: ': '”: ',
      },
    }
    function T(zh, en) {
      if (LANG === 'zh') return zh
      var table = MESSAGES[LANG]
      return (table && table[en]) || en
    }
    // locale 服务可能晚于本插件挂载：任何时机都能接上（每 1.5s 的同步会用 bindLocale 重试）
    var localeBound = false
    function bindLocale(ctx) {
      try {
        if (localeSvc === null) {
          // locale 已在 inject 列表里，直接读 ctx.locale 即可（此前用 ctx.get 探测，
          // 服务晚挂载时会一直取不到，于是永远退回 navigator.language）
          if (typeof ctx.get === 'function') {
            var viaGet = ctx.get('locale')
            if (viaGet !== undefined && viaGet !== null) localeSvc = viaGet
          }
          if (localeSvc === null) {
            var direct = ctx.locale
            if (direct !== undefined && direct !== null) localeSvc = direct
          }
        }
        if (localeSvc === null || localeSvc === undefined) return
        var before = LANG
        syncLang()
        if (!localeBound && typeof localeSvc.subscribe === 'function') {
          ctx.effect(() => localeSvc.subscribe(() => {
            syncLang()
            try { if (typeof registerSettings === 'function') registerSettings() } catch (err) {}
            bump()
          }))
        }
        localeBound = true
        if (LANG !== before) {
          try { if (typeof registerSettings === 'function') registerSettings() } catch (e) {}
          bump()
        }
      } catch (err) {}
    }
    // 文案改为 getter：切换语言后无需重建对象即可生效
    function metaText(zhLabel, enLabel, zhDesc, enDesc) {
      return {
        get label() { return T(zhLabel, enLabel) },
        get desc() { return T(zhDesc, enDesc) }
      }
    }

    /* ---------------- 事件元数据（十类；静态版可检测 8 类） ---------------- */
    var KIND_META = {
      complete: metaText('任务完成', 'Task completed', 'Agent 完整结束一轮任务（回合正常完成）', 'Agent finished a full turn (normal completion)'),
      subcomplete: metaText('子任务完成', 'Subagent completed', '并行子代理任务完成（默认关闭，需要时打开）', 'A parallel subagent task finished (off by default, enable if needed)'),
      jobdone: metaText('后台任务完成', 'Background job done', '后台作业（如 shell 后台任务）执行完成', 'A background job (e.g. a shell background task) finished'),
      approval: metaText('需要授权', 'Approval needed', '出现需要你手动批准的操作时', 'When an operation requires your manual approval'),
      pluginapproval: metaText('插件授权', 'Plugin approval', '动态 Cordis 插件等待你批准运行/更新', 'A dynamic Cordis plugin is awaiting your approval to run / update'),
      question: metaText('Agent 提问', 'Agent question', 'Agent 调用提问工具询问你时', 'When the agent asks you via the question tool'),
      planreview: metaText('计划评审', 'Plan review', 'Agent 提交计划等待你批准（退出计划模式）', 'Agent submitted a plan awaiting your approval (left plan mode)'),
      goalblocked: metaText('目标受阻', 'Goal blocked', '长期目标被阻塞，需要你处理', 'A long-term goal is blocked and needs your attention'),
      interrupt: metaText('其他打断', 'Interrupted', '运行被停止 / 出错 / 目标阻塞 / 超出 token 上限', 'Run stopped / error / goal blocked / token limit exceeded'),
      jobfail: metaText('后台任务失败', 'Background job failed', '后台作业（如 shell 后台任务）执行失败', 'A background job (e.g. a shell background task) failed')
    }
    var KIND_GROUPS = [
      { id: 'main', get label() { return T('主要通知', 'Primary notifications') }, kinds: ['complete', 'subcomplete', 'jobdone'] },
      { id: 'other', get label() { return T('其他通知', 'Other notifications') }, kinds: ['jobfail', 'interrupt'] },
      { id: 'human', get label() { return T('需要人介入时', 'Human action needed') }, kinds: ['approval', 'pluginapproval', 'question', 'planreview', 'goalblocked'] }
    ]

    // 事件顺序（与分组一致；批量操作与计数按此遍历）
    var KIND_ORDER = ['complete', 'subcomplete', 'jobdone', 'jobfail', 'interrupt', 'approval', 'pluginapproval', 'question', 'planreview', 'goalblocked']
    // 必须是函数：写在这里的 T(...) 会在脚本加载瞬间求值，之后切语言永不更新
    // （真机症状：英文界面里设置页底部仍显示「静态版 v0.5.8」）。
    // 版本号必须与 package.json 的 version 一致：npm run check 会比对（漏改直接 FAIL）
    function versionText() { return T('静态版 v0.6.2', 'Static build v0.6.2') }
    // 宿主诊断信息（设置页「诊断信息」区展示；由 pollHostEvents 更新）
    var HOST_INFO = { boot: null, seq: 0 }
    /* ---------------- 配置（localStorage；键与动态版一致，自动继承） ---------------- */
    var STORE_KEY = 'dsh-chime-alerts-v1'
    var AUDIO_LIB_KEY = 'dsh-chime-alerts-v1-audiolib'
    // v0.6.0：每事件多一个「提醒方式」mode（off / beep / notify）与通知等级 level。
    // **默认全部为「关」**：宿主提醒必须先在设置里显式开启、再逐个事件选择。原因是
    // Windows 的「通知」要借 PowerShell 调系统接口，部分杀毒软件（如火绒）会把
    // 「隐藏运行 PowerShell」判为可疑并弹窗——默认不启用，就不会有人一装就被弹。
    var MODE_VALUES = ['off', 'beep', 'notify']
    var LEVEL_VALUES = ['silent', 'normal', 'important']
    function isValidMode(v) { return MODE_VALUES.indexOf(v) >= 0 }
    function isValidLevel(v) { return LEVEL_VALUES.indexOf(v) >= 0 }
    // 默认开哪些事件：只开「需要你知道」的六类——任务完成、需要授权、Agent 提问、
    // 计划评审、目标受阻、后台任务失败。子任务完成（太频繁）、后台任务完成（频繁）、
    // 插件授权（与授权重复）、其他打断（多半是你自己按的）默认关。
    var DEFAULT_ON = ['complete', 'approval', 'question', 'planreview', 'goalblocked', 'jobfail']
    function defaultKinds() {
      var kinds = {}
      var list = ['complete', 'subcomplete', 'jobdone', 'approval', 'pluginapproval', 'question', 'planreview', 'goalblocked', 'interrupt', 'jobfail']
      for (var i = 0; i < list.length; i++) {
        var kind = list[i]
        kinds[kind] = {
          enabled: DEFAULT_ON.indexOf(kind) >= 0,
          mode: 'off',
          level: kind === 'jobfail' || kind === 'goalblocked' ? 'important' : 'normal',
          sound: 'default',
          volume: 1,
          customUrl: null,
          customName: null
        }
      }
      return kinds
    }
    var store = {
      master: true,
      webBeep: true,
      // 网页通知默认关：要授权、且每个事件都弹一条会很吵（打开后对所有「宿主没接管」的事件生效）
      notifyEnabled: false,
      dedupe: false,
      hostBeep: null,
      hostBeepCapable: null,
      hostNotifyCapable: null,
      hostSounds: {},
      hostMuted: {},
      platform: null,
      muted: [],
      audioLib: {},
      kinds: defaultKinds()
    }
    function readJson(key) {
      try {
        var raw = window.localStorage.getItem(key)
        return raw ? JSON.parse(raw) : null
      } catch (err) { return null }
    }
    function loadStore() {
      try {
        var saved = readJson(STORE_KEY)
        // v0.6.1：旧键迁移（动态版一直有，静态版漏了 → 从旧静态版升级上来的设置会被重置）
        if (!saved || typeof saved !== 'object') {
          saved = readJson('dsh-chime-v1') || readJson('dsh-sound-alerts-v1')
        }
        if (!saved || typeof saved !== 'object') return
        if (typeof saved.master === 'boolean') store.master = saved.master
        if (typeof saved.webBeep === 'boolean') store.webBeep = saved.webBeep
        if (typeof saved.dedupe === 'boolean') store.dedupe = saved.dedupe
        else if (saved.sysMode === 'off') store.webBeep = false
        if (typeof saved.notifyEnabled === 'boolean') store.notifyEnabled = saved.notifyEnabled
        if (Array.isArray(saved.muted)) store.muted = saved.muted.filter(function (s) { return typeof s === 'string' })
        if (saved.kinds && typeof saved.kinds === 'object') {
          for (var kind in store.kinds) {
            if (!Object.prototype.hasOwnProperty.call(store.kinds, kind)) continue
            var k = saved.kinds[kind]
            if (!k || typeof k !== 'object') continue
            if (typeof k.enabled === 'boolean') store.kinds[kind].enabled = k.enabled
            if (typeof k.sound === 'string') store.kinds[kind].sound = k.sound
            if (typeof k.volume === 'number' && isFinite(k.volume)) store.kinds[kind].volume = Math.max(0, Math.min(1, k.volume))
            // v0.6.0：旧设置没有 mode/level —— 用「这个事件是不是静音」推一个初始模式
            if (isValidMode(k.mode)) {
              store.kinds[kind].mode = k.mode
            } else if (saved.hostMuted && saved.hostMuted[kind] === true) {
              store.kinds[kind].mode = 'off'
            }
            if (isValidLevel(k.level)) store.kinds[kind].level = k.level
          }
        }
        var lib = readJson(AUDIO_LIB_KEY)
        if (lib && typeof lib === 'object') {
          for (var id in lib) {
            if (Object.prototype.hasOwnProperty.call(lib, id) && lib[id] && typeof lib[id].url === 'string' && lib[id].url.indexOf('data:') === 0) {
              store.audioLib[id] = { name: typeof lib[id].name === 'string' ? lib[id].name : 'custom', url: lib[id].url }
            }
          }
        }
      } catch (err) {}
    }
    function persist() {
      try {
        var kinds = {}
        for (var kind in store.kinds) {
          if (!Object.prototype.hasOwnProperty.call(store.kinds, kind)) continue
          var k = store.kinds[kind]
          kinds[kind] = { enabled: k.enabled, mode: k.mode, level: k.level, sound: k.sound, volume: k.volume }
        }
        window.localStorage.setItem(STORE_KEY, JSON.stringify({ master: store.master, webBeep: store.webBeep, notifyEnabled: store.notifyEnabled, dedupe: store.dedupe, muted: store.muted.slice(), kinds: kinds }))
        store.saveError = null
      } catch (err) {
        // v0.6.1：配额满等写入失败要能被看见（旧代码整段吞掉，用户以为设置已保存）
        store.saveError = String((err && err.name) || 'save-failed')
      }
      // 音频库单独 try：它比设置大得多，超配额时不该连带把设置也写失败
      try {
        window.localStorage.setItem(AUDIO_LIB_KEY, JSON.stringify(store.audioLib))
      } catch (err) {
        store.saveError = String((err && err.name) || 'audio-save-failed')
      }
    }
    // v0.6.1：多标签页同步。旧代码整份覆盖写、且不监听 storage —— A 标签页改的静音/开关
    // 会被 B 标签页下一次 bump 用旧快照覆盖掉，静默丢失。
    try {
      window.addEventListener('storage', function (e) {
        if (!e || e.key !== STORE_KEY) return
        loadStore()
        for (var i = 0; i < storeListeners.length; i++) storeListeners[i]()
      })
    } catch (err) {}
    loadStore()

    /* ---------------- 宿主设置同步（静态：DSH webServer 端点；动态：不存在时静默） ---------------- */
    var HOST_API_BASE = '/dsh-chime-alerts'
    var hostApiAvailable = null
    // v0.5.8：宿主桥的失败退避。旧实现一旦失败就把 hostApiAvailable 置 false，
    // 而 pollHostEvents 开头据此直接 return —— 任何一次瞬时失败（启动瞬间端点
    // 尚未就绪、请求超时、资源暂时不可用）都会把整条宿主桥永久关闭，
    // approval / question / planreview / pluginapproval / jobdone / jobfail
    // 全部静默，直到刷新页面。这正是「有些时候不会出声」的随机性来源之一。
    // 现在改为退避重试：连续失败越多间隔越长（上限 30s），成功一次立刻清零。
    var hostApiFailures = 0
    var hostProbeAfter = 0
    function noteHostApiFailure() {
      hostApiFailures += 1
      var backoff = 1500 * Math.pow(2, Math.min(hostApiFailures, 5))
      if (backoff > 30000) backoff = 30000
      hostProbeAfter = Date.now() + backoff
      // 连续失败才在 UI 上标记不可用；但通道仍会按退避重试，不会永久关闭
      if (hostApiFailures >= 3) {
        hostApiAvailable = false
        store.hostBeepCapable = false
      }
      return null
    }
    function hostFetch(path, opts) {
      try {
        if (typeof fetch !== 'function') return Promise.reject(new Error('no-fetch'))
        // v0.5.4：8s 超时兜底——端点异常挂起时绝不拖住设置页、不堆积僵尸请求
        var init = Object.assign({ headers: { 'content-type': 'application/json' } }, opts || {})
        var timer = null
        if (typeof AbortController === 'function') {
          var ctrl = new AbortController()
          init.signal = ctrl.signal
          timer = setTimeout(function () { try { ctrl.abort() } catch (err) {} }, 8000)
        }
        var p = fetch(HOST_API_BASE + path, init)
        if (timer !== null) {
          p.then(function () { clearTimeout(timer) }, function () { clearTimeout(timer) })
        }
        return p
      } catch (err) { return Promise.reject(err) }
    }
    function loadHostBeep() {
      return hostFetch('/sysget', { method: 'GET' }).then(function (r) {
        if (!r.ok) throw new Error('status ' + r.status)
        return r.json()
      }).then(function (data) {
        hostApiAvailable = true
        if (typeof data.boot === 'string') HOST_INFO.boot = data.boot
        if (typeof data.seq === 'number') HOST_INFO.seq = data.seq
        if (data && typeof data.hostBeep === 'boolean') { store.hostBeep = data.hostBeep; bump() }
        if (data && typeof data.capBeep === 'boolean') store.hostBeepCapable = data.capBeep
        if (data && typeof data.platform === 'string') store.platform = data.platform
        // v0.5.5：每事件宿主音与宿主静音（hostSounds/hostMuted，缺失用默认）
        if (data && data.hostSounds !== null && typeof data.hostSounds === 'object') {
          var hs = {}
          for (var k in hostSoundDefaults()) {
            if (Object.prototype.hasOwnProperty.call(hostSoundDefaults(), k) && typeof data.hostSounds[k] === 'string' && data.hostSounds[k] !== '') hs[k] = data.hostSounds[k]
          }
          store.hostSounds = hs
        }
        if (data && data.hostMuted !== null && typeof data.hostMuted === 'object') {
          var hm = {}
          for (var k2 in hostSoundDefaults()) {
            if (Object.prototype.hasOwnProperty.call(hostSoundDefaults(), k2) && data.hostMuted[k2] === true) {
              hm[k2] = true
              // v0.6.0：宿主侧静音 = 该事件模式为「关」（旧配置迁移）
              if (!isValidMode(data.eventModes ? data.eventModes[k2] : undefined)) store.kinds[k2].mode = 'off'
            }
          }
          store.hostMuted = hm
        }
        // v0.6.0：宿主侧存着每事件模式与通知等级（磁盘是真源，浏览器 localStorage 只是镜像）
        if (data && typeof data.capNotify === 'boolean') store.hostNotifyCapable = data.capNotify
        var modesGiven = false
        if (data && data.eventModes !== null && typeof data.eventModes === 'object') {
          for (var k3 in store.kinds) {
            if (!Object.prototype.hasOwnProperty.call(store.kinds, k3)) continue
            if (isValidMode(data.eventModes[k3])) { store.kinds[k3].mode = data.eventModes[k3]; modesGiven = true }
          }
        }
        // 0.6.0 之前只有 hostBeep + hostMuted：已开着宿主提醒的老用户按「静音过 → 关，
        // 其余 → 响铃」还原原来的行为，避免升级后突然全静音。新装用户 hostBeep 是关，
        // 不会走到这里 —— 所以他们看到的是「默认全关」。
        if (!modesGiven && data && data.hostBeep === true) {
          for (var k5 in store.kinds) {
            if (!Object.prototype.hasOwnProperty.call(store.kinds, k5)) continue
            var wasMuted = store.hostMuted[k5] === true
            store.kinds[k5].mode = wasMuted ? 'off' : 'beep'
            // 旧版的「宿主静音」等于「别提醒我」：连卡片开关一起关掉，
            // 否则升级后这些事件会突然开始响（模式只管宿主，浏览器照旧）
            if (wasMuted) store.kinds[k5].enabled = false
          }
        }
        if (data && data.notifyLevels !== null && typeof data.notifyLevels === 'object') {
          for (var k4 in store.kinds) {
            if (!Object.prototype.hasOwnProperty.call(store.kinds, k4)) continue
            if (isValidLevel(data.notifyLevels[k4])) store.kinds[k4].level = data.notifyLevels[k4]
          }
        }
        // 载入后把宿主侧的模式校正成「界面所见」：宿主对没有记录的事件有自己的兜底
        // （旧行为 = 响铃），会让界面上显示「关」的事件在后台照样响。只在确实不一致时
        // 写一次，之后宿主里每个事件都有显式值，两边永远一致。
        if (data && data.hostBeep === true) {
          var want = {}
          var differ = false
          for (var k6 in store.kinds) {
            if (!Object.prototype.hasOwnProperty.call(store.kinds, k6)) continue
            var m = isValidMode(store.kinds[k6].mode) ? store.kinds[k6].mode : 'off'
            want[k6] = m
            if (!data.eventModes || data.eventModes[k6] !== m) differ = true
          }
          if (differ) hostFetch('/sysset', { method: 'POST', body: JSON.stringify({ eventModes: want }) }).catch(function () {})
        }
        bump()
        return data
      }).catch(function () {
        store.hostBeepCapable = false
        return noteHostApiFailure()
      })
    }
    function saveHostBeep(enabled) {
      store.hostBeep = enabled
      bump()
      return hostFetch('/sysset', { method: 'POST', body: JSON.stringify({ hostBeep: enabled }) }).then(function (r) {
        return r.json()
      }).then(function (data) {
        if (!data || !data.ok) throw new Error('sysset failed')
        return true
      }).catch(function () {
        // 端点不可用（非静态 DSH web 环境）：保留本地选择，重启后由宿主读盘恢复
        return false
      })
    }
    loadHostBeep()

    var storeListeners = []
    function bump() { persist(); for (var i = 0; i < storeListeners.length; i++) storeListeners[i]() }

    /* ---------------- 宿主事件轮询（v0.5.8，静态安装专用通道） ----------------
     * 浏览器快照拿不到「需要授权 / Agent 提问 / 计划评审 / 插件授权」：
     *   - pendingInteraction 不在 SessionSummary 里（ui-session 单独维护，只经
     *     slot 的 useSessionPendingInteraction prop 暴露给 React 组件）；
     *   - cordis_run 的插件授权根本不产生会话快照信号。
     * 宿主半已正确检测这四类，经 /dsh-chime-alerts/events?after=N 增量下发。
     * 其余（complete/subcomplete/jobdone/jobfail/goalblocked）仍走快照自检，
     * 宿主不入队 → 不会双响。
     */
    var hostEventSeq = 0
    var hostEventsPrimed = false
    /**
     * v0.5.8：宿主 boot 令牌。宿主每次重启都会把 seq 计数清零（boot 也随之变化），
     * 而本客户端的游标只存在内存里：不认 boot 的话，重启后这个标签页会一直请求
     * after=旧宿主的值（例如 5），而新宿主的事件是 seq 1/2/3…，全部被
     * ev.seq > after 挡掉——此后这个标签页对**所有**经宿主转发的提醒彻底不响，
     * 只有刷新页面才能恢复。动态半 lib/client.js 一直有这道守卫，静态半漏了。
     */
    var hostBoot = null
    // 首轮对齐时的 seq 基线：≤ 它的都是「页面打开之前就积压的事件」，一律不补响。
    // 为什么不用当前游标做判据：并发轮询时后落地的响应可能已经把游标推到更大的值，
    // 拿游标比较会把真正的新事件也筛掉；基线是单调的，只记「从哪里开始算新的」。
    var hostSeqFloor = 0
    // v0.6.1：轮询加 in-flight 守卫 —— 请求超时是 8s 而轮询间隔 1.5s，端点变慢时
    // 同一时刻会叠 5 个并发请求，都带同一个 after，同一批事件被处理多遍（动态版一直有这道守卫）。
    var hostPollInFlight = false
    function pollHostEvents() {
      // 退避期内不打扰；退避结束会自行重试——绝不永久关闭这条通道
      if (Date.now() < hostProbeAfter) return
      if (hostPollInFlight) return
      hostPollInFlight = true
      return hostFetch('/events?after=' + hostEventSeq, { method: 'GET' }).then(function (r) {
        if (!r.ok) throw new Error('status ' + r.status)
        return r.json()
      }).then(function (data) {
        hostPollInFlight = false
        if (!data || data.ok !== true) return
        hostApiFailures = 0
        hostProbeAfter = 0
        // v0.6.1：连通性恢复后重新读一次设置 —— 旧代码只在页面加载时读一次，
        // 一次瞬时失败就把 hostBeepCapable 永久置 false，chip 与三选一永久变灰。
        if (hostApiAvailable === false) {
          hostApiAvailable = true
          loadHostBeep().catch(function () {})
        }
        hostApiAvailable = true
        if (typeof data.boot === 'string' && data.boot !== hostBoot) {
          // 宿主换代（重启）：seq 从头开始，游标必须跟着归零，否则本页永久失声。
          // 本轮不补响历史事件（与新开页面一致），只把游标对齐到新宿主。
          hostBoot = data.boot
          hostEventSeq = 0
          hostEventsPrimed = true
          hostSeqFloor = typeof data.seq === 'number' ? data.seq : 0
          if (hostSeqFloor > hostEventSeq) hostEventSeq = hostSeqFloor
          return
        }
        var list = Array.isArray(data.events) ? data.events : []
        if (!hostEventsPrimed) {
          // 首轮只对齐游标：页面刚加载时不该把历史事件补响一遍
          hostEventsPrimed = true
          hostSeqFloor = typeof data.seq === 'number' ? Math.max(hostSeqFloor, data.seq) : hostSeqFloor
          if (hostSeqFloor > hostEventSeq) hostEventSeq = hostSeqFloor
          return
        }
        for (var i = 0; i < list.length; i++) {
          var ev = list[i]
          if (!ev || typeof ev.kind !== 'string') continue
          // 基线以下的事件永不补响（并发/迟到的响应会带上打开页面之前的积压）
          if (typeof ev.seq === 'number' && ev.seq <= hostSeqFloor) continue
          var sid = typeof ev.sessionId === 'string' ? ev.sessionId : null
          // key 带上宿主 seq：宿主已按「种类+来源」节流，浏览器侧按事件 id 去重即可，
          // 避免同来源的两次真实提醒被 3s 节流吞掉
          fire(ev.kind, sid, 'host:' + String(ev.seq))
        }
        if (typeof data.seq === 'number' && data.seq > hostEventSeq) hostEventSeq = data.seq
      }).catch(function () {
        hostPollInFlight = false
        return noteHostApiFailure()
      })
    }
    loadHostBeep().then(function () { return pollHostEvents() })
    function useVersion() {
      var pair = React.useState(0)
      React.useEffect(function () {
        // v0.5.6：必须用函数式更新 setState(x => x + 1)——闭包捕获初值
        // （pair[1](pair[0] + 1) 恒为 1）会让 React 在第一次重渲染后吞掉后续所有
        // bump：设置页第一次点击后 UI 不再响应、"宿主蜂鸣开关切不动"的根因。
        var fn = function () { pair[1](function (x) { return x + 1 }) }
        storeListeners.push(fn)
        return function () {
          var i = storeListeners.indexOf(fn)
          if (i >= 0) storeListeners.splice(i, 1)
        }
      }, [])
      return pair[0]
    }

    /* ---------------- 声音库（内置合成音 + localStorage 自定义音频） ---------------- */
    var PATTERNS = {
      complete: { notes: [[523.25, 0, 0.1, 'sine', 0.6], [659.25, 0.12, 0.1, 'sine', 0.75], [783.99, 0.26, 0.12, 'triangle', 0.9], [1046.5, 0.42, 0.85, 'sine', 1]] },
      subcomplete: { vol: 0.6, notes: [[783.99, 0, 0.4, 'sine', 1]] },
      jobdone: { vol: 0.5, notes: [[392, 0, 0.12, 'sine', 1], [523.25, 0.14, 0.12, 'sine', 0.8], [783.99, 0.28, 0.5, 'triangle', 0.55]] },
      approval: { notes: [[880, 0, 0.28, 'sine', 0.8], [659.25, 0.34, 0.75, 'triangle', 1]] },
      pluginapproval: { notes: [[880, 0, 0.16, 'sine', 0.7], [880, 0.2, 0.12, 'sine', 0.6], [659.25, 0.36, 0.6, 'triangle', 1]] },
      question: { notes: [[523.25, 0, 0.16, 'sine', 0.7], [783.99, 0.22, 0.55, 'triangle', 1]] },
      planreview: { notes: [[987.77, 0, 0.12, 'triangle', 0.85], [783.99, 0.14, 0.12, 'sine', 0.7], [523.25, 0.28, 0.5, 'sine', 0.55]] },
      goalblocked: { notes: [[349.23, 0, 0.2, 'triangle', 0.9], [349.23, 0.22, 0.2, 'sine', 0.9], [261.63, 0.44, 0.7, 'sine', 1]] },
      interrupt: { notes: [[880, 0, 0.28, 'sine', 1], [440, 0.32, 0.12, 'triangle', 0.8]] },
      jobfail: { vol: 0.5, notes: [[1046.5, 0, 0.1, 'sine', 1], [698.46, 0.12, 0.1, 'sine', 0.75], [493.88, 0.24, 0.5, 'triangle', 0.5]] }
    }
    var SOUND_OPTIONS = [
      { value: 'complete', get label() { return T('凯旋 · 渐强琶音', 'Triumph · crescendo arpeggio') } },
      { value: 'subcomplete', get label() { return T('轻叩 · 单声低语', 'Tap · single soft note') } },
      { value: 'approval', get label() { return T('门铃 · 慢叮咚', 'Doorbell · slow chime') } },
      { value: 'pluginapproval', get label() { return T('门铃 · 短叮咚', 'Doorbell · quick chime') } },
      { value: 'question', get label() { return T('询问 · 上扬双音', 'Ask · rising pair') } },
      { value: 'planreview', get label() { return T('落定 · 下行收束', 'Settled · descending close') } },
      { value: 'goalblocked', get label() { return T('困顿 · 卡住低音', 'Stuck · low repeated tones') } },
      { value: 'interrupt', get label() { return T('惊停 · 突停', 'Abrupt · sudden stop') } },
      { value: 'jobfail', get label() { return T('坠落 · 低调下滑', 'Fall · quiet descent') } },
      { value: 'jobdone', get label() { return T('涟漪 · 低调轻响', 'Ripple · quiet chime') } },
      { value: 'custom', get label() { return T('自定义声音…', 'Custom sound…') } }
    ]
    var DEFAULT_SOUND_LABEL = {
      get complete() { return T('凯旋 · 渐强琶音', 'Triumph · crescendo arpeggio') },
      get subcomplete() { return T('轻叩 · 单声低语', 'Tap · single soft note') },
      get jobdone() { return T('涟漪 · 低调轻响', 'Ripple · quiet chime') },
      get approval() { return T('门铃 · 慢叮咚', 'Doorbell · slow chime') },
      get pluginapproval() { return T('门铃 · 短叮咚', 'Doorbell · quick chime') },
      get question() { return T('询问 · 上扬双音', 'Ask · rising pair') },
      get planreview() { return T('落定 · 下行收束', 'Settled · descending close') },
      get goalblocked() { return T('困顿 · 卡住低音', 'Stuck · low repeated tones') },
      get interrupt() { return T('惊停 · 突停', 'Abrupt · sudden stop') },
      get jobfail() { return T('坠落 · 低调下滑', 'Fall · quiet descent') }
    }
    // ---- v0.5.5：每事件宿主音配置（与动态版同一套选项/默认值，与宿主 DEFAULT_WAV 对齐） ----
    var DEFAULT_HOST_SOUND_BY_PLATFORM = {
      win32: {
        complete: 'Windows Notify System Generic.wav',
        subcomplete: 'ding.wav',
        jobdone: 'Windows Notify System Generic.wav',
        approval: 'Windows User Account Control.wav',
        pluginapproval: 'Windows User Account Control.wav',
        question: 'Windows Ding.wav',
        planreview: 'Windows Default.wav',
        goalblocked: 'Windows Exclamation.wav',
        interrupt: 'Windows Notify Email.wav',
        jobfail: 'Windows Error.wav'
      },
      linux: {
        complete: 'complete',
        subcomplete: 'message',
        jobdone: 'message',
        approval: 'dialog-warning',
        pluginapproval: 'dialog-warning',
        question: 'dialog-question',
        planreview: 'dialog-information',
        goalblocked: 'dialog-warning',
        interrupt: 'dialog-warning',
        jobfail: 'dialog-error'
      },
      darwin: {
        complete: 'Glass.aiff',
        subcomplete: 'Pop.aiff',
        jobdone: 'Pop.aiff',
        approval: 'Ping.aiff',
        pluginapproval: 'Ping.aiff',
        question: 'Tink.aiff',
        planreview: 'Sosumi.aiff',
        goalblocked: 'Basso.aiff',
        interrupt: 'Blow.aiff',
        jobfail: 'Sosumi.aiff'
      }
    }
    function hostSoundDefaults() {
      return DEFAULT_HOST_SOUND_BY_PLATFORM[store.platform] || DEFAULT_HOST_SOUND_BY_PLATFORM.win32
    }
    var HOST_SOUND_OPTIONS = [
      { value: 'chimes.wav', get label() { return T('钟琴 chimes', 'Chimes') } },
      { value: 'ding.wav', get label() { return T('叮 ding', 'Ding') } },
      { value: 'Windows Ding.wav', get label() { return T('Windows 叮', 'Windows Ding') } },
      { value: 'Windows Default.wav', get label() { return T('Windows 默认', 'Windows Default') } },
      { value: 'Windows Notify System Generic.wav', get label() { return T('系统通知', 'System Notify') } },
      { value: 'Windows Notify Email.wav', get label() { return T('邮件通知', 'Email Notify') } },
      { value: 'Windows Notify Calendar.wav', get label() { return T('日历通知', 'Calendar Notify') } },
      { value: 'Windows Foreground.wav', get label() { return T('前台提示', 'Foreground') } },
      { value: 'Windows Background.wav', get label() { return T('后台提示', 'Background') } },
      { value: 'Windows Exclamation.wav', get label() { return T('惊叹', 'Exclamation') } },
      { value: 'Windows Error.wav', get label() { return T('错误', 'Error') } },
      { value: 'Windows Critical Stop.wav', get label() { return T('严重停止', 'Critical Stop') } },
      { value: 'Windows User Account Control.wav', get label() { return T('UAC 授权', 'UAC') } },
      { value: 'Windows Hardware Insert.wav', get label() { return T('硬件接入', 'Hardware Insert') } },
      { value: 'Windows Hardware Remove.wav', get label() { return T('硬件移除', 'Hardware Remove') } },
      { value: 'Windows Logon Sound.wav', get label() { return T('登录', 'Logon') } },
      { value: 'Windows Logoff Sound.wav', get label() { return T('注销', 'Logoff') } },
      { value: 'Windows Recycle.wav', get label() { return T('回收站', 'Recycle') } },
      { value: 'Windows Ringout.wav', get label() { return T('拨出', 'Ringout') } }
    ]
    var HOST_SOUND_OPTIONS_LINUX = [
      { value: 'complete', get label() { return T('完成 Complete', 'Complete') } },
      { value: 'message', get label() { return T('消息 Message', 'Message') } },
      { value: 'bell', get label() { return T('铃 Bell', 'Bell') } },
      { value: 'dialog-information', get label() { return T('信息 Information', 'Information') } },
      { value: 'dialog-question', get label() { return T('询问 Question', 'Question') } },
      { value: 'dialog-warning', get label() { return T('警告 Warning', 'Warning') } },
      { value: 'dialog-error', get label() { return T('错误 Error', 'Error') } },
      { value: 'service-login', get label() { return T('登录 Login', 'Login') } }
    ]
    var HOST_SOUND_OPTIONS_MAC = [
      { value: 'Glass.aiff', get label() { return T('玻璃 Glass', 'Glass') } },
      { value: 'Ping.aiff', get label() { return T('Ping', 'Ping') } },
      { value: 'Pop.aiff', get label() { return T('Pop', 'Pop') } },
      { value: 'Tink.aiff', get label() { return T('Tink', 'Tink') } },
      { value: 'Sosumi.aiff', get label() { return T('Sosumi', 'Sosumi') } },
      { value: 'Hero.aiff', get label() { return T('Hero', 'Hero') } },
      { value: 'Purr.aiff', get label() { return T('Purr', 'Purr') } },
      { value: 'Basso.aiff', get label() { return T('Basso', 'Basso') } },
      { value: 'Blow.aiff', get label() { return T('Blow', 'Blow') } },
      { value: 'Frog.aiff', get label() { return T('Frog', 'Frog') } },
      { value: 'Submarine.aiff', get label() { return T('Submarine', 'Submarine') } }
    ]
    function hostSoundOptions() {
      if (store.platform === 'linux') return HOST_SOUND_OPTIONS_LINUX
      if (store.platform === 'darwin') return HOST_SOUND_OPTIONS_MAC
      return HOST_SOUND_OPTIONS
    }
    function hostBeepPreview(kind) {
      hostFetch('/sysbeep', { method: 'POST', body: JSON.stringify({ kind: kind }) }).catch(function () {})
    }
    function soundOptionList(kind) {
      var list = [{ value: 'default', label: (DEFAULT_SOUND_LABEL[kind] !== undefined ? DEFAULT_SOUND_LABEL[kind] : T('默认', 'Default')) }]
      for (var i = 0; i < SOUND_OPTIONS.length; i++) list.push(SOUND_OPTIONS[i])
      for (var id in store.audioLib) {
        if (Object.prototype.hasOwnProperty.call(store.audioLib, id)) {
          list.push({ value: 'custom:' + id, label: T('自定义声音 · ', 'Custom sound · ') + store.audioLib[id].name })
        }
      }
      return list
    }

    var audioCtx = null
    var resumePromise = null
    // v0.5.8：解锁补响队列。浏览器自动播放策略下 AudioContext 初始为 suspended，
    // 而 resume() 是异步的——旧代码同步查 state 后直接 return null，于是「页面加载
    // 后第一响」和「标签页从后台/睡眠恢复后第一响」被静默吞掉；而人不在标签页时
    // 恰恰是本插件最需要出声的时刻。现在改为：等 resume() 落地再判定，仍未解锁就
    // 排队，等首次用户手势（自动播放策略允许的时机）补响。
    var pendingPlays = []
    // 新鲜窗口：只有窗口内的排队项会一起补响，避免解锁瞬间炸出一串旧音
    var PENDING_TTL_MS = 15000
    // 硬上限：超过这个年龄的提醒已经没有意义（对应的授权/提问早就不在等待了），
    // 此时连「最新一条」也不再补响。窗口之内则必须补响，绝不静默丢弃。
    var PENDING_STALE_MS = 120000
    var PENDING_MAX = 8
    var unlockArmed = false

    // v0.5.8：共享主总线。此前每条音符的 gain 直接接 ac.destination，整条链路
    // 没有任何余量——单个提示音峰值约 0.55，两个提示音碰在一起就 >1.0 硬削波
    // （用户报告的「爆音」）。现在统一汇入一条主总线，经内置
    // DynamicsCompressorNode 兜底后再进 destination。
    // 压缩器只做安全网、不参与音色：阈值留在单个提示音峰值之上，只有真的叠音才介入。
    var MASTER_GAIN = 0.85
    var masterBus = null
    function ensureMasterBus(ac) {
      if (masterBus !== null && masterBus.ctx === ac) return masterBus.input
      var input = null
      try { input = ac.createGain() } catch (err) { input = null }
      if (input === null) return null
      try { if (input.gain) input.gain.value = MASTER_GAIN } catch (err) {}
      var tail = null
      try {
        // 测试桩与老环境可能没有 createDynamicsCompressor——缺失时退回直连
        if (typeof ac.createDynamicsCompressor === 'function') tail = ac.createDynamicsCompressor()
      } catch (err) { tail = null }
      if (tail !== null) {
        try {
          if (tail.threshold) tail.threshold.value = -6
          if (tail.knee) tail.knee.value = 3
          if (tail.ratio) tail.ratio.value = 12
          if (tail.attack) tail.attack.value = 0.003
          if (tail.release) tail.release.value = 0.15
          input.connect(tail)
          tail.connect(ac.destination)
        } catch (err) { tail = null }
      }
      if (tail === null) {
        try { input.connect(ac.destination) } catch (err) {}
      }
      masterBus = { ctx: ac, input: input }
      return input
    }

    // v0.5.8：并发提示音错开调度。此前两个事件同时到达就会在同一时刻起音、
    // 完美叠加（flushPending 批量补响时必然如此，因为每个音符都从
    // currentTime + 0.02 起算）。现在用 nextFreeAt 记下「上一声播完的时刻」：
    // 总线空闲就立刻起音（保持原有零延迟），否则接在它后面，绝不重叠。
    var CHIME_GAP = 0.12
    var nextFreeAt = 0

    // 已 running → 同步返回实例（保持原有零延迟调度）；suspended → 返回
    // Promise<AudioContext|null>，等 resume() 落地后再判活；无法创建 → null。
    function ensureAudio() {
      try {
        if (audioCtx === null) {
          var AC = window.AudioContext || window.webkitAudioContext
          if (AC === undefined) return null
          audioCtx = new AC()
          // 上下文自行恢复（如系统解除音频挂起）时也把排队的提示音补上
          if (typeof audioCtx.addEventListener === 'function') {
            audioCtx.addEventListener('statechange', function () { flushPending() })
          }
        }
        if (audioCtx.state === 'running') return audioCtx
        if (audioCtx.state === 'suspended') {
          if (resumePromise === null) {
            resumePromise = Promise.resolve(audioCtx.resume()).catch(function () {}).finally(function () { resumePromise = null })
          }
          return resumePromise.then(function () {
            return audioCtx !== null && audioCtx.state === 'running' ? audioCtx : null
          })
        }
        return null
      } catch (err) { return null }
    }

    // 排队等解锁：同一类别只保留最新一条，避免解锁瞬间补响一串过期提示音
    function queuePending(kind, cfg) {
      if (audioCtx === null) return
      for (var i = pendingPlays.length - 1; i >= 0; i--) {
        if (pendingPlays[i].kind === kind) pendingPlays.splice(i, 1)
      }
      pendingPlays.push({ kind: kind, cfg: cfg, at: Date.now() })
      while (pendingPlays.length > PENDING_MAX) pendingPlays.shift()
      armUnlock()
    }

    function armUnlock() {
      if (unlockArmed) return
      unlockArmed = true
      try {
        var unlock = function () {
          unlockArmed = false
          try {
            window.removeEventListener('pointerdown', unlock)
            window.removeEventListener('keydown', unlock)
            window.removeEventListener('touchstart', unlock)
          } catch (err) {}
          unlockAudio()
        }
        window.addEventListener('pointerdown', unlock)
        window.addEventListener('keydown', unlock)
        window.addEventListener('touchstart', unlock)
      } catch (err) { unlockArmed = false }
    }

    // 在用户手势里 resume()（自动播放策略允许的时机），落地后补响排队的事件
    function unlockAudio() {
      if (audioCtx === null) return
      try {
        if (audioCtx.state === 'running') { flushPending(); return }
        Promise.resolve(audioCtx.resume()).catch(function () {}).then(function () { flushPending() })
      } catch (err) {}
    }

    function flushPending() {
      if (pendingPlays.length === 0) return
      if (audioCtx === null) { pendingPlays.length = 0; return }
      if (audioCtx.state !== 'running') return
      var now = Date.now()
      var batch = pendingPlays
      pendingPlays = []
      // v0.5.8：过期的不再补响（否则解锁瞬间会炸出一串早已无关的旧音），
      // 但最新那一条必须留下——它正是用户刚才在等的那一声。
      // 旧实现把整批一起丢掉：只要从事件发生到用户首次手势超过 PENDING_TTL_MS，
      // 等待中的提示音就静默消失，既没有日志也没有兜底。
      var fresh = []
      var newest = null
      for (var i = 0; i < batch.length; i++) {
        var q = batch[i]
        if (newest === null || q.at > newest.at) newest = q
        if (now - q.at <= PENDING_TTL_MS) fresh.push(q)
      }
      if (fresh.length === 0 && newest !== null && now - newest.at <= PENDING_STALE_MS) fresh.push(newest)
      for (var k = 0; k < fresh.length; k++) {
        var p = fresh[k]
        var pat = resolvePattern(p.kind, p.cfg)
        if (pat === null) continue
        try { scheduleNotes(audioCtx, pat.notes, pat.vol, p.cfg) } catch (err) {}
      }
    }
    function clampVolume(v) { return Math.max(0, Math.min(1, v)) }
    function playCustom(url, volume) {
      return new Promise(function (resolve) {
        try {
          var audio = new window.Audio(url)
          audio.volume = clampVolume(volume)
          var p = audio.play()
          if (p && typeof p.then === 'function') p.then(function () { resolve(true) }, function () { resolve(false) })
          else resolve(true)
        } catch (err) { resolve(false) }
      })
    }
    // 声音配置 → 音符序列。PATTERNS 里既有数组式简写（[freq, start, dur, wave, ?gain]）
    // 也有 {notes, vol} 对象式；sound 为 'default'/'custom'（含悬空的 custom:<id>——
    // 音频库条目已丢失时回落到该事件类别的默认音）时用事件类别本身的声音。
    function resolvePattern(kind, cfg) {
      var sound = cfg.sound
      var patternKind = (sound === 'default' || sound === 'custom' || (typeof sound === 'string' && sound.indexOf('custom:') === 0)) ? kind : sound
      var spec = PATTERNS[patternKind]
      if (spec === undefined) return null
      return {
        notes: Array.isArray(spec) ? spec : spec.notes,
        vol: Array.isArray(spec) ? 1 : (typeof spec.vol === 'number' ? spec.vol : 1)
      }
    }

    // 同步调度（ac 必须已在 running）；返回 true 表示已排上
    function scheduleNotes(ac, pattern, evVol, cfg) {
      var v = clampVolume(cfg.volume)
      var earliest = ac.currentTime + 0.02
      // 总线空闲就立刻起音（保持原有零延迟）；被上一声占着就顺延
      var t0 = nextFreeAt > earliest ? nextFreeAt : earliest
      var bus = ensureMasterBus(ac)
      var span = 0
      for (var i = 0; i < pattern.length; i++) {
        var item = pattern[i]
        var freq = item[0]
        var start = item[1]
        var dur = item[2]
        var wave = item[3]
        var nv = item.length > 4 && typeof item[4] === 'number' ? item[4] : 1
        if (start + dur > span) span = start + dur
        var t = t0 + start
        var gain = ac.createGain()
        gain.gain.setValueAtTime(0.0001, t)
        gain.gain.exponentialRampToValueAtTime(0.45 * v * evVol * nv, t + 0.012)
        gain.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.25)
        var osc = ac.createOscillator()
        osc.type = wave
        osc.frequency.value = freq
        osc.connect(gain)
        var osc2 = ac.createOscillator()
        osc2.type = 'sine'
        osc2.frequency.value = freq * 2
        var gain2 = ac.createGain()
        gain2.gain.value = 0.22
        osc2.connect(gain2)
        gain2.connect(gain)
        gain.connect(bus !== null ? bus : ac.destination)
        osc.start(t)
        osc2.start(t)
        osc.stop(t + dur + 0.3)
        osc2.stop(t + dur + 0.3)
      }
      nextFreeAt = t0 + span + CHIME_GAP
      return true
    }

    function playBrowser(kind, cfg) {
      var sound = cfg.sound
      if (typeof sound === 'string' && sound.indexOf('custom:') === 0) {
        var id = sound.slice(7)
        var entry = store.audioLib[id]
        if (entry && typeof entry.url === 'string') return playCustom(entry.url, cfg.volume)
      }
      var pat = resolvePattern(kind, cfg)
      if (pat === null) return Promise.resolve(false)
      var ac = ensureAudio()
      if (ac === null) { queuePending(kind, cfg); return Promise.resolve(false) }
      if (typeof ac.then === 'function') {
        // v0.5.8：挂起解锁路径——等 resume() 真正落地再调度，而不是同步判空丢弃
        return ac.then(function (ctx) {
          if (ctx === null) { queuePending(kind, cfg); return false }
          return scheduleNotes(ctx, pat.notes, pat.vol, cfg)
        })
      }
      return Promise.resolve(scheduleNotes(ac, pat.notes, pat.vol, cfg))
    }

    /* ---------------- 网页通知 ---------------- */
    function requestNotifyPermission() {
      try {
        if (typeof window.Notification === 'undefined') return
        if (window.Notification.permission === 'default') {
          var p = window.Notification.requestPermission()
          if (p && typeof p.catch === 'function') p.catch(function () {})
        }
      } catch (err) {}
    }
    function notify(kind, wsLabel, level) {
      try {
        if (typeof window.Notification === 'undefined') return
        if (window.Notification.permission !== 'granted') return
        var meta = KIND_META[kind]
        if (meta === undefined) return
        var lv = isValidLevel(level) ? level : 'normal'
        var body = (wsLabel !== null && wsLabel !== undefined ? (T('工作区「', 'Workspace “') + wsLabel + T('」：', '”: ')) : '') + (meta.desc || '')
        var n = new window.Notification(meta.label + T(' · 声音提醒', ' · Sound alert'), {
          body: body,
          tag: 'dsh-chime-alerts:' + kind,
          silent: lv === 'silent',
          requireInteraction: lv === 'important'
        })
        try {
          n.onclick = function () { try { window.focus() } catch (e) {}; try { n.close() } catch (e) {} }
        } catch (e) {}
      } catch (err) {}
    }

    /* ---------------- 多 tab 领导锁 ---------------- */
    var LEADER_KEY = 'dsh-chime-alerts-leader'
    var LEADER_TOKEN = 'chime-' + String(Date.now()) + '-' + Math.random().toString(36).slice(2, 8)
    function amLeader() {
      try {
        var now = Date.now()
        var raw = window.localStorage.getItem(LEADER_KEY)
        if (raw === null) { window.localStorage.setItem(LEADER_KEY, LEADER_TOKEN + ':' + now); return true }
        var colon = raw.indexOf(':')
        var token = colon < 0 ? '' : raw.slice(0, colon)
        var ts = Number(colon < 0 ? raw : raw.slice(colon + 1)) || 0
        if (token === LEADER_TOKEN) { window.localStorage.setItem(LEADER_KEY, LEADER_TOKEN + ':' + now); return true }
        if (now - ts > 8000) { window.localStorage.setItem(LEADER_KEY, LEADER_TOKEN + ':' + now); return true }
        return false
      } catch (err) { return true }
    }

    /* ---------------- 事件检测（sessions / workspaces 快照订阅） ---------------- */
    var lastAt = new Map()
    function throttled(kind, key) {
      var now = Date.now()
      var throttleKey = kind + ':' + key
      if (now - (lastAt.get(throttleKey) || 0) < 3000) return false
      lastAt.set(throttleKey, now)
      if (lastAt.size > 300) {
        var first = lastAt.keys().next().value
        lastAt.delete(first)
      }
      return true
    }
    // 「防双响」只对同一台设备有意义：本机打开页面时浏览器音和宿主音会同时响；
    // 手机 / 另一台电脑打开页面时两边各响一次是对的，不能压。
    // 判定用页面地址：localhost / 127.0.0.1 / [::1] 视为本机；经机器名或局域网 IP
    // 打开的暂按「另一台设备」处理——宁可多响一声，也不漏提醒。
    function onSameDevice() {
      try {
        var h = window.location && typeof window.location.hostname === 'string' ? window.location.hostname.toLowerCase() : ''
        return h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]'
      } catch (err) { return false }
    }
    function fire(kind, sessionId, key) {
      if (!store.master) return
      var cfg = store.kinds[kind]
      if (cfg === undefined || !cfg.enabled) return
      // v0.6.1：多标签页只让一个标签发声（动态版一直这么做；静态版此前把 amLeader 写成
      // 死代码，于是两个标签页会各响一遍，系统通知也弹两次）。
      if (!amLeader()) return
      // 三选一（关 / 响铃 / 通知）管的是**宿主提醒**：宿主开着且该事件选了响铃/通知，
      // 宿主会自己响；浏览器要不要跟着响，取决于「防双响」开关和是不是同一台设备。
      var mode = isValidMode(cfg.mode) ? cfg.mode : 'off'
      var hostWill = store.hostBeep === true && mode !== 'off'
      // v0.6.1：能力也要参与判定 —— 宿主没有蜂鸣能力（capBeep=false，例如没有
      // subprocess 服务）时它根本发不出声，此时再压掉浏览器那一声就是彻底没声。
      if (hostWill && mode === 'notify' && store.hostNotifyCapable === false) hostWill = false
      if (hostWill && mode === 'beep' && store.hostBeepCapable === false) hostWill = false
      if (!throttled(kind, key)) return
      var wsId = idOfSession(sessionId)
      if (wsId !== null && store.muted.indexOf(wsId) >= 0) return
      // 防双响（默认关）：同一台设备上宿主已经要响了，浏览器就不重复
      if (hostWill && store.dedupe === true && onSameDevice()) return
      var wsLabel = labelOfSession(sessionId)
      if (store.webBeep) playBrowser(kind, cfg).catch(function () {})
      if (store.notifyEnabled) notify(kind, wsLabel, cfg.level)
    }
    // 0.6.0 修正：「试听这个网页音」只放这一事件的网页音——与「关/响铃/通知」三选一无关。
    // 0.6.0 误把它接成按模式分发，通知模式的事件点试听会弹一条浏览器通知（而不是出声）；
    // 同时不再受顶部「网页响铃」通道开关限制：试听是音色下拉旁的试音键，和「宿主试听」
    // 一样总是出声，否则通道关着时点试听毫无反应，会被当成又一个 bug。
    function testFire(kind) {
      var cfg = store.kinds[kind]
      if (cfg === undefined) return
      playBrowser(kind, cfg).catch(function () {})
    }

    /* ---------------- 工作区映射 ---------------- */
    var workspacesSvc = null
    function workspaceItems() {
      try {
        if (workspacesSvc === null) return []
        var snap = workspacesSvc.list.getSnapshot()
        return snap && Array.isArray(snap.items) ? snap.items : []
      } catch (err) { return [] }
    }
    function workspaceLabelOf(item) {
      return item && typeof item.title === 'string' && item.title ? item.title : String(item.workspaceId)
    }
    function labelOfSession(sessionId) {
      if (sessionId === null || sessionId === undefined) return null
      var items = workspaceItems()
      for (var i = 0; i < items.length; i++) {
        var it = items[i]
        if (it && Array.isArray(it.sessionIds) && it.sessionIds.indexOf(sessionId) >= 0) return workspaceLabelOf(it)
      }
      return null
    }
    function idOfSession(sessionId) {
      if (sessionId === null || sessionId === undefined) return null
      var items = workspaceItems()
      for (var i = 0; i < items.length; i++) {
        var it = items[i]
        if (it && Array.isArray(it.sessionIds) && it.sessionIds.indexOf(sessionId) >= 0) {
          return it && typeof it.workspaceId === 'string' ? it.workspaceId : null
        }
      }
      return null
    }

    // v0.6.1：muted 里可能存着旧版写进去的「工作区标题」，工作区改名后就永远匹配不上。
    // 动态版一直有这段迁移，静态版漏了 —— 在拿到工作区快照后迁一次 workspaceId。
    function migrateMutedIds() {
      try {
        var items = workspaceItems()
        if (items.length === 0) return
        var changed = false
        var out = []
        for (var i = 0; i < store.muted.length; i++) {
          var m = store.muted[i]
          var isId = false
          for (var j = 0; j < items.length; j++) if (items[j] && items[j].workspaceId === m) { isId = true; break }
          if (isId) { out.push(m); continue }
          var byTitle = null
          for (var k = 0; k < items.length; k++) if (workspaceLabelOf(items[k]) === m) { byTitle = items[k]; break }
          if (byTitle !== null && typeof byTitle.workspaceId === 'string') { out.push(byTitle.workspaceId); changed = true }
        }
        if (changed) { store.muted = out; bump() }
      } catch (err) {}
    }

    /* ---------------- 快照检测器 ---------------- */
    function startWatcher(ctx) {
      var sessionsList = ctx.sessions.list
      var prevGoalPhase = new Map()
      // v0.6.1：第一帧只建立基线，不触发。页面加载时若某个会话本来就处于 blocked，
      // 旧代码 prevPhase 为 undefined → 立刻误报一次「目标受阻」。
      var goalPrimed = false

      function check() {
        var snap = sessionsList.getSnapshot()
        if (!snap || !snap.byId) return
        var byId = snap.byId
        var ids = snap.ids || []
        for (var i = 0; i < ids.length; i++) {
          var id = ids[i]
          var row = byId[id]
          if (!row) continue

          // 回合结束（complete / subcomplete / interrupt）：v0.5.8 起不再看快照。
          // 旧判定是「running true→false 且 !row.pendingInteraction」，但
          // SessionSummary 在 DSH 0.1.7 里没有 pendingInteraction（ui-session 单独
          // 维护，只经 slot 的 useSessionPendingInteraction prop 暴露给 React），
          // 该守卫恒真 → 等待授权期间结束的回合被误判成完成，与授权音同时响起
          // （用户听到的爆音）。宿主半的判定本来就是对的
          // （agent.inbox.hasPending），现改由 /dsh-chime-alerts/events 转发，
          // 见 pollHostEvents()。

          // 需要人介入（approval / question / planreview）：v0.5.8 起不再看快照。
          // 旧代码读 row.pendingInteraction，但当前 DSH 的 SessionSummary 没有该字段
          // （它由 dsh-client-ui-session 单独维护，只经 slot 的
          // useSessionPendingInteraction prop 暴露给 React 组件），row.pendingInteraction
          // 恒为 undefined → 三类在浏览器侧永远不响。改由宿主半检测后经
          // /dsh-chime-alerts/events 转发，见 pollHostEvents()。

          // 目标受阻：goal 投影进入 blocked（projectionValues.goal 仍在 SessionProjectionMap 中）
          var pv = row.projectionValues
          var goal = pv && typeof pv === 'object' ? pv.goal : undefined
          var phase = goal && typeof goal === 'object' ? goal.phase : undefined
          var prevPhase = prevGoalPhase.get(id)
          if (goalPrimed && phase === 'blocked' && prevPhase !== 'blocked') {
            fire('goalblocked', id, 'goal:' + id)
          }
          prevGoalPhase.set(id, phase)
        }

        // 后台任务（jobdone / jobfail）：v0.5.8 起不再看快照。
        // DSH 0.1.7 的 SessionListState 已无 jobsBySession（作业列表迁到独立的
        // jobs 快照，见 dsh-client-ui-jobs），旧循环的 `snap.jobsBySession || {}`
        // 恒为空对象 → 两类在浏览器侧永远不响。宿主半的 jobs.onJobDone 一直检测
        // 正常，只是被挡在 CLIENT_PULL_KINDS 之外，现改由
        // /dsh-chime-alerts/events 转发，见 pollHostEvents()。
        if (!goalPrimed) migrateMutedIds()
        goalPrimed = true
      }

      var offSessions = sessionsList.subscribe(check)
      var offWorkspaces = workspacesSvc.list.subscribe(function () {})
      return function () {
        offSessions()
        offWorkspaces()
      }
    }

    /* ---------------- 设置页（V3：折叠分组 + 事件卡片 + 双主题 token） ---------------- */
    // 纯 UI 状态（不入 store，不持久化）
    var UI = { closed: {}, diagOpen: false, confirmHost: false }

    /* ---- 悬浮提示：优先 DSH 原生 Tooltip，拿不到时用自绘（与预览页同一套行为） ---- */
    var TIP = { node: null, timer: null }
    function tipNode() {
      if (TIP.node !== null) return TIP.node
      try {
        var d = document.createElement('div')
        d.className = 'snd-tip'
        document.body.appendChild(d)
        TIP.node = d
      } catch (err) { TIP.node = null }
      return TIP.node
    }
    function hideTip() {
      if (TIP.timer !== null) { try { clearTimeout(TIP.timer) } catch (e) {} TIP.timer = null }
      var n = TIP.node
      if (n !== null) n.classList.remove('on')
    }
    function showTip(anchor, text) {
      var n = tipNode()
      if (n === null || !anchor || typeof anchor.getBoundingClientRect !== 'function') return
      n.textContent = text
      n.classList.remove('on')
      var r = anchor.getBoundingClientRect()
      n.style.left = '0px'
      n.style.top = '0px'
      var w = n.offsetWidth
      var h = n.offsetHeight
      var left = r.left + r.width / 2 - w / 2
      var maxLeft = (window.innerWidth || 1024) - w - 6
      if (left > maxLeft) left = maxLeft
      if (left < 6) left = 6
      var top = r.top - h - 7
      if (top < 6) top = r.bottom + 7
      n.style.left = left + 'px'
      n.style.top = top + 'px'
      requestAnimationFrame(function () { if (TIP.node !== null) TIP.node.classList.add('on') })
    }
    function scheduleTip(anchor, text) {
      if (TIP.timer !== null) { try { clearTimeout(TIP.timer) } catch (e) {} }
      TIP.timer = setTimeout(function () {
        TIP.timer = null
        showTip(anchor, text)
      }, 180)
    }
    function tipProps(text) {
      return {
        onMouseEnter: function (e) { scheduleTip(e.currentTarget, text) },
        onMouseLeave: hideTip,
        onFocus: function (e) { showTip(e.currentTarget, text) },
        onBlur: hideTip
      }
    }

    /* ---- 图标 ---- */
    var BELL_PATH = 'M12 3a6 6 0 0 0-6 6v4l-2 3v1h16v-1l-2-3V9a6 6 0 0 0-6-6zm0 17.5a2.5 2.5 0 0 0 2.45-2h-4.9A2.5 2.5 0 0 0 12 20.5z'
    var SLASH_PATH = 'M4.5 4.5l15 15'
    var ICON_PLAY = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>'
    // v0.6.0：「通知」详情行的测试按钮（发一条宿主 toast）
    var ICON_SEND = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M4 12l16-8-6 16-2-6-8-2z"/></svg>'
    var ICON_BELL = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="' + BELL_PATH + '"/></svg>'
    // 静音：铃铛 + 反色晕边斜杠（底色描粗一圈再叠琥珀细线，14px 下才分得清）
    var ICON_BELL_OFF = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="' + BELL_PATH + '"/>' +
      '<path d="' + SLASH_PATH + '" stroke="var(--dsw-alias-bg-base,#151517)" stroke-width="5" stroke-linecap="round" fill="none"/>' +
      '<path d="' + SLASH_PATH + '" stroke="var(--dsw-alias-bg-base,#151517)" stroke-width="5" stroke-linecap="round" fill="none"/>' +
         '<path d="' + SLASH_PATH + '" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" fill="none"/></svg>'

    /* ---- 设置导航图标（v0.6.2）----
     * DSH 的 settings.section.icon 槽：外壳在 navCell 里渲染
     * `span.navIcon > renderSlot('settings.section.icon', {size:16, active}, {only:id})`，
     * 没注册就回退它自己的齿轮。描边铃铛用 currentColor，深浅主题都跟着走。 */
    var NAV_ICON_ATTR = 'data-chime-nav-icon'
    function NavBellIcon(props) {
      var size = props !== null && props !== undefined && typeof props.size === 'number' ? props.size : 16
      var common = {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
        stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': 'true'
      }
      common[NAV_ICON_ATTR] = '1'
      return React.createElement('svg', common,
        React.createElement('path', { d: 'M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9' }),
        React.createElement('path', { d: 'M13.73 21a2 2 0 0 1-3.46 0' }))
    }

    function switchButton(checked, onToggle, disabled) {
      var dis = disabled === true
      return React.createElement('button', {
        type: 'button',
        role: 'switch',
        'aria-checked': checked,
        'aria-disabled': dis ? 'true' : undefined,
        disabled: dis ? true : undefined,
        className: 'snd-switch' + (checked ? ' on' : '') + (dis ? ' dis' : ''),
        onClick: dis ? undefined : onToggle
      }, React.createElement('span', { className: 'snd-knob', style: { borderRadius: '50%' } }))
    }

    function iconButton(icon, label, onClick, extraClass) {
      var props = {
        type: 'button',
        className: 'snd-ib' + (extraClass ? ' ' + extraClass : ''),
        onClick: function (e) { hideTip(); if (typeof onClick === 'function') onClick(e) },
        dangerouslySetInnerHTML: { __html: icon }
      }
      var t = tipProps(label)
      for (var k in t) if (Object.prototype.hasOwnProperty.call(t, k)) props[k] = t[k]
      return React.createElement('button', props)
    }

    /* ---- 自绘下拉（v0.6.2）：DSH 的 chip + 菜单 ----
     * 可见控件是 chip（无边框、hover 浮底色、右侧 chevron）加一枚 fixed 定位的
     * 菜单；原生 <select> 仍留在 DOM 里但不可见、不可聚焦，只作为值载体，好让
     * 既有表单语义与测试继续按 select 的 onChange 驱动。 */
    var ICON_CHEVRON = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke-width="1"><path d="M4 6L7.29289 9.29289C7.68342 9.68342 8.31658 9.68342 8.70711 9.29289L12 6" stroke="currentColor"></path></svg>'
    var ICON_CHECK = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke-width="1"><path d="M2.25 8.5L5.49732 11.7473C5.90519 12.1552 6.57263 12.1344 6.95426 11.7018L13.75 4" stroke="currentColor"></path></svg>'

    function selectMenuBox(trigger, viewport, count) {
      var full = Math.min(360, Math.max(140, viewport.width - 24))
      var wanted = Math.max(Math.min(trigger.width, full), Math.min(220, full))
      var width = Math.min(wanted, full)
      var estimate = Math.min(count * 34 + 8, 300)
      var below = viewport.height - trigger.bottom - 8
      var above = trigger.top - 8
      var flip = below < Math.min(estimate, 160) && above > below
      var left = Math.max(8, Math.min(trigger.right - width, viewport.width - width - 8))
      return flip
        ? { width: width, left: left, bottom: viewport.height - trigger.top + 4, maxHeight: Math.max(120, Math.min(estimate, above)) }
        : { width: width, left: left, top: trigger.bottom + 4, maxHeight: Math.max(120, Math.min(estimate, below)) }
    }

    function selectStep(options, from, delta) {
      var total = options.length
      if (total === 0) return -1
      var index = from
      for (var step = 0; step < total; step += 1) {
        index = ((index + delta) % total + total) % total
        if (!options[index].disabled) return index
      }
      return -1
    }

    function DrawnSelect(props) {
      var value = props.value
      var disabled = props.disabled === true
      var onChange = typeof props.onChange === 'function' ? props.onChange : null
      var options = (Array.isArray(props.options) ? props.options : []).filter(function (o) { return o && o.value !== undefined })
      var state = React.useState(false)
      var open = state[0]
      var setOpen = state[1]
      var activeState = React.useState(-1)
      var active = activeState[0]
      var setActive = activeState[1]
      var boxState = React.useState(null)
      var box = boxState[0]
      var setBox = boxState[1]
      var triggerRef = React.useRef(null)
      var menuRef = React.useRef(null)
      var listId = React.useRef('snd-list-' + Math.random().toString(36).slice(2, 8))
      var current = null
      for (var i = 0; i < options.length; i += 1) if (options[i].value === value) { current = options[i]; break }

      function close() { setOpen(false); setActive(-1) }

      function openMenu() {
        if (disabled || !triggerRef.current) return
        try {
          setBox(selectMenuBox(triggerRef.current.getBoundingClientRect(),
            { width: window.innerWidth, height: window.innerHeight }, options.length))
        } catch (err) { setBox(null) }
        var at = -1
        for (var i = 0; i < options.length; i += 1) if (options[i].value === value) { at = i; break }
        setOpen(true)
        setActive(at >= 0 && !options[at].disabled ? at : selectStep(options, at >= 0 ? at : -1, 1))
      }

      function pick(index) {
        var option = options[index]
        if (!option || option.disabled) return
        close()
        try { if (triggerRef.current) triggerRef.current.focus() } catch (err) {}
        if (onChange && option.value !== value) onChange(option.value)
      }

      React.useEffect(function () {
        if (!open) return
        function onDown(event) {
          var menu = menuRef.current
          var trigger = triggerRef.current
          if (menu && menu.contains(event.target)) return
          if (trigger && trigger.contains(event.target)) return
          close()
        }
        function onScroll(event) {
          var menu = menuRef.current
          if (menu && menu.contains(event.target)) return
          close()
        }
        function onKey(event) {
          if (event.key !== 'Escape') return
          close()
          try { if (triggerRef.current) triggerRef.current.focus() } catch (err) {}
        }
        function onResize() {
          var node = triggerRef.current
          if (!node) return
          try {
            setBox(selectMenuBox(node.getBoundingClientRect(),
              { width: window.innerWidth, height: window.innerHeight }, options.length))
          } catch (err) {}
        }
        document.addEventListener('pointerdown', onDown, true)
        document.addEventListener('scroll', onScroll, true)
        document.addEventListener('keydown', onKey, true)
        window.addEventListener('resize', onResize)
        return function () {
          document.removeEventListener('pointerdown', onDown, true)
          document.removeEventListener('scroll', onScroll, true)
          document.removeEventListener('keydown', onKey, true)
          window.removeEventListener('resize', onResize)
        }
      }, [open, options.length])

      React.useEffect(function () { if (disabled && open) close() }, [disabled, open])

      function onKeyDown(event) {
        if (disabled) return
        var key = event.key
        if (key === 'ArrowDown' || key === 'ArrowUp') {
          event.preventDefault()
          if (!open) { openMenu(); return }
          var delta = key === 'ArrowDown' ? 1 : -1
          setActive(selectStep(options, active >= 0 ? active : (delta > 0 ? -1 : 0), delta))
        } else if (key === 'Home' || key === 'End') {
          if (!open) return
          event.preventDefault()
          setActive(selectStep(options, key === 'Home' ? 0 : -1, key === 'Home' ? 1 : -1))
        } else if (key === 'Enter' || key === ' ' || key === 'Spacebar') {
          event.preventDefault()
          if (open) pick(active)
          else openMenu()
        } else if (key === 'Escape' && open) {
          event.preventDefault()
          close()
        } else if (key === 'Tab' && open) {
          close()
        }
      }

      return React.createElement('div', { className: 'snd-select-wrap' },
        React.createElement('select', {
          className: 'snd-select-native' + (props.nativeClass ? ' ' + props.nativeClass : ''),
          'aria-hidden': 'true',
          tabIndex: -1,
          value: value === undefined || value === null ? '' : value,
          disabled: disabled ? true : undefined,
          onChange: function (event) { if (onChange) onChange(event.target.value) }
        }, options.map(function (o) {
          return React.createElement('option', { key: o.value, value: o.value, disabled: o.disabled ? true : undefined }, o.label)
        })),
        React.createElement('button', {
          ref: triggerRef,
          type: 'button',
          className: 'snd-select',
          role: 'combobox',
          'aria-haspopup': 'listbox',
          'aria-expanded': open ? 'true' : 'false',
          'aria-controls': open ? listId.current : undefined,
          'aria-activedescendant': open && active >= 0 ? listId.current + '-' + active : undefined,
          'aria-label': props.ariaLabel,
          disabled: disabled ? true : undefined,
          onClick: function () { if (open) close(); else openMenu() },
          onKeyDown: onKeyDown
        },
          React.createElement('span', { className: 'snd-select-label' }, current ? String(current.label) : ''),
          React.createElement('span', {
            className: 'snd-select-chev',
            'aria-hidden': 'true',
            dangerouslySetInnerHTML: { __html: ICON_CHEVRON }
          })),
        open && box ? React.createElement('div', {
          ref: menuRef,
          id: listId.current,
          role: 'listbox',
          className: 'snd-menu',
          'aria-label': props.ariaLabel,
          style: {
            width: box.width + 'px',
            left: box.left + 'px',
            top: box.top === undefined ? undefined : box.top + 'px',
            bottom: box.bottom === undefined ? undefined : box.bottom + 'px',
            maxHeight: box.maxHeight + 'px'
          }
        }, options.map(function (o, index) {
          return React.createElement('div', {
            key: o.value + ':' + index,
            id: listId.current + '-' + index,
            role: 'option',
            'data-index': index,
            'aria-selected': o.value === value ? 'true' : 'false',
            'aria-disabled': o.disabled ? 'true' : undefined,
            'data-active': index === active ? 'true' : undefined,
            className: 'snd-opt',
            onMouseEnter: function () { if (!o.disabled) setActive(index) },
            onClick: function () { pick(index) }
          },
            React.createElement('span', { className: 'snd-opt-label' }, String(o.label)),
            React.createElement('span', {
              className: 'snd-opt-check',
              'aria-hidden': 'true',
              dangerouslySetInnerHTML: { __html: ICON_CHECK }
            }))
        })) : null)
    }

    function SettingsPage() {
      useVersion()
      var fileRefs = React.useRef({})
      var pendingPick = React.useRef({})

      React.useEffect(function () {
        var onFocus = function () {
          var need = false
          for (var kind in pendingPick.current) {
            if (Object.prototype.hasOwnProperty.call(pendingPick.current, kind) && pendingPick.current[kind]) {
              pendingPick.current[kind] = false
              need = true
              var k = store.kinds[kind]
              if (k !== undefined && k.customUrl) k.sound = 'custom'
            }
          }
          if (need) bump()
        }
        try { window.addEventListener('focus', onFocus) } catch (e) {}
        return function () {
          try { window.removeEventListener('focus', onFocus) } catch (e) {}
          hideTip()
        }
      }, [])

      function openUpload(kind) {
        var el = fileRefs.current[kind]
        if (!el) return
        pendingPick.current[kind] = true
        try { el.click() } catch (e) {}
      }

      function onFilePicked(kind, e) {
        pendingPick.current[kind] = false
        var file = e.target && e.target.files && e.target.files[0]
        if (e.target) e.target.value = ''
        if (!file) return
        if (file.size > 3 * 1024 * 1024) return
        var reader = new window.FileReader()
        reader.onload = function () {
          try {
            var dataUrl = reader.result
            if (typeof dataUrl !== 'string' || dataUrl.indexOf('data:') !== 0) return
            var id = 'c' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6)
            store.audioLib[id] = { name: file.name, url: dataUrl }
            store.kinds[kind].sound = 'custom:' + id
            bump()
          } catch (err) {}
        }
        reader.onerror = function () {}
        reader.readAsDataURL(file)
      }

      function enabledCount() {
        var n = 0
        for (var i = 0; i < KIND_ORDER.length; i++) {
          var c = store.kinds[KIND_ORDER[i]]
          if (c.enabled) n += 1
        }
        return n
      }
      function modeCount(mode) {
        var n = 0
        for (var i = 0; i < KIND_ORDER.length; i++) {
          var c = store.kinds[KIND_ORDER[i]]
          if (c.enabled && c.mode === mode) n += 1
        }
        return n
      }

      function chip(key, label, on, onClick, disabled) {
        var dis = disabled === true
        var cls = 'snd-chip' + (on ? ' on' : '') + (dis ? ' dis' : '')
        return React.createElement('button', {
          type: 'button',
          className: cls,
          'data-chip': key,
          disabled: dis ? true : undefined,
          onClick: dis ? undefined : onClick
        },
          React.createElement('span', { className: 'snd-chip-dot' }),
          React.createElement('span', null, label),
          React.createElement('span', { className: 'snd-chip-state' }, on ? T('开', 'On') : T('关', 'Off')))
      }

      function setAll(v) {
        for (var i = 0; i < KIND_ORDER.length; i++) store.kinds[KIND_ORDER[i]].enabled = v
        bump()
      }

      function resetDefaults() {
        var d = defaultKinds()
        for (var i = 0; i < KIND_ORDER.length; i++) store.kinds[KIND_ORDER[i]] = d[KIND_ORDER[i]]
        store.master = true
        store.webBeep = true
        store.notifyEnabled = false
        UI.closed = {}
        UI.confirmHost = false
        bump()
        // v0.6.1：复位必须同步到宿主 —— 旧代码只改内存，宿主盘上还是旧的 beep，
        // 于是界面显示全「关」但后台照样响。这里把每个事件的模式一起推过去。
        var modes = {}
        for (var j = 0; j < KIND_ORDER.length; j++) modes[KIND_ORDER[j]] = 'off'
        hostFetch('/sysset', { method: 'POST', body: JSON.stringify({ eventModes: modes }) }).catch(function () {})
      }

      // 开启宿主提醒：先弹窗说明（默认全关 + Windows 会调 PowerShell / 可能被杀软拦），
      // 确认后一次性把 10 个事件的三选一写进宿主，避免宿主侧按旧默认值偷偷响。
      function enableHostAlert() {
        UI.confirmHost = false
        store.hostBeep = true
        bump()
        var modes = {}
        for (var i = 0; i < KIND_ORDER.length; i++) {
          var cfg = store.kinds[KIND_ORDER[i]]
          modes[KIND_ORDER[i]] = isValidMode(cfg.mode) ? cfg.mode : 'off'
        }
        hostFetch('/sysset', { method: 'POST', body: JSON.stringify({ hostBeep: true, eventModes: modes }) }).catch(function () {})
        persist()
      }

      // 设置页一行：左边标签、右边控件（v0.6.0 行式布局）
      function line(label, ctl, extraClass) {
        return React.createElement('div', { className: 'snd-line' + (extraClass ? ' ' + extraClass : '') },
          React.createElement('span', { className: 'snd-lbl' }, label),
          React.createElement('span', { className: 'snd-ctl' }, ctl))
      }

      function hostRow(kind) {
        if (store.hostBeep !== true) return null
        var cfg = store.kinds[kind]
        var hostDisabled = store.hostBeepCapable === false
        var notifyDisabled = store.hostNotifyCapable === false
        var mode = isValidMode(cfg.mode) ? cfg.mode : 'off'
        var hosts = hostSoundOptions()
        var seg = React.createElement('div', { className: 'snd-seg' },
          [['off', T('关', 'Off')], ['beep', T('响铃', 'Beep')], ['notify', T('通知', 'Notify')]].map(function (pair) {
            return React.createElement('button', {
              key: pair[0],
              type: 'button',
              className: 'snd-seg-btn' + (mode === pair[0] ? ' on' : ''),
              disabled: hostDisabled ? true : undefined,
              onClick: hostDisabled ? undefined : function () {
                // 0.6.0 修正：浏览器通知授权在这里申请（此前误挂在「试听」按钮上）
                if (pair[0] === 'notify') requestNotifyPermission()
                cfg.mode = pair[0]
                bump()
                var modes = {}
                modes[kind] = pair[0]
                hostFetch('/sysset', { method: 'POST', body: JSON.stringify({ eventModes: modes }) }).catch(function () {})
              }
            }, pair[1])
          }))
        var detail = null
        if (mode === 'beep') {
          detail = line(T('宿主音', 'Host sound'),
            [
              React.createElement(DrawnSelect, {
                key: 'sel',
                value: store.hostSounds[kind] || hostSoundDefaults()[kind],
                disabled: hostDisabled,
                ariaLabel: T('宿主音', 'Host sound'),
                nativeClass: 'snd-host-select',
                options: hosts,
                onChange: function (next) {
                  store.hostSounds[kind] = next
                  bump()
                  hostFetch('/sysset', { method: 'POST', body: JSON.stringify({ hostSounds: store.hostSounds }) }).catch(function () {})
                }
              }),
              iconButton(ICON_PLAY, T('试听这个宿主音', 'Preview this host sound'),
                hostDisabled ? undefined : function () { hostBeepPreview(kind) }, 'play snd-hostpreview')
            ])
        } else if (mode === 'notify') {
          detail = line(T('通知等级', 'Level'),
            [
              React.createElement(DrawnSelect, {
                key: 'sel',
                value: isValidLevel(cfg.level) ? cfg.level : 'normal',
                disabled: notifyDisabled,
                ariaLabel: T('通知等级', 'Level'),
                options: [
                  { value: 'silent', label: T('静默', 'Silent') },
                  { value: 'normal', label: T('普通', 'Normal') },
                  { value: 'important', label: T('重要', 'Important') }
                ],
                onChange: function (next) {
                  cfg.level = next
                  bump()
                  var levels = {}
                  levels[kind] = next
                  hostFetch('/sysset', { method: 'POST', body: JSON.stringify({ notifyLevels: levels }) }).catch(function () {})
                }
              }),
              iconButton(ICON_SEND, T('发一条测试通知', 'Send a test notification'),
                notifyDisabled ? undefined : function () {
                  hostFetch('/sysnotify', {
                    method: 'POST',
                    body: JSON.stringify({ kind: kind, level: isValidLevel(cfg.level) ? cfg.level : 'normal' })
                  }).catch(function () {})
                }, 'play snd-hostnotify')
            ])
          // Windows 专属：toast 要借 PowerShell 调 WinRT，杀软（如火绒）可能拦。默认全关，
          // 这里只在用户真的选了「通知」且是 Windows 时提示一次，不打扰其他平台。
          if (store.platform === 'win32') {
            detail = React.createElement('div', { className: 'snd-detail' },
              detail,
              React.createElement('div', { className: 'snd-hint' },
                T('系统通知可能被安全软件拦截；如您信任本插件，请在提示时允许放行一次。',
                  'Security software may block system notifications; allow it once if you trust this plugin.')))
          }
        }
        return React.createElement('div', { className: 'snd-hostwrap' },
          line(T('宿主提醒', 'Host alert'), seg),
          detail)
      }

      function card(kind) {
        var cfg = store.kinds[kind]
        var meta = KIND_META[kind]
        var head = React.createElement('div', { className: 'snd-row-hd' },
          React.createElement('span', { className: 'snd-row-name' }, meta.label),
          cfg.enabled ? null : React.createElement('span', { className: 'snd-badge' }, T('静音', 'Muted')),
          React.createElement('span', { className: 'snd-grow' }),
          switchButton(cfg.enabled, function () { cfg.enabled = !cfg.enabled; bump() }))

        // v0.6.0：标签在左、控件靠右；音量常驻可见（曾做成「点数字展开」，真机上被误认为功能消失）
        var children = [
          head,
          React.createElement('div', { className: 'snd-desc' }, meta.desc),
          line(T('网页音', 'Browser sound'),
            [
              React.createElement(DrawnSelect, {
                key: 'sel',
                value: cfg.sound,
                ariaLabel: T('网页音', 'Browser sound'),
                options: soundOptionList(kind).map(function (o) {
                  return { value: o.value, label: o.value === 'custom' ? T('自定义声音…', 'Custom sound…') : o.label }
                }),
                onChange: function (next) {
                  if (next === 'custom') { openUpload(kind); return }
                  cfg.sound = next
                  bump()
                }
              }),
              iconButton(ICON_PLAY, T('试听这个网页音', 'Preview this browser sound'),
                function () { testFire(kind) }, 'play')
            ]),
          line(T('音量', 'Volume'),
            React.createElement('div', { className: 'snd-vol' },
              React.createElement('input', {
                type: 'range',
                min: 0,
                max: 100,
                step: 5,
                value: Math.round(cfg.volume * 100),
                onChange: function (e) { cfg.volume = Number(e.target.value) / 100; bump() }
              }),
              React.createElement('span', { className: 'snd-vol-val' }, Math.round(cfg.volume * 100) + '%'))),
          hostRow(kind),
          React.createElement('input', {
            ref: function (el) { fileRefs.current[kind] = el },
            type: 'file',
            accept: 'audio/*',
            style: { display: 'none' },
            onChange: function (e) { onFilePicked(kind, e) }
          })
        ]
        return React.createElement('div', { key: kind, className: 'snd-row' + (cfg.enabled ? '' : ' off') }, children)
      }

      function group(g) {
        var closed = UI.closed[g.id] === true
        var on = 0
        for (var i = 0; i < g.kinds.length; i++) if (store.kinds[g.kinds[i]].enabled) on += 1
        var hd = React.createElement('div', {
          className: 'snd-grp-hd',
          onClick: function () { UI.closed[g.id] = !closed; bump() }
        },
          React.createElement('span', { className: 'snd-grp-caret' }, '▾'),
          React.createElement('span', { className: 'snd-grp-name' }, g.label),
          React.createElement('span', { className: 'snd-grp-count' }, on + '/' + g.kinds.length),
          React.createElement('span', { className: 'snd-grow' }),
          React.createElement('button', {
            type: 'button',
            className: 'snd-btn snd-btn-mini',
            onClick: function (e) {
              e.stopPropagation()
              for (var j = 0; j < g.kinds.length; j++) store.kinds[g.kinds[j]].enabled = true
              bump()
            }
          }, T('本组全开', 'All on')),
          React.createElement('button', {
            type: 'button',
            className: 'snd-btn snd-btn-mini',
            onClick: function (e) {
              e.stopPropagation()
              for (var j = 0; j < g.kinds.length; j++) store.kinds[g.kinds[j]].enabled = false
              bump()
            }
          }, T('本组全关', 'All off')),
          React.createElement('button', {
            type: 'button',
            className: 'snd-btn snd-btn-mini',
            onClick: function (e) { e.stopPropagation(); UI.closed[g.id] = !closed; bump() }
          }, closed ? T('展开', 'Expand') : T('收起', 'Collapse')))
        var body = closed ? null : React.createElement('div', { className: 'snd-grid' }, g.kinds.map(function (kind) { return card(kind) }))
        return React.createElement('div', { key: g.id, className: 'snd-grp' + (closed ? ' closed' : '') }, hd, body)
      }

      function diagnostics() {
        var open = UI.diagOpen === true
        var hd = React.createElement('div', {
          className: 'snd-diag-hd',
          onClick: function () { UI.diagOpen = !open; bump() }
        },
          React.createElement('span', { className: 'snd-grp-caret' }, '▾'),
          React.createElement('span', null, T('诊断信息', 'Diagnostics')))
        if (!open) return React.createElement('div', { className: 'snd-diag closed' }, hd)
        var rows = [
          [T('静态版', 'Static build'), versionText()],
          [T('宿主端点', 'Host endpoint'), hostApiAvailable === true ? T('已连接 /events', 'connected /events') : (hostApiAvailable === false ? T('不可用', 'unavailable') : T('未知', 'unknown'))],
          [T('宿主 boot', 'Host boot'), HOST_INFO.boot === null ? T('未知', 'unknown') : String(HOST_INFO.boot)],
          [T('已收事件', 'Events seen'), String(HOST_INFO.seq)],
          [T('语言', 'Language'), (localeBound ? T('已绑定', 'bound') : T('未绑定', 'unbound')) + ' · ' + (localeSvc !== null && typeof localeSvc.getLocale === 'function' ? String((localeSvc.getLocale() || {}).active) : '?') + ' · ' + LANG],
          [T('工作区静音标记', 'Workspace marks'), WS_MARK_STATS.rows + T(' 行 / ', ' rows / ') + WS_MARK_STATS.matched + T(' 匹配 / ', ' matched / ') + WS_MARK_STATS.shown + T(' 显示', ' shown')]
        ]
        return React.createElement('div', { className: 'snd-diag' }, hd,
          React.createElement('div', { className: 'snd-diag-bd' },
            React.createElement('div', { className: 'snd-kv' }, rows.reduce(function (acc, r, i) {
              acc.push(React.createElement('span', { key: 'k' + i, className: 'snd-kv-k' }, r[0]))
              acc.push(React.createElement('span', { key: 'v' + i, className: 'snd-kv-v' }, r[1]))
              return acc
            }, []))));
      }

      function workspaceGroup() {
        var items = workspaceItems()
        if (items.length === 0) return null
        var mutedCount = 0
        for (var i = 0; i < items.length; i++) {
          if (store.muted.indexOf(String(items[i].workspaceId)) >= 0) mutedCount += 1
        }
        return React.createElement('div', { className: 'snd-grp' },
          React.createElement('div', { className: 'snd-grp-hd' },
            React.createElement('span', { className: 'snd-grp-name' }, T('工作区静音', 'Workspace mute')),
            React.createElement('span', { className: 'snd-grp-count' }, mutedCount + '/' + items.length)),
          // 说明只写一次（每行重复同一句话既占地方又吵）
          React.createElement('div', { className: 'snd-grp-note' },
            T('静音后该工作区的所有会话都不出声，侧栏行会显示标记。',
              'Muted workspaces stay silent; their sidebar rows show a mark.')),
          React.createElement('div', { className: 'snd-grid' }, items.map(function (it) {
            var id = String(it.workspaceId)
            var muted = store.muted.indexOf(id) >= 0
            return React.createElement('div', { key: id, className: 'snd-row' + (muted ? ' off' : '') },
              React.createElement('div', { className: 'snd-row-hd' },
                React.createElement('span', { className: 'snd-row-name' }, workspaceLabelOf(it)),
                muted ? React.createElement('span', { className: 'snd-badge' }, T('静音', 'Muted')) : null,
                React.createElement('span', { className: 'snd-grow' }),
                switchButton(muted, function () { toggleWorkspaceMute(id) })))
          })))
      }

      function hostModal() {
        return React.createElement('div', { className: 'snd-modal' },
          React.createElement('div', { className: 'snd-modal-card' },
            React.createElement('div', { className: 'snd-modal-title' }, T('开启宿主提醒？', 'Enable host alerts?')),
            React.createElement('div', { className: 'snd-modal-body' },
              React.createElement('div', null, T('每个事件默认「关」（只影响宿主；浏览器声音照旧），开启后还需要逐个选择「响铃」或「通知」。',
                'Every event starts at Off (host only; browser sound is unaffected); pick Beep or Notify afterwards.')),
              React.createElement('div', null, T('「通知」需要调用系统通知接口，可能被安全软件拦截。如您信任本插件，请在安全软件提示时允许放行一次。',
                'Notify goes through the OS notification interface and may be blocked by security software. Allow it once if you trust this plugin.')),
              React.createElement('div', null, T('不想放行的话，可以只用「响铃」——它只播放声音，不经过系统通知。',
                'If you would rather not, use Beep only: it just plays a sound and never touches system notifications.'))),
            React.createElement('div', { className: 'snd-modal-acts' },
              React.createElement('button', {
                type: 'button',
                className: 'snd-btn',
                onClick: function () { UI.confirmHost = false; bump() }
              }, T('取消', 'Cancel')),
              React.createElement('button', {
                type: 'button',
                className: 'snd-btn snd-btn-accent',
                'data-act': 'host-enable',
                onClick: enableHostAlert
              }, T('开启', 'Enable')))))
      }

      return React.createElement('div', { className: 'snd-page' },
        React.createElement('div', { className: 'snd-hero' },
          React.createElement('div', { className: 'snd-hero-top' },
            React.createElement('div', null,
              React.createElement('div', { className: 'snd-title' }, T('声音提醒', 'Sound alerts')),
              React.createElement('div', { className: 'snd-sub' },
                enabledCount() + ' / ' + KIND_ORDER.length + T(' 个事件会提醒', ' events will alert') +
                (store.master ? '' : T('（总开关已关）', ' (master off)')))),
            React.createElement('span', { className: 'snd-grow' }),
            switchButton(store.master, function () { store.master = !store.master; bump() })),
          React.createElement('div', { className: 'snd-chips' },
            chip('webBeep', T('网页响铃', 'Browser sound'), store.webBeep, function () { store.webBeep = !store.webBeep; bump() }),
            chip('notify', T('网页通知', 'Web notifications'), store.notifyEnabled, function () {
              store.notifyEnabled = !store.notifyEnabled
              bump()
              if (store.notifyEnabled) requestNotifyPermission()
            }),
            chip('hostBeep', T('宿主蜂鸣', 'Host beep'), store.hostBeep === true, function () {
              if (store.hostBeep === true) { saveHostBeep(false); return }
              UI.confirmHost = true
              bump()
            }, store.hostBeepCapable === false)),
          // 只在两条「会出声」的通道都开着时才出现：同一台设备上只响一次
          store.webBeep && store.hostBeep === true ? React.createElement('div', { className: 'snd-dedupe' },
            React.createElement('span', { className: 'snd-dedupe-lbl' }, T('防双响', 'No double alert')),
            React.createElement('span', { className: 'snd-dedupe-hint' },
              onSameDevice()
                ? T('本页就在宿主这台机器上：开启后只响宿主那一声', 'This page runs on the host machine — turning it on keeps only the host alert')
                : T('本页在另一台设备上，不需要防双响', 'This page is on another device, so nothing is deduplicated')),
            React.createElement('span', { className: 'snd-grow' }),
            switchButton(store.dedupe, function () { store.dedupe = !store.dedupe; persist(); bump() })) : null),
        React.createElement('div', { className: 'snd-bulk' },
          React.createElement('button', { type: 'button', className: 'snd-btn', onClick: function () { setAll(true) } }, T('全部开启', 'All on')),
          React.createElement('button', { type: 'button', className: 'snd-btn', onClick: function () { setAll(false) } }, T('全部关闭', 'All off')),
          React.createElement('button', { type: 'button', className: 'snd-btn', onClick: resetDefaults }, T('恢复默认', 'Reset'))),
        KIND_GROUPS.map(group),
        workspaceGroup(),
        diagnostics(),
        React.createElement('div', { className: 'snd-foot' },
          React.createElement('b', null, T('总开关', 'Channels')),
          React.createElement('span', null, T('关掉哪个通道，就不再从它提醒',
            'Turn a channel off and it stops entirely')),
          React.createElement('b', null, T('每个事件', 'Per event')),
          React.createElement('span', null, T('卡片开关决定要不要响',
            'The card switch decides whether it alerts')),
          React.createElement('b', null, T('宿主提醒', 'Host alert')),
          React.createElement('span', null, T('三选一；选了响铃或通知就交给宿主。默认浏览器也会响，勾上「防双响」才只留宿主那一声',
            'Pick one; beep or notify hands the event to the host. The browser still plays by default — enable dedupe to keep only the host one'))),
        React.createElement('div', { className: 'snd-note' },
          versionText() + ' · ' + T('宿主提醒存宿主磁盘，自定义音频存浏览器（≤3MB）。',
            'Host alert settings live on host disk; custom audio in the browser (≤3MB).')),
        store.saveError ? React.createElement('div', { className: 'snd-note' },
          T('设置没能写进浏览器存储（可能是配额已满）：', 'Could not save to browser storage (quota?): ') + store.saveError) : null,
        UI.confirmHost ? hostModal() : null)
    }

    /* ---------------- 工作区静音（v0.5.10：设置页开关 + 标题旁只读标记） ---------------- */
    // 标记渲染在 body 下的独立覆盖层里（React 不管理这些节点），只按工作区行标题的
    // 屏幕坐标**移动位置**——不插入 React 子树、不删除，因此不存在「被重渲染冲掉再补回」
    // 的闪烁。滚动/尺寸变化/定时器只更新坐标。
    var WS_MARK_ATTR = 'data-chime-ws-mark'
    var WS_MARK_STATS = { rows: 0, matched: 0, shown: 0, tick: 0 }
    var overlayHost = null
    var overlayMarks = new Map() // wsId -> element
    var ICON_BELL_OFF_PLAIN = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="' + BELL_PATH + '"/>' +
      '<path d="' + SLASH_PATH + '" stroke="var(--dsw-alias-bg-surface,#151517)" stroke-width="5" stroke-linecap="round" fill="none"/>' +
      '<path d="' + SLASH_PATH + '" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" fill="none"/></svg>'

    function toggleWorkspaceMute(wsId) {
      var id = String(wsId)
      var i = store.muted.indexOf(id)
      if (i >= 0) store.muted.splice(i, 1)
      else store.muted.push(id)
      bump()
    }

    function workspaceTitleNode(row, title) {
      var all = row.querySelectorAll('span,div,button')
      var loose = null
      for (var i = 0; i < all.length; i++) {
        var el = all[i]
        if (el.children.length > 0) continue
        var text = el.textContent === null ? '' : el.textContent.trim()
        if (text === '') continue
        if (text === title) return el
        if (loose === null && text.indexOf(title) === 0) loose = el
      }
      return loose
    }

    /* ---------------- 设置导航项图标 ---------------- */
    // v0.6.2：改为注册外壳的 settings.section.icon 槽（见 NavBellIcon），下面这段只在
    // 槽没渲染的老版本上兜底。v0.5.10 的旧实现按「文字恰好等于分区标签、且有直属 svg」
    // 找行并打属性，图标由 CSS ::before 遮罩画出来（不往 React 子树插节点）。
    var NAV_MARK_ATTR = 'data-chime-nav'
    function syncNavIcon() {
      try {
        if (typeof document === 'undefined') return
        // 槽画出的图标已在页面上：清掉旧标记并让路，避免两套图标叠一起
        if (document.querySelector('[' + NAV_ICON_ATTR + ']') !== null) {
          var stale = document.querySelectorAll('[' + NAV_MARK_ATTR + ']')
          for (var s = 0; s < stale.length; s++) { try { stale[s].removeAttribute(NAV_MARK_ATTR) } catch (e) {} }
          return
        }
        var label = T('声音提醒', 'Sound Alerts')
        var svgs = document.querySelectorAll('svg')
        var best = null
        for (var i = 0; i < svgs.length; i++) {
          var row = svgs[i].parentElement
          if (row === null || row === undefined) continue
          if (row.textContent === null || row.textContent === undefined) continue
          if (String(row.textContent).trim() !== label) continue
          // 图标与文字同在一个行容器里；子元素越少越可能是行本体（避免命中整块面板）
          if (best === null || row.children.length < best.children.length) best = row
        }
        var marked = document.querySelectorAll('[' + NAV_MARK_ATTR + ']')
        for (var k = 0; k < marked.length; k++) {
          if (marked[k] !== best) { try { marked[k].removeAttribute(NAV_MARK_ATTR) } catch (e) {} }
        }
        if (best !== null) { try { best.setAttribute(NAV_MARK_ATTR, '1') } catch (e2) {} }
      } catch (err) {}
    }

    function ensureOverlay() {
      if (overlayHost !== null) return overlayHost
      if (typeof document === 'undefined') return null
      var host = document.createElement('div')
      host.className = 'snd-ws-marks'
      try { document.body.appendChild(host) } catch (e) { return null }
      overlayHost = host
      return host
    }

    function syncWorkspaceMarks() {
      try {
        if (typeof document === 'undefined') return
        var host = ensureOverlay()
        if (host === null) return
        var items = workspaceItems()
        var rows = document.querySelectorAll('div[role="treeitem"]')
        WS_MARK_STATS.rows = rows.length
        WS_MARK_STATS.matched = 0
        WS_MARK_STATS.tick = Date.now()
        var seen = new Set()
        for (var i = 0; i < items.length; i++) {
          var it = items[i]
          if (!it || typeof it.workspaceId !== 'string') continue
          var wsId = String(it.workspaceId)
          if (store.muted.indexOf(wsId) < 0) continue
          var title = workspaceLabelOf(it)
          var titleEl = null
          var rowEl = null
          for (var r = 0; r < rows.length; r++) {
            var cand = workspaceTitleNode(rows[r], title)
            if (cand !== null) { titleEl = cand; rowEl = rows[r]; break }
          }
          if (titleEl === null || rowEl === null) continue
          WS_MARK_STATS.matched += 1
          var mark = overlayMarks.get(wsId)
          if (mark === undefined) {
            mark = document.createElement('span')
            mark.className = 'snd-ws-mark'
            mark.setAttribute(WS_MARK_ATTR, wsId)
            mark.title = T('该工作区已静音（设置 → 声音提醒 里可关闭）', 'This workspace is muted (turn it off in Settings → Sound alerts)')
            mark.innerHTML = ICON_BELL_OFF_PLAIN
            try { host.appendChild(mark) } catch (e) { continue }
            overlayMarks.set(wsId, mark)
          }
          var rect = rowEl.getBoundingClientRect()
          if (rect.width === 0 && rect.height === 0) continue
          // 位置：贴在该行「...」操作按钮的左侧（实测其矩形，不再猜偏移量）；
          // 没有按钮时退回行右侧内部 72px。
          var btns = rowEl.querySelectorAll('button')
          var anchorLeft = rect.right - 72
          if (btns.length > 0) {
            var last = btns[btns.length - 1]
            var br = last.getBoundingClientRect()
            if (br.width > 0) anchorLeft = br.left - 19
          }
          mark.style.left = Math.round(anchorLeft) + 'px'
          mark.style.top = Math.round(rect.top + rect.height / 2 - 7) + 'px'
          // 悬停中的行会浮现操作按钮，布局随之变化——此时隐藏标记，避免跳动与遮挡
          var hovering = false
          try { hovering = !!(rowEl.matches && rowEl.matches(':hover')) } catch (e) { hovering = false }
          mark.style.display = hovering ? 'none' : ''
          seen.add(wsId)
        }
        // 未静音 / 不在视野内的工作区：隐藏而非删除（删除会重新触发插入，容易抖动）
        overlayMarks.forEach(function (el, id) {
          if (!seen.has(id)) el.style.display = 'none'
        })
        WS_MARK_STATS.shown = seen.size
      } catch (err) {}
    }

    function teardownOverlay() {
      try {
        overlayMarks.forEach(function (el) { try { el.remove() } catch (e) {} })
        overlayMarks.clear()
        if (overlayHost !== null) { try { overlayHost.remove() } catch (e) {} }
        overlayHost = null
      } catch (err) {}
    }

    /* ---------------- 插件主体 ---------------- */
    // timer 必须声明：apply 使用 ctx.interval/ctx.timeout（mixin 访问器内部解析
    // ctx['timer']，未声明时 fiber 代理会抛 "cannot get property "timer" without
    // inject"——静态客户端启动失败即由此而来；与动态版 client.js 的声明保持一致）。
    var inject = ['timer', 'slots', 'sessions', 'workspaces', 'locale']

    function apply(ctx) {
      workspacesSvc = ctx.workspaces
      bindLocale(ctx)
      ctx.effect(function () {
        return function () {
          try {
            var stale = document.querySelectorAll('[' + WS_MARK_ATTR + ']')
            for (var i = 0; i < stale.length; i++) { try { stale[i].remove() } catch (e) {} }
          } catch (e) {}
        }
      })
      var disposeWatcher = startWatcher(ctx)
      ctx.effect(function () { return disposeWatcher })

      // v0.5.8：宿主事件轮询（1500ms ≈ 宿主 3s 节流的一半，保证不漏事件）。
      // 必须放在 document 守卫之外——它不依赖 DOM，且在无 document 环境下
      // 也应当继续工作（事件检测与 DOM 注入无关）。
      ctx.interval(pollHostEvents, 1500)
      // 工作区标题旁标记的同步（置后：不改动既有 interval 的注册顺序）
      // 覆盖层标记：定时与滚动/尺寸变化时只更新坐标（不插入 React 子树，天然不闪）
    ctx.interval(function () { bindLocale(ctx); syncWorkspaceMarks(); syncNavIcon() }, 800)

    // 侧栏滚动 / 窗口尺寸变化：只重算坐标（覆盖层节点不重建，不会闪）
    var onReflow = function () { try { syncWorkspaceMarks() } catch (e) {} }
    // 鼠标进出工作区行：立刻重算（悬停会改变行内布局）
    var hoverTimer = null
    var onHover = function () {
      if (hoverTimer !== null) return
      hoverTimer = setTimeout(function () { hoverTimer = null; try { syncWorkspaceMarks() } catch (e) {} }, 60)
    }
    try {
      document.addEventListener('mouseover', onHover, true)
      document.addEventListener('mouseout', onHover, true)
    } catch (e) {}
    ctx.effect(function () {
      return function () {
        try { document.removeEventListener('mouseover', onHover, true) } catch (e) {}
        try { document.removeEventListener('mouseout', onHover, true) } catch (e) {}
        if (hoverTimer !== null) clearTimeout(hoverTimer)
      }
    })
    try {
      document.addEventListener('scroll', onReflow, true)
      window.addEventListener('resize', onReflow)
    } catch (e) {}
    ctx.effect(function () {
      return function () {
        try { document.removeEventListener('scroll', onReflow, true) } catch (e) {}
        try { window.removeEventListener('resize', onReflow) } catch (e) {}
        teardownOverlay()
      }
    })
      ctx.timeout(function () { bindLocale(ctx); syncWorkspaceMarks(); syncNavIcon() }, 1200)
      // 语言变化后重注册：外壳的导航列表靠注册账本（ledger）的 bump 触发重渲染。
      // 文字本身由 label thunk 每次投影重读，所以 id 保持不变——原先「换 id 才刷新」
      // 的做法会让分区在英文下叫 chime-en、中文下叫 chime-zh，既难查也丢掉了
      // 「重注册同 id 即替换该格子」的官方语义。
      var settingsDispose = null
      function registerSettings() {
        if (settingsDispose !== null) { try { settingsDispose() } catch (e) {} }
        settingsDispose = ctx.slots.inject('settings.section', function () {
          return ctx.slots.register({
            name: 'settings.section',
            id: 'chime-alerts',
            order: 25,
            // thunk：外壳每次投影都重新调用，语言跟着 locale 走（SlotLabel = string | (() => string)）
            label: function () { return T('声音提醒', 'Sound Alerts') }
          }, SettingsPage)
        })
      }
      registerSettings()

      // 导航图标（v0.6.2）：注册进外壳的 settings.section.icon 槽，id 与分区一致。
      // 槽未声明时 slots.inject 是惰性的（回调不执行、不抛错），老版本仍走 syncNavIcon 的兜底。
      var iconDispose = null
      iconDispose = ctx.slots.inject('settings.section.icon', function () {
        return ctx.slots.register({
          name: 'settings.section.icon',
          id: 'chime-alerts',
          order: 25
        }, NavBellIcon)
      })
      ctx.effect(function () { return function () { if (iconDispose !== null) { try { iconDispose() } catch (e) {} } } })
      ctx.effect(function () { return function () { if (settingsDispose !== null) { try { settingsDispose() } catch (e) {} } } })
    }

    exports.apply = apply
    exports.inject = inject
    return module.exports
  },
})
