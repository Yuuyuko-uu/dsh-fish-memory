/**
 * 管理接口的准入。
 *
 * ⭐ 1.6.8（issue #47）：DSH 0.2.3 把请求认证挪到了**路由层** —— 内核在调 handler 之前就认完了，
 *   结论放在 handler 的第三个参数 `peer` 里；`connection.requestRejection` 被移除。
 *   旧代码拿不到那个方法就一律 503，于是 0.2.3 上设置页永远是「加载中…」。
 *
 * 现在的顺序（任何一步能判就行，最后一步不再 503）：
 *   1. **有 peer** → 宿主在路由层已经认证过，放行。
 *   2. **老宿主（0.2.2 及以前）** → 问 `connection.requestRejection`，它自己抛错仍然「失败即拒绝」。
 *   3. **两样都没有** → 退回**来源栅栏**（Host 必须回环 / 不许跨站 / Origin 要么没有要么是本机）。
 *      比「无条件放行」严：外站网页和跨站请求照样 403，`/install` 不会重新变成谁都能打。
 *      比「一律 503」能用：桌面端那条路本来就不带 Origin，栅栏不会误杀。
 *
 * ⚠ 保留 issue #35 的教训：**能判就判，判出外来一律拒**。这里只是把「判不了」从「拒」改成「按来源判」，
 *   没有把任何一条明确的拒绝放松。
 */

const 本地来源 = /^(?:dsh-app:|https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?\/?$)/i
const 本机主机 = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i

/**
 * 来源检查：跨站标记 + Origin 是不是本机。**不查 Host** —— 老宿主（0.2.2 及以前）原来就只查这两样，
 * 保持原样，免得把「DSH 绑在局域网地址上」这种部署误杀。
 * 返回 null = 放行；返回 { 码, 说 } = 拒绝。
 */
export function 来源检查(req) {
  const 头 = (req && req.headers) || {}
  if (String(头['sec-fetch-site'] || '').toLowerCase() === 'cross-site') {
    return { 码: 403, 说: '跨站请求' }
  }
  const 源 = String(头.origin || '')
  if (源 && !本地来源.test(源)) return { 码: 403, 说: '来源不是本机：' + 源.slice(0, 80) }
  return null
}

/**
 * 来源栅栏 = Host 必须回环 + {@link 来源检查}。
 * 只在**拿不到任何宿主认证证据**时用（0.2.3 把 requestRejection 删了的那种宿主）：
 * 这一层是唯一挡得住 DNS rebinding 的东西（攻击者让 evil.com 解析到 127.0.0.1，
 * Host 头就是 evil.com，浏览器不会带 cross-site 标记）。
 * 返回 null = 放行；返回 { 码, 说 } = 拒绝。
 */
export function 来源栅栏(req) {
  const 头 = (req && req.headers) || {}
  const 主机 = String(头.host || '')
  if (主机 && !本机主机.test(主机)) {
    return { 码: 403, 说: 'Host 不是本机：' + 主机.slice(0, 80) }
  }
  return 来源检查(req)
}

/**
 * 建一个准入函数。返回 null = 放行；返回 { 码, 说 } = 拒绝。
 * @param ctx 插件上下文
 * @param 记账 diag 那种日志函数
 */
export function 建准入(ctx, 记账 = () => {}) {
  // 0.2.3 上每进一次设置页都会走到第 ③ 步，日志只记第一次，别刷屏
  let 说过一次 = false
  return function 准入(req, peer) {
    // ① 新宿主（0.2.3+）：内核在路由层认证完，peer 就是证据
    if (peer) return null

    // ② 老宿主：问宿主的准入服务
    let 连接
    try {
      连接 = ctx.get('connection')
    } catch (error) {
      连接 = undefined
    }
    if (连接 && typeof 连接.requestRejection === 'function') {
      let 拒
      try {
        拒 = 连接.requestRejection(req)
      } catch (error) {
        // 服务在、但它自己抛了 —— 仍然失败即拒绝（issue #35）
        return { 码: 503, 说: '准入服务自己抛错：' + ((error && error.message) || error) }
      }
      if (拒 === 401 || 拒 === 403) return { 码: 拒, 说: '宿主判了外来请求' }
      // 老宿主原来的兜底就是这两样，别加码（局域网部署的 Host 不是回环，加了会被误杀）
      return 来源检查(req)
    }

    // ③ 两样都没有（0.2.3 删了 requestRejection）：按来源判，不再一律 503
    if (!说过一次) {
      说过一次 = true
      try {
        记账('准入：宿主既没给 peer 也没有 requestRejection，按来源栅栏判')
      } catch (error) {}
    }
    return 来源栅栏(req)
  }
}

/**
 * 包一个路由处理器：先过准入，拒了就回 JSON。
 */
export function 包准入(准入, handler, 记账 = () => {}) {
  return async function 带准入的(req, res, peer) {
    const 结果 = 准入(req, peer)
    if (结果) {
      try {
        记账('管理接口拒了一次（' + 结果.码 + '，' + 结果.说 + '）：' + String((req && req.url) || ''))
      } catch (error) {}
      try {
        res.writeHead(结果.码, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
        res.end(JSON.stringify({
          ok: false,
          error: 结果.码 === 401 ? 'authentication_required'
            : 结果.码 === 503 ? 'management_unavailable' : 'management_forbidden',
          说: 结果.说,
        }))
      } catch (error) {}
      return
    }
    return handler(req, res)
  }
}
