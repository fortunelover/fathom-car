'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { catalog, catalogMultiPage } = require('../plugins/guazi/catalog');
const { pageCache } = require('../plugins/guazi/pages');

function listing(id, name) {
  return '<div class="car-item"><a href="/car-detail/c' + id + '.html"><div class="car-item-info-title">' +
    name + '</div><div class="car-item-info-desc">2023年 | 3.27万公里 | 深圳</div></a></div>';
}
const pages = {
  '/sz/': '<a href="/sz/toyota/">丰田</a>' + listing(11, '其他品牌'),
  '/sz/toyota/': '<a href="/sz/toyota/hanlanda/">汉兰达</a>' + listing(12, '丰田 雷凌'),
  '/sz/toyota/hanlanda/': listing(13, '丰田 汉兰达') + listing(13, '丰田 汉兰达') + listing(14, '丰田 汉兰达'),
  '/sz/toyota/hanlanda/o2/': listing(15, '丰田 汉兰达 2022款'),
};

test('按品牌和车系的实际链接查单车，保留同款不同编号，支持多页抓取与去重', async () => {
  const calls = [];
  const request = async url => {
    const p = new URL(url).pathname;
    calls.push(p);
    if (!pages[p]) throw new Error('404');
    return pages[p];
  };
  const query = new URLSearchParams({ q: '汉兰达' });
  const res = await catalogMultiPage({ city: 'sz', query, pages: 2, request, cache: pageCache() });
  assert.equal(res.items.length, 3);
  assert.equal(res.brandLabel, '丰田');
  assert.equal(res.seriesLabel, '汉兰达');
  assert.ok(calls.includes('/sz/toyota/hanlanda/o2/'));

  const single = await catalog({ city: 'dg', query: new URLSearchParams(), request: async () => listing(20, '宝马 3系') });
  assert.equal(single.station, '东莞');
});

test('重启后保留来源页和采集时间，刷新失败标注旧样本，超过七天不再回退', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fathom-car-pages-'));
  const file = path.join(dir, 'pages.json');
  t.after(() => { if (fs.existsSync(file)) fs.unlinkSync(file); fs.rmdirSync(dir); });
  const options = { city: 'sz', query: new URLSearchParams({ q: '汉兰达' }) };
  const first = await catalog({ ...options, cache: pageCache(file), request: async url => pages[new URL(url).pathname] });
  const failing = async () => { throw new Error('timeout'); };
  const second = await catalog({ ...options, cache: pageCache(file), request: failing });
  assert.deepEqual(first, second);
  const old = await catalog({ ...options, cache: pageCache(file), request: failing, query: new URLSearchParams({ q: '汉兰达', refresh: '1' }) });
  assert.equal(old.stale, true);
  const expired = JSON.parse(fs.readFileSync(file, 'utf8'));
  expired.forEach(([, v]) => { v.time = Date.now() - 8 * 86400000; });
  fs.writeFileSync(file, JSON.stringify(expired));
  await assert.rejects(catalog({ ...options, cache: pageCache(file), request: failing }), /暂时不可用/);
});

test('车型搜索使用站点实际车系链接与当前分页按钮，刷新后页失败保留 stale，并限制缓存参数', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fathom-car-query-pages-'));
  const file = path.join(dir, 'pages.json');
  t.after(() => { if (fs.existsSync(file)) fs.unlinkSync(file); fs.rmdirSync(dir); });
  const pager = '<div class="pagination car-list-pagination"><button aria-label="Page 2">2</button></div>';
  const site = {
    '/sz/': '<a href="/sz/bmw/">宝马</a>' + pages['/sz/'],
    '/sz/bmw/': '<a href="/sz/bmw/bmw-z4/">宝马Z4</a>' + listing(20, '宝马 X5'),
    '/sz/bmw/bmw-z4/': String.raw`<script>{\"totalPage\":2}</script>` + pager + listing(21, '宝马Z4 2013款 20i'),
    '/sz/bmw/bmw-z4/?page=2': listing(22, '宝马Z4 2010款 30i') + listing(21, '宝马Z4 2013款 20i'),
    '/sz/toyota/': pages['/sz/toyota/'],
    '/sz/toyota/hanlanda/': pager + listing(31, '丰田 汉兰达'),
    '/sz/toyota/hanlanda/?page=2': listing(32, '丰田 汉兰达'),
    '/sz/toyota/hanlanda/?page=3': listing(33, '丰田 汉兰达'),
  };
  const calls = [];
  const request = async url => {
    const page = url.slice('https://www.guazi.com'.length);
    calls.push(page);
    if (!site[page]) throw Error('missing');
    return site[page];
  };
  const options = { city: 'sz', pages: 3, request, query: new URLSearchParams({ q: '宝马 Z4', refresh: '1' }) };
  const cache = pageCache(file);
  const first = await catalogMultiPage({ ...options, cache });
  assert.deepEqual(calls, ['/sz/', '/sz/bmw/', '/sz/bmw/bmw-z4/', '/sz/bmw/bmw-z4/?page=2']);
  assert.equal(first.stale, false);
  assert.equal(first.pagesFetched, 2);
  assert.equal(first.items.length, 2);
  const toyota = await catalogMultiPage({ ...options, cache, query: new URLSearchParams({ q: '丰田 汉兰达', refresh: '1' }) });
  assert.equal(toyota.items.length, 3);
  assert.equal(toyota.pagesFetched, 3);

  delete site['/sz/bmw/bmw-z4/?page=2'];
  const stored = JSON.parse(fs.readFileSync(file, 'utf8'));
  const badPath = '/sz/bmw/bmw-z4/?page=2&keyword=private';
  stored.push([badPath, stored[0][1]]);
  fs.writeFileSync(file, JSON.stringify(stored));
  const restarted = pageCache(file);
  await assert.rejects(restarted(badPath, false, async () => { throw Error('missing'); }));
  const fallback = await catalogMultiPage({ ...options, cache: restarted });
  assert.equal(fallback.items.length, 2);
  assert.equal(fallback.stale, true);
  await assert.rejects(catalogMultiPage({ ...options, cache: pageCache() }), /暂时不可用/);
});
