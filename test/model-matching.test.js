'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { matchModel, normalizeModelFilter, modelQuery } = require('../lib/model-matching');

const e89 = { brand: 'BMW', model: 'Z4', generation: 'E89', from: 2009, to: 2016 };
function check(input, expected, variant = '', filter = e89) {
  const row = typeof input === 'string' ? { title: input } : input;
  const decision = matchModel(row, { ...filter, variant });
  assert.equal(decision.status, expected, JSON.stringify([row, decision]));
  assert.ok(decision.reasons.length && decision.reasons.every(r => typeof r === 'string' && r.length));
}

test('E89 整代和七个动力版本支持中英文车名、全角字符和相邻尾标', () => {
  for (const badge of ['23i', '30i', '35i', '35is', '18i', '20i', '28i']) {
    const title = '宝马Ｚ４（进口）E89 sDrive' + badge;
    check(title, 'match');
    check(title, 'match', badge);
  }
  check('BMWZ4 2009款sDrive 30i 锋尚型', 'match', '30i');
  check('宝马Z4E89 35is', 'exclude', '35i');
  check('宝马 Z4 E89 sDrive35i M运动套件', 'exclude', '35is');
  check('BMW Z4 E89 N54 M套件 3.0T', 'review', '35is');
  check({ series: '宝马 Z4', modelYear: 2013, title: 'sDrive20i' }, 'match', '20i');
  check({ title: '宝马 Z4 20i', extra: { modelYear: '2013款' } }, 'match', '20i');
});

test('同名跨代、发动机证据、明确冲突和信息不足分别处理', () => {
  check('宝马 Z4 30i', 'review', '30i');
  check('宝马 Z4 30i N52B30 直六自吸', 'match', '30i');
  check('宝马 Z4 E89 3.0L', 'review', '30i');
  check('宝马 Z4 E89 3.0L 直六自吸', 'match', '30i');
  check('宝马 Z4 E89 3.0L 双涡轮', 'review', '35is');
  check('宝马 Z4 E89 3.0L 双涡轮', 'exclude', '30i');
  check('宝马 Z4 30i B48 2.0T 四缸', 'exclude', '30i');
  check('BMW Z4 2019款 sDrive30i', 'exclude', '30i');
  check('BMW Z4 G29 sDrive30i', 'exclude');
  check('BMW Z4 E85 3.0i', 'exclude');
  check('BMW Z4 E86 3.0si', 'exclude');
  check('BMW Z4 2013款 2.0T', 'review', '20i');
  check('BMW Z4 2013款 2.0T', 'exclude', '30i');
  check('BMW Z4 2013款 30i', 'review', '30i');
  check('BMW Z4 E89 35i / 35is 待确认', 'review', '35i');
  check('BMW Z4 E89 30i', 'review', '30i', { ...e89, from: 2010, to: 2011 });
  check({ title: '宝马 Z4 2010年上牌', registrationYear: 2010 }, 'review');
  check({ title: '宝马 Z4 2010年上牌 30i', extra: { registrationYear: '2010年' } }, 'review', '30i');
  check({ title: '宝马 Z4 2009款 30i', registrationYear: 2019 }, 'match', '30i');
  check('宝马 Z40 2010款 30i', 'exclude', '30i');
  check('宝马 X5 2010款 30i', 'exclude', '30i');
  check('本田 Z4 2010款 30i', 'exclude', '30i');
  check({ title: '本田 Z4 2010款 30i', brand: '宝马' }, 'exclude', '30i');
  check('Z4 2010款', 'review');
});

test('无尾标时推定的发动机也要符合在售年款，不能用年款猜测具体动力', () => {
  check('宝马 Z4 2013款 N52B30', 'review', '30i');
  check('宝马 Z4 2013款 3.0L 直六自吸', 'review', '30i');
  check('宝马 Z4 2013款 N52', 'review');
  check('宝马 Z4 2009款 N20', 'review');
  check('宝马 Z4 2010款 N52B30', 'match', '30i');
  check('宝马 Z4 2009款 N54', 'review', '35i');
});

test('首代 Z4 与 E89 的 2009 交界年及 G29 共用尾标必须有世代依据', () => {
  const roadster = { ...e89, generation: 'E85', from: 2006, to: 2009 };
  const coupe = { ...roadster, generation: 'E86' };
  const modern = { ...e89, generation: 'G29', from: 2024, to: null };
  for (const filter of [roadster, coupe]) {
    check('宝马 Z4 2009款', 'review', '', filter);
    check('宝马 Z4 E89 2009款 sDrive30i', 'exclude', '', filter);
    check('宝马 Z4 2009款 sDrive30i', 'exclude', '', filter);
    check('宝马 Z4 2009款 35i', 'exclude', '', filter);
    check('宝马 Z4 2009款 折叠硬顶', 'exclude', '', filter);
  }
  check('宝马 Z4 2009款 软顶 3.0si', 'match', '', roadster);
  check('宝马 Z4 2009款 软顶 3.0si', 'exclude', '', coupe);
  check('宝马 Z4 Coupe 2009款 3.0si', 'match', '', coupe);
  check('宝马 Z4 Coupe 2009款 3.0si', 'exclude', '', roadster);
  check('宝马 Z4 2009款', 'review');
  check('宝马 Z4 2009款 3.0i', 'exclude');
  check('宝马 Z4 2009款 E89', 'match');
  check('宝马 Z4 2009款 硬顶敞篷', 'match');
  for (const badge of ['30i', '20i']) {
    check('宝马 Z4 sDrive' + badge, 'review');
    check('宝马 Z4 sDrive' + badge, 'review', '', modern);
    check('宝马 Z4 2024款 sDrive' + badge, 'match', '', modern);
    check('宝马 Z4 2024款 sDrive' + badge, 'exclude');
  }
  check('宝马 Z4 2024款 N52 30i', 'exclude', '', modern);
  check('宝马 Z4 2024款 35is', 'exclude', '', modern);
});

test('通用车系严格区分品牌、类似车系名和可选世代，品牌别名转换到瓜子本地搜索词', () => {
  for (const [brand, model, query] of [
    ['BMW', 'X5', '宝马 X5'], ['Toyota', 'Highlander', '丰田 汉兰达'],
    ['Toyota', 'Corolla', '丰田 卡罗拉'], ['Nissan', 'Terra', '日产 途达'],
    ['丰田', 'Camry', '丰田 凯美瑞'], ['马自达', 'CX5', '马自达 CX-5'],
    ['Toyota', 'Highlander / Kluger', '丰田 汉兰达'], ['BYD', 'DOLPHIN', '比亚迪 海豚'],
    ['Toyota', 'Land Cruiser / Prado', '丰田 普拉多'],
    ['BMW', '3 Series', '宝马 3系'], ['Mazda', '3 / Axela', '马自达3'],
    ['Mercedes-Benz', 'MERCEDES BENZ C-Class', '奔驰 C级'],
  ]) {
    const filter = { brand, model };
    assert.equal(modelQuery(filter), query);
    check(query + ' 2018款', 'match', '', filter);
    check(brand + ' ' + model, 'match', '', filter);
    check('大众 ' + model + ' 2018款', 'exclude', '', filter);
    check({ title: '其他品牌 其他车系', modelYear: 2018 }, 'exclude', '', filter);
  }
  check('丰田 卡罗拉锐放', 'exclude', '', { brand: 'Toyota', model: 'Corolla' });
  check('Toyota Corolla Cross', 'exclude', '', { brand: '丰田', model: '卡罗拉' });
  check('Toyota Grand Highlander', 'exclude', '', { brand: 'Toyota', model: 'Highlander' });
  check('Toyota Land Cruiser / Prado', 'exclude', '', { brand: 'Toyota', model: 'Land Cruiser' });
  check('丰田 兰德酷路泽', 'exclude', '', { brand: 'Toyota', model: 'Land Cruiser / Prado' });
  check('马自达 CX-5 2021款 3.0L', 'exclude', '', { brand: 'Mazda', model: '3 / Axela' });
  const x5 = { brand: '宝马', model: 'X5', generation: 'G05', from: 2019, to: 2023 };
  check('宝马 X5 2020款 xDrive40i', 'match', '40i', x5);
  check('宝马 X5 F15 2020款 xDrive40i', 'exclude', '', x5);
  check('宝马 X50 2020款', 'exclude', '', x5);
  check('BMW iX5 2020款', 'exclude', '', x5);
  check('宝马 X5 2017款', 'exclude', '', x5);
  check({ title: '宝马 X5', registrationYear: 2021 }, 'review', '', x5);
  check('宝马 X5 2020款', 'review', '', { brand: 'BMW', model: 'X5', generation: 'G05' });
  check('汉兰达 2020款', 'review', '', { brand: 'Toyota', model: '汉兰达', from: 2019, to: 2021 });
});

test('车型条件限定必填项、年份、字段长度和合法的 E89 尾标', () => {
  for (const filter of [null, {}, { ...e89, model: '' }, { ...e89, variant: '25i' },
    { ...e89, from: '2009年上牌' }, { ...e89, to: 2007 }, { ...e89, brand: 'x'.repeat(101) }]) {
    assert.throws(() => normalizeModelFilter(filter));
  }
  assert.deepEqual(normalizeModelFilter({ ...e89, from: '2009' }), { ...e89, variant: '' });
  assert.equal(modelQuery({ brand: 'BMW', model: 'A'.repeat(100) }).length, 80);
});

test('通用车型过滤保留档案编号和同名分组后缀，空值兼容旧条件', () => {
  const filter = { brand: 'Toyota', model: 'Land Cruiser / Prado' };
  const id = '0123456789abcdefabcd';
  for (const catalogId of [id, id + '-2']) {
    assert.equal(normalizeModelFilter({ ...filter, catalogId }).catalogId, catalogId);
  }
  for (const catalogId of ['', '  ', null, undefined]) {
    assert.deepEqual(normalizeModelFilter({ ...filter, catalogId }), normalizeModelFilter(filter));
  }
  for (const catalogId of [id.slice(1), id + 'a', id + '-a', id.toUpperCase(), '../' + id, 123]) {
    assert.throws(() => normalizeModelFilter({ ...filter, catalogId }));
  }
});
