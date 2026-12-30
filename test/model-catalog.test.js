'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createModelCatalog } = require('../lib/model-catalog');
const { compile, readSnapshot } = require('../tools/import-models');

const catalog = createModelCatalog();
const search = (q, params = {}) => catalog.search({ q, ...params });

test('离线基础库记录完整，保留缺失代际的车系和同名分组', () => {
  const { total, brands, stats } = catalog.search();
  assert.deepEqual(stats, { brands: 216, models: 3640, generations: 8102, engines: 31520 });
  assert.equal(brands.length, stats.brands);
  assert.equal(total, stats.generations + 283);
  const rows = search('宝马Z4').items;
  const groups = rows.filter(i => i.generation === 'Z4 Roadster (2006)');
  assert.equal(groups.length, 2);
  assert.notEqual(groups[0].id, groups[1].id);
  const missing = search('M5', { brand: 'AITO' }).items[0];
  assert.equal(missing.from, null);
  assert.equal(missing.to, null);
  assert.deepEqual(catalog.detail(missing.id).engines, []);
  assert.equal(catalog.detail('../'), null);
});

test('用户可用中英文品牌、车系及连写名称检索', () => {
  assert.equal(search('丰田汉兰达').total, 6);
  assert.deepEqual(search('汉兰达').items, search('Highlander', { brand: 'Toyota' }).items);
  assert.equal(search('汉兰达', { brand: '本田' }).total, 0);
  assert.equal(search('比亚迪海豚').items[0].name, 'DOLPHIN');
  assert.equal(search('大众高尔夫').items[0].brand, 'Volkswagen');
  assert.equal(search('宝马3系').items[0].name, '3 Series');
  assert.equal(search('Z4').total, 8);
  assert.equal(search('汉兰达').items[0].localModel, '汉兰达');
  assert.deepEqual([...new Set(search('Z4').items.map(r => r.chassis))], ['G29','E89','E85','E86']);
  for (const row of search('Z4').items) assert.equal(catalog.detail(row.id).chassis, row.chassis);
  assert.deepEqual(search('宝马Z4 E89').items, search('bmwz4 e89').items);
});

test('版本和动力必须出现在同一记录，详情按单位展开，避免漏项推测', () => {
  const q = search('E89 30i 3.0L');
  assert.equal(q.total, 1);
  const [row] = q.items;
  assert.equal(row.from, 2009);
  assert.match(row.id, /^[a-z0-9-]+$/);
  assert.equal(row.engines, undefined);
  const detail = catalog.detail(row.id);
  assert.equal(detail.engines.length, row.engineCount);
  const engine = detail.engines.find(e => e.name.includes('30i'));
  assert.equal(engine.specs['排量'], '2996 cm³');
  assert.equal(engine.specs['功率'], '258 HP');
  assert.equal(search('E89 30i 8AT').total, 0);
  assert.equal(search('宝马Z4 N52 sDrive30i').items[0].id, row.id);
  assert.equal(search('E89 N52 35is').total, 0);
  assert.equal(search('911').items[0].brand, 'Porsche');
  assert.equal(search('E89 35i 7AT').total, 1);
  assert.equal(search('E89 35is 7AT').total, 2);
  assert.deepEqual(search('G29 30i 8AT').items.map(r => r.from), [2024]);
});

test('分页范围受限，详情与结果互不污染', () => {
  const r = search('E89', { page: '999', pageSize: '1' });
  assert.equal(r.page, 2);
  const id = r.items[0].id;
  r.items[0].id = 'changed';
  const car = catalog.detail(id);
  car.engines.length = 0;
  assert.equal(search('E89', { page: 2, pageSize: 1 }).items[0].id, id);
  assert.ok(catalog.detail(id).engines.length > 0);
  assert.equal(search('不存在的车型', { page: -3, pageSize: 99999 }).pageSize, 100);
});

test('固定数据来源，拒绝损坏的压缩包，压缩投影不附带原始字段', () => {
  assert.throws(() => readSnapshot(Buffer.from('bad source')), /校验失败/);
  const engine = { label: 'A', powerHp: 190150, torqueNm: 300, specs: { raw: 'unused' } };
  const model = { name: 'X', generations: [{ name: 'X1', engines: [engine] }] };
  const json = compile([{ makes: [{ name: 'Y', models: [model] }] }]);
  assert.doesNotMatch(json, /unused/);
  const data = JSON.parse(json);
  assert.equal(data.version, 'v1.0.4');
  assert.match(data.license, /odbl\/1-0/);
  const item = data.rows[0][5][0];
  assert.equal(item[data.engineFields.indexOf('powerHp')], null);
  assert.equal(item[data.engineFields.indexOf('torqueNm')], 300);
});
