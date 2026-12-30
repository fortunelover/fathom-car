'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { openDatabase } = require('../lib/db');
const { createListingsRepo } = require('../lib/listings-repo');
const { createWatchlistRepo } = require('../lib/watchlist-repo');

test('盯车目标 CRUD 与多城巡检新增/降价汇总', async () => {
  const db = openDatabase(':memory:');
  const listings = createListingsRepo(db);
  const watch = createWatchlistRepo(db);

  const target = watch.create({
    name: '汉兰达 2.0T',
    keyword: '汉兰达 2.0T',
    cities: ['sz', 'dg'],
    maxPriceWan: 18,
    maxKmWan: 8,
    minYear: 2020,
    pagesPerCity: 2,
  });
  assert.equal(watch.list().length, 1);

  let round = 1;
  const catalogMultiFn = async ({ city }) => ({
    station: city === 'sz' ? '深圳' : '东莞',
    brandLabel: '丰田',
    seriesLabel: '汉兰达',
    observedAt: round === 1 ? '2026-12-01T10:00:00+08:00' : '2026-12-05T10:00:00+08:00',
    items: city === 'sz'
      ? [
          {
            source: 'guazi', url: 'https://www.guazi.com/car-detail/c1.html',
            title: '丰田 汉兰达 2021款 2.0T 四驱',
            extra: { listPrice: round === 1 ? '17.5万' : '16.5万', mileage: '5万公里', registrationYear: '2021年', displayCity: '深圳' },
          },
          {
            source: 'guazi', url: 'https://www.guazi.com/car-detail/c2.html',
            title: '丰田 汉兰达 2023款 2.0T 顶配',
            extra: { listPrice: '25万', mileage: '1万公里', registrationYear: '2023年', displayCity: '深圳' },
          },
        ]
      : [
          {
            source: 'guazi', url: 'https://www.guazi.com/car-detail/c3.html',
            title: '丰田 汉兰达 2020款 2.0T 两驱',
            extra: { listPrice: '15.2万', mileage: '6万公里', registrationYear: '2020年', displayCity: '东莞' },
          },
        ],
  });

  const run1 = await watch.runTarget(target.id, { catalogMultiFn, listingsRepo: listings });
  assert.equal(run1.summary.fetched, 3);
  assert.equal(run1.summary.matched, 2); // c2 exceeds maxPriceWan 18
  assert.equal(run1.summary.added, 2);

  round = 2;
  const run2 = await watch.runTarget(target.id, { catalogMultiFn, listingsRepo: listings });
  assert.equal(run2.summary.added, 0);
  assert.equal(run2.summary.priceDropped, 1);

  watch.update(target.id, { maxPriceWan: 20 });
  assert.equal(watch.get(target.id).maxPriceWan, 20);
  watch.remove(target.id);
  assert.equal(watch.list().length, 0);
});
