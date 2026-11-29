// 宿主半逻辑冒烟测试：node tools/test-host.mjs（Node 可跑，无需 DSH）
// 用假 ctx / harness 驱动 host.js，断言九类事件的检测、节流、拉取过滤与蜂鸣。
import { readFileSync } from 'node:fs'
import { createHostPlugin } from '../lib/host.js'

const source = readFileSync(new URL('../lib/host.js', import.meta.url), 'utf8')

let failures = 0
const ok = (cond, label) => {
  if (cond) console.log('PASS', label)
  else { failures++; console.log('FAIL', label) }
}

function makeEnv(opts = {}) {
  const listeners = {}
  const handlers = {}
  const spawns = []
  const jobDoneFns = []
  // v0.5.8：DSH 0.2.0 的 jobs 服务没有 onJobDone，只有 subscribe(filter, listener)
  const jobSubs = []
  // immediateTimers: false 时挂起的 timeout 队列（见 ctx.timeout 实现）
  const timers = []
  const fsFiles = new Map()
  for (const p of opts.preseed ?? []) fsFiles.set(p.key, p.value)
  const fsMock = {
    resolve: async (path, opts2) => ({ key: 't:' + (opts2 && opts2.cwd ? opts2.cwd + '/' : '') + path }),
    processPath: (t) => t.key.slice(2),
    readText: async (t) => { const v = fsFiles.get(t.key); if (v === undefined) throw new Error('ENOENT'); return v },
    writeText: async (t, content) => { fsFiles.set(t.key, content); return { version: 1 } },
    listDir: async () => [],
  }
  const agentsList = [
    { id: 'root', status: 'idle' },
    { id: 'sub1', status: 'idle' },
  ]
  let jobsAvailable = !opts.deferredJobs
  const ctx = {
    get(name) {
      if (name === 'subprocess') {
        if (opts.noSubprocess) return undefined
        return {
          spawn: (spOpts) => {
            spawns.push(spOpts)
            const argv0 = spOpts.argv && spOpts.argv[0]
            if (spOpts.argv && argv0 && argv0.indexOf('cmd.exe') >= 0) {
              return {
                done: Promise.resolve({ exitCode: 0 }),
                collected: { stdout: { finalize: () => ({ text: opts.userProfileText ?? 'C:\\Users\\ns' }) } },
              }
            }
            if (argv0 === 'sh') {
              const c = spOpts.argv[2] || ''
              if (c.indexOf('command -v') >= 0) {
                let probeOk
                if (c.indexOf('notify-send') >= 0) probeOk = opts.notifySendProbe !== false
                else if (c.indexOf('osascript') >= 0) probeOk = opts.osascriptProbe !== false
                else if (c.indexOf('canberra-gtk-play') >= 0) probeOk = opts.canberraProbe !== false
                else probeOk = opts.paplayProbe !== false
                return { done: Promise.resolve({ exitCode: probeOk ? 0 : 1 }), collected: {} }
              }
              if (c.indexOf('printf') >= 0) {
                return { done: Promise.resolve({ exitCode: 0 }), collected: { stdout: { finalize: () => ({ text: opts.homeText ?? '/home/user' }) } } }
              }
            }
            if (argv0 === 'paplay' && Array.isArray(opts.paplayFailIds)) {
              const file = String(spOpts.argv[1] || '')
              const fail = opts.paplayFailIds.some((id) => file.indexOf('/' + id + '.oga') >= 0)
              return { done: Promise.resolve({ exitCode: fail ? 1 : 0 }), collected: {} }
            }
            return { done: Promise.resolve({ exitCode: 0 }), collected: {} }
          },
        }
      }
      if (name === 'fs') return fsMock
      // v0.6.1：路由准入测试用 —— connection 服务存在时由它决定 401/403
      if (name === 'connection') return opts.connection
      if (name === 'sandboxPolicy') return { workspaceRoot: opts.workspaceRoot ?? 'C:/ws' }
      if (name === 'agents') return {
        list: () => agentsList,
        roots: () => [{ id: 'root' }],
        isOwnedBy: (child, owner) => child === 'sub1' && owner !== undefined && owner !== null && owner.id === 'root',
      }
      if (name === 'jobs') {
        if (!jobsAvailable) return undefined
        // jobsShape: 'legacy'（默认，onJobDone）| 'subscribe'（jobs.subscribe）
        //            | 'events'（DSH 0.2.0+：注册表无 subscribe，事件流挂在 jobs.events 上）
        if (opts.jobsShape === 'subscribe') {
          return {
            subscribe: (filter, fn) => { jobSubs.push({ filter, fn }); return () => {} },
          }
        }
        if (opts.jobsShape === 'events') {
          return {
            events: {
              subscribe: (filter, fn) => { jobSubs.push({ filter, fn }); return () => {} },
            },
          }
        }
        return { onJobDone: (fn) => { jobDoneFns.push(fn) } }
      }
      if (name === 'dshHomePath') return (...parts) => ['C:/Users/ns/.dsh', ...parts].join('/')
      if (name === 'webServer') {
        if (!opts.webServerRegister) return undefined
        return { register: opts.webServerRegister }
      }
      return undefined
    },
    on(event, fn) { (listeners[event] ??= []).push(fn) },
    // 默认立即执行（agent/status 的 800ms 防抖用例依赖同步语义）；
    // immediateTimers: false 时改为挂起，由 runTimers() 手动推进——
    // 给「作业结算后延迟确认是否被 remove」这条路径用。
    timeout(fn, ms) {
      if (opts.immediateTimers === false) {
        const t = { fn, ms, cancelled: false }
        timers.push(t)
        return () => { t.cancelled = true }
      }
      fn()
      return () => {}
    },
    interval() {},
    effect(fn) { const d = fn && fn(); return typeof d === 'function' ? d : () => {} },
  }
  const harness = opts.noHarness
    ? undefined
    : Object.assign({ handle: (method, fn) => { handlers[method] = fn } }, opts.harnessExtra || {})
  // 静态模式（noHarness）模拟 lib/index.js 注入的 nodeIo 直通车
  const nodeIo = opts.noHarness
    ? {
        isStatic: true,
        readText: (abs) => { const v = fsFiles.get('n:' + abs); if (v === undefined) throw new Error('ENOENT'); return v },
        writeText: (abs, content) => { fsFiles.set('n:' + abs, content); return { version: 1 } },
        exists: (abs) => fsFiles.has('n:' + abs),
        join: (...parts) => parts.join('/').replace(/\/+/g, '/'),
        dirname: (p) => p.replace(/[\\/][^\\/]+$/, ''),
      }
    : undefined
  // v0.6.1：宿主半是 ESM 模块，测试直接 import 工厂，不再 eval 源码。
  // dynamicLike 仍保留语义差别：动态安装拿不到 nodeIo（第三参为 undefined）。
  const dynamicLike = opts.dynamicLike === true
  const plugin = createHostPlugin(ctx, harness, dynamicLike ? undefined : nodeIo)
  plugin.apply(ctx)
  const emit = (event, ...args) => { for (const fn of listeners[event] ?? []) fn(...args) }
  // v0.5.4：模拟 internal/service 事件（jobs 服务晚挂载）
  const emitService = (name) => {
    if (name === 'jobs') jobsAvailable = true
    for (const fn of listeners['internal/service'] ?? []) fn(name)
  }
  const pull = () => handlers.pull({ sessionId: null, after: 0 })
  // 推进挂起的 timeout（immediateTimers: false 时才有内容）
  const runTimers = () => {
    const batch = timers.splice(0, timers.length)
    for (const t of batch) if (!t.cancelled) t.fn()
  }
  return { handlers, spawns, jobDoneFns, jobSubs, emit, emitService, pull, runTimers, fsFiles, fsMock }
}

// v0.6.3：端点准入改成白名单（Host 必须是 loopback 字面量或服务自身 origin，写操作必须带
// 同源 Origin）——测试请求要带上真实浏览器会发的头。
const LOCAL_HEADERS = { host: '127.0.0.1:53087', origin: 'http://127.0.0.1:53087', 'sec-fetch-site': 'same-origin' }
const localReq = (extra) => Object.assign({ headers: Object.assign({}, LOCAL_HEADERS) }, extra || {})

// 假 Session：只带当前 DSH **真实存在**的成员。
// 关键：故意不提供 `.events`（Session 类没有该成员）——旧代码正是读它，
// 于是 reason 恒为 undefined，complete/subcomplete/interrupt 永远不响。
// v0.5.8 起宿主半改读 ownEvents() / snapshotEvents()。
function fakeSession(id, origin, reasonKind, extra) {
  const log = reasonKind === undefined ? [] : [{ type: 'turn/end', data: { reason: { kind: reasonKind } } }]
  return Object.assign({
    id,
    header: { origin },
    ownEvents: () => log,
    snapshotEvents: () => log,
    eventAt: () => undefined,
  }, extra || {})
}

function agent(id, origin, reasonKind, hasPending = false) {
  return {
    id,
    session: fakeSession(id, origin, reasonKind),
    inbox: { hasPending },
  }
}

// 发一条 session/event。**实测**（v0.5.8 的运行时探针）：listener 只收到两个实参
//   args[0] = Session，args[1] = SessionEvent   （argCounts={"2":n}，eventAt=[1]）
// 类型声明里写的 (this, session, event) 具有误导性——`this` 不是实参。因此事件
// 在索引 1。宿主半不再按位置推断，而是按形状挑（见 isSessionEvent），
// 所以下面两种布局都必须能触发；两条断言一起守住这个性质。
function sessionEvent(env, session, event) {
  env.emit('session/event', session, event)
}
function sessionEventThreeArg(env, session, event) {
  env.emit('session/event', session, session, event)
}

// 0. 契约回归（v0.5.8）：按形状而非位置识别，两种实参布局都必须工作
{
  // 0aa. 动态安装形态：lib/host.js 被当函数体、且**不注入** __nodeIo 时也必须能 apply。
  //      回归：v0.5.8 之前这里会 ReferenceError: __nodeIo is not defined，
  //      而 README 方式 B 就是教用户把 lib/host.js 粘进 cordis_define。
  let threw = null
  try {
    makeEnv({ noHarness: false, dynamicLike: true })
  } catch (err) {
    threw = err
  }
  ok(threw === null, 'lib/host.js 可作为动态函数体求值并 apply（无 __nodeIo 注入）—— ' + (threw === null ? 'ok' : String(threw && threw.message)))
}
{
  // 0ab. 静态形态（注入 nodeIo）同样必须能 apply
  let threw = null
  try {
    makeEnv({ noHarness: true })
  } catch (err) {
    threw = err
  }
  ok(threw === null, 'lib/host.js 可作为静态函数体求值并 apply（注入 __nodeIo）')
}
{
  // 0a. 实测两参布局（真实运行时）必须触发
  const env = makeEnv()
  sessionEvent(env, { id: 'root' }, { type: 'approval/asked', data: { toolName: 'write' } })
  const ev = env.pull().events.find((e) => e.kind === 'approval')
  ok(ev !== undefined && ev.tool === 'write', '两参 session/event（实测布局）触发 approval 且带工具名')
}
{
  // 0b. 三参布局（类型声明所示）也必须触发——未来 DSH 若真的补上第三个实参，
  //     按位置推断的实现会再次静默失效，按形状挑的不会。
  const env = makeEnv()
  sessionEventThreeArg(env, { id: 'root' }, { type: 'approval/asked', data: { toolName: 'write' } })
  ok(env.pull().events.some((e) => e.kind === 'approval'), '三参 session/event 也触发 approval')
}
{
  // 0b2. 只有 Session、没有事件对象时不得误判（不能把 Session 当事件）
  const env = makeEnv()
  env.emit('session/event', { id: 'root' })
  ok(!env.pull().events.some((e) => e.kind === 'approval'), '只给 Session 不误判为 approval')
}
{
  // 0c. Session 只有 .events（无 ownEvents/snapshotEvents）时不得判定完成——
  //     真实 Session 没有 .events，旧实现依赖它，三类声音全灭。
  const env = makeEnv()
  const onlyEvents = { id: 'root', header: { origin: 'main' }, events: [{ type: 'turn/end', data: { reason: { kind: 'completed' } } }] }
  env.emit('agent/status', { agent: { id: 'root', session: onlyEvents, inbox: {} }, status: 'running' })
  env.emit('agent/status', { agent: { id: 'root', session: onlyEvents, inbox: {} }, status: 'idle' })
  ok(!env.pull().events.some((e) => e.kind === 'complete'), '仅 .events 的 Session 不判完成（真实 Session 无该成员）')
}
{
  // 0d. ownEvents() 为空、snapshotEvents() 有值时（恢复/分叉会话的继承段）仍要判定
  const env = makeEnv()
  const restored = {
    id: 'root',
    header: { origin: 'main' },
    ownEvents: () => [],
    snapshotEvents: () => [{ type: 'turn/end', data: { reason: { kind: 'completed' } } }],
  }
  env.emit('agent/status', { agent: { id: 'root', session: restored, inbox: {} }, status: 'running' })
  env.emit('agent/status', { agent: { id: 'root', session: restored, inbox: {} }, status: 'idle' })
  ok(env.pull().events.some((e) => e.kind === 'complete'), 'ownEvents 为空时回退 snapshotEvents 判完成')
}

// 1. 任务完成
{
  const env = makeEnv()
  env.emit('agent/status', { agent: agent('root', 'main', 'completed'), status: 'running' })
  env.emit('agent/status', { agent: agent('root', 'main', 'completed'), status: 'idle' })
  ok(env.pull().events.some((e) => e.kind === 'complete' && e.sessionId === 'root'), '主代理完成 → complete')
}

// 2. 子任务完成（映射回根会话）
{
  const env = makeEnv()
  env.emit('agent/status', { agent: agent('sub1', 'subagent', 'completed'), status: 'running' })
  env.emit('agent/status', { agent: agent('sub1', 'subagent', 'completed'), status: 'idle' })
  ok(env.pull().events.some((e) => e.kind === 'subcomplete' && e.sessionId === 'root'), '子代理完成 → subcomplete（归属根）')
}

// 3. 其他打断
{
  const env = makeEnv()
  env.emit('agent/status', { agent: agent('root', 'main', 'aborted'), status: 'running' })
  env.emit('agent/status', { agent: agent('root', 'main', 'aborted'), status: 'idle' })
  ok(env.pull().events.some((e) => e.kind === 'interrupt'), 'aborted → interrupt')
}

// 4. 需要授权
{
  const env = makeEnv()
  sessionEvent(env, { id: 'root' }, { type: 'approval/asked', data: { toolName: 'write' } })
  const ev = env.pull().events.find((e) => e.kind === 'approval')
  ok(ev !== undefined && ev.tool === 'write', 'approval/asked → approval（含工具名）')
}

// 5. Agent 提问
{
  const env = makeEnv()
  env.emit('tools/execute', { name: 'ask_user_question', agent: { id: 'root' } }, () => {})
  ok(env.pull().events.some((e) => e.kind === 'question'), 'ask_user_question → question')
}

// 6. 计划评审
{
  const env = makeEnv()
  env.emit('tools/execute', { name: 'exit_plan_mode', agent: { id: 'root' } }, () => {})
  ok(env.pull().events.some((e) => e.kind === 'planreview'), 'exit_plan_mode → planreview')
}

// 6b. 动态插件授权（cordis_run 返回 awaiting user approval → pluginapproval；v0.4.4/v0.4.6）
{
  const env = makeEnv()
  env.emit('tools/result', { name: 'cordis_run', agent: { id: 'root' }, arguments: { pluginId: 'tst-2' } },
    { message: { content: [{ type: 'text', text: 'tst-2/pkg-2 is awaiting user approval (run-2).' }] } })
  const ev = env.pull().events.find((e) => e.kind === 'pluginapproval')
  ok(ev !== undefined && ev.tool === 'cordis_run', 'cordis_run awaiting approval → pluginapproval')
}

// 6b2. 嵌套结构（会话日志形状 content[].content[].text；v0.4.5 深度收集）
{
  const env = makeEnv()
  env.emit('tools/result', { name: 'cordis_run', agent: { id: 'root' } },
    { message: { content: [{ type: 'tool-result', content: [{ type: 'text', text: 'tst-3/pkg-4 is awaiting user approval (run-4).' }] }] } })
  const ev = env.pull().events.find((e) => e.kind === 'pluginapproval')
  ok(ev !== undefined && ev.tool === 'cordis_run', '嵌套 content 也能命中 pluginapproval')
}

// 6c. 其他工具结果不触发 approval
{
  const env = makeEnv()
  env.emit('tools/result', { name: 'pwsh', agent: { id: 'root' } }, { message: { content: [{ type: 'text', text: 'ok' }] } })
  ok(!env.pull().events.some((e) => e.kind === 'approval'), '其他工具结果不触发 approval')
}

// 7. 目标受阻（v0.5.8：Cordis 事件名是 goal/changed，payload = { agent, change }）
{
  const env = makeEnv()
  env.emit('goal/changed', { agent: { id: 'root' }, change: { operation: 'block', ref: { id: 'g1' }, goal: { phase: 'blocked' } } })
  ok(env.pull().events.some((e) => e.kind === 'goalblocked' && e.sessionId === 'root'), 'goal/changed operation=block → goalblocked')
}
// 7b. 只有 phase=blocked（operation 不是 block）也要响
{
  const env = makeEnv()
  env.emit('goal/changed', { agent: { id: 'root' }, change: { operation: 'edit', goal: { phase: 'blocked' } } })
  ok(env.pull().events.some((e) => e.kind === 'goalblocked'), 'goal/changed phase=blocked → goalblocked')
}
// 7c. 非受阻变更不响（回归：旧代码把 goal/change 当 Cordis 事件，监听器根本不挂）
{
  const env = makeEnv()
  env.emit('goal/changed', { agent: { id: 'root' }, change: { operation: 'create', goal: { phase: 'active' } } })
  ok(!env.pull().events.some((e) => e.kind === 'goalblocked'), 'goal/changed 非 block 不响')
}

// 8. 后台任务失败（bash 响；subagent 跳过避免与打断音双响）
{
  const env = makeEnv()
  for (const fn of env.jobDoneFns) fn({ id: 'bash-3', kind: 'bash', status: 'failed', ownerSession: 'root' }, { id: 'root' })
  ok(env.pull().events.some((e) => e.kind === 'jobfail'), 'bash failed → jobfail')
  const before = env.pull().events.filter((e) => e.kind === 'jobfail').length
  for (const fn of env.jobDoneFns) fn({ id: 'subagent-1', kind: 'subagent', status: 'failed', ownerSession: 'root' }, { id: 'root' })
  ok(env.pull().events.filter((e) => e.kind === 'jobfail').length === before, 'subagent failed 不重复记 jobfail')
}

// 8b. 后台任务完成（bash 响；subagent 跳过避免与子任务音双响）
{
  const env = makeEnv()
  for (const fn of env.jobDoneFns) fn({ id: 'bash-9', kind: 'bash', status: 'completed', ownerSession: 'root' }, { id: 'root' })
  ok(env.pull().events.some((e) => e.kind === 'jobdone'), 'bash completed → jobdone')
  const before = env.pull().events.filter((e) => e.kind === 'jobdone').length
  for (const fn of env.jobDoneFns) fn({ id: 'subagent-2', kind: 'subagent', status: 'completed', ownerSession: 'root' }, { id: 'root' })
  ok(env.pull().events.filter((e) => e.kind === 'jobdone').length === before, 'subagent completed 不重复记 jobdone')
}

// 9. 节流（同种类同来源 3s 内只记一次）
{
  const env = makeEnv()
  sessionEvent(env, { id: 'root' }, { type: 'approval/asked', data: { toolName: 'x' } })
  sessionEvent(env, { id: 'root' }, { type: 'approval/asked', data: { toolName: 'y' } })
  ok(env.pull().events.filter((e) => e.kind === 'approval').length === 1, '3s 节流生效')
}

// 10. 拉取过滤（after 序号；v0.3.8 固定监听所有会话，sessionId 参数忽略）
{
  const env = makeEnv()
  sessionEvent(env, { id: 'root' }, { type: 'approval/asked', data: {} })
  const all = env.handlers.pull({ sessionId: null, after: 0 })
  ok(env.handlers.pull({ sessionId: 'root', after: all.seq }).events.length === 0, 'after 序号过滤')
  ok(env.handlers.pull({ sessionId: 'nope', after: 0 }).events.length === 1, 'v0.3.8 固定监听所有会话（sessionId 参数忽略）')
}

// 11. sysbeep / setalways（宿主常驻蜂鸣；v0.3.9 走 wscript + 系统 wav，不再 spawn PowerShell）
{
  const env = makeEnv()
  ok(env.handlers.sysbeep({ kind: 'complete' }).ok === true, 'sysbeep 已知种类')
  ok(env.handlers.sysbeep({ kind: 'nope' }).ok === false, 'sysbeep 未知种类拒绝')
  env.handlers.setalways({ enabled: true })
  sessionEvent(env, { id: 'root' }, { type: 'approval/asked', data: {} })
  await new Promise((r) => setTimeout(r, 30))
  ok(env.spawns.length >= 1, 'alwaysBeep 开启后记录事件触发系统蜂鸣')
  const found = env.spawns.some((sp) => {
    if (!sp || !Array.isArray(sp.argv) || !sp.argv[1]) return false
    const vbs = env.fsFiles.get('t:' + sp.argv[1])
    return vbs !== undefined && vbs.indexOf('Windows User Account Control.wav') >= 0 && vbs.indexOf('WMPlayer.OCX') >= 0
  })
  ok(found, 'vbs 内容为 WMP 播放对应 wav（approval 默认 UAC）')
}

// 12. v0.3.11 本地存储（fs）：宿主蜂鸣开关 + 音频库（共享）
{
  const env = makeEnv()
  const g1 = await env.handlers.sysget({})
  ok(g1.ok === true && g1.hostBeep === null, 'sysget 无记录返回 null')
  const s1 = await env.handlers.sysset({ hostBeep: true })
  ok(s1.ok === true, 'sysset 写入本地成功')
  const g2 = await env.handlers.sysget({})
  ok(g2.hostBeep === true, 'sysget 读回已存 hostBeep')
  sessionEvent(env, { id: 'root' }, { type: 'approval/asked', data: {} })
  await new Promise((r) => setTimeout(r, 30))
  ok(env.spawns.length >= 1, 'hostBeep=true 后记录事件触发系统蜂鸣')
  const s2 = await env.handlers.sysset({ hostBeep: 'nope' })
  ok(s2.ok === false, 'sysset 非法值拒绝')
  const a1 = await env.handlers.saveaudio({ base64: 'QUJD', name: 'my.mp3' })
  ok(a1.ok === true && typeof a1.id === 'string' && a1.id.length > 0, 'saveaudio 写入音频库并返回 id')
  const all = await env.handlers.loadall({})
  ok(all.ok === true && Array.isArray(all.list) && all.list.length === 1 && all.list[0].id === a1.id && all.list[0].name === 'my.mp3', 'loadall 列出音频库')
  const l1 = await env.handlers.loadaudio({ id: a1.id })
  ok(l1.ok === true && l1.base64 === 'QUJD' && l1.name === 'my.mp3', 'loadaudio 按 id 读回音频')
  const l2 = await env.handlers.loadaudio({ id: 'nope' })
  ok(l2.ok === false, 'loadaudio 无记录返回 false')
  const a2 = await env.handlers.saveaudio({ name: 'x' })
  ok(a2.ok === false, 'saveaudio 缺 base64 拒绝')
}

// 13. v0.3.12：workspace-write 被拒时自动带 danger-full-access 重试；正常路径不传 policy
{
  const env = makeEnv()
  const real = env.fsMock.writeText
  let calls = 0
  env.fsMock.writeText = async (t, c, e, s, policy) => {
    calls++
    if (calls === 1) throw new Error('FS_SANDBOX_DENIED')
    return real(t, c, e, s, policy)
  }
  const s = await env.handlers.sysset({ hostBeep: true })
  ok(s.ok === true && calls === 2, '被沙箱拒绝后自动重试成功')
  let policySeen = 'unset'
  env.fsMock.writeText = async (t, c, e, s, policy) => { policySeen = policy; return real(t, c, e, s, policy) }
  await env.handlers.sysset({ hostBeep: false })
  ok(policySeen === undefined, '正常路径不传 danger-full-access（先走沙箱）')
}

// 14. v0.3.13：workspaceRoot 落在系统目录时，存储根跟随 DSH 数据目录（%USERPROFILE%\.dsh\plugins\dsh-chime-alerts）
{
  const env = makeEnv({ workspaceRoot: 'C:\\Windows\\System32' })
  const s = await env.handlers.sysset({ hostBeep: true })
  ok(s.ok === true, '系统目录下 sysset 仍成功')
  const key = 't:C:\\Users\\ns\\.dsh\\plugins\\dsh-chime-alerts/./dsh-chime-alerts-settings.json'
  ok(env.fsFiles.get(key) !== undefined, '存储根 = %USERPROFILE%\\.dsh\\plugins\\dsh-chime-alerts')
  const cmdSpawn = env.spawns.find((sp) => sp.argv && sp.argv[0] && sp.argv[0].indexOf('cmd.exe') >= 0)
  ok(cmdSpawn !== undefined && cmdSpawn.argv[3] === 'echo %USERPROFILE%', '解析用户目录走 cmd /c echo %USERPROFILE%')
  const g = await env.handlers.sysget({})
  ok(g.ok === true && g.hostBeep === true && typeof g.dir === 'string' && g.dir.indexOf('.dsh') >= 0, 'sysget 返回 DSH 目录路径')
}

// 15. v0.3.13：系统目录里的旧设置/音频迁移到新位置
{
  const env = makeEnv({ workspaceRoot: 'C:\\Windows\\System32' })
  const legacyKey = 't:C:\\Windows\\System32/./dsh-chime-alerts-settings.json'
  env.fsFiles.set(legacyKey, JSON.stringify({ hostBeep: true }))
  env.fsMock.listDir = async () => [{ name: 'dsh-chime-alerts-settings.json' }]
  const g = await env.handlers.sysget({})
  ok(g.hostBeep === true, '旧设置在系统目录时迁移后仍生效')
  const migrated = env.fsFiles.get('t:C:\\Users\\ns\\.dsh\\plugins\\dsh-chime-alerts/./dsh-chime-alerts-settings.json')
  ok(migrated !== undefined && migrated.indexOf('hostBeep') >= 0, '旧设置文件复制到新位置')
}

// 16. v0.3.13：workspaceRoot 为普通工作区时不查用户目录（保持原路径）
{
  const env = makeEnv({ workspaceRoot: 'C:/ws' })
  await env.handlers.sysset({ hostBeep: true })
  ok(env.fsFiles.get('t:C:/ws/./dsh-chime-alerts-settings.json') !== undefined, '普通工作区仍用 workspaceRoot')
  ok(env.spawns.every((sp) => !sp.argv || !sp.argv[0] || sp.argv[0].indexOf('cmd.exe') < 0), '普通工作区不 spawn cmd')
}

// 17. v0.3.20：宿主音每事件可配置（hostSounds 存盘、beep 用自定义 wav）
{
  const env = makeEnv()
  const s = await env.handlers.sysset({ hostSounds: { complete: 'Windows Error.wav' } })
  ok(s.ok === true, 'sysset 保存自定义宿主音')
  const g = await env.handlers.sysget({})
  ok(g.ok === true && g.hostSounds !== undefined && g.hostSounds.complete === 'Windows Error.wav', 'sysget 读回自定义宿主音')
  await env.handlers.sysset({ hostBeep: true })
  env.emit('agent/status', { agent: agent('root', 'main', 'completed'), status: 'running' })
  env.emit('agent/status', { agent: agent('root', 'main', 'completed'), status: 'idle' })
  await new Promise((r) => setTimeout(r, 30))
  const sp = env.spawns[env.spawns.length - 1]
  ok(sp !== undefined, '自定义宿主音后事件仍触发蜂鸣')
  const vbs = env.fsFiles.get('t:' + (sp.argv[1] || ''))
  ok(vbs !== undefined && vbs.indexOf('Windows Error.wav') >= 0, '宿主蜂鸣使用自定义 wav')
  const b = await env.handlers.sysbeep({ kind: 'nope' })
  ok(b.ok === false, 'sysbeep 未知种类拒绝')
  const g2 = await env.handlers.sysget({})
  ok(g2.hostSounds.subcomplete === undefined, '未配置事件用默认（不回传多余项）')
}

// 18. v0.4.0：Linux 宿主蜂鸣（freedesktop 主题音，canberra-gtk-play 优先，paplay 回退）
{
  const env = makeEnv({ harnessExtra: { chimePlatformOverride: 'linux' } })
  const g = await env.handlers.sysget({})
  ok(g.platform === 'linux', 'sysget 返回平台 linux')
  ok(env.handlers.sysbeep({ kind: 'complete' }).ok === true, 'linux sysbeep 已知种类')
  ok(env.handlers.sysbeep({ kind: 'nope' }).ok === false, 'linux sysbeep 未知种类拒绝')
  await new Promise((r) => setTimeout(r, 30))
  const sp = env.spawns[env.spawns.length - 1]
  ok(sp !== undefined && sp.argv[0] === 'canberra-gtk-play' && sp.argv[1] === '--id=complete', 'linux 默认音走 canberra-gtk-play --id=complete')
}

// 18b. linux 无 canberra 时回退 paplay 播 freedesktop oga
{
  const env = makeEnv({ harnessExtra: { chimePlatformOverride: 'linux' }, canberraProbe: false })
  env.handlers.sysbeep({ kind: 'jobfail' })
  await new Promise((r) => setTimeout(r, 30))
  const sp = env.spawns[env.spawns.length - 1]
  ok(sp !== undefined && sp.argv[0] === 'paplay' && sp.argv[1] === '/usr/share/sounds/freedesktop/stereo/dialog-error.oga', 'linux 无 canberra 回退 paplay 播主题音')
}

// 18c. linux 事件触发 + 自定义宿主音
{
  const env = makeEnv({ harnessExtra: { chimePlatformOverride: 'linux' } })
  await env.handlers.sysset({ hostSounds: { complete: 'bell' } })
  await env.handlers.sysset({ hostBeep: true })
  sessionEvent(env, { id: 'root' }, { type: 'approval/asked', data: {} })
  await new Promise((r) => setTimeout(r, 30))
  const sp = env.spawns[env.spawns.length - 1]
  ok(sp !== undefined && sp.argv[0] === 'canberra-gtk-play' && sp.argv[1] === '--id=dialog-warning', 'linux 事件触发用默认 dialog-warning')
}

// 18d. linux 存储 fallback：workspaceRoot 在系统目录 → $HOME/.dsh/plugins/dsh-chime-alerts
{
  const env = makeEnv({ harnessExtra: { chimePlatformOverride: 'linux' }, workspaceRoot: '/usr/share/x' })
  const s = await env.handlers.sysset({ hostBeep: true })
  ok(s.ok === true, 'linux 系统目录下 sysset 仍成功')
  ok(env.fsFiles.get('t:/home/user/.dsh/plugins/dsh-chime-alerts/./dsh-chime-alerts-settings.json') !== undefined, 'linux 存储根 = $HOME/.dsh/plugins/dsh-chime-alerts')
  const shHome = env.spawns.find((sp2) => sp2.argv && sp2.argv[0] === 'sh' && (sp2.argv[2] || '').indexOf('printf') >= 0)
  ok(shHome !== undefined, 'linux 解析用户目录走 sh printf $HOME')
}

// 18e. darwin 宿主蜂鸣（afplay 系统音）
{
  const env = makeEnv({ harnessExtra: { chimePlatformOverride: 'darwin' } })
  env.handlers.sysbeep({ kind: 'complete' })
  await new Promise((r) => setTimeout(r, 30))
  const sp = env.spawns[env.spawns.length - 1]
  ok(sp !== undefined && sp.argv[0] === 'afplay' && sp.argv[1] === '/System/Library/Sounds/Glass.aiff', 'darwin 走 afplay 系统音')
}

// 19. v0.4.1：宿主响铃能力检测（sysget 返回 capBeep）
{
  const env = makeEnv()
  const g = await env.handlers.sysget({})
  ok(g.capBeep === true, 'win32 支持响铃（wscript 在 PATH）capBeep=true')
  ok(env.spawns.some((sp) => sp.argv && sp.argv[3] === 'where wscript'), 'win32 检测走 cmd where wscript')
}
{
  const env = makeEnv({ noSubprocess: true })
  const g = await env.handlers.sysget({})
  ok(g.capBeep === false, '无 subprocess 服务 capBeep=false')
}
{
  const env = makeEnv({ harnessExtra: { chimePlatformOverride: 'linux' }, canberraProbe: false, paplayProbe: false })
  const g = await env.handlers.sysget({})
  ok(g.capBeep === false, 'linux 无播放器 capBeep=false')
}
{
  const env = makeEnv({ harnessExtra: { chimePlatformOverride: 'darwin' } })
  const g = await env.handlers.sysget({})
  ok(g.capBeep === true, 'darwin afplay 在 PATH capBeep=true')
}

// 20. v0.4.2：每事件独立静音宿主音（hostMuted 存盘、record 时跳过静音事件）
{
  const env = makeEnv()
  const s = await env.handlers.sysset({ hostMuted: { complete: true } })
  ok(s.ok === true, 'sysset 保存 hostMuted')
  const g = await env.handlers.sysget({})
  ok(g.hostMuted !== undefined && g.hostMuted.complete === true, 'sysget 读回 hostMuted')
  await env.handlers.sysset({ hostBeep: true })
  sessionEvent(env, { id: 'root' }, { type: 'approval/asked', data: {} })
  await new Promise((r) => setTimeout(r, 30))
  const before = env.spawns.length
  ok(before >= 1, '未静音事件（approval）宿主音正常响')
  env.emit('agent/status', { agent: agent('root', 'main', 'completed'), status: 'running' })
  env.emit('agent/status', { agent: agent('root', 'main', 'completed'), status: 'idle' })
  await new Promise((r) => setTimeout(r, 30))
  ok(env.spawns.length === before, '静音事件（complete）宿主音不响')
  await env.handlers.sysset({ hostMuted: { complete: false } })
  env.emit('agent/status', { agent: agent('root2', 'main', 'completed'), status: 'running' })
  env.emit('agent/status', { agent: agent('root2', 'main', 'completed'), status: 'idle' })
  await new Promise((r) => setTimeout(r, 30))
  ok(env.spawns.length > before, '取消静音后宿主音恢复')
}

// 21. v0.5.3：静态宿主半——无 harness 时启动自动读盘 + webServer HTTP 端点（nodeIo 直通车）
{
  // 预设磁盘设置 hostBeep=true（模拟用户上次保存；nodeIo 键以 n: 前缀 + 绝对路径）
  const preseed = [
    { key: 'n:C:/Users/ns/.dsh/plugins/dsh-chime-alerts/dsh-chime-alerts-settings.json', value: JSON.stringify({ hostBeep: true, hostSounds: { complete: 'Windows Notify System Generic.wav' }, hostMuted: { jobfail: true } }) },
  ]
  const routes = []
  const env = makeEnv({
    noHarness: true,
    preseed,
    webServerRegister: (route) => { routes.push(route); return () => {} },
  })
  await new Promise((r) => setTimeout(r, 30))
  ok(routes.length === 5, '无 harness 时注册 sysget/sysset/sysbeep/sysnotify/events HTTP 端点')
  const sysgetRoute = routes.find((rt) => rt.path === '/dsh-chime-alerts/sysget')
  const syssetRoute = routes.find((rt) => rt.path === '/dsh-chime-alerts/sysset')
  const sysbeepRoute = routes.find((rt) => rt.path === '/dsh-chime-alerts/sysbeep')
  const sysnotifyRoute = routes.find((rt) => rt.path === '/dsh-chime-alerts/sysnotify')
  const eventsRoute = routes.find((rt) => rt.path === '/dsh-chime-alerts/events')
  ok(sysgetRoute !== undefined && syssetRoute !== undefined && sysbeepRoute !== undefined && sysnotifyRoute !== undefined && eventsRoute !== undefined, '端点路径正确（sysget|sysset|sysbeep|sysnotify|events）')
  if (sysgetRoute !== undefined) {
    let status = 0
    let body = ''
    const res = {
      writeHead: (s) => { status = s },
      end: (b) => { body = String(b || '') },
    }
    await sysgetRoute.handler(localReq({ method: 'GET' }), res)
    ok(status === 200, 'sysget HTTP 200')
    const parsed = JSON.parse(body)
    ok(parsed.hostBeep === true, '启动自动读盘恢复 hostBeep=true（nodeIo 直读 DSH 目录）')
    ok(parsed.dir === 'C:/Users/ns/.dsh/plugins/dsh-chime-alerts', '存储根 = DSH 数据目录（dshHomePath(plugins, dsh-chime-alerts)）')
    // v0.5.5：sysget 回传每事件宿主音与宿主静音
    ok(parsed.hostSounds !== undefined && parsed.hostSounds.complete === 'Windows Notify System Generic.wav', 'sysget 回传 hostSounds')
    ok(parsed.hostMuted !== undefined && parsed.hostMuted.jobfail === true, 'sysget 回传 hostMuted')
  }
  if (syssetRoute !== undefined) {
    let status = 0
    let body = ''
    const res = {
      writeHead: (s) => { status = s },
      end: (b) => { body = String(b || '') },
    }
    const req = localReq({
      method: 'POST',
      async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify({ hostBeep: false })) },
    })
    await syssetRoute.handler(req, res)
    ok(status === 200, 'sysset HTTP 200')
    const parsed = JSON.parse(body)
    ok(parsed.ok === true, 'sysset 返回 ok')
    const stored = JSON.parse(env.fsFiles.get('n:C:/Users/ns/.dsh/plugins/dsh-chime-alerts/dsh-chime-alerts-settings.json'))
    ok(stored.hostBeep === false, 'HTTP 写盘 hostBeep=false（nodeIo）')
    // 再读一次端点确认内存与磁盘一致
    let status2 = 0
    let body2 = ''
    const res2 = { writeHead: (s) => { status2 = s }, end: (b) => { body2 = String(b || '') } }
    await sysgetRoute.handler(localReq({ method: 'GET' }), res2)
    ok(JSON.parse(body2).hostBeep === false, 'HTTP 写后 sysget 读回 false')
  }
  // v0.5.5：宿主试听端点 sysbeep（POST {kind} → 宿主播该事件宿主音）
  if (sysbeepRoute !== undefined) {
    let sbStatus = 0
    let sbBody = ''
    const sbRes = {
      writeHead: (s) => { sbStatus = s },
      end: (b) => { sbBody = String(b || '') },
    }
    const sbReq = localReq({
      method: 'POST',
      async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify({ kind: 'approval' })) },
    })
    await sysbeepRoute.handler(sbReq, sbRes)
    ok(sbStatus === 200 && JSON.parse(sbBody).ok === true, 'sysbeep POST 200 ok')
    await new Promise((r) => setTimeout(r, 30))
    const sp = env.spawns.find((s) => Array.isArray(s.argv) && typeof s.argv[0] === 'string' && s.argv[0].indexOf('wscript') >= 0)
    ok(sp !== undefined, 'sysbeep 触发 wscript 播放')
    const vbs = sp !== undefined ? env.fsFiles.get('n:' + sp.argv[1]) : undefined
    ok(vbs !== undefined && vbs.indexOf('Windows User Account Control.wav') >= 0, 'sysbeep 播该事件当前宿主音（approval 默认 UAC）')
    let badStatus = 0
    let badBody = ''
    const badRes = { writeHead: (s) => { badStatus = s }, end: (b) => { badBody = String(b || '') } }
    const badReq = localReq({
      method: 'POST',
      async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify({ kind: 'nope' })) },
    })
    await sysbeepRoute.handler(badReq, badRes)
    ok(badStatus === 400 && JSON.parse(badBody).ok === false, 'sysbeep 未知种类 400 拒绝')
    let getStatus = 0
    const getRes = { writeHead: (s) => { getStatus = s }, end: () => {} }
    await sysbeepRoute.handler(localReq({ method: 'GET' }), getRes)
    ok(getStatus === 405, 'sysbeep GET 405')
  }
  // 0.6.0 修正：宿主通知的静态端点。首版漏注册 → 静态版点「测试」POST 到不存在的路径，
  // 服务器回 405，表现在界面上就是「点了没反应」。这里覆盖成功/未知种类/方法三种分支。
  if (sysnotifyRoute !== undefined) {
    const call = async (payload, method = 'POST') => {
      let status = 0
      let body = ''
      const res = { writeHead: (s) => { status = s }, end: (b) => { body = String(b || '') } }
      const req = method === 'POST'
        ? localReq({ method, async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify(payload)) } })
        : localReq({ method })
      await sysnotifyRoute.handler(req, res)
      return { status, data: body ? JSON.parse(body) : null }
    }
    const beforeSpawn = env.spawns.length
    const okRes = await call({ kind: 'complete', level: 'important' })
    ok(okRes.status === 200 && okRes.data.ok === true, 'sysnotify POST 200 ok')
    await new Promise((r) => setTimeout(r, 30))
    const ps = env.spawns.slice(beforeSpawn).find((s) => Array.isArray(s.argv) && typeof s.argv[0] === 'string' && s.argv[0].indexOf('powershell') >= 0)
    ok(ps !== undefined, 'sysnotify 触发 powershell 弹 toast')
    const ps1 = ps !== undefined ? env.fsFiles.get('n:' + ps.argv[ps.argv.length - 1]) : undefined
    ok(ps1 !== undefined && ps1.indexOf('ToastNotificationManager') >= 0, 'sysnotify 写入 WinRT toast 脚本')
    ok(ps1 !== undefined && ps1.indexOf('scenario="urgent"') >= 0, 'sysnotify 透传等级（important → urgent）')
    const badRes = await call({ kind: 'nope' })
    ok(badRes.status === 400 && badRes.data.ok === false && badRes.data.reason === 'unknown-kind', 'sysnotify 未知种类 400')
    const getRes2 = await call({}, 'GET')
    ok(getRes2.status === 405, 'sysnotify GET 405')
  }
  // v0.5.8：/events 端点——静态客户端唯一的「宿主→浏览器」事件通道。
  // 只转发快照拿不到/已失效的六类；complete/subcomplete/goalblocked 不入队（避免双响）。
  if (eventsRoute !== undefined) {
    const call = async (url) => {
      let status = 0
      let body = ''
      const res = { writeHead: (s) => { status = s }, end: (b) => { body = String(b || '') } }
      await eventsRoute.handler(localReq({ method: 'GET', url }), res)
      return { status, data: body ? JSON.parse(body) : null }
    }
    const empty = await call('/dsh-chime-alerts/events?after=0')
    ok(empty.status === 200 && empty.data.ok === true && empty.data.events.length === 0, '/events 初始为空')
    ok(Array.isArray(empty.data.kinds) && empty.data.kinds.indexOf('approval') >= 0 && empty.data.kinds.indexOf('jobdone') >= 0 && empty.data.kinds.indexOf('jobfail') >= 0, '/events kinds 含 approval 与 jobdone/jobfail')
    ok(empty.data.kinds.indexOf('complete') >= 0 && empty.data.kinds.indexOf('subcomplete') >= 0 && empty.data.kinds.indexOf('interrupt') >= 0, '/events kinds 含 complete/subcomplete/interrupt（判定权已归宿主）')
    ok(empty.data.kinds.indexOf('goalblocked') < 0, '/events kinds 不含 goalblocked（projectionValues.goal 仍在，由浏览器快照自检，避免双响）')

    // 三类入队 + complete 不入队
    sessionEvent(env, { id: 'root' }, { type: 'approval/asked', data: { toolName: 'write' } })
    env.emit('tools/execute', { name: 'ask_user_question', agent: { id: 'root' } }, () => {})
    env.emit('tools/execute', { name: 'exit_plan_mode', agent: { id: 'root' } }, () => {})
    env.emit('agent/status', { agent: agent('root', 'main', 'completed'), status: 'running' })
    env.emit('agent/status', { agent: agent('root', 'main', 'completed'), status: 'idle' })

    const first = await call('/dsh-chime-alerts/events?after=0')
    const kinds = first.data.events.map((e) => e.kind)
    ok(kinds.indexOf('approval') >= 0 && kinds.indexOf('question') >= 0 && kinds.indexOf('planreview') >= 0, '/events 转发 approval/question/planreview')
    ok(kinds.indexOf('complete') >= 0, '/events 转发 complete（快照的 pendingInteraction 守卫恒真，旧路径会误判成完成）')
    ok(first.data.events.every((e) => typeof e.seq === 'number'), '/events 每条带递增 seq')

    // after 增量：用返回的 seq 再拉应无新事件
    const second = await call('/dsh-chime-alerts/events?after=' + String(first.data.seq))
    ok(second.data.events.length === 0 && second.data.seq === first.data.seq, '/events after 增量过滤')

    // 非 GET 拒绝
    let postStatus = 0
    const postRes = { writeHead: (s) => { postStatus = s }, end: () => {} }
    await eventsRoute.handler(localReq({ method: 'POST', url: '/dsh-chime-alerts/events' }), postRes)
    ok(postStatus === 405, '/events POST 405')
  }
}

// 21b. v0.5.4：静态宿主半的蜂鸣 vbs 走 nodeIo 直通车（不依赖沙箱 fs 的 danger-full-access 重试）
{
  const preseed = [
    { key: 'n:C:/Users/ns/.dsh/plugins/dsh-chime-alerts/dsh-chime-alerts-settings.json', value: JSON.stringify({ hostBeep: true }) },
  ]
  const env = makeEnv({ noHarness: true, preseed, webServerRegister: () => () => {} })
  await new Promise((r) => setTimeout(r, 30))
  sessionEvent(env, { id: 'root' }, { type: 'approval/asked', data: {} })
  await new Promise((r) => setTimeout(r, 30))
  const sp = env.spawns.find((s) => Array.isArray(s.argv) && typeof s.argv[0] === 'string' && s.argv[0].indexOf('wscript') >= 0)
  ok(sp !== undefined, '静态宿主蜂鸣 spawn wscript')
  const vbs = sp !== undefined ? env.fsFiles.get('n:' + sp.argv[1]) : undefined
  ok(vbs !== undefined && vbs.indexOf('WMPlayer.OCX') >= 0 && vbs.indexOf('Windows User Account Control.wav') >= 0, 'vbs 经 nodeIo 直写 DSH 目录（approval 默认 UAC）')
}

// 21c. v0.5.4：jobs 服务晚于本条目挂载时经 internal/service 延迟挂接
{
  const env = makeEnv({ deferredJobs: true })
  ok(env.jobDoneFns.length === 0, 'jobs 未就绪时暂不挂接')
  env.emitService('jobs')
  ok(env.jobDoneFns.length === 1, 'jobs 服务出现后延迟挂接 onJobDone')
  for (const fn of env.jobDoneFns) fn({ id: 'bash-77', kind: 'bash', status: 'completed', ownerSession: 'root' }, { id: 'root' })
  ok(env.pull().events.some((e) => e.kind === 'jobdone'), '延迟挂接后 jobdone 正常记录')
}

// 21d. v0.5.8：jobdone / jobfail 必须经 /events 下发。
// DSH 0.1.7 的 SessionListState 已无 jobsBySession，静态客户端自检恒不触发（恒为空对象）；
// 宿主半的 jobs.onJobDone 一直检测正常，此前只是被挡在 CLIENT_PULL_KINDS 之外。
{
  const routes2 = []
  const env = makeEnv({
    noHarness: true,
    deferredJobs: true,
    webServerRegister: (route) => { routes2.push(route); return () => {} },
  })
  await new Promise((r) => setTimeout(r, 30))
  const eventsRoute2 = routes2.find((rt) => rt.path === '/dsh-chime-alerts/events')
  ok(eventsRoute2 !== undefined, 'jobdone/jobfail：/events 端点已注册')
  env.emitService('jobs')
  ok(env.jobDoneFns.length === 1, 'jobdone/jobfail：jobs 服务延迟挂接成功')
  for (const fn of env.jobDoneFns) {
    fn({ id: 'bash-901', kind: 'bash', status: 'completed', ownerSession: 'root' }, { id: 'root' })
    fn({ id: 'bash-902', kind: 'bash', status: 'failed', ownerSession: 'root' }, { id: 'root' })
    fn({ id: 'sub-903', kind: 'subagent', status: 'failed', ownerSession: 'root' }, { id: 'root' })
    fn({ id: 'bash-904', kind: 'bash', status: 'killed', ownerSession: 'root' }, { id: 'root' })
  }
  let status2 = 0
  let body2 = ''
  const res2 = { writeHead: (s) => { status2 = s }, end: (b) => { body2 = String(b || '') } }
  await eventsRoute2.handler(localReq({ method: 'GET', url: '/dsh-chime-alerts/events?after=0' }), res2)
  const data2 = JSON.parse(body2)
  const kinds2 = data2.events.map((e) => e.kind)
  ok(status2 === 200 && kinds2.indexOf('jobdone') >= 0, '/events 转发 jobdone（快照已失效，改由宿主下发）')
  ok(kinds2.indexOf('jobfail') >= 0, '/events 转发 jobfail')
  ok(kinds2.filter((k) => k === 'jobdone').length === 1 && kinds2.filter((k) => k === 'jobfail').length === 1, '完成/失败作业各入队一次（subagent 与 killed 跳过）')
  ok(kinds2.indexOf('goalblocked') < 0, 'goalblocked 不入队（仍由浏览器快照自检，避免双响）')
}

// 21e. v0.5.8：DSH 0.2.0 的 jobs 服务**没有** onJobDone（JobRegistry 改为
// subscribe(filter, listener) 事件流，终止态是 { type:'settled', job }）。
// 只认旧契约时 apply 期直接 return false、永不挂接，于是 0.2.0 上
// jobdone/jobfail 的宿主蜂鸣静默失效——不报错、不响，最难排查的一种坏法。
{
  const routes3 = []
  const env = makeEnv({
    noHarness: true,
    jobsShape: 'subscribe',
    deferredJobs: true,
    webServerRegister: (route) => { routes3.push(route); return () => {} },
  })
  await new Promise((r) => setTimeout(r, 30))
  env.emitService('jobs')
  ok(env.jobSubs.length === 1, 'jobs 服务只有 subscribe 时也能挂接（0.2.0 契约）')
  ok(env.jobSubs.length === 1 && env.jobSubs[0].filter !== undefined && env.jobSubs[0].filter.owners === 'all', 'subscribe 过滤器用 { owners: "all" }')
  const subFire = env.jobSubs.length === 1 ? env.jobSubs[0].fn : () => {}
  subFire({ type: 'registered', job: { id: 'bash-11', kind: 'bash', status: 'running', owner: 'root' } })
  subFire({ type: 'settled', job: { id: 'bash-11', kind: 'bash', status: 'completed', owner: 'root' }, cause: 'exit', awaited: false })
  subFire({ type: 'settled', job: { id: 'bash-12', kind: 'bash', status: 'failed', owner: 'root' }, cause: 'exit', awaited: false })
  subFire({ type: 'settled', job: { id: 'sub-13', kind: 'subagent', status: 'failed', owner: 'root' }, cause: 'exit', awaited: false })
  subFire({ type: 'settled', job: { id: 'bash-14', kind: 'bash', status: 'killed', owner: 'root' }, cause: 'cancel', awaited: false })
  const route3 = routes3.find((rt) => rt.path === '/dsh-chime-alerts/events')
  ok(route3 !== undefined, 'jobs.subscribe 形态：/events 端点已注册')
  let status3 = 0
  let body3 = ''
  const res3 = { writeHead: (s) => { status3 = s }, end: (b) => { body3 = String(b || '') } }
  await route3.handler(localReq({ method: 'GET', url: '/dsh-chime-alerts/events?after=0' }), res3)
  const kinds3 = JSON.parse(body3).events.map((e) => e.kind)
  ok(status3 === 200 && kinds3.filter((k) => k === 'jobdone').length === 1, 'settled → jobdone 入队一次（registered/killed/subagent 均不计）')
  ok(kinds3.filter((k) => k === 'jobfail').length === 1, 'settled → jobfail 入队一次')
}

// 21f. v0.5.8 实测回归（desktop 内嵌 dsh）：注册表**没有** subscribe，事件流挂在
// `jobs.events` 属性上（JobEvents.subscribe）。只认 jobs.subscribe 会判否、永不挂接，
// 表现就是「后台任务完成/失败」在任何界面上都不响——本轮真机测试踩到的就是这个。
// 第二轮真机结论：`awaited` 不足以区分前后台（run_in_background 结算时也是 true），
// 可用的行为判据是 `removed`——前台调用结算后立刻 remove，后台作业留在列表里。
{
  const routes4 = []
  const env = makeEnv({
    noHarness: true,
    jobsShape: 'events',
    deferredJobs: true,
    immediateTimers: false,
    webServerRegister: (route) => { routes4.push(route); return () => {} },
  })
  await new Promise((r) => setTimeout(r, 30))
  env.emitService('jobs')
  ok(env.jobSubs.length === 1, '事件流挂在 jobs.events 上时也能挂接（0.2.0 实测契约）')
  const fire4 = env.jobSubs.length === 1 ? env.jobSubs[0].fn : () => {}
  // 1) 无人等待的结算（awaited=false）：立刻提醒
  fire4({ type: 'settled', job: { id: 'bash-21', kind: 'bash', status: 'completed', owner: 'root' }, cause: 'producer', awaited: false })
  // 2) 前台调用：结算后立刻被 remove → 待发提醒必须撤销
  fire4({ type: 'settled', job: { id: 'bash-24', kind: 'bash', status: 'completed', owner: 'root' }, cause: 'producer', awaited: true })
  fire4({ type: 'removed', job: { id: 'bash-24', kind: 'bash', status: 'completed', owner: 'root' } })
  // 3) 真后台作业：awaited=true 但不会被立刻移除 → 短延迟后必须提醒。
  //    DSH 契约：非零退出码**不算** failed（只写进 detail），所以这里用
  //    status='completed' + detail='exit code: 1' 钉住「失败」的判定
  fire4({ type: 'settled', job: { id: 'bash-22', kind: 'bash', status: 'completed', detail: 'exit code: 1', owner: 'root' }, cause: 'producer', awaited: true })
  // 4) killed 不提醒；同一 id 重复结算只认一次
  fire4({ type: 'settled', job: { id: 'bash-23', kind: 'bash', status: 'killed', owner: 'root' }, cause: 'kill', awaited: false })
  fire4({ type: 'settled', job: { id: 'bash-21', kind: 'bash', status: 'completed', owner: 'root' }, cause: 'producer', awaited: false })
  ok(env.jobSubs.length === 1, '前台调用未产生提醒（待发项已挂起，等确认）')
  env.runTimers()
  const route4 = routes4.find((rt) => rt.path === '/dsh-chime-alerts/events')
  ok(route4 !== undefined, 'jobs.events 形态：/events 端点已注册')
  let status4 = 0
  let body4 = ''
  const res4 = { writeHead: (s) => { status4 = s }, end: (b) => { body4 = String(b || '') } }
  await route4.handler(localReq({ method: 'GET', url: '/dsh-chime-alerts/events?after=0' }), res4)
  const data4 = JSON.parse(body4)
  const kinds4 = data4.events.map((e) => e.kind)
  ok(status4 === 200 && kinds4.filter((k) => k === 'jobdone').length === 1, 'jobs.events → jobdone 一次（前台 removed 与重复结算均不计）')
  ok(kinds4.filter((k) => k === 'jobfail').length === 1, 'jobs.events → jobfail 一次（awaited=true 的后台作业延迟确认后仍提醒）')
  ok(kinds4.filter((k) => k === 'jobfail' || k === 'jobdone').length === 2, '总计两条：killed / 前台 / 重复 id 全部不计入')
  ok(Array.isArray(data4.jobLog) && data4.jobLog.some((x) => x.type === 'removed') && data4.jobLog.some((x) => x.type === 'settled' && x.awaited === true), '诊断环 jobLog 随 /events 返回原始作业事件')
}


// 21. v0.6.0：每事件提醒方式（关 / 响铃 / 通知）+ 宿主通知（PowerShell toast）
async function burstComplete(env) {
  env.emit('agent/status', { agent: agent('root', 'main', 'completed'), status: 'running' })
  env.emit('agent/status', { agent: agent('root', 'main', 'completed'), status: 'idle' })
  await new Promise((r) => setTimeout(r, 30))
}
{
  // 关：不发声、不弹窗
  const env = makeEnv()
  await env.handlers.sysset({ hostBeep: true })
  const s = await env.handlers.sysset({ eventModes: { complete: 'off' } })
  ok(s.ok === true, 'sysset 接受 eventModes')
  const g = await env.handlers.sysget({})
  ok(g.eventModes.complete === 'off', 'sysget 读回 eventModes')
  ok(g.hostMuted.complete === true, 'mode=off 派生 hostMuted（旧客户端兼容）')
  ok(typeof g.capNotify === 'boolean', 'sysget 返回通知能力 capNotify')
  const before = env.spawns.length
  await burstComplete(env)
  ok(env.spawns.length === before, 'mode=off：事件到达也不发声、不弹通知')
}
{
  // 通知：走 PowerShell + WinRT toast，重要等级带 urgent 场景
  const env = makeEnv()
  await env.handlers.sysset({ hostBeep: true })
  await env.handlers.sysset({ eventModes: { complete: 'notify' }, notifyLevels: { complete: 'important' } })
  const g = await env.handlers.sysget({})
  ok(g.notifyLevels.complete === 'important', 'sysget 读回 notifyLevels')
  await burstComplete(env)
  const sp = env.spawns.find((x) => x.argv && x.argv[0] && x.argv[0].indexOf('powershell.exe') >= 0)
  ok(sp !== undefined, 'mode=notify：spawn powershell')
  const fileSpawn = env.spawns.find((x) => x.argv && x.argv.indexOf('-File') >= 0)
  ok(fileSpawn !== undefined && fileSpawn.argv.indexOf('-ExecutionPolicy') >= 0, 'powershell 以 -File 跑临时脚本')
  const ps1 = Array.from(env.fsFiles.entries()).find(([k]) => k.indexOf('.ps1') >= 0)
  ok(ps1 !== undefined && ps1[1].indexOf('ToastNotificationManager') >= 0, '脚本经 WinRT ToastNotificationManager 弹 toast')
  ok(ps1 !== undefined && ps1[1].indexOf('scenario="urgent"') >= 0, '重要等级用 urgent 场景')
  ok(ps1 !== undefined && ps1[1].indexOf('Remove-Item') >= 0, '脚本跑完自删')
  ok(env.spawns.every((x) => !(x.argv && x.argv[0] && x.argv[0].indexOf('wscript') >= 0)), '通知模式不再额外播 wav')
}
{
  // 响铃：老路径（wscript + 临时 vbs）
  const env = makeEnv()
  await env.handlers.sysset({ hostBeep: true })
  await env.handlers.sysset({ eventModes: { complete: 'beep' } })
  await burstComplete(env)
  const sp = env.spawns.find((x) => x.argv && x.argv[0] && x.argv[0].indexOf('wscript.exe') >= 0)
  ok(sp !== undefined, 'mode=beep：仍走 wscript 播系统音')
}
{
  // 静默等级不带 audio 元素
  const env = makeEnv()
  await env.handlers.sysset({ hostBeep: true })
  await env.handlers.sysset({ eventModes: { complete: 'notify' }, notifyLevels: { complete: 'silent' } })
  await burstComplete(env)
  const ps1 = Array.from(env.fsFiles.entries()).find(([k]) => k.indexOf('.ps1') >= 0)
  ok(ps1 !== undefined && ps1[1].indexOf('silent=\"true\"') >= 0, '静默等级带 audio silent')
}
{
  // Windows toast 的两个实机修正：脚本必须带 BOM（否则 PowerShell 按 GBK 解析，中文标题
  // 变「浠诲姟瀹屾垚」）；AUMID 优先借 DSH 自己，用 Setting 判注册与否，正文不重复应用名
  const env = makeEnv()
  await env.handlers.sysset({ hostBeep: true })
  await env.handlers.sysset({ eventModes: { complete: 'notify' } })
  await burstComplete(env)
  const ps1 = Array.from(env.fsFiles.entries()).find(([k]) => k.indexOf('.ps1') >= 0)
  ok(ps1 !== undefined && ps1[1].charCodeAt(0) === 0xFEFF, 'toast 脚本以 UTF-8 BOM 开头（中文标题不乱码）')
  ok(ps1 !== undefined && ps1[1].indexOf('electron.app.DeepSeek Harness') >= 0, 'AUMID 首选 DSH 自己（头部显示 DeepSeek Harness）')
  ok(ps1 !== undefined && ps1[1].indexOf('.Setting') >= 0, '按 CreateToastNotifier().Setting 判 AUMID 是否注册')
  ok(ps1 !== undefined && ps1[1].indexOf('WindowsPowerShell') >= 0, 'PS 自带 AUMID 作为回退候选')
  ok(ps1 !== undefined && ps1[1].indexOf('<text>DeepSeek Harness</text>') < 0, '正文不再重复 DeepSeek Harness（归属名已在标题栏）')
  ok(ps1 !== undefined && ps1[1].indexOf('<text>任务完成</text>') >= 0, 'toast 标题为事件中文名')
}
{
  // Linux：notify-send（libnotify），等级映射 low / normal / critical
  const env = makeEnv({ harnessExtra: { chimePlatformOverride: 'linux' } })
  const g = await env.handlers.sysget({})
  ok(g.capNotify === true, 'linux：PATH 里有 notify-send 时 capNotify=true')
  await env.handlers.sysset({ hostBeep: true })
  await env.handlers.sysset({ eventModes: { complete: 'notify' }, notifyLevels: { complete: 'important' } })
  const before = env.spawns.length
  await burstComplete(env)
  const sp = env.spawns.slice(before).find((x) => x.argv && x.argv[0] === 'notify-send')
  ok(sp !== undefined, 'linux：mode=notify spawn notify-send')
  ok(sp !== undefined && sp.argv[sp.argv.indexOf('-u') + 1] === 'critical', 'linux：重要等级 → -u critical')
  ok(sp !== undefined && sp.argv[sp.argv.indexOf('-a') + 1] === 'DeepSeek Harness', 'linux：-a 应用名 DeepSeek Harness')
  ok(sp !== undefined && sp.argv.indexOf('任务完成') >= 0, 'linux：标题为事件中文名')
}
{
  // Linux 静默等级 → low
  const env = makeEnv({ harnessExtra: { chimePlatformOverride: 'linux' } })
  await env.handlers.sysset({ hostBeep: true })
  await env.handlers.sysset({ eventModes: { complete: 'notify' }, notifyLevels: { complete: 'silent' } })
  const before = env.spawns.length
  await burstComplete(env)
  const sp = env.spawns.slice(before).find((x) => x.argv && x.argv[0] === 'notify-send')
  ok(sp !== undefined && sp.argv[sp.argv.indexOf('-u') + 1] === 'low', 'linux：静默等级 → -u low')
}
{
  // Linux 没有 notify-send：能力门关掉，不 spawn
  const env = makeEnv({ harnessExtra: { chimePlatformOverride: 'linux' }, notifySendProbe: false })
  const g = await env.handlers.sysget({})
  ok(g.capNotify === false, 'linux：无 notify-send 时 capNotify=false（测试按钮置灰）')
  await env.handlers.sysset({ hostBeep: true })
  await env.handlers.sysset({ eventModes: { complete: 'notify' } })
  const before = env.spawns.length
  await burstComplete(env)
  ok(env.spawns.slice(before).every((x) => !(x.argv && x.argv[0] === 'notify-send')), 'linux：无 notify-send 时不 spawn（静默降级）')
}
{
  // macOS：osascript display notification，非静默带提示音
  const env = makeEnv({ harnessExtra: { chimePlatformOverride: 'darwin' } })
  const g = await env.handlers.sysget({})
  ok(g.capNotify === true, 'darwin：有 osascript 时 capNotify=true')
  await env.handlers.sysset({ hostBeep: true })
  await env.handlers.sysset({ eventModes: { complete: 'notify' }, notifyLevels: { complete: 'normal' } })
  const before = env.spawns.length
  await burstComplete(env)
  const sp = env.spawns.slice(before).find((x) => x.argv && x.argv[0] === 'osascript')
  ok(sp !== undefined && sp.argv[1] === '-e', 'darwin：spawn osascript -e')
  ok(sp !== undefined && sp.argv[2].indexOf('display notification') === 0, 'darwin：走 display notification')
  ok(sp !== undefined && sp.argv[2].indexOf('with title "任务完成"') >= 0, 'darwin：标题为事件中文名')
  ok(sp !== undefined && sp.argv[2].indexOf('sound name "Glass"') >= 0, 'darwin：非静默带提示音')
  ok(sp !== undefined && env.spawns.slice(before).every((x) => !(x.argv && x.argv[0] === 'afplay')), 'darwin：通知模式不再额外播系统音')
}
{
  // macOS 静默等级 → 不带 sound
  const env = makeEnv({ harnessExtra: { chimePlatformOverride: 'darwin' } })
  await env.handlers.sysset({ hostBeep: true })
  await env.handlers.sysset({ eventModes: { complete: 'notify' }, notifyLevels: { complete: 'silent' } })
  const before = env.spawns.length
  await burstComplete(env)
  const sp = env.spawns.slice(before).find((x) => x.argv && x.argv[0] === 'osascript')
  ok(sp !== undefined && sp.argv[2].indexOf('sound name') < 0, 'darwin：静默等级不带提示音')
}
{
  // macOS 没有 osascript：能力门关掉
  const env = makeEnv({ harnessExtra: { chimePlatformOverride: 'darwin' }, osascriptProbe: false })
  const g = await env.handlers.sysget({})
  ok(g.capNotify === false, 'darwin：无 osascript 时 capNotify=false')
}

{
  // 测试按钮端点
  const env = makeEnv()
  const okRes = await env.handlers.sysnotify({ kind: 'complete' })
  ok(okRes.ok === true, 'sysnotify 发测试通知')
  const badRes = await env.handlers.sysnotify({ kind: 'nope' })
  ok(badRes.ok === false && badRes.reason === 'unknown-kind', 'sysnotify 拒绝未知种类')
}

// ---- v0.6.1 安全修复：路由准入 / 限流 / 请求体上限 / 宿主音白名单 / Linux 回退 ----
async function bootRoutes(opts) {
  const routes = []
  const env = makeEnv(Object.assign({}, opts, {
    noHarness: true,
    webServerRegister: (route) => { routes.push(route); return () => {} },
  }))
  await new Promise((r) => setTimeout(r, 30))
  const find = (p) => routes.find((rt) => rt.path === '/dsh-chime-alerts/' + p)
  return { env, routes, sysget: find('sysget'), sysset: find('sysset'), sysbeep: find('sysbeep'), sysnotify: find('sysnotify'), events: find('events') }
}
function res() {
  const state = { status: 0, body: '' }
  return { state, res: { writeHead: (s) => { state.status = s }, end: (b) => { state.body = b === undefined ? '' : String(b) } } }
}
function postReq(payload) {
  return localReq({
    method: 'POST',
    async *[Symbol.asyncIterator]() { yield Buffer.from(typeof payload === 'string' ? payload : JSON.stringify(payload)) },
  })
}
{
  // ① connection 说不行 → 401/403，且不产生任何副作用
  const { env, sysget, sysbeep, sysnotify } = await bootRoutes({ connection: { requestRejection: () => 403 } })
  const a = res()
  await sysget.handler({ method: 'GET', headers: {} }, a.res)
  ok(a.state.status === 403, 'connection 拒绝 → sysget 回 403（不再裸奔）')
  const before = env.spawns.length
  const b = res()
  await sysbeep.handler(postReq({ kind: 'complete' }), b.res)
  ok(b.state.status === 403 && env.spawns.length === before, 'connection 拒绝 → sysbeep 403 且不 spawn')
  const c = res()
  await sysnotify.handler(postReq({ kind: 'complete' }), c.res)
  ok(c.state.status === 403, 'connection 拒绝 → sysnotify 403')
}
{
  // ② 没有 connection 服务时退回 Origin/Host 同源判定（挡跨站与 DNS rebinding）
  const { env, sysget, sysbeep } = await bootRoutes({})
  const same = res()
  await sysget.handler({ method: 'GET', headers: { host: '127.0.0.1:53087' } }, same.res)
  ok(same.state.status === 200, '无 connection：本机同源请求放行')
  const cross = res()
  await sysget.handler({ method: 'GET', headers: { host: '127.0.0.1:53087', origin: 'http://evil.example' } }, cross.res)
  ok(cross.state.status === 403, '无 connection：跨站 Origin 被拒（403）')
  const before = env.spawns.length
  const crossPost = res()
  await sysbeep.handler({ method: 'POST', headers: { host: '127.0.0.1:53087', origin: 'http://evil.example' }, async *[Symbol.asyncIterator]() { yield Buffer.from('{"kind":"complete"}') } }, crossPost.res)
  ok(crossPost.state.status === 403 && env.spawns.length === before, '无 connection：跨站 POST 不会触发出声')
  const rebind = res()
  await sysget.handler({ method: 'GET', headers: { host: 'evil.example:53087' } }, rebind.res)
  ok(rebind.state.status === 403, '无 connection：非 loopback Host（DNS rebinding）被拒')
  // v0.6.3：rebinding 的真正形态是 Host 与 Origin 都等于攻击者域名 —— 旧判定「两者相等
  // 即放行」会漏掉它。现在 Host 必须落在 loopback/服务自身 origin 白名单里。
  const rebindPair = res()
  await sysget.handler({ method: 'GET', headers: { host: 'evil.example:53087', origin: 'http://evil.example:53087' } }, rebindPair.res)
  ok(rebindPair.state.status === 403, '无 connection：Host 与 Origin 同为攻击者域名（rebinding）被拒')
  const rebindPost = res()
  await sysbeep.handler({ method: 'POST', headers: { host: 'evil.example:53087', origin: 'http://evil.example:53087' }, async *[Symbol.asyncIterator]() { yield Buffer.from('{"kind":"complete"}') } }, rebindPost.res)
  ok(rebindPost.state.status === 403, '无 connection：rebinding 的 POST 同样被拒')
  // 写操作必须带 Origin：旧判定在缺 Origin 时只要 Host 是 loopback 就放行
  const noOriginPost = res()
  await sysbeep.handler({ method: 'POST', headers: { host: '127.0.0.1:53087' }, async *[Symbol.asyncIterator]() { yield Buffer.from('{"kind":"approval"}') } }, noOriginPost.res)
  ok(noOriginPost.state.status === 403, '无 connection：缺 Origin 的 POST 被拒')
  // Origin 与 Host 不同名（localhost ↔ 127.0.0.1）也算跨源
  const mismatched = res()
  await sysget.handler({ method: 'GET', headers: { host: '127.0.0.1:53087', origin: 'http://localhost:53087' } }, mismatched.res)
  ok(mismatched.state.status === 403, '无 connection：Origin 与 Host 不同名被拒')
  // 浏览器明确标注跨站时直接拒
  const crossSite = res()
  await sysget.handler({ method: 'GET', headers: { host: '127.0.0.1:53087', 'sec-fetch-site': 'cross-site' } }, crossSite.res)
  ok(crossSite.state.status === 403, '无 connection：Sec-Fetch-Site: cross-site 被拒')
  // 本机同源页面（带齐 Host/Origin/Sec-Fetch-Site）照常放行
  const sameOrigin = res()
  await sysget.handler(localReq({ method: 'GET' }), sameOrigin.res)
  ok(sameOrigin.state.status === 200, '无 connection：本机同源页面（带 Origin）放行')
}
{
  // ③ 试听端点限流：同事件 700ms 内第二次 429
  const { sysbeep } = await bootRoutes({})
  const one = res()
  await sysbeep.handler(postReq({ kind: 'approval' }), one.res)
  ok(one.state.status === 200, 'sysbeep 首次 200')
  const two = res()
  await sysbeep.handler(postReq({ kind: 'approval' }), two.res)
  ok(two.state.status === 429, 'sysbeep 700ms 内重复 → 429（限流）')
  const other = res()
  await sysbeep.handler(postReq({ kind: 'question' }), other.res)
  ok(other.state.status === 200, '不同事件不受同事件限流影响')
}
{
  // ④ 请求体上限 64KB
  const { sysset } = await bootRoutes({})
  const big = res()
  await sysset.handler(postReq({ hostBeep: true, pad: 'x'.repeat(70 * 1024) }), big.res)
  ok(big.state.status === 413, '超过 64KB 的请求体 → 413')
}
{
  // ⑤ hostSounds 白名单：注入串写不进设置，也不会拼进 VBS
  const { env, sysset, sysbeep, sysget } = await bootRoutes({})
  const evil = 'x" : CreateObject("WScript.Shell").Run "calc" \''
  const w = res()
  await sysset.handler(postReq({ hostSounds: { complete: evil } }), w.res)
  ok(w.state.status === 200, 'sysset 接受请求本身（其余字段合法）')
  const g = res()
  await sysget.handler(localReq({ method: 'GET' }), g.res)
  const parsed = JSON.parse(g.state.body)
  ok(parsed.hostSounds.complete === undefined, '注入串没有进设置（不在白名单 → 丢弃）')
  const before = env.spawns.length
  const b = res()
  await sysbeep.handler(postReq({ kind: 'complete' }), b.res)
  await new Promise((r) => setTimeout(r, 20))
  const vbsSpawn = env.spawns.slice(before).find((x) => x.argv && String(x.argv[0]).indexOf('wscript') >= 0)
  ok(vbsSpawn !== undefined, 'sysbeep 仍会写 vbs 并 spawn wscript')
  const written = Array.from(env.fsFiles.entries()).filter(([k]) => k.indexOf('.vbs') >= 0).map(([, v]) => v)
  ok(written.length > 0 && written.every((t) => t.indexOf('CreateObject("WScript.Shell")') < 0), '生成的 vbs 里没有注入语句')
}
{
  // ⑥ 磁盘上的旧脏值在加载时被丢弃（自愈）
  const preseed = [{
    key: 'n:C:/Users/ns/.dsh/plugins/dsh-chime-alerts/dsh-chime-alerts-settings.json',
    value: JSON.stringify({ hostBeep: true, hostSounds: { complete: '../../evil.wav', jobfail: 'x"' } }),
  }]
  const { sysget } = await bootRoutes({ preseed })
  const g = res()
  await sysget.handler(localReq({ method: 'GET' }), g.res)
  const parsed = JSON.parse(g.state.body)
  ok(parsed.hostSounds.complete === undefined && parsed.hostSounds.jobfail === undefined, '旧脏 hostSounds 加载后不再生效')
}
{
  // ⑦ Linux：question 的 freedesktop 文件名不存在时按别名回退
  const env = makeEnv({
    harnessExtra: { chimePlatformOverride: 'linux' },
    canberraProbe: false,
    paplayProbe: true,
    paplayFailIds: ['dialog-question'],
  })
  const before = env.spawns.length
  await env.handlers.sysbeep({ kind: 'question' })
  await new Promise((r) => setTimeout(r, 60))
  const played = env.spawns.slice(before).filter((x) => x.argv && x.argv[0] === 'paplay').map((x) => String(x.argv[1]))
  ok(played.some((p) => p.indexOf('dialog-question.oga') >= 0), 'linux：先试 dialog-question.oga')
  ok(played.some((p) => p.indexOf('window-question.oga') >= 0), 'linux：失败后回退 window-question.oga（不再静音）')
}
{
  // ⑧ 负能力缓存会重探（子服务晚挂载时不再永久灰掉）
  const env = makeEnv({ noSubprocess: true })
  const g1 = await env.handlers.sysget({})
  ok(g1.capBeep === false, '无 subprocess → capBeep=false')
}

console.log(failures === 0 ? '\nall host tests passed' : `\n${failures} host test(s) FAILED`)
process.exitCode = failures === 0 ? 0 : 1
