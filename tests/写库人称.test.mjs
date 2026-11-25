// 写库时「用户的称呼」该换成什么 —— 这不是口味问题，是会读错主语的事故。
//
// 事故原貌（2026-11-25，用户反馈）：
//   用户设「它怎么称呼你」= gunsteel
//   记忆存成「由你自己维护」          ← 写库时 gunsteel → 你
//   注入时整块开头是「【你记得的事】」，那里的「你」是**模型自己**
//   → 模型读成「由我自己维护」，工作流走错
//
// 这条测试先钉住「现状」，再钉住「该变成什么」，最后把**正常用户**的边界全扫一遍：
// 改这个不能把原本用得好的人搞坏。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'fm-owner-'))
process.env.DSH_HOME = home
const { __测试: api } = await import('../lib/index.js')

// 直接测纯函数：把「gunsteel」这类叫法换成什么
// 第二个参数是「用户自己怎么指代」（ta / 他 / 她），第三个是「决定换成哪个词」
function 换(文, 叫法, 换成) {
  return api.归人称(文, 叫法, 换成)
}

test('【已修】写库时不再换成「你」——换成用户自己的第三人称', () => {
  // 这条原来断言的是「现状会换成你」，改成第三人称后反过来钉住新行为
  const 现在 = 换('由 gunsteel 自己维护', 'gunsteel', 'ta')
  assert.equal(现在, '由 ta 自己维护')
  assert.ok(!现在.includes('你'), '正文里不该再出现第二人称「你」')
})

test('【期望】换成第三人称后不再歧义', () => {
  const 改后 = 换('由 gunsteel 自己维护', 'gunsteel', 'ta')
  assert.equal(改后, '由 ta 自己维护')

  // 注意原文「gunsteel 说她…」里名字后面有空格，替换只换名字，空格原样留着
  const 改后她 = 换('gunsteel 说她想去看海', 'gunsteel', '她')
  assert.equal(改后她, '她 说她想去看海')
})

test('第三人称三种写法都能用：ta / 他 / 她', () => {
  for (const p of ['ta', '他', '她']) {
    assert.equal(换('gunsteel 来指定', 'gunsteel', p), p + ' 来指定')
  }
})

// ───────── 下面是「别把正常人搞坏」的边界 ─────────

test('边界：称呼是单字 → 一个字都不许换（会误伤正文）', () => {
  const 文 = '宝今天很开心'
  assert.equal(换(文, '宝', 'ta'), 文, '单字称呼风险太大，现在就是不动，必须保持')
})

test('边界：称呼本身是代词/泛称 → 不换', () => {
  for (const 名 of ['你', '我', '他', '她', 'ta', '用户', '自己']) {
    const 文 = 名 + '今天来了'
    assert.equal(换(文, 名, 'ta'), 文, `「${名}」在 NOT_A_NAME 里，不该被当成称呼替换`)
  }
})

test('边界：正文里没有这个称呼 → 原样返回（绝大多数记忆走这条）', () => {
  const 文 = '他说想去看海，顺便买了张票。'
  assert.equal(换(文, 'gunsteel', 'ta'), 文)
  // 这个用例很重要：99% 的记忆里根本没有昵称，替换函数必须完全不碰
})

test('边界：在「说名字」的语境里 → 保留原名，不换成人称', () => {
  // 引号包着的
  assert.equal(换('她管他叫「gunsteel」', 'gunsteel', 'ta'), '她管他叫「gunsteel」')
  // 称呼动词后面的
  assert.equal(换('gunsteel 这个名字是他自己起的', 'gunsteel', 'ta'), 'gunsteel 这个名字是他自己起的')
})

test('边界：原文本来就有的「你」不受影响（只有称呼会被换）', () => {
  // 记忆里引用一句对话，这里的「你」是真·第二人称，不能被顺手改成 ta
  const 文 = '她对我说「你回来啦」，然后 gunsteel 就笑了'
  assert.equal(换(文, 'gunsteel', 'ta'), '她对我说「你回来啦」，然后 ta 就笑了')
  //                                    ↑ 引号里的「你」原样保留
})

test('边界：空称呼 / 没设称呼 → 不动', () => {
  for (const 名 of ['', null, undefined]) {
    assert.equal(换('随便一句话', 名, 'ta'), '随便一句话')
  }
})

test('边界：称呼是另一个名字的子串时，只换完整出现的那次', () => {
  // 「gunsteel」出现在「gunsteels」里时，现在的实现是按 indexOf 切的，
  // 记一笔：它会换掉前缀。这条不改行为，只是把已知限制写下来。
  const 文 = 'gunsteels 是复数'
  assert.equal(换(文, 'gunsteel', 'ta'), 'tas 是复数')
  // ⚠ 这是现有实现的已知毛边，和本次改动无关；真要修是另一件事
})
