// ⭐ 1.6.8（issue #47）：DSH 0.2.3 把认证挪到路由层，结论在 handler 的第三个参数 `peer` 里。
//
// 光改 `准入.mjs` 的签名不够 —— peer 会被两个包装函数吃掉：
//   · `lib/index.js` 的 `挂路由`（设置页那些管理接口）
//   · `lib/selfupdate.mjs` 的 `过`（`/update` 和 `/install`）
// 只改一处的话，现象跟没改一模一样，很容易误判成「peer 方案也不行」。
// 这个文件把两处都钉住。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import { createSelfUpdate } from '../lib/selfupdate.mjs'

const 源码 = readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8')

// ---- selfupdate 的两个路由：真调用一遍，看 peer 有没有到准入手里 ----------------

function 造ctx() {
  const 路由们 = []
  return {
    路由们,
    ctx: {
      effect: (fn) => fn(),
      webServer: {
        register: (r) => {
          路由们.push(r)
          return () => {}
        },
      },
    },
  }
}

test('selfupdate 的 /update 和 /install 都把 peer 传给准入', async () => {
  const { ctx, 路由们 } = 造ctx()
  const 收到的 = []
  // 一律拒绝：这样不会真的去查 GitHub / 安装
  const 准入 = (req, peer) => {
    收到的.push({ url: req && req.url, peer })
    return { 码: 403, 说: '测试里一律拒' }
  }
  const 自查更新 = createSelfUpdate({ packageRoot: new URL('..', import.meta.url).pathname, diag: () => {} })
  自查更新.register(ctx, '/dsh-fish-memory', 准入)

  const 有准入的路由 = 路由们.filter((r) => typeof r.handler === 'function')
  assert.ok(有准入的路由.length >= 2, '至少要挂上 /update 和 /install 两条，实际 ' + 有准入的路由.length)

  const res = { writeHead() {}, end() {} }
  for (const r of 有准入的路由) {
    await r.handler({ url: r.path, headers: {} }, res, { id: 'peer-42' })
  }
  assert.ok(收到的.length >= 2, '两条路由都该过准入')
  for (const x of 收到的) {
    assert.deepEqual(x.peer, { id: 'peer-42' }, 'peer 没传到准入：' + x.url)
  }
})

test('selfupdate：没有 peer（老宿主）时照样过准入', async () => {
  const { ctx, 路由们 } = 造ctx()
  const 收到的 = []
  const 准入 = (req, peer) => {
    收到的.push(peer)
    return { 码: 403, 说: '拒' }
  }
  const 自查更新 = createSelfUpdate({ packageRoot: new URL('..', import.meta.url).pathname, diag: () => {} })
  自查更新.register(ctx, '/dsh-fish-memory', 准入)
  const res = { writeHead() {}, end() {} }
  for (const r of 路由们.filter((x) => typeof x.handler === 'function')) {
    await r.handler({ url: r.path, headers: {} }, res)
  }
  assert.ok(收到的.length >= 2)
  assert.ok(收到的.every((p) => p === undefined), '老宿主不该凭空多出 peer')
})

// ---- index.js 的管理路由：源码钉住（它要整棵 DSH 上下文才能跑起来）----------------

test('index.js 的挂路由：handler 接住第三个参数 peer 并往下传', () => {
  assert.ok(
    源码.includes('handler: async (req, res, peer) =>'),
    '挂路由的 handler 必须接第三个参数 peer',
  )
  assert.ok(
    源码.includes('只认本人(handler)(req, res, peer)'),
    'peer 要一路传给 只认本人',
  )
  assert.ok(
    !/只认本人\(handler\)\(req, res\)/.test(源码),
    '还有地方把 peer 丢掉了',
  )
})
