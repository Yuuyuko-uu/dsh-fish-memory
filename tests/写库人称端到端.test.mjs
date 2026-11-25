// 端到端：**真的读设置**，而不是只喂一个「换成某某」的参数。
// 上一版只测了纯函数，等于没验「写库时到底取的是谁的人称」——这条补上。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'fm-e2e-'))
process.env.DSH_HOME = home
const CFG = path.join(home, 'fish-memory-config.json')
const { __测试: api } = await import('../lib/index.js')

function 设配置(obj) {
  fs.writeFileSync(CFG, JSON.stringify(obj), 'utf8')
}

const SID = 'session-e2e'

test('没设配置：默认第三人称是 ta，写库不再出现「你」', () => {
  设配置({ ownerNames: { [SID]: 'gunsteel' } })
  const 出 = api.归称呼('由 gunsteel 自己维护', SID)
  assert.equal(出, '由 ta 自己维护')
  assert.ok(!出.includes('你'), '正文里不该再有第二人称')
})

test('设了「她」：写库存的是「她」，不是「你」', () => {
  设配置({ userPronoun: '她', ownerNames: { [SID]: 'gunsteel' } })
  const 出 = api.归称呼('由 gunsteel 来指定', SID)
  assert.equal(出, '由 她 来指定')
})

test('设了「他」：跟着变', () => {
  设配置({ userPronoun: '他', ownerNames: { [SID]: 'gunsteel' } })
  assert.equal(api.归称呼('gunsteel 会修好它', SID), '他 会修好它')
})

test('没设「怎么称呼你」：原样返回，不替换任何东西', () => {
  设配置({ userPronoun: '她' })
  const 文 = '他说今天不想出门'
  assert.equal(api.归称呼(文, SID), 文)
})

test('换个会话、换个称呼：各归各的（不串味）', () => {
  设配置({
    userPronoun: 'ta',
    ownerNames: { [SID]: 'gunsteel', 'session-other': '宝宝' }
  })
  assert.equal(api.归称呼('gunsteel 来了', SID), 'ta 来了')
  assert.equal(api.归称呼('宝宝 来了', 'session-other'), 'ta 来了')
  // 交叉验证：A 会话的称呼不该动 B 会话的记忆
  assert.equal(api.归称呼('宝宝 来了', SID), '宝宝 来了')
})

test('会话级称呼优先于全局（表里有就用表里的）', () => {
  设配置({ userPronoun: '她', ownerNames: { [SID]: '小枪' } })
  // 原文「小枪负责这个」里名字紧贴正文，没有空格，换完也没有
  assert.equal(api.归称呼('小枪负责这个', SID), '她负责这个')
})

test('配置文件写坏了也不炸（readCfg 有兜底）', () => {
  fs.writeFileSync(CFG, '{ 这不是 json', 'utf8')
  const 出 = api.归称呼('gunsteel 在', SID)
  // 读不到配置 → 没有称呼 → 原样返回
  assert.equal(出, 'gunsteel 在')
})
