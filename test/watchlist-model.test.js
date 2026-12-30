'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openDatabase } = require('../lib/db');
const { createListingsRepo } = require('../lib/listings-repo');
const { createWatchlistRepo } = require('../lib/watchlist-repo');

const modelFilter = { brand: 'BMW', model: 'Z4', generation: 'E89', variant: '30i', from: 2009, to: 2016 };
const car = (id, title, price = 10) => ({
  source: 'guazi', url: 'https://www.guazi.com/car-detail/c' + id + '.html', title,
  extra: { listPrice: price + '万', mileage: '3万公里', registrationYear: '2011年' },
});

test('车型盯车兼容旧表、持久化、修改时保留筛选、解除时回到普通巡检', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fathom-watch-'));
  let db = openDatabase(dir);
  t.after(() => {
    db.close();
    for (const file of ['fathom-car.sqlite3', 'fathom-car.sqlite3-shm', 'fathom-car.sqlite3-wal']) {
      if (fs.existsSync(path.join(dir, file))) fs.unlinkSync(path.join(dir, file));
    }
    fs.rmdirSync(dir);
  });
  const old = createWatchlistRepo(db).create({ name: '旧目标', keyword: '宝马 X5' });
  db.exec('ALTER TABLE watch_targets DROP COLUMN model_filter_json');
  db.close();
  db = openDatabase(dir);
  const watch = createWatchlistRepo(db);
  assert.equal(watch.get(old.id).modelFilter, null);
  const target = watch.create({ name: 'E89 · 30i', modelFilter });
  assert.deepEqual(watch.update(target.id, { maxPriceWan: 12 }).modelFilter, modelFilter);
  await watch.runTarget(target.id, {
    listingsRepo: createListingsRepo(db),
    catalogMultiFn: async () => ({ station: '深圳', items: [car(1, '宝马 Z4 30i')] }),
  });
  db.close();
  db = openDatabase(dir);
  const restored = createWatchlistRepo(db);
  const row = restored.get(target.id);
  assert.deepEqual(row.modelFilter, modelFilter);
  assert.equal(row.keyword, '宝马 Z4');
  assert.equal(row.lastSummary.matched, 0);
  assert.equal(row.lastSummary.review, 1);
  assert.equal(row.lastSummary.reviewCandidates[0].stationCity, '深圳');
  assert.equal(db.prepare('SELECT count(*) AS n FROM listings').get().n, 0);
  assert.deepEqual(restored.update(row.id, { modelFilter: { ...modelFilter, variant: '35is' } }).lastSummary, {});
  const cleared = restored.update(row.id, { modelFilter: null });
  assert.equal(cleared.modelFilter, null);
  assert.equal(cleared.keyword, '宝马 Z4');
});

test('车型单次查找与持久巡检共用规则，去重、跳过过期样本，仅准确车源计入价格历史', async t => {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const watch = createWatchlistRepo(db);
  const listingsRepo = createListingsRepo(db);
  let price = 12;
  const deps = {
    listingsRepo,
    catalogMultiFn: async ({ city, query }) => {
      assert.deepEqual(Object.fromEntries(query), { q: '宝马 Z4', refresh: '1' });
      const items = [
        car(1, '宝马 Z4 2009款 sDrive30i 锋尚型', price),
        car(2, '宝马 Z4 sDrive30i'),
        car(3, '宝马 Z4 2009款 35i'),
        car(4, '宝马 Z4 G29 sDrive30i'),
        car(5, '宝马 Z4 E89 sDrive30i', 25),
        car(6, '宝马 X5 2010款 xDrive30i'),
      ];
      if (city === 'gz') items.push(car(7, '宝马 Z4 E89 sDrive30i'));
      return { station: city, stale: city === 'gz', items };
    },
  };
  const body = {
    modelFilter, cities: ['sz', 'gz', 'dg'], maxPriceWan: 15,
    brand: 'BMW', series: 'Z4', keyword: '宝马 Z4 E89 sDrive30i 直六',
  };
  await assert.rejects(watch.runOnce({}, deps), /车型/);
  const once = await watch.runOnce(body, deps);
  assert.equal(watch.list().length, 0);
  assert.equal(once.summary.matched, 1);
  assert.equal(once.summary.added, 1);
  assert.equal(once.summary.review, 1);
  assert.deepEqual(once.summary.staleCities, ['gz']);
  assert.equal(once.summary.errors.length, 1);
  assert.equal(once.summary.reviewCandidates[0].url, car(2).url);
  assert.ok(once.summary.reviewCandidates[0].reasons.length);
  assert.equal(once.changedIds.length, 1);

  const target = watch.create({ name: '找 30i', ...body });
  price = 10;
  const again = await watch.runTarget(target.id, deps);
  assert.equal(again.summary.added, 0);
  assert.equal(again.summary.priceDropped, 1);
  assert.deepEqual(again.changedIds, once.changedIds);
  assert.equal(db.prepare('SELECT count(*) AS n FROM listings').get().n, 1);
  assert.equal(db.prepare('SELECT count(*) AS n FROM price_history').get().n, 2);
  assert.deepEqual(watch.get(target.id).lastSummary, again.summary);
});

test('同一网址由待核实升级为吻合；整城回滚不会虚增匹配和降价数量', async t => {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const watch = createWatchlistRepo(db);
  const listingsRepo = createListingsRepo(db);
  const good = car(1, '宝马 Z4 2009款 sDrive30i');
  const result = await watch.runOnce({ modelFilter, cities: ['sz', 'dg', 'gz'] }, {
    listingsRepo,
    catalogMultiFn: async ({ city }) => ({
      station: city, items: {
        sz: [car(1, '宝马 Z4 sDrive30i')],
        dg: [good, { ...good, url: '' }],
        gz: [good],
      }[city],
    }),
  });
  assert.equal(result.summary.errors.length, 1);
  assert.equal(result.summary.review, 0);
  assert.equal(result.summary.added, 1);
  assert.equal(result.summary.matched, 1);
  assert.equal(result.changedIds.length, 1);
  assert.equal(db.prepare('SELECT count(*) AS n FROM price_history').get().n, 1);
});
