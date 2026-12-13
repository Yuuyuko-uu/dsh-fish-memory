// issue #50：库里有 1 条记忆、用户全程繁体时，召回全被 hard_gate 挡掉
//
// 跑法：node --test tests/一条记忆繁体召回.test.mjs
import test from 'node:test'
import assert from 'node:assert'
import { recall, tokenize } from '../lib/index.js'

const 参数 = {
  threshold: 0.3, maxItems: 6, maxChars: 800, queryGate: 0.8, rarityK: 0.8,
  baseHalfLifeDays: 30, emotionHalfLifeDays: 7, baselineWeight: 0.55,
  activationWeight: 0.25, importanceWeight: 0.15, emotionWeight: 0.05,
  dailyQuota: 8, unknownActivation: 0.5, repeatWindow: 15, factCap: 1,
}

const 一条繁体库 = () => ({
  policy: { ...参数 },
  memories: [{
    id: 'm1',
    text: 'ta喜歡喝無糖的茶',
    tags: ['茶', '無糖', '喜好'],
    related: ['無糖', '茶', '無糖茶', '喝茶', '不加糖'],
    category: 'event',
    importance: 0.5,
    at: '2026-12-08T12:28:06.686Z',
  }],
  traces: [],
  deleted: [],
})

test('库里只有一条繁体记忆时，问同一件事要能想起来', () => {
  const q = '我喜歡喝什麼甜度的茶?'
  const r = recall(一条繁体库(), q, Date.now(), 'sid', { 原句: q })
  assert.equal(r.selected.length, 1, '一条都没召回（门控把整条挡掉了）')
  assert.ok(r.scored[0].s.C > 0.5, 'C 应该接近 0.69，实际 ' + r.scored[0].s.C)
})

test('一条库里不同的问法不受影响（老行为不变）', () => {
  const q = '茶'
  const r = recall(一条繁体库(), q, Date.now(), 'sid', { 原句: q })
  assert.equal(r.selected.length, 1)
})

test('切词缓存不会被补专名改宽（否则同一个库时好时坏）', () => {
  const q = '我喜歡喝什麼甜度的茶?'
  const 前 = tokenize(q).size
  recall(一条繁体库(), q, Date.now(), 'sid', { 原句: q })
  const 后 = tokenize(q).size
  assert.equal(后, 前, `tokenize 的缓存 Set 被就地改宽了：${前} → ${后}`)
})
