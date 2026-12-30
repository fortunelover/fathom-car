'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openDatabase, migrateLegacyJson } = require('../lib/db');
const { createReferencesRepo } = require('../lib/references-repo');
const { createListingsRepo } = require('../lib/listings-repo');

test('旧版 JSON 一次性迁移到 SQLite，幂等不重复写入', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fathom-car-mig-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  fs.writeFileSync(path.join(dir, 'references.json'), JSON.stringify([
    {
      id: 'ref-1', group: 'car', name: '大众 Polo', city: '上饶', date: '', price: 2.75, area: null, km: 62000,
      spec: '2016款 1.4L', note: '测试迁移', source: '小红书 · 买家自述', url: 'https://www.xiaohongshu.com/explore/x1',
      file: '', quote: '成交 2.75 万', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
    },
  ]));
  fs.writeFileSync(path.join(dir, 'guazi-pages.json'), JSON.stringify([
    ['/sz/toyota/hanlanda/', {
      observedAt: '2026-12-26T22:16:34+08:00',
      choices: [],
      cards: [{ href: '/car-detail/c1001.html', img: '', title: '丰田 汉兰达 2021款 2.0T 四驱', desc: '2021年 | 4.5万公里 | 深圳', price: '16.80万' }],
    }],
    ['/sz/toyota/', {
      observedAt: '2026-12-26T22:16:31+08:00',
      choices: [['hanlanda', '汉兰达']],
      cards: [],
    }],
    ['/sz/', {
      observedAt: '2026-12-26T22:16:30+08:00',
      choices: [['toyota', '丰田']],
      cards: [],
    }],
  ]));

  const db = openDatabase(dir);
  const refsRepo = createReferencesRepo(db);
  const listingsRepo = createListingsRepo(db, { referencesRepo: refsRepo });

  const first = migrateLegacyJson(db, dir, { listingsRepo, referencesRepo: refsRepo });
  assert.equal(first.skipped, false);
  assert.equal(first.references, 1);
  assert.equal(first.cachedCards, 1);
  assert.equal(refsRepo.list().length, 1);
  const listRes = listingsRepo.queryListings({});
  assert.equal(listRes.total, 1);
  assert.equal(listRes.items[0].brand, '丰田');
  assert.equal(listRes.items[0].series, '丰田 汉兰达');
  assert.equal(listRes.items[0].stationCity, '深圳');

  const second = migrateLegacyJson(db, dir, { listingsRepo, referencesRepo: refsRepo });
  assert.equal(second.skipped, true);
  assert.equal(refsRepo.list().length, 1);
  assert.equal(listingsRepo.queryListings({}).total, 1);
  db.close();
});
