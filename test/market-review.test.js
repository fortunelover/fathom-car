'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
let reviewMarket;
test.before(async () => { ({ reviewMarket } = await import('../lib/market-review.mjs')); });
const day = '2026-12-26';
const car = {
  group: 'car', kind: 'seller-sale', verified: true, dateBasis: 'exact', date: '2026-12-01',
  name: '丰田 汉兰达', city: '深圳市', price: 13.25, km: '52300', spec: '2020款 四驱 7座',
  source: '小红书 · 卖家自述', url: 'https://www.xiaohongshu.com/explore/CAR1?xsec_token=PRIVATE#share',
  quote: '2026-12-01 车主卖出132500元，5.23万公里',
};
const review = (rows, existing = []) => reviewMarket({ group: 'car', rows, existing, today: day });
function rejected(base, overrides) {
  const result = review(overrides.map(o => ({ ...base, ...o })));
  assert.deepEqual(result.accepted, []);
  assert.deepEqual(result.skipped, []);
  assert.deepEqual(result.flagged.map(x => x.index), overrides.map((_, i) => i));
  assert.ok(result.flagged.every(x => typeof x.reason === 'string' && x.reason));
}

test('离线审核按原库格式返回，去掉小红书分享参数与内部控制字段，不修改输入', () => {
  const row = {
    ...car, extraUrls: ['https://xhslink.com/a/AbC?xsec_token=PRIVATE',
      'https://cars.example.test/ref?id=12', 'https://cars.example.test/ref?id=12'],
  };
  const before = structuredClone(row);
  const result = review([row]);
  assert.deepEqual(result.accepted, [{
    group: 'car', name: car.name, city: car.city, date: car.date,
    price: 13.25, area: null, km: 52300, spec: car.spec, quote: car.quote, file: '', source: car.source,
    url: car.url.split('?')[0],
    note: '卖方成交\n交叉核对 https://xhslink.com/a/AbC\n交叉核对 https://cars.example.test/ref?id=12',
  }]);
  assert.deepEqual(row, before);
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE|verified|dateBasis|extraUrls|kind/);
});

test('车价按万元，里程按整公里，区分购入和卖出，剔除金融价、拍卖、收车及保证金', () => {
  const [item] = review([car]).accepted;
  assert.equal(item.km, 52300);
  assert.equal(item.area, null);
  assert.match(item.note, /卖方成交/);
  const bad = ['金融特价13.25万', '首付13.25万', '挂牌13.25万，已成交', '车商收购价13.25万元', '法拍成交13.25万',
    '押金13.25万元', '预计成交13.25万', '成交约13.25万', '成交13.25万左右', '成交13.25至14万', '报价13.25万',
    '成交13.25万元，另台成交13.3万元', '未成交13.25万元', '成交13.25万元/平'];
  rejected(car, [...bad.map(s => ({ quote: '2026年12月1日 52300公里 ' + s })), { km: 5.23 }, { km: 5230 }, { km: 52300.2 },
    { km: 5300000 }, { km: '5.23万公里' }, { kind: 'reported-sale' }, { group: 'house' }, { price: 132500 }, { area: 88 }]);
});

test('时间仅到月或未公开时不给 date 填日，保留买卖口径', () => {
  const [period] = review([{ ...car, dateBasis: 'period', date: '', quote: '2026年11月 车主卖出13.25万元，52300公里' }]).accepted;
  assert.equal(period.date, '');
  assert.match(period.note, /仅披露成交年月/);
  const [unknown] = review([{ ...car, kind: 'buyer-sale', dateBasis: 'unknown', date: null, km: null, quote: '买家以13.25万成交' }]).accepted;
  assert.equal(unknown.km, null);
  assert.equal(unknown.date, '');
  assert.match(unknown.note, /买方成交/);
  assert.match(unknown.note, /成交日未披露/);
});

test('批内与历史库去重，区分不同年款、座位数、驱动和城市', () => {
  const same = { ...car, url: 'https://www.xiaohongshu.com/discovery/item/CAR1?v=2', spec: '2020款 四驱 七座' };
  const repost = { ...car, source: '其他平台', url: 'https://cars.example.test/p/1' };
  const near = { ...repost, price: 13.3, km: 52400, date: '2026-12-02', quote: '2026-12-02 车主卖出13.3万，52400公里' };
  const res = review([car, same, repost, near, { ...car, spec: '2021款 四驱 7座' }, { ...car, city: '广州' }]);
  assert.deepEqual(res.accepted.map(r => r.spec + '|' + r.city), ['2020款 四驱 7座|深圳市', '2021款 四驱 7座|深圳市', '2020款 四驱 7座|广州']);
  assert.deepEqual(res.skipped.map(x => x.index), [1]);
  assert.deepEqual(res.flagged.map(x => x.index), [2, 3]);
});

test('剔除非公开或带凭据链接、伪装的小红书链接和凭据片段', () => {
  rejected(car, [{ url: 'https://xiaohongshu.com.evil.test/CAR1' }, { url: 'https://www.xiaohongshu.com' },
    { note: '密钥：PRIVATE' }, { file: 'D:\\private\\doc.png' }, { quote: car.quote + ' cookie: PRIVATE' }]);
  const other = { ...car, source: '平台' };
  for (const url of ['http://127.0.0.1/a', 'http://localhost:9000/a', 'https://a.example.test/x?token=PRIVATE']) {
    rejected(other, [{ url }]);
  }
});

test('车主成交与收购、买卖方方向矛盾分开处理，拒绝非 car 批次', () => {
  rejected(car, [{ quote: '2026-12-01 买家购入13.25万，52300公里' }, { kind: 'buyer-sale' }]);
  assert.throws(() => reviewMarket({ group: 'house', today: day, rows: [] }), TypeError);
  assert.throws(() => reviewMarket({ group: 'car', today: '2026-02-30', rows: [] }), TypeError);
});
