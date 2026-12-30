'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { openDatabase } = require('../lib/db');
const { createReferencesRepo } = require('../lib/references-repo');

const car = {
  group: 'car', name: '示例车', city: '深圳', date: '2024-02-29', price: '9.35', km: '0', spec: '2021款',
  source: '小红书', url: 'https://www.xiaohongshu.com/explore/abc?utm_source=test',
  file: '样本.png', quote: '2021款 0公里 成交9.35万',
};

function open() {
  const db = openDatabase(':memory:');
  const store = createReferencesRepo(db);
  return { db, store, save: (...rows) => store.change({ reviewed: true, rows }) };
}

test('核对确认必须是真值，拒绝 house 记录与非法字段', () => {
  const { store, save } = open();
  for (const reviewed of [undefined, 'true', 1, false]) {
    assert.throws(() => store.change({ reviewed, rows: [car] }), /核对/);
  }
  for (const changes of [{ group: 'house' }, { name: '' }, { quote: '   ' }, { source: null }, { price: null },
    { url: 'javascript:alert(1)' }, { url: 'https://u:p@example.test/' }]) {
    assert.throws(() => save({ ...car, ...changes }), JSON.stringify(changes));
  }
  assert.deepEqual(store.list(), []);
});

test('SQLite 参考库仅保存已核对车源字段，保留 area:null 兼容迁入记录', () => {
  const { save, store } = open();
  const result = save({ ...car, area: 88 }, { ...car, group: undefined, price: 8.5, km: '', date: '' });
  assert.equal(result.saved, 2);
  const full = result.rows.find(r => r.price === 9.35);
  const partial = result.rows.find(r => r.price === 8.5);
  assert.equal(full.group, 'car');
  assert.equal(full.area, null);
  assert.equal(full.km, 0);
  assert.equal(partial.km, null);
  assert.equal(partial.date, '');
  assert.equal(store.list().length, 2);
});

test('同源分享参数去重、乐观锁编辑与删除', t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-01-01T08:00:00Z') });
  const { save, store } = open();
  const dupe = { ...car, price: '9.350', url: car.url.split('?')[0] + '?v=2#item' };
  const first = save(car, dupe, { ...car, price: 8.8 });
  assert.equal(first.saved, 2);
  assert.equal(first.skipped, 1);
  const before = first.rows.find(r => r.price === 9.35);
  const other = first.rows.find(r => r.price === 8.8);
  const after = save({ ...before, note: '已复核' }).rows.find(r => r.id === before.id);
  assert.ok(after.updatedAt > before.updatedAt);
  assert.throws(() => save({ ...before, note: '旧标签页改动' }), /变化/);
  assert.throws(() => save({ ...after, price: other.price }), /相同/);
  assert.equal(store.change({ remove: other.id }).rows.length, 1);
});
