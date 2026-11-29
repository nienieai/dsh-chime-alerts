// ============================================================
// dsh-chime-alerts · 宿主入口（npm 包主入口 main/exports["."]）
//
// v0.6.1 起不再用 new Function 把 lib/host.js 当字符串编译：host.js 本身是 ESM
// 模块，导出 createHostPlugin(ctx, nodeIo) 工厂；这里只是把静态安装需要的
// node:fs 直通车（nodeIo）注进去，再交给 Cordis。
// 这样发布的代码里没有任何动态执行，静态扫描/审计/打包都能正常分析。
//
// v0.6.3 起只保留这一条加载路径：动态安装（cordis_define 粘贴函数体）已移除。
// ============================================================
import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join, dirname } from 'node:path'
import { createHostPlugin } from './host.js'

export const name = 'dsh-chime-alerts'

// host.js 的函数体声明 inject: ['timer']；静态入口必须把该依赖提升为顶层导出，
// Cordis 才会注入 timer 服务（apply 内使用 ctx.timeout）。
export const inject = ['timer']

// node:fs 直通车：绕过会话沙箱写入 DSH 数据目录。
const nodeIo = {
  readText(absPath) { return readFileSync(absPath, 'utf8') },
  writeText(absPath, content) {
    mkdirSync(dirname(absPath), { recursive: true })
    const tmp = absPath + '.tmp'
    writeFileSync(tmp, content, 'utf8')
    try { renameSync(tmp, absPath) } catch (err) { rmSync(tmp, { force: true }); throw err }
  },
  exists(absPath) { return existsSync(absPath) },
  // v0.6.1：spawn 失败时清理临时 .vbs/.ps1（脚本自删只在它真被跑起来时才生效）
  rm(absPath) { rmSync(absPath, { force: true }) },
  join: join,
  dirname: dirname,
}

export function apply(ctx) {
  const plugin = createHostPlugin(ctx, nodeIo)
  return plugin.apply(ctx)
}
