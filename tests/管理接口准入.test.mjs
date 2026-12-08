// 管理接口的准入。
//
// ⭐ 1.5.7（issue #35）：判不了就拒 —— 本机任意网页都能打管理接口（含一键安装）的那次洞。
// ⭐ 1.6.8（issue #47）：DSH 0.2.3 把认证挪到路由层，`connection.requestRejection` 被移除。
//   旧代码拿不到那个方法就一律 503 → 设置页永远「加载中…」。
//   现在的顺序：**peer（内核认证过的证据）→ requestRejection（老宿主）→ 来源栅栏**。
//   ⚠ #35 的洞没有重新打开：外站 Origin / 跨站 / Host 非回环，三条里任何一条都还是 403。
import test from 'node:test'
import assert from 'node:assert/strict'
import { 建准入, 包准入, 来源栅栏 } from '../lib/准入.mjs'

function 造ctx(连接) {
  return {
    get: (名) => {
      if (名 === 'connection') {
        if (连接 instanceof Error) throw 连接
        return 连接
      }
      return undefined
    },
  }
}

const 本机请求 = { headers: { host: '127.0.0.1:19387', origin: 'http://127.0.0.1:19387' } }

test('宿主明确拒绝（401/403）→ 拒', () => {
  const 准入 = 建准入(造ctx({ requestRejection: () => 403 }))
  assert.equal(准入(本机请求).码, 403)
})

test('准入服务自己抛错 → 拒（失败即拒绝）', () => {
  const 准入 = 建准入(造ctx({ requestRejection: () => { throw new Error('炸了') } }))
  assert.equal(准入(本机请求).码, 503)
})

test('正常请求 → 放行', () => {
  const 准入 = 建准入(造ctx({ requestRejection: () => undefined }))
  assert.equal(准入(本机请求), null)
})

test('跨站请求 → 拒（就算宿主放行）', () => {
  const 准入 = 建准入(造ctx({ requestRejection: () => undefined }))
  assert.equal(准入({ headers: { host: '127.0.0.1:1', 'sec-fetch-site': 'cross-site' } }).码, 403)
})

test('外来的 Origin → 拒', () => {
  const 准入 = 建准入(造ctx({ requestRejection: () => undefined }))
  assert.equal(准入({ headers: { host: '127.0.0.1:1', origin: 'https://evil.example' } }).码, 403)
})

test('本机几种写法都放行', () => {
  const 准入 = 建准入(造ctx({ requestRejection: () => undefined }))
  for (const 源 of ['http://localhost:5173', 'http://127.0.0.1:19387', 'dsh-app://x']) {
    assert.equal(准入({ headers: { host: '127.0.0.1:19387', origin: 源 } }), null, 源 + ' 应该放行')
  }
})

// ---- 1.6.8（issue #47）：新宿主 --------------------------------------------------

test('有 peer（0.2.3 起内核在路由层认证过）→ 放行，不用碰 connection', () => {
  const 准入 = 建准入(造ctx(undefined))
  assert.equal(准入({ headers: {} }, { id: 'peer-1' }), null, 'peer 在就该放行')
})

test('有 peer 时 connection 抛错也不影响放行', () => {
  const 准入 = 建准入(造ctx(new Error('cannot get property "connection" without inject')))
  assert.equal(准入({ headers: {} }, { id: 'peer-1' }), null)
})

test('没有 peer、也没有 requestRejection（0.2.3）→ 按来源判，不再一律 503', () => {
  const 准入 = 建准入(造ctx(undefined))
  assert.equal(准入(本机请求), null, '本机请求要能进设置页')
})

test('没有 peer、也没有 requestRejection → 外站 Origin 仍然拒（#35 的洞没重开）', () => {
  const 准入 = 建准入(造ctx(undefined))
  assert.equal(准入({ headers: { host: '127.0.0.1:1', origin: 'https://evil.example' } }).码, 403)
})

test('没有 peer、也没有 requestRejection → 跨站仍然拒', () => {
  const 准入 = 建准入(造ctx(undefined))
  assert.equal(准入({ headers: { host: '127.0.0.1:1', 'sec-fetch-site': 'cross-site' } }).码, 403)
})

test('没有 peer、也没有 requestRejection → Host 不是回环仍然拒（DNS rebinding）', () => {
  const 准入 = 建准入(造ctx(undefined))
  assert.equal(准入({ headers: { host: 'evil.example:19387' } }).码, 403)
})

test('没有 peer、也没有 requestRejection → 桌面端那种没有 Origin 的请求放行', () => {
  const 准入 = 建准入(造ctx(undefined))
  assert.equal(准入({ headers: { host: '127.0.0.1:19387' } }), null)
})

test('ctx.get 自己抛（没 inject）也不会把整条路带死', () => {
  const 准入 = 建准入(造ctx(new Error('cannot get property "connection" without inject')))
  assert.equal(准入(本机请求), null, '拿不到服务就按来源判，不能抛出去')
})

// ---- 来源栅栏单独测 -------------------------------------------------------------

test('来源栅栏：空请求头放行（非浏览器调用没有这些头）', () => {
  assert.equal(来源栅栏({ headers: {} }), null)
})

test('来源栅栏：Host 回环 + 无 Origin → 放行', () => {
  assert.equal(来源栅栏({ headers: { host: 'localhost:5178' } }), null)
})

test('老宿主（requestRejection 在）不查 Host：跟 1.6.7 的行为一模一样', () => {
  const 准入 = 建准入(造ctx({ requestRejection: () => undefined }))
  // 1.6.7 只查「跨站标记 + Origin」，从不看 Host。
  // 这里故意给一个非回环的 Host：老宿主必须照样放行（不然就是回归）。
  assert.equal(准入({ headers: { host: '192.168.1.20:19387' } }), null,
    '老宿主不该因为 Host 被多挡一道')
  // Origin 的规矩没变：不是本机来源，1.6.7 也照样 403
  assert.equal(准入({ headers: { host: '192.168.1.20:19387', origin: 'http://192.168.1.20:19387' } }).码, 403,
    'Origin 规矩要保持 1.6.7 原样')
})

test('新宿主（没有任何认证证据）才查 Host：非回环会被挡（DNS rebinding）', () => {
  const 准入 = 建准入(造ctx(undefined))
  assert.equal(准入({ headers: { host: '192.168.1.20:19387' } }).码, 403)
  assert.equal(准入({ headers: { host: 'evil.example:19387' } }).码, 403)
})

// ---- 包准入 ---------------------------------------------------------------------

test('包准入：拒的时候回 JSON，不调 handler', async () => {
  const 准入 = 建准入(造ctx(undefined))
  let 调了 = false
  const 回 = { 码: 0, 体: '' }
  const res = { writeHead(码) { 回.码 = 码 }, end(体) { 回.体 = 体 } }
  await 包准入(准入, () => { 调了 = true })({ headers: { host: 'evil.example' }, url: '/x' }, res)
  assert.equal(调了, false, '拒了就不许再进 handler')
  assert.equal(回.码, 403)
  assert.equal(JSON.parse(回.体).error, 'management_forbidden')
})

test('包准入：把 peer 一路传到准入（0.2.3 的新宿主）', async () => {
  let 拿到的peer = 'x'
  const 准入 = (req, peer) => { 拿到的peer = peer; return null }
  const res = { writeHead() {}, end() {} }
  let 进了 = false
  await 包准入(准入, () => { 进了 = true })({ headers: {}, url: '/x' }, res, { id: 'peer-9' })
  assert.equal(进了, true)
  assert.deepEqual(拿到的peer, { id: 'peer-9' })
})
