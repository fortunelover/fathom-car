'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseArgs, main, running } = require('../tools/preview');
const origin = 'http://127.0.0.1:13024';

test('启动参数只接受 --open 和可选 --car，默认打开国内车型馆', () => {
  assert.deepEqual(parseArgs([]), { openBrowser: false, url: origin + '/#atlas' });
  assert.deepEqual(parseArgs(['--open']), { openBrowser: true, url: origin + '/#atlas' });
  assert.deepEqual(parseArgs(['--open', '--car']), { openBrowser: true, url: origin + '/#atlas' });
  assert.throws(() => parseArgs(['--house']), /参数/);
  assert.throws(() => parseArgs(['http://127.0.0.1:8900']), /参数/);
});

test('仅连接被拒时允许冷启动，通过 /api/health 识别本机服务', async () => {
  const ok = async url => {
    assert.equal(url, origin + '/api/health');
    return { ok: true, json: async () => ({ ok: true, app: 'fathom-car' }) };
  };
  assert.equal(await running(ok), true);
  assert.equal(await running(async () => { throw { cause: { code: 'ECONNREFUSED' } }; }), false);
  await assert.rejects(running(async () => ({ ok: true, json: async () => ({ ok: true, app: 'other' }) })), /13024/);
  await assert.rejects(running(async () => { throw Error('timeout'); }), /13024/);
});

function simulation(ready = false) {
  const calls = { starts: 0, opened: [], logged: [], locks: 0, released: 0 };
  let held = false, elapsed = 0;
  const io = {
    running: async () => ready,
    acquire: async () => {
      if (held) return null;
      held = true;
      calls.locks++;
      return () => { held = false; calls.released++; };
    },
    start: () => { calls.starts++; ready = true; },
    now: () => elapsed,
    delay: async ms => { elapsed += ms; },
    open: url => calls.opened.push(url),
    log: line => calls.logged.push(line),
  };
  return { io, calls };
}

test('并发启动只创建一个实例，已有服务时直接复用', async () => {
  const { io, calls } = simulation();
  await Promise.all([main(['--open'], io), main(['--car', '--open'], io)]);
  assert.equal(calls.starts, 1);
  assert.equal(calls.locks, 1);
  assert.equal(calls.released, 1);
  assert.deepEqual(calls.opened, [origin + '/#atlas', origin + '/#atlas']);

  const reused = simulation(true);
  await main([], reused.io);
  assert.equal(reused.calls.starts, 0);
  assert.deepEqual(reused.calls.logged, ['Fathom Car  ' + origin + '/#atlas']);
});
