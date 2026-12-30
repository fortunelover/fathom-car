'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { once } = require('node:events');
const { Worker } = require('node:worker_threads');
const { openDatabase } = require('../lib/db');
const { createListingsRepo } = require('../lib/listings-repo');
const { createAtlas } = require('../lib/atlas');

const filter = { brand: 'BMW', model: 'Z4', generation: 'E89', variant: '30i', from: 2009, to: 2016 };
const matches = (extra = {}) => '/api/atlas/matches?' + new URLSearchParams({ ...filter, ...extra });
const notes = '/api/atlas/notes';

async function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fathom-atlas-'));
  let worker, origin;
  t.after(async () => {
    await worker?.terminate();
    fs.rmSync(dir, { recursive: true, maxRetries: 5 });
  });

  async function start() {
    await worker?.terminate();
    // Observe the actual OS-assigned port in this worker, without reserving a port
    // in the parent or changing the user's preview environment.
    worker = new Worker(`
      const { workerData, parentPort } = require('node:worker_threads');
      const http = require('node:http');
      const create = http.createServer;
      http.createServer = (...args) => {
        const server = create(...args);
        server.once('listening', () => parentPort.postMessage(server.address()));
        return server;
      };
      require(workerData);
    `, {
      eval: true, stdout: true, workerData: require.resolve('../server.js'),
      env: { ...process.env, FATHOM_CAR_DATA: dir, FATHOM_CAR_HOST: '127.0.0.1', PORT: '0' },
    });
    worker.stdout.resume();
    const [address] = await once(worker, 'message', { signal: AbortSignal.timeout(60000) });
    assert.equal(address.address, '127.0.0.1');
    origin = 'http://127.0.0.1:' + address.port;
  }

  async function request(route, body, status = 200, headers = {}) {
    const response = await fetch(origin + route, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin, ...headers },
      body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(5000),
    });
    const result = await response.json();
    assert.equal(response.status, status, route + ' ' + (result.error || ''));
    assert.equal(result.ok, status < 400);
    if (status >= 400) assert.ok(result.error);
    return result;
  }
  await start();
  return { request, restart: start };
}

test('车型馆 API 校验车型条件、笔记格式与同源 JSON，拒绝请求不写入', async t => {
  const { request } = await fixture(t);
  await request('/api/atlas/matches', undefined, 400);
  for (const invalid of [{ variant: '40i' }, { from: 2017 }, { model: '' }]) {
    await request(matches(invalid), undefined, 400);
  }
  assert.deepEqual(await request(matches()), { ok: true, matched: [], review: [], median: null, priced: 0 });
  const note = { id: 'bmw.z4.e89', title: 'BMW Z4', note: '试车', favorite: true, revision: 0 };
  await request(notes, note, 403, { Origin: 'https://other.invalid' });
  await request(notes, note, 403, { 'Content-Type': 'text/plain' });
  for (const invalid of [
    { id: '../test' }, { title: '  ' }, { favorite: 1 }, { note: '车'.repeat(12001) },
    { note: null }, { revision: -1 }, { revision: 0.5 }, { revision: '0' },
  ]) await request(notes, { ...note, ...invalid }, 400);
  assert.deepEqual((await request(notes)).notes, []);
});

test('车型笔记与收藏重启后保留，旧版本不能覆盖，清空正文且取消收藏才删除', async t => {
  const { request, restart } = await fixture(t);
  const original = { id: 'bmw.z4.e89.30i', title: ' 30i ', favorite: true, note: '', revision: 0 };
  const first = (await request(notes, original)).note;
  assert.equal(first.revision, 1);
  assert.equal(first.title, '30i');
  assert.equal(first.favorite, true);
  const saved = (await request(notes, { ...first, note: '  确认运动座椅  ' })).note;
  assert.equal(saved.revision, 2);
  assert.equal(saved.note, '确认运动座椅');
  await restart();
  assert.deepEqual((await request(notes)).notes, [saved]);
  await request(notes, { ...first, note: '过期修改' }, 400);
  await request(notes, { ...first, favorite: false }, 400);
  assert.deepEqual((await request(notes)).notes, [saved]);
  const kept = (await request(notes, { ...saved, favorite: false })).note;
  assert.equal(kept.favorite, false);
  assert.equal(kept.revision, 3);
  assert.equal(kept.note, saved.note);
  assert.deepEqual((await request(notes)).notes, [kept]);
  assert.equal((await request(notes, { ...kept, note: ' ' })).note, null);
  assert.deepEqual((await request(notes)).notes, []);
});

test('删除后重建同一车型笔记不会复用旧版本，过期页面无法改写或取消新收藏', async t => {
  const { request, restart } = await fixture(t);
  const pin = { id: 'bmw.z4.e89', title: 'Z4 E89', favorite: true, note: '', revision: 0 };
  const first = (await request(notes, pin)).note;
  const edited = (await request(notes, { ...first, note: '初次看车' })).note;
  assert.equal((await request(notes, { ...edited, note: '', favorite: false })).note, null);
  await restart();
  assert.deepEqual((await request(notes)).notes, []);
  // A blank save with no current note must not erase the revision history.
  assert.equal((await request(notes, { ...pin, favorite: false, note: ' ' })).note, null);
  const recreated = (await request(notes, pin)).note;
  assert.ok(recreated.revision > edited.revision);
  await request(notes, { ...first, favorite: false }, 400);
  await request(notes, { ...edited, note: '旧页面' }, 400);
  assert.deepEqual((await request(notes)).notes, [recreated]);
  assert.equal((await request(notes, { ...recreated, favorite: false })).note, null);
  const fresh = (await request(notes, { ...pin, favorite: false, note: '新笔记' })).note;
  assert.ok(fresh.revision > recreated.revision);
  assert.deepEqual((await request(notes)).notes, [fresh]);
});

test('手工车源按世代和版本匹配，待核实、缺价和淘汰车不参与中位价', async t => {
  const { request } = await fixture(t);
  const title = '宝马 Z4 2009款 sDrive30i 锋尚型';
  const add = async (name, price, extra = {}) => {
    const { item } = await request('/api/listings/manual', { verified: true, title: name, price, ...extra });
    return item.id;
  };
  const a = await add(title, '12.4万', { city: '深圳', mileage: '5万公里', licenseDate: '2019-08' });
  const b = await add('BMW Z4 E89 sDrive30i', '98000元', { city: '深圳', mileage: '6万公里' });
  const missing = await add(title);
  const unclear = await add('宝马 Z4 30i', '2万', { licenseDate: '2010-09' });
  const other = await add('宝马 Z4 2013款 sDrive35is', '20万');
  await add('宝马 Z4 G29 sDrive30i', '25万');
  await add('宝马 X5 2010款', '11万');
  const ids = rows => rows.map(row => row.item.id);
  let result = await request(matches());
  assert.deepEqual(ids(result.matched), [b, a, missing]);
  assert.deepEqual(ids(result.review), [unclear]);
  for (const row of [...result.matched, ...result.review]) assert.ok(row.reasons.length);
  assert.equal(result.priced, 2);
  assert.equal(result.median, null);
  assert.deepEqual(ids((await request(matches({ variant: '35is' }))).matched), [other]);
  assert.deepEqual(ids((await request(matches({ variant: '35i' }))).matched), []);

  const c = await add(title, '16万', { city: '广州', mileage: '2万公里' });
  assert.equal((await request(matches())).median, 12.4);
  const d = await add(title, '14万', { city: '深圳', mileage: '2万公里' });
  result = await request(matches());
  assert.equal(result.priced, 4);
  assert.equal(result.median, 13.2);
  const filtered = await request(matches({ city: '深圳', maxKm: 5, maxPrice: 12.4 }));
  assert.deepEqual(ids(filtered.matched), [a]);
  assert.equal(filtered.median, null);
  await request('/api/listings/' + d + '/reject', { rejected: true });
  result = await request(matches());
  assert.deepEqual(ids(result.matched), [b, a, c, missing]);
  assert.equal(result.median, 12.4);
  await request('/api/listings/' + d + '/reject', { rejected: false });
  assert.equal((await request(matches())).median, 13.2);
});

test('车型盯车完整保存 modelFilter 与预算，重启恢复且不触发巡检', async t => {
  const { request, restart } = await fixture(t);
  const payload = { name: '找 E89 30i', modelFilter: filter, maxPriceWan: 15, cities: ['sz', 'gz'] };
  await request('/api/watchlist', { ...payload, modelFilter: { ...filter, variant: '25i' } }, 400);
  const { target } = await request('/api/watchlist', payload);
  assert.deepEqual(target.modelFilter, filter);
  assert.equal(target.keyword, '宝马 Z4');
  assert.equal(target.lastRunAt, null);
  assert.equal(target.maxPriceWan, 15);
  assert.deepEqual(target.cities, payload.cities);
  await restart();
  assert.deepEqual((await request('/api/watchlist')).targets, [target]);
});

test('车型统计不受分页上限影响，并跳过已下架车源', t => {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const listings = createListingsRepo(db);
  const atlas = createAtlas(db, listings);
  for (let price = 1; price <= 102; price++) {
    const { id } = listings.upsertListing({
      source: 'manual', url: 'manual://clue/' + price, title: '宝马 Z4 E89 30i',
      extra: { price: price + '万' },
    }, { kind: 'detail' });
    if (price === 1) listings.markUnavailable(id);
  }
  const result = atlas.matches(filter);
  assert.equal(result.matched.length, 101);
  assert.equal(result.priced, 101);
  assert.equal(result.median, 52);
});

test('专题接口与挂牌详情、车源统计、盯车重启和搜索定位一致', async t=>{
  const {request,restart}=await fixture(t);
  const search=await request('/api/atlas/catalog?q='+encodeURIComponent('雷凌 双擎'));
  assert.equal(search.stories[0].hit.variant,'hev');
  const {story}=await request('/api/atlas/stories/levin');
  assert.equal(story.code,'E210');
  await request('/api/atlas/stories/missing',undefined,404);
  const {item,stories}=await request('/api/listings/manual',{verified:true,title:'丰田 雷凌 2022款 185T CVT运动版',price:'6.5万',licenseDate:'2023-05'});
  assert.equal(stories[0].variant,'185t');
  const url='/api/listings/'+item.id;
  assert.deepEqual((await request(url)).stories,stories);
  assert.deepEqual((await request(url+'/star',{starred:true})).stories,stories);
  const count=async ()=>(await request('/api/atlas/stories')).stories.find(s=>s.id==='levin').count;
  assert.equal(await count(),1);
  const modelFilter={storyId:'levin',brand:story.brand,model:story.model,generation:story.code,variant:'185t',from:story.from,to:story.to};
  const target={name:'雷凌 185T',modelFilter,maxKmWan:10,cities:['sz']};
  await request('/api/watchlist',target);
  await restart();
  assert.deepEqual((await request('/api/watchlist')).targets[0].modelFilter,modelFilter);
  const lookup='/api/atlas/matches?'+new URLSearchParams(modelFilter);
  assert.equal((await request(lookup+'&minYear=2024')).matched.length,0);
  assert.equal((await request(lookup+'&minYear=2023')).matched.length,1);
  await request(url+'/reject',{rejected:true});
  assert.equal(await count(),0);
});

test('国内专题 API 对照配置与年款，未收录的编号在外部请求前拒绝',async t=>{
  const {request}=await fixture(t);
  const path='/api/atlas/china/cn-6962';
  const {data:row}=await request(path);
  const y=row.timeline.find(y=>y.year===2026);
  assert.ok(y.upgrade);
  const {data:guide}=await request(path+'/guide?pick='+y.upgrade.to);
  assert.equal(guide.index,y.upgrade.to);
  assert.ok(guide.peers.nearest.every(r=>r.id!==row.id));
  assert.ok(guide.checks.some(c=>c.label.includes('电池')));
  for(const pick of ['-1','2.5','999999','abc']) await request(path+'/guide?pick='+pick,undefined,400);
  for(const section of ['photo','media','reviews','supplement','guide']) {
    await request('/api/atlas/china/cn-99999999/'+section,undefined,404);
  }
});
