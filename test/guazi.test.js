'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const plugin = require('../plugins/guazi');

const link = 'https://www.guazi.com/car-detail/c123456.html';
const other = 'https://www.guazi.com/car-detail/c999999.html';

function offer(fields = {}) {
  const data = {
    '@type': 'Car', name: '车型 2021款二手车',
    image: [['https://image-public.guazistatic.com/one.jpg']],
    offers: { url: link, price: 41200, priceCurrency: 'CNY',
      itemCondition: 'https://schema.org/UsedCondition', availability: 'https://schema.org/InStock', ...fields },
  };
  return '<script type="application/ld+json">' + JSON.stringify(data) + '</script>';
}

function appData(fields = {}, basic = {}, id = 'c123456') {
  const detail = { carCommodityInfo: {
    basicInfo: { titleDesc: '车型 2021款', finalPrice: { value: 41200 }, newCarPrice: { value: 152300 }, ...basic },
    carRecordInfo: {
      simpleSummary: [{ label: '首次上牌', value: '2022-08' }, { label: '表显里程', value: '4.65万公里' }],
      archiveSummary: [{ label: '车源编号', value: '123' }, { label: '车源地', value: '深圳' }],
      carCondition: { conditionLevel: 'B', conditionDesc: '理赔1次' },
    },
    carOtherInfo: { clueId: 123, isNewCar: false, showCarCityName: '深圳', carCityName: '惠州', ...fields },
  } };
  const row = '21:T3,abc5:' + JSON.stringify(['$', null, { detailClueId: id, detail,
    moreSameCarList: [{ priceArea: { purchasePrice: { priceString: '10.98万' } }, carSourceCityDesc: '枣庄' }] }]) + '\n';
  return [row.slice(0, 40), row.slice(40)].map(s =>
    '<script>self.__next_f.push(' + JSON.stringify([1, s]) + ')</script>').join('');
}

async function parse(html, input = link) {
  const [item] = await plugin.resolve({ input, mode: 'parseLink', fetcher: async url => {
    assert.equal(url, link);
    return html;
  } });
  return item;
}

test('单车链接去除分享参数，价格与照片只来自相同编号的挂牌', async () => {
  const item = await parse(offer({ url: other, price: 109800 }) + appData() + offer(), link + '?from=share#gallery');
  assert.equal(item.url, link);
  assert.equal(item.extra.price, '4.12万');
  assert.equal(item.extra.listingId, '123');
  assert.equal(item.extra.modelYear, '2021');
  assert.equal(item.extra.licenseDate, '2022-08');
  assert.equal(item.extra.mileage, '4.65万公里');
  assert.match(item.extra.condition, /理赔1次/);
  assert.equal(item.extra.city, undefined);
  assert.match(item.extra.cityNote, /待核对.*深圳.*惠州/);
  assert.equal(item.media.length, 1);
  assert.ok(Number.isFinite(Date.parse(item.lastVerifiedAt)));
});

test('缺价与报价冲突留空，不能以推荐车、首付或新车指导价代填', async () => {
  const missing = await parse(appData({ carCityName: '深圳' }, { finalPrice: null }));
  assert.equal(missing.extra.price, undefined);
  assert.match(missing.desc, /挂牌价待核对/);
  assert.equal(missing.extra.city, '深圳');
  const mismatch = await parse(offer({ price: 42700 }) + appData());
  assert.equal(mismatch.extra.price, undefined);
  assert.match(mismatch.extra.priceNote, /4\.12万.*4\.27万/);
});

test('仅有结构化报价也要核对原链接，不用年款代替上牌时间', async () => {
  const item = await parse(offer({ price: 106000 }) + appData({}, {}, 'c999999'));
  assert.equal(item.extra.price, '10.60万');
  assert.equal(item.extra.licenseDate, undefined);
  assert.equal(item.extra.city, undefined);
  await assert.rejects(parse(offer({ url: other }) + appData({}, {}, 'c999999')), /未能/);
  await assert.rejects(parse(appData({ clueId: 888 })), /不同的车源编号/);
});

test('新车、已售、下架、无挂牌证据和错误 HTTP 响应均不收录', async () => {
  await assert.rejects(parse(offer({ itemCondition: 'https://schema.org/NewCondition' })), /新车/);
  await assert.rejects(parse(offer() + appData({ isNewCar: true })), /新车/);
  await assert.rejects(parse(appData({}, { productStatus: 5 })), /下架/);
  await assert.rejects(parse(offer({ availability: 'https://schema.org/OutOfStock' })), /下架/);
  await assert.rejects(parse('<h1>登录</h1><title>瓜子二手车</title>'), /未能/);
  await assert.rejects(parse({ status: 503, text: () => offer() }), /503/);
});

test('列表价仅供预览，保存前取单车详情，售信息以当次页面为准', async () => {
  const html = '<div class="car-item "><a href="/car-detail/c123456.html">' +
    '<div class="car-item-info-title">车型 2021款</div><div class="car-item-info-desc">2022年 | 4.65万公里 | 深圳</div>' +
    '<span class="car-item-info-price-value">4.27</span><span class="car-item-info-price-unit">万</span></a></div>';
  const [preview] = await plugin.resolve({ input: '车型', mode: 'search', fetcher: async () => html });
  assert.equal(preview.extra.listPrice, '4.27万');
  assert.equal(preview.extra.price, undefined);
  assert.equal(preview.extra.city, undefined);
  const saved = await plugin.prepareCollect({ item: preview, fetcher: async () => offer() + appData() });
  assert.equal(saved.extra.price, '4.12万');
  await assert.rejects(plugin.prepareCollect({ item: preview, fetcher: async () =>
    offer({ availability: 'https://schema.org/SoldOut' }) }), /已售/);
});

test('链接认领、手动加入与采集都拒绝非单车页面', async () => {
  assert.equal(plugin.canHandle('https://example.org/?url=' + link), false);
  assert.equal(plugin.canHandle('https://notguazi.com/car-detail/c123456.html'), false);
  for (const url of ['https://www.guazi.com/sz/', 'https://www.dongchedi.com/auto/series/4840',
    'https://www.dongchedi.com/article/7704651515256341017']) {
    await assert.rejects(parse('', url), /单车/);
    assert.throws(() => plugin.normalizeManualURL(new URL(url), true), /单车|二手车/);
  }
  assert.equal(plugin.normalizeManualURL(new URL(link + '?from=share'), false), link);
});
