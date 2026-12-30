'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { createSeriesReviews, parseSeriesReviews } = require('../lib/series-reviews');

function documentFor(id = '123', override = {}, queryId = id) {
  const group = (name, text) => ({
    name, Summary: [{ Combination: '全部', Volume: 0 }, { Combination: text, Volume: 5 }],
  });
  const baseData = {
    seriesid: +id, seriesname: '示例车', seriesAverage: '4.32', average: '4.20',
    averagenum: 11, rowcount: 0, specid: 0, serieslogo: 'http://car3.autoimg.cn/cardfs/product/001/1.jpg',
    seriesScoreList: [{ typeName: '续航', score: 3.6789 }, { typeName: '内饰', score: 0 }],
    structuredlist: [group('全部', '外观时尚'), group('最满意', '加速好'), group('最不满意', '后排空间小')],
    specgroup: [{ groupname: '示例车 2025款', count: 11 }, { groupname: '停售款', count: 50 }],
    cmpSeriesScore: [{ seriesId: 321, score: '4.99' }],
    qualityData: { userCount: 998 }, list: [{ name: 'private owner', text: 'private review' }], ...override,
  };
  const data = { props: { pageProps: { seriesId: id, baseData } }, query: { seriesid: queryId } };
  return '<script type="application/json" id="__NEXT_DATA__">' + JSON.stringify(data) + '</script>';
}
const res = (html = documentFor()) => new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } });

test('口碑摘要取同车系分数、分项与明确的满意和不满意标签，年款篇数单独累加', () => {
  const info = parseSeriesReviews('cn-123', documentFor());
  assert.equal(info.score, 4.32);
  assert.equal(info.count, 61);
  assert.equal(info.groups[1].name, '停售款');
  assert.equal(info.photo, 'https://car3.autoimg.cn/cardfs/product/001/1.jpg');
  assert.deepEqual(info.dimensions, [{ name: '续航', score: 3.68 }]);
  assert.deepEqual(info.tags, [
    { name: '加速好', count: 5, sentiment: 'positive' },
    { name: '后排空间小', count: 5, sentiment: 'negative' },
  ]);
  assert.equal(info.available, true);
  assert.doesNotMatch(JSON.stringify(info), /private|4\.99|998/);
});

test('无口碑的车系保留原站入口，不以广告、对比车型或未知口径的数量补值', () => {
  const info = parseSeriesReviews('cn-123', documentFor('123', {
    seriesAverage: '', average: '0.00', structuredlist: [], seriesScoreList: [], specgroup: [],
    serieslogo: 'https://car1.autoimg.cn.evil.test/cardfs/product/fake.jpg',
  }));
  assert.equal(info.available, false);
  assert.equal(info.score, null);
  assert.equal(info.count, null);
  assert.equal(info.photo, '');
  assert.equal(info.url, 'https://k.autohome.com.cn/123/');
  assert.throws(() => parseSeriesReviews('cn-123', documentFor('123', { specid: 32 })));
  assert.throws(() => parseSeriesReviews('cn-123', documentFor('125')));
  assert.throws(() => parseSeriesReviews('cn-123', documentFor('123', {}, '125')));
  assert.throws(() => parseSeriesReviews('cn-123', '<title>验证</title>'));
});

test('同一车系并发共用一次请求，缓存可重开、失效降级、一周后丢弃', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fathom-series-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const clock = Date.UTC(2026, 6, 1);
  let time = clock, requests = 0;
  const options = {
    dir, interval: 0, now: () => time,
    request: async (url, options) => {
      requests++;
      assert.equal(url, 'https://k.autohome.com.cn/123/');
      assert.equal(options.redirect, 'error');
      if (requests !== 1) throw Error('private network failure');
      return res();
    },
  };
  const load = createSeriesReviews(options);
  for (const bad of ['cn-0', 'cn-01', '/cn-1', 'cn-1/../', 'https://other.test', null]) await assert.rejects(load(bad));
  assert.equal(requests, 0);
  const [a, b] = await Promise.all([load('cn-123'), load('cn-123')]);
  assert.deepEqual(a, b);
  assert.equal(a.score, 4.32);
  assert.equal(requests, 1);
  const cached = await fs.readFile(path.join(dir, 'cn-123.json'), 'utf8');
  assert.doesNotMatch(cached, /private/);
  const reopen = createSeriesReviews(options);
  assert.deepEqual(await reopen('cn-123'), a);
  assert.equal(requests, 1);
  time += 86400000;
  const stale = await reopen('cn-123');
  assert.deepEqual(stale, { ...a, stale: true });
  assert.deepEqual(await reopen('cn-123'), stale);
  assert.equal(requests, 2);
  time = clock + 7 * 86400000;
  const expired = await reopen('cn-123');
  assert.equal(expired.available, false);
  assert.equal(expired.score, null);
  assert.equal(expired.asOf, '');
  assert.equal(requests, 3);
  assert.doesNotMatch(JSON.stringify(expired), /private/);
});

test('失效页面及超限响应不导入，未知车系不共享缓存或错误详情', async () => {
  const pages = [
    new Response(documentFor(), { status: 403, headers: { 'content-type': 'text/html' } }),
    new Response(documentFor()), res(documentFor('199')), res('<html>new page</html>'),
    res('x'.repeat(1600000) + documentFor()),
  ];
  for (const page of pages) {
    const load = createSeriesReviews({ request: async () => page });
    const failed = await load('cn-123');
    assert.equal(failed.available, false);
    assert.equal(failed.url, 'https://k.autohome.com.cn/123/');
    assert.equal(failed.asOf, '');
  }
});

test('跨车系请求串行限流，过多待处理请求不占用额外网络资源', async () => {
  let active = 0, max = 0, count = 0;
  const load = createSeriesReviews({
    interval: 0,
    request: async url => {
      count++;
      active++;
      max = Math.max(max, active);
      await new Promise(resolve => setImmediate(resolve));
      active--;
      return res(documentFor(url.split('/')[3]));
    },
  });
  const results = await Promise.all([1, 2, 3, 4, 5].map(id => load('cn-' + id)));
  assert.equal(max, 1);
  assert.equal(count, 4);
  assert.equal(results.filter(r => r.available).length, 4);
  assert.equal((await load('cn-5')).available, true);
});
