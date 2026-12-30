'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createChinaCatalog } = require('../lib/china-catalog');
const { normalizeModelFilter, modelQuery, matchModel } = require('../lib/model-matching');
const { parse } = require('../tools/cn-snapshots');

const catalog = createChinaCatalog();
const search = (q, filters = {}) => catalog.search({ q, ...filters });

function selected(id, q, filters) {
  const hit = search(q, filters).items.find(row => row.id === id);
  assert.ok(hit && hit.hit >= 0, q);
  const detail = catalog.detail(id);
  const trim = detail.trims[hit.hit];
  assert.ok(trim, q);
  assert.equal(trim.year, Number(filters.year));
  if (filters.energy) assert.equal(trim.specs['能源类型'], filters.energy);
  return trim;
}

test('国内库按车系计数，待核实条目单独统计，品牌与年款配置统计一致', () => {
  const { total, brands, stats, pageSize } = catalog.search();
  assert.ok(stats.brands >= 350 && total >= 3800);
  assert.ok(stats.models >= 70000 && stats.specs >= 60000 && stats.specs <= stats.models);
  assert.equal(total, stats.series);
  assert.equal(brands.filter(b => b.count).length, stats.brands);
  assert.equal(brands.reduce((n, b) => n + b.count, 0), total);
  assert.equal(brands.reduce((n, b) => n + b.pending, 0), stats.pending);
  assert.equal(catalog.search({ scope: 'all' }).total, total + stats.pending);
  const pending = catalog.search({ scope: 'pending' });
  assert.equal(pending.total, stats.pending);
  assert.ok(pending.items.length && pending.items.every(r => r.status === 'pending'));

  let models = 0, specs = 0, configured = 0, empty = 0;
  const seen = new Set();
  for (let page = 1; page <= Math.ceil(total / pageSize); page++) {
    for (const row of catalog.search({ page }).items) {
      assert.notEqual(row.status, 'pending');
      assert.ok(row.specs <= row.models && row.specs >= 0);
      assert.equal(row.trims, undefined);
      assert.ok(!seen.has(row.id), row.id);
      seen.add(row.id);
      models += row.models;
      specs += row.specs;
      if (row.specs) configured++;
      if (!row.models) {
        empty++;
        assert.deepEqual(row.years, []);
        assert.deepEqual(catalog.detail(row.id).trims, []);
      }
    }
  }
  assert.equal(seen.size, total);
  assert.deepEqual([models, specs, configured, empty], [stats.models, stats.specs, stats.configured, stats.empty]);
  assert.equal(catalog.search({ scope: 'specs' }).total, configured);
});

test('中英文、首字母、国产与进口、停售与报价筛选可叠加，空查询结果和越界页稳定', () => {
  assert.equal(search('Toyota Levin', { letter: 'F', brand: '丰田' }).items[0].id, 'cn-3462');
  assert.equal(search('丰田 雷凌', { letter: 'B' }).total, 0);
  assert.equal(search('ＸＩＡＯＭＩ ＳＵ７').items[0].name, '小米SU7');
  assert.equal(search('宝马 Z4', { scope: 'import' }).items[0].id, 'cn-161');
  const x5 = search('BMW X5', { scope: 'import' }).items;
  assert.ok(x5.some(r => r.id === 'cn-159'));
  assert.ok(!x5.some(r => r.id === 'cn-6548'));
  for (const status of ['priced', 'stopped']) {
    const rows = catalog.search({ scope: status }).items;
    assert.ok(rows.length && rows.every(r => r.status === status));
  }
  const empty = search('不存在的车系名称', { page: '99999' });
  assert.equal(empty.total, 0);
  assert.equal(empty.page, 1);
  assert.deepEqual(empty.items, []);
  const last = catalog.search({ page: '99999' });
  assert.equal(last.page, Math.ceil(last.total / last.pageSize));
  assert.equal(catalog.search({ page: '-1' }).page, 1);
});

test('宝马 Z4 的 E89 和 G29 保留独立年款、发动机和专题链接', () => {
  const row = catalog.detail('cn-161');
  assert.ok(row.storyIds.includes('e89') && row.storyIds.includes('g29'));
  assert.ok(row.years.includes(2009) && row.years.includes(2023));
  assert.equal(row.models, row.trims.length);
  assert.equal(row.specs, row.trims.filter(t => t.hasSpecs).length);
  const early = selected(row.id, 'Z4 E89 sDrive30i', { year: '2009' });
  const late = selected(row.id, 'BMW Z4 G29 M40i', { year: '2023' });
  assert.match(early.title, /30i/);
  assert.match(early.specs['发动机型号'], /^N52/);
  assert.match(late.specs['发动机型号'], /^B58/);
  assert.ok(!search('Z4 M40i', { year: 2009 }).items.some(r => r.id === row.id));
  assert.equal(search('宝马Z4 35is N52').total, 0);
  assert.equal(search('宝马Z4 35is 306马力', { year: 2013 }).total, 0);
  assert.match(selected(row.id, '宝马Z4 35is 340马力', { year: 2013 }).title, /35is/);
});

test('雷凌双擎与 185T 的能源筛选只读取匹配年款同一款的参数', () => {
  const hybrid = selected('cn-3462', '雷凌 双擎', { year: 2022, energy: '油电混合' });
  const petrol = selected('cn-3462', '雷凌 185T', { year: 2022, energy: '汽油' });
  assert.match(hybrid.title, /双擎/);
  assert.match(petrol.title, /185T/);
  assert.equal(search('雷凌 双擎', { year: '2022', energy: '汽油' }).total, 0);
  assert.equal(search('雷凌 185T', { year: '2022', energy: '油电混合' }).total, 0);
});

test('小米 SU7 同年不同版本的电池容量独立，缺配置的名称条目保持空值', () => {
  const f = { year: 2024, energy: '纯电动' };
  const max = selected('cn-6962', '小米 SU7 Max', f);
  const pro = selected('cn-6962', '小米 SU7 Pro', f);
  assert.match(max.title, /Max/);
  assert.match(pro.title, /Pro/);
  assert.equal(Number(max.specs['电池能量(kWh)']), 101);
  assert.equal(Number(pro.specs['电池能量(kWh)']), 94.3);
  assert.equal(search('小米 SU7', { year: 2024, energy: '汽油' }).total, 0);
  for (const id of ['cn-6962', 'cn-3462', 'cn-161']) {
    for (const t of catalog.detail(id).trims) {
      if (t.source === 'names') assert.equal(t.hasSpecs, false);
      if (!t.hasSpecs) assert.deepEqual(t.specs, {});
    }
  }
  max.specs['电池能量(kWh)'] = '0';
  assert.equal(Number(selected('cn-6962', '小米 SU7 Max', f).specs['电池能量(kWh)']), 101);
});

test('国内档案编号可用于按年款匹配，错误路由和非车型年不混入结果', () => {
  const { id: catalogId, marketBrand: brand, marketModel: model } = catalog.detail('cn-6962');
  const filter = normalizeModelFilter({ catalogId, brand, model, from: 2024, to: 2024 });
  assert.equal(filter.catalogId, catalogId);
  assert.equal(modelQuery(filter), '小米 SU7');
  const status = listing => matchModel(listing, filter).status;
  assert.equal(status({ title: '小米SU7 2024款 Max' }), 'match');
  assert.equal(status({ title: 'Xiaomi SU7 2024款 Pro' }), 'match');
  assert.equal(status({ title: '小米SU7 2026款 Max' }), 'exclude');
  assert.equal(status({ title: '小米YU7 2024款' }), 'exclude');
  assert.equal(status({ title: '小米 SU7 Ultra 2024款' }), 'exclude');
  assert.equal(status({ title: '小米SU7', registrationYear: 2024 }), 'review');
  for (const bad of ['cn-', 'cn-0', 'cn-0161', 'cn--1', 'cn-1234567890', 'CN-161', 'cn-161/matches', '../cn-161']) {
    assert.equal(catalog.detail(bad), null);
    assert.throws(() => normalizeModelFilter({ ...filter, catalogId: bad }), /编号/);
  }
});

test('快照 CSV 解析正确保留 BOM 后的首字段、引号、换行、尾部空列，拒绝截断引号', () => {
  const source = '\uFEFFFeature,123,456\r\n车型名称,"2024款 A,B","版本""二"""\r\n备注,"一行\r\n二行",\r\n配置,●,';
  assert.deepEqual([...parse(source)], [
    ['Feature', '123', '456'], ['车型名称', '2024款 A,B', '版本"二"'],
    ['备注', '一行\n二行', ''], ['配置', '●', ''],
  ]);
  assert.deepEqual([...parse('')], []);
  assert.throws(() => [...parse('车型名称,"残缺')], /引号未闭合/);
});

test('中文品牌与车系连写、带空格车型和底盘代号按同一款查找',()=>{
  for (const [q,name] of [['丰田汉兰达','汉兰达'],['Model 3','Model 3'],['比亚迪秦PLUS','秦PLUS'],['BMWZ4','宝马Z4']]) {
    assert.equal(search(q).items[0].name,name);
  }
  assert.equal(search('宝马 Z4 E89 M40i',{year:2023}).total,0);
  const rav=search('RAV4荣放').items[0];
  const hybrid=catalog.detail(rav.id).trims.find(t=>t.specs['最大功率(kW)']==='160'&&t.specs['发动机最大功率(kW)']==='131');
  assert.ok(hybrid);
  assert.equal(matchModel({title:'小米 SU7 Ultra 2025款',brand:'小米'},{catalogId:'cn-6962',brand:'小米',model:'SU7'}).status,'exclude');
});

test('具体车款限定年款和完整版本，区分未写明版本、同名进口及旧车名',()=>{
  const f={catalogId:'cn-3462',brand:'丰田',model:'雷凌',from:2022,to:2022,variant:'双擎 1.8H E-CVT 豪华版'};
  const status=title=>matchModel({title},f).status;
  assert.equal(status('丰田 雷凌 2022款 双擎 1.8H E-CVT豪华版'),'match');
  assert.equal(status('丰田 雷凌 2022款 双擎'),'review');
  assert.equal(status('丰田 雷凌 2021款 双擎 1.8H E-CVT豪华版'),'exclude');
  assert.equal(matchModel({title:'宝马 X5(进口) 2023款'},{catalogId:'cn-6548',brand:'宝马',model:'X5'}).status,'exclude');
  assert.ok(search('哈弗大狗').items.some(r=>r.id==='cn-5770'&&r.specs>0));
  assert.ok(catalog.detail('cn-4635').specs>0);
  assert.ok(catalog.detail('cn-5619').specs>0);
  assert.ok(search('奥迪A5(进口)',{year:2023}).items.some(r=>r.name==='奥迪A5(进口)'));
});
