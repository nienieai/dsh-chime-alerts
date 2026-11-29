// 语法与版本一致性检查（npm run check 的一部分）
// v0.6.3：动态安装已移除，只剩静态宿主（ESM）与静态客户端（ModuleLoader 经典脚本）。
import { readFileSync } from 'node:fs'

let failed = false

// client.web.js 以经典脚本形式加载：校验 window.__ModuleLoader__.load 封套存在
{
  const body = readFileSync(new URL('../lib/client.web.js', import.meta.url), 'utf8')
  if (body.indexOf('window.__ModuleLoader__.load') >= 0 && body.indexOf('factory: (require)') >= 0) {
    console.log('OK   lib/client.web.js (ModuleLoader wrapper)')
  } else {
    failed = true
    console.error('FAIL lib/client.web.js: ModuleLoader wrapper missing')
  }
}

// 版本一致性：设置页底部那句「vX.Y.Z」是手写常量（0.6.0 → 0.6.1 时忘改过，页脚仍显示 v0.6.0）。
// 这里与 package.json 比对，漏改直接 FAIL。
{
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  const src = readFileSync(new URL('../lib/client.web.js', import.meta.url), 'utf8')
  const m = src.match(/versionText\(\)\s*\{\s*return T\('静态版 v([0-9]+\.[0-9]+\.[0-9]+)'/)
  if (m === null) {
    failed = true
    console.error('FAIL lib/client.web.js: versionText literal not found')
  } else if (m[1] !== pkg.version) {
    failed = true
    console.error('FAIL lib/client.web.js: versionText v' + m[1] + ' != package.json ' + pkg.version)
  } else {
    console.log('OK   lib/client.web.js version v' + m[1])
  }
}

process.exitCode = failed ? 1 : 0
