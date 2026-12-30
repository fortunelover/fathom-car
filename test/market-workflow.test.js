'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const { createLauncher } = require('../lib/market-launch');
const { openDatabase } = require('../lib/db');
const { createReferencesRepo } = require('../lib/references-repo');

const car = {
  group: 'car', name: '丰田 汉兰达', city: '深圳', km: 52300, price: 13.25, source: '测试来源', spec: '2020款 四驱 7座',
  verified: true, kind: 'seller-sale', dateBasis: 'exact', date: '2025-11-20',
  quote: '2025-11-20 5.23万公里 车主卖出13.25万元', url: 'https://example.org/car/1',
};

test('只在显式调用时启动二手车调研，支持指定车系目标，重复请求不会多开对话', async () => {
  const calls = [];
  const launch = createLauncher({ cli: 'orca.exe', workspace: 'D:/AI', root: 'D:/fathom-car' }, async (file, args, options) => {
    assert.equal(file, 'orca.exe');
    assert.equal(options.shell, false);
    assert.ok(args.includes('local'));
    calls.push(args);
    return { stdout: JSON.stringify({ ok: true, result: { agents: [{ id: 'codex' }] } }) };
  });
  for (const value of [null, { group: 'house' }, { group: 'car', prompt: 'arbitrary' }, { group: 'car', target: 'bad;cmd' }]) {
    await assert.rejects(launch(value));
  }
  assert.equal(calls.length, 0);
  const [a, b] = await Promise.allSettled([launch({ group: 'car', target: '汉兰达 2.0T' }), launch({ group: 'car' })]);
  assert.equal(a.status, 'fulfilled'); assert.equal(b.status, 'rejected');
  await assert.rejects(launch({ group: 'car' }));
  const prompt = calls.at(-1)[calls.at(-1).indexOf('--prompt') + 1];
  assert.match(prompt, /一次二手车调研/);
  assert.match(prompt, /汉兰达 2\.0T/);
});

test('查重和保存共用运行中的 SQLite 资料库，预检只读，拒绝 house 批次', async () => {
  const { importMarket } = await import('../lib/market-import.mjs');
  const db = openDatabase(':memory:');
  const store = createReferencesRepo(db);
  const submit = apply => importMarket({ apply, group: 'car', rows: [car, car, { ...car, price: 99 }, { ...car, group: 'house' }] },
    store, Date.parse('2025-11-30T17:00:00Z'));
  assert.equal(submit(false).accepted.length, 1);
  assert.equal(store.list().length, 0);
  const result = submit(true);
  assert.equal(result.saved, 1);
  assert.equal(result.skipped.length, 1);
  assert.deepEqual(result.flagged.map(v => v.index), [2, 3]);
  assert.match(store.list()[0].note, /〔2025年12月调研〕/);
  assert.throws(() => importMarket({ apply: true, group: 'house', rows: [car] }, store));
});

test('命令支持省略或显式 car 参数，默认不保存，拒绝 house 与混淆参数', async t => {
  const { main } = await import('../tools/market-import.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fathom-car-input-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const filename = path.join(dir, 'batch.json');
  fs.writeFileSync(filename, '\ufeff' + JSON.stringify([car]));
  const mock = async (url, options) => {
    assert.equal(url, 'http://127.0.0.1:13024/api/market/review');
    assert.equal(options.redirect, 'error');
    const body = JSON.parse(options.body);
    return { ok: true, json: () => ({ ok: true, ...body }) };
  };
  assert.equal((await main([filename], mock)).apply, false);
  assert.equal((await main([filename, '--apply'], mock)).apply, true);
  assert.equal((await main(['car', filename, '--apply'], mock)).apply, true);
  await assert.rejects(main(['house', filename], mock));
  await assert.rejects(main([filename, '--save'], mock));
});
