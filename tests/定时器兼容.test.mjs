// ⭐ 1.7.0（issue #51）：DSH 0.4 把 timer 服务改名成 `std:timer`。
//   还写 `inject: ['timer']` 的插件会一直 pending（等一个不存在的服务），整个插件起不来 ——
//   表现是 `dsh: warning: ... pending (waiting for service: timer)`，
//   设置页那边拿不到接口，fetch 的 r.json() 就报 Unexpected end of JSON input。
//
//   这里要的只是「每 0.5 秒轮询一次」—— 改成 Node 自带的 setInterval，不依赖宿主的服务键，
//   0.2 / 0.3 / 0.4 都能跑。清理仍然交给 ctx.effect（插件卸载 / 重载时 clearInterval）。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const 家 = fs.mkdtempSync(path.join(os.tmpdir(), 'fm-mood-timer-'))
process.env.DSH_HOME = 家
fs.writeFileSync(path.join(家, 'fish-memory-config.json'), JSON.stringify({ switchMigrated: true, 全局开关: true, sessions: {} }))

const 插件 = await import('../lib/index.js')

test('inject 里不再有 timer，也不写 std:timer（两个版本都认）', () => {
  assert.ok(Array.isArray(插件.inject))
  assert.ok(!插件.inject.includes('timer'), '还注入 timer → DSH 0.4 上会一直 pending')
  assert.ok(!插件.inject.includes('std:timer'), '别写 std:timer → 0.3 及以前没有这个服务')
  for (const s of ['systemPrompt', 'agents', 'tools', 'sessions', 'sessionTitle', 'llm']) {
    assert.ok(插件.inject.includes(s), '少了 ' + s)
  }
})

test('源码里不再调用 ctx.interval / ctx.timer（timer 服务混进来的 helper）', () => {
  const 源 = fs.readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8')
  // 注释里会提「以前用的是 ctx.interval(...)」，只看真正的代码行
  const 代码 = 源.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n')
  assert.ok(!/ctx\.interval\s*\(/.test(代码), '还有 ctx.interval(')
  assert.ok(!/ctx\.timer\b/.test(代码), '还有 ctx.timer')
  assert.ok(/setInterval\(tick,\s*500\)/.test(代码), 'tick 应该用 setInterval 起')
})

test('tick 用 setInterval(500)，ctx.effect 的清理会 clearInterval', async () => {
  let 拿到 = null
  let 清掉的 = null
  const 清们 = []
  const ctx = {
    on: () => () => {},
    get: (名) => (名 === 'connection' ? { requestRejection: () => undefined } : null),
    webServer: { register: () => () => {} },
    effect: (fn) => {
      let d
      try { d = fn() } catch (e) {}
      if (typeof d === 'function') 清们.push(d)
      return () => {}
    },
    tools: { register: () => () => {} },
    systemPrompt: { section: () => () => {}, context: () => () => {} },
    logger: { info() {}, warn() {}, error() {} },
  }
  const 原SI = globalThis.setInterval
  const 原CI = globalThis.clearInterval
  try {
    globalThis.setInterval = (fn, ms) => { 拿到 = { fn, ms }; return { unref() {}, 是假的: true } }
    globalThis.clearInterval = (t) => { 清掉的 = t }
    插件.apply(ctx, {})
    // 清理要在还原 global 之前跑（否则走的是真 clearInterval，看不到 spy）
    for (const d of 清们) { try { d() } catch (e) {} }
  } finally {
    globalThis.setInterval = 原SI
    globalThis.clearInterval = 原CI
  }
  assert.ok(拿到, '应该调了 setInterval')
  assert.equal(拿到.ms, 500)
  assert.equal(typeof 拿到.fn, 'function')
  assert.equal(清掉的 && 清掉的.是假的, true, 'ctx.effect 的清理要 clearInterval 掉它')
})
