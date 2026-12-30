'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createChinaCatalog } = require('../lib/china-catalog');
const { guide } = require('../lib/series-guide');
const { sample, compare, loadPeers } = require('../lib/series-peers');

const catalog = createChinaCatalog();
const peers = loadPeers();

function trim(price, power, extra = {}, year = 2024) {
  return {
    title: year + '款 ' + price, year, hasSpecs: true,
    specs: { '厂商指导价(元)': price + '万', '最大功率(kW)': String(power), '级别': '紧凑型车', '能源类型': '纯电动', ...extra },
  };
}
function series(id, ...trims) {
  return { id: 'cn-' + id, name: '系列' + id, marketBrand: '示例', status: 'priced', trims };
}
function groups(...rows) {
  const result = new Map();
  for (const row of rows) row.trims.forEach((t, index) => {
    const token = sample(row, t, index);
    if (!token) return;
    if (!result.has(token.group)) result.set(token.group, []);
    result.get(token.group).push(token.record);
  });
  return result;
}

test('同级比较只使用同年、同级别、同能源和指导价上下 20% 的其他车系，每系只取最近价版本', () => {
  const selected = series(1, trim(10, 160), trim(9.99, 500));
  const pool = groups(selected,
    series(2, trim(10.8, 400), trim(10.2, 110)),
    series(3, trim(8, 90)), series(4, trim(12, 140)), series(5, trim(9, 100)),
    series(6, trim(12.01, 1)), series(7, trim(7.99, 1)),
    series(8, trim(10, 1, {}, 2023)),
    series(9, trim(10, 1, { '级别': '中型车' })),
    series(10, trim(10, 1, { '能源类型': '汽油' })),
    { ...series(11, trim(10, 1)), status: 'pending' });
  const result = compare(selected, 0, pool);
  assert.equal(result.count, 4);
  assert.equal(result.nearest[0].id, 'cn-2');
  assert.equal(result.nearest[0].index, 1);
  assert.deepEqual(new Set(result.nearest.map(t => t.id)), new Set(['cn-2', 'cn-3', 'cn-4', 'cn-5']));
  assert.equal(result.contrasts.length, 1);
  const metric = result.contrasts[0];
  assert.equal(metric.key, '最大功率(kW)');
  assert.deepEqual([metric.value, metric.median, metric.delta, metric.count], [160, 105, 55, 4]);
});

test('比较按指标独立剔除缺值和异常值，至少三个有效样本才报告中位数，近邻列表不改变统计范围', () => {
  const selected = series(1, trim(10, 150, { '官方0-100km/h加速(s)': '5' }));
  const pool = groups(
    series(2, trim(10, 120, { '官方0-100km/h加速(s)': '6' })),
    series(3, trim(10, 140, { '官方0-100km/h加速(s)': '7' })),
    series(4, trim(10, 160, { '官方0-100km/h加速(s)': '88' })),
    series(5, trim(10, 0)), series(6, trim(10, '-')), series(7, trim(10, 30000)));
  const info = compare(selected, 0, pool);
  assert.equal(info.count, 6);
  assert.equal(info.nearest.length, 4);
  assert.deepEqual(info.contrasts.map(x => [x.key, x.count, x.median]), [['最大功率(kW)', 3, 140]]);
  const sparse = groups(series(2, trim(10, 100)), series(3, trim(10, 110)));
  assert.deepEqual(compare(selected, 0, sparse).contrasts, []);
  assert.equal(compare(selected, 0, groups(selected)), null);
});

function edition(id, title) {
  const row = catalog.detail('cn-' + id);
  const index = row.trims.findIndex(t => title.test(t.title) && t.hasSpecs);
  assert.ok(index >= 0, row.name + ' ' + title);
  const result = guide(row, index, peers);
  assert.equal(result.index, index);
  return { row, result, trim: row.trims[index], facts: Object.fromEntries(result.facts),
    proofs: Object.fromEntries(result.checks.map(x => [x.label, x.proof])) };
}

test('真实同级索引中的每个近邻都能回到原始款次，雷凌同年燃油、双擎及 SU7 跨年独立计算', () => {
  for (const [id, pattern] of [[3462, /2022.*185T/], [3462, /2022.*双擎/], [6962, /2024.*Max/], [6962, /2026.*Pro/]]) {
    const { row, result, trim: selected } = edition(id, pattern);
    const context = result.peers;
    assert.ok(context?.nearest.length);
    const seen = new Set([row.id]);
    for (const other of context.nearest) {
      assert.ok(!seen.has(other.id));
      seen.add(other.id);
      const source = catalog.detail(other.id).trims[other.index];
      assert.equal(source.title, other.title);
      assert.equal(source.year, selected.year);
      assert.equal(source.specs['能源类型'], selected.specs['能源类型']);
      assert.equal(source.specs['级别'], selected.specs['级别']);
      assert.ok(Math.abs(other.price - context.price) <= context.price * 0.2 + 1e-6);
    }
    for (const field of context.contrasts) {
      assert.equal(field.value, Number(selected.specs[field.key]));
      assert.ok(field.count >= 3 && field.count <= context.count);
      assert.equal(field.delta, Number((field.value - field.median).toFixed(2)));
    }
  }
});

test('不同车款验车项有原始参数支撑，标配、选装、动力与座位互不串用', () => {
  const electric = edition(6962, /2024.*Max/);
  const older = edition(161, /2009.*23i/);
  const family = edition(771, /2024.*两驱.*7座/);
  assert.equal(electric.facts['电池能量'], '101 kWh');
  assert.equal(electric.proofs['核实电池记录'], electric.facts['电池能量']);
  assert.match(electric.facts['标称续航'], /^CLTC 800 km$/);
  assert.equal(electric.proofs['核对动力版本'], undefined);
  assert.equal(electric.proofs['核实传动系统'], undefined);
  assert.equal(older.proofs['开合车顶'], older.trim.specs['车身结构']);
  assert.match(older.proofs['核对动力版本'], /^N52/);
  assert.equal(older.proofs['核实电池记录'], undefined);
  assert.equal(family.proofs['试用后排座椅'], family.trim.specs['车身结构']);
  assert.equal(family.proofs['开合车顶'], undefined);
  assert.equal(family.proofs['辨认四驱版本'], undefined);
  for (const car of [electric, older, family]) {
    for (const item of car.proofs['查选装清单'].split('、')) assert.equal(car.trim.specs[item], '○');
  }
});

test('纯电车和燃料电池车的发动机字段有占位文字时，也不得给出燃油发动机检查建议', () => {
  const qin = edition(5964, /2025.*EV.*420KM领先型/);
  assert.equal(qin.trim.specs['能源类型'], '纯电动');
  assert.equal(qin.facts['发动机'], undefined);
  assert.equal(qin.proofs['核对动力版本'], undefined);
  assert.ok(qin.proofs['核实电池记录']);
  for (const type of ['纯电动', '氢燃料电池']) {
    const example = trim(12, 100, { '能源类型': type, '发动机': type, '发动机型号': '-' });
    const { facts, notes, checks } = guide(series(101, example), 0, new Map());
    assert.equal(Object.fromEntries(facts)['发动机'], undefined);
    assert.ok(!notes.some(x => x.body.includes('发动机')));
    assert.ok(!checks.some(x => /冷车|发动机/.test(x.body)));
  }
});

test('款名写四驱但参数为前驱时，突出驱动形式待核对，不能直接认定为四驱版本', () => {
  const t = trim(10, 100, { '驱动方式': '前置前驱' });
  t.title = '2024款 四驱城市版';
  const { checks } = guide(series(123, t), 0, new Map());
  assert.ok(checks.some(x => x.label === '核对驱动形式'));
  assert.ok(!checks.some(x => x.label === '辨认四驱版本'));
});

test('空车系、仅款名、无价或待核实条目不会产生虚构参数、动力评价或同级结论', () => {
  assert.deepEqual(guide(series(1), 0, peers), { index: null, facts: [], notes: [], checks: [], peers: null });
  const row = series(1, { title: '2021款 标准版', year: 2021, hasSpecs: false, specs: {} });
  const result = guide(row, 0, peers);
  assert.deepEqual(result.facts, []);
  assert.deepEqual(result.notes, []);
  assert.equal(result.peers, null);
  assert.ok(result.checks.some(x => x.proof === row.trims[0].title));
  for (const price of ['-', '暂无', '10-12万', '0万', '￥100000']) {
    const noPrice = trim(10, 200, { '厂商指导价(元)': price, '空气悬架': '○', '高压快充': '-' });
    const g = guide(series(2, noPrice), 0, peers);
    assert.equal(g.peers, null);
    assert.ok(!g.checks.some(c => /检查悬架功能|确认实际补能条件/.test(c.label)));
    assert.equal(g.checks.find(c => c.label === '查选装清单').proof, '空气悬架');
  }
  const pending = { ...series(3, trim(10, 100)), status: 'pending' };
  assert.equal(compare(pending, 0, groups(series(1, trim(10, 100)))), null);
});
