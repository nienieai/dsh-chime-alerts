// i18n 覆盖检查：T(zh, en) 里用到的每个英文键都必须在 6 张字典里；两份客户端
// 的字典必须逐键相同；没有空值。跑法：node tools/test-i18n.mjs（npm run check 会调）
import { readFileSync } from 'node:fs'

const ROOT = new URL('../', import.meta.url)
const LANGS = ['ja', 'es', 'fr', 'de', 'ru', 'pt']
const FILES = ['lib/client.js', 'lib/client.web.js']

let failed = 0
function ok(cond, label, extra) {
  if (cond) console.log('PASS ' + label)
  else { failed += 1; console.log('FAIL ' + label + (extra ? ' — ' + extra : '')) }
}

/** 从源码里取出 MESSAGES 字面量并求值（只含字符串，无副作用）。 */
function tablesOf(source, file) {
  const start = source.indexOf('const MESSAGES = {') >= 0
    ? source.indexOf('const MESSAGES = {')
    : source.indexOf('var MESSAGES = {')
  if (start < 0) throw new Error(file + ': MESSAGES not found')
  const open = source.indexOf('{', start)
  let depth = 0
  let index = open
  let quote = ''
  for (; index < source.length; index += 1) {
    const char = source[index]
    if (quote) {
      if (char === '\\') { index += 1; continue }
      if (char === quote) quote = ''
      continue
    }
    if (char === "'" || char === '"' || char === '`') { quote = char; continue }
    if (char === '{') depth += 1
    else if (char === '}') {
      depth -= 1
      if (depth === 0) break
    }
  }
  return Function('return (' + source.slice(open, index + 1) + ')')()
}

/** T() 用到的英文键（第二参数是字面量的那些）。 */
function usedKeys(source) {
  const keys = new Set()
  const re = /T\(\s*'(?:[^'\\]|\\.)*'\s*,\s*'((?:[^'\\]|\\.)*)'/g
  let m
  while ((m = re.exec(source)) !== null) keys.add(m[1].replace(/\\'/g, "'"))
  return keys
}

const perFile = []
for (const file of FILES) {
  const source = readFileSync(new URL(file, ROOT), 'utf8')
  const tables = tablesOf(source, file)
  const used = usedKeys(source)
  perFile.push({ file, tables, used })
  ok(Object.keys(tables).length === LANGS.length && LANGS.every((lang) => tables[lang]),
    file + ' 有 6 张字典', Object.keys(tables).join(','))
  ok(used.size > 100, file + ' 收集到 T() 键', String(used.size))
  for (const lang of LANGS) {
    const table = tables[lang]
    const missing = [...used].filter((key) => typeof table[key] !== 'string' || table[key].trim() === '')
    ok(missing.length === 0, file + ' · ' + lang + ' 无缺译', missing.slice(0, 5).join(' | '))
    if (missing.length === 0) {
      const empty = Object.values(table).filter((value) => String(value).trim() === '')
      ok(empty.length === 0, file + ' · ' + lang + ' 无空值', String(empty.length))
    }
  }
}

// 两份客户端必须同源同表，否则动态版 / 静态版会念不同的词
if (perFile.length === 2) {
  const [a, b] = perFile
  const same = LANGS.every((lang) => {
    const left = a.tables[lang]
    const right = b.tables[lang]
    const keys = new Set([...Object.keys(left), ...Object.keys(right)])
    return [...keys].every((key) => left[key] === right[key])
  })
  ok(same, '两份客户端的字典逐键相同')
}

console.log(failed === 0 ? '\nall i18n tests passed' : '\n' + failed + ' i18n test(s) FAILED')
if (failed > 0) process.exitCode = 1
