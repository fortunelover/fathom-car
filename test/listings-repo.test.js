'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { openDatabase } = require('../lib/db');
const { createReferencesRepo } = require('../lib/references-repo');
const { createListingsRepo } = require('../lib/listings-repo');

function setup() {
  const db = openDatabase(':memory:');
  const refs = createReferencesRepo(db);
  const repo = createListingsRepo(db, { referencesRepo: refs });
  return { db, refs, repo };
}

test('持久入库自动记录调价流水与挂牌天数，详情核对覆盖列表价但保留历史', () => {
  const { repo } = setup();
  const baseUrl = 'https://www.guazi.com/car-detail/c555.html';
  const r1 = repo.upsertListing({
    source: 'guazi', url: baseUrl, title: '丰田 汉兰达 2021款 2.0T 四驱',
    extra: { listPrice: '18.00万', mileage: '4.5万公里', registrationYear: '2021年', displayCity: '深圳' },
  }, { kind: 'list', observedAt: '2026-12-01T10:00:00+08:00', stationCity: '深圳' });
  assert.equal(r1.isNew, true);

  const r2 = repo.upsertListing({
    source: 'guazi', url: baseUrl, title: '丰田 汉兰达 2021款 2.0T 四驱',
    extra: { price: '16.50万', mileage: '4.5万公里', licenseDate: '2021-08', carCity: '东莞', displayCity: '深圳' },
  }, { kind: 'detail', observedAt: '2026-12-10T10:00:00+08:00', stationCity: '深圳' });
  assert.equal(r2.isNew, false);
  assert.equal(r2.priceDeltaWan, -1.5);

  const d = repo.getListingDetail(r1.id);
  assert.equal(d.item.detailVerified, true);
  assert.equal(d.item.effectivePriceWan, 16.5);
  assert.equal(d.item.priceDropWan, 1.5);
  assert.equal(d.item.isForeignCity, true);
  assert.equal(d.priceHistory.length, 2);
  assert.ok(d.item.daysOnMarket >= 1);
});

test('落地费用算账、结构化核查清单、淘汰池黑名单与恢复均正确持久化', () => {
  const { repo } = setup();
  const { id } = repo.upsertListing({
    source: 'guazi', url: 'https://www.guazi.com/car-detail/c777.html', title: '本田 雅阁 2022款 260TURBO',
    extra: { listPrice: '14.00万', mileage: '3万公里', registrationYear: '2022年', displayCity: '深圳' },
  }, { kind: 'list' });

  repo.setStarred(id, true);
  const updated = repo.updateInspection(id, {
    stage: 'visit',
    note: '右前翼子板补漆',
    costs: { targetPriceWan: 13.2, serviceFeeYuan: 3000, transferFeeYuan: 500, prepFeeYuan: 1500, insuranceYuan: 3000 },
    checklist: { accident: { status: 'pass', note: '纵梁完好' }, flood: { status: 'fail', note: '滑轨有泥沙' } },
  });
  assert.equal(updated.item.inspectionSummary.stage, 'visit');
  assert.equal(updated.item.inspectionSummary.landedTotalWan, 14);
  assert.equal(updated.item.inspectionSummary.checklistDone, 2);
  assert.equal(updated.item.inspectionSummary.checklistFails, 1);

  const rej = repo.setRejected(id, true, '泡水/火烧风险');
  assert.equal(rej.item.rejected, true);
  assert.equal(rej.item.starred, false);
  assert.equal(repo.queryListings({ hideRejected: true }).total, 0);
  assert.equal(repo.queryListings({ rejected: true }).total, 1);

  // Re-scraping the rejected car keeps its blacklist mark!
  repo.upsertListing({
    source: 'guazi', url: 'https://www.guazi.com/car-detail/c777.html', title: '本田 雅阁 2022款 260TURBO',
    extra: { listPrice: '13.50万' },
  }, { kind: 'list' });
  assert.equal(repo.getListingDetail(id).item.rejected, true);
  assert.equal(repo.getListingDetail(id).item.rejectReason, '泡水/火烧风险');

  const restored = repo.setRejected(id, false);
  assert.equal(restored.item.rejected, false);
});

test('行情散点分析正确计算中位价、四分位区间、偏离度与参考点联动', () => {
  const { repo, refs } = setup();
  [10, 12, 14, 16, 18].forEach((p, idx) => {
    repo.upsertListing({
      source: 'guazi', url: `https://www.guazi.com/car-detail/c90${idx}.html`,
      title: `丰田 凯美瑞 2021款 2.0G`,
      extra: { listPrice: `${p}万`, mileage: `${idx + 2}万公里`, registrationYear: '2021年', displayCity: '深圳' },
    }, { kind: 'list', hintBrand: '丰田', hintSeries: '凯美瑞' });
  });
  refs.change({
    reviewed: true,
    rows: [{
      group: 'car', name: '丰田 凯美瑞', city: '深圳', date: '2026-12-01', price: 13.5, km: 40000,
      spec: '2021款 2.0G', source: '小红书 · 买家自述', url: 'https://www.xiaohongshu.com/explore/kmr1',
      quote: '2026-12-01 4万公里 裸车成交13.5万',
    }],
  });

  const market = repo.getMarketAnalytics({ series: '丰田 凯美瑞' });
  assert.equal(market.stats.count, 5);
  assert.equal(market.stats.medianPriceWan, 14);
  assert.equal(market.stats.p25PriceWan, 12);
  assert.equal(market.stats.p75PriceWan, 16);
  assert.equal(market.references.length, 1);

  const list = repo.queryListings({ series: '丰田 凯美瑞', sort: 'price_asc' });
  assert.equal(list.items[0].marketPosition.medianPriceWan, 14);
  assert.equal(list.items[0].marketPosition.deviationPct, -28.6);
});
