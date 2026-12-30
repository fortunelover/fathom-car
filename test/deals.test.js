'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
let drafts, xhs, shareLink;
test.before(async () => { ({ drafts, xhs, shareLink } = await import('../lib/deals-parser.mjs')); });

test('分享文字优先取小红书链接，保留笔记参数，拒绝仿冒域名和非网页地址', () => {
  assert.equal(shareLink('链接 https://example.com/ 见 https://xhslink.com/a/AbC?x=1&v=2，复制打开。'), 'https://xhslink.com/a/AbC?x=1&v=2');
  assert.equal(xhs('https://www.xiaohongshu.com/explore/abc'), true);
  for (const url of ['https://fake-xhslink.com/', 'https://xhslink.com.fake.test/', 'file://xhslink.com/', 'https://a:b@xhslink.com/']) assert.equal(xhs(url), false);
});

test('里程万公里不当价格，车辆报价按万元换算', () => {
  const rows = drafts('丰田 汉兰达 8.32万公里 成交92800元；本田 雅阁 70000km 成交11.3万元；宝来 6.9万公里');
  assert.deepEqual(rows.map(r => [r.name, r.km, r.price]), [['丰田汉兰达', 83200, 9.28], ['本田雅阁', 70000, 11.3], ['宝来', 69000, null]]);
});

test('粘贴表格只从明确表头读取价格和单位，原文保留表头', () => {
  const [car] = drafts('车系|成交价(元)|里程(万公里)\n丰田 汉兰达|93800|8.3');
  assert.deepEqual([car.name, car.price, car.km], ['丰田 汉兰达', 9.38, 83000]);
});

test('收购、权属受限、金融条件及落地总支出都不能预填二手车成交价', () => {
  for (const example of ['车商回收成交9万', '车商收购价9万', '9万元卖给车商', '车商收车，成交9万', '批发成交9万',
    '债权转让 成交9万', '抵押车，成交9万', '成交9万 不过户', '无法过户，卖出9万元', '估值9万', '成交价估算9万元',
    '金融优惠后成交9万元', '分期成交价9万', '贷款优惠，成交9万', '成交9万（含置换补贴）', '成交押金9万',
    '押金9万元', '订金9万元', '9万落地', '落地成交价9万', '成交9万元含保险', '成交9万包过户', '报价9万元', '成交9万含过户费', '成交9万含购置税', '成交9万元含手续费',
    '车商拿货成交9万', '成交9万不支持办理过户', '估计成交9万', '成交9万，仅报价',
    '9万元', '9万元可成交', '未成交9万元', '新车成交9万']) {
    const [r] = drafts('示例车 6.2万公里 ' + example);
    assert.equal(r.price, null, example);
    assert.ok(r.alert, example);
    assert.equal(r.km, 62000, example);
  }
});

test('单独标注的二手裸车成交和其他独立金额可以区分', () => {
  for (const example of ['裸车成交价9.3万', '成交（裸车）9.3万', '9.3万裸车价成交', '成交裸车价93000元', '9.3万元成交', '成交价为9.3万元',
    '报价10万，最终裸车成交9.3万', '首付3万，裸车成交9.3万', '裸车成交价9.3万，落地10.1万',
    '裸车成交9.3万元 押金3000元', '估值9万，最终成交价9.3万元']) {
    const [r] = drafts('示例车 8.2万公里 ' + example);
    assert.equal(r.price, 9.3, example);
    assert.equal(r.km, 82000, example);
  }
});

test('表格保留备注和价格列中的交易限制，逐行隔离', () => {
  const head = '车系|里程(万公里)|成交价(万元)|备注';
  const rows = drafts([head, '示例车|3|9|回收价', '示例车|5|10|个人二手车裸车成交', '示例车|7|8|债权转让'].join('\n'));
  assert.deepEqual(rows.map(r => r.price), [null, 10, null]);
  assert.ok(rows[0].alert);
  assert.equal(rows[2].quote, head + '\n示例车|7|8|债权转让');
  assert.equal(drafts('车型|裸车成交价(万元)\n示例车|9')[0].price, 9);
  assert.equal(drafts('车系|成交价(万元)|备注\n示例车|8|仅报价')[0].price, null);
  assert.equal(drafts('丰田 汉兰达 裸车成交9万')[0].name, '丰田汉兰达');
  assert.equal(drafts('车型|成交价(万元，落地)\n示例车|9')[0].price, null);
});

test('成交日期缺失、有冲突或日历无效时留空', () => {
  for (const date of ['12/24', '昨日', '2025/02/29', '2025-10-01 2025-12-05']) {
    assert.equal(drafts('示例车 6.2万公里 成交9万 ' + date)[0].date, '', date);
  }
});

test('同车系按城市与日期关联，排除异地和房源记录', async () => {
  const { related } = await import('../lib/deals-parser.mjs');
  const car = { source: 'guazi', title: '示例车 2020款', extra: { displayCity: '深圳' } };
  const c = { group: 'car', name: '示例车', city: '深圳市', date: '2025-06-02', price: 9.2 };
  const fresh = { ...c, date: '2026-01-01' };
  const house = { ...c, group: 'house' };
  assert.deepEqual(related(car, [c, { ...c, city: '东莞' }, fresh, house]), [fresh, c]);
});
