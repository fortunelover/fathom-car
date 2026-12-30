'use strict';
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const { setTimeout: delay } = require('node:timers/promises');
const { execFile } = require('node:child_process');
const dir = path.resolve(__dirname, '../data');
const origin = 'http://127.0.0.1:13024';

function parseArgs(args) {
  let openBrowser = false;
  for (const arg of args) {
    if (arg === '--open') { openBrowser = true; continue; }
    if (arg === '--car') continue;
    throw Error('未知启动参数，请使用 --open 或 --car');
  }
  return { url: origin + '/#atlas', openBrowser };
}

function initialize(file, data) {
  const target = path.join(dir, file);
  if (!fs.existsSync(target)) fs.writeFileSync(target, JSON.stringify(data, null, 2), { flag: 'wx' });
}
function start() {
  fs.mkdirSync(dir, { recursive: true });
  initialize('config.json', { server: { port: 13024 }, ai: { enabled: false } });
  Object.assign(process.env, { FATHOM_CAR_DATA: dir, FATHOM_CAR_HOST: '127.0.0.1', PORT: '13024' });
  require('../server.js');
}

async function running(request = fetch) {
  try {
    const response = await request(origin + '/api/health', { redirect: 'error', signal: AbortSignal.timeout(4000) });
    if (response.ok) {
      const json = await response.json();
      if (json && json.ok === true && json.app === 'fathom-car') return true;
    }
  } catch (error) {
    if (error.cause?.code === 'ECONNREFUSED') return false;
  }
  throw Error('无法确认 13024 端口的本机服务，请检查预览窗口后重试');
}

function acquire() {
  const windows = process.platform === 'win32';
  const name = 'fathom-car-preview-start-13024';
  if (!windows) fs.mkdirSync(dir, { recursive: true });
  return new Promise((resolve, reject) => {
    const lock = net.createServer(socket => socket.destroy());
    lock.once('error', err => {
      if (err.code === 'EADDRINUSE' || (windows && err.code === 'EACCES')) return resolve(null);
      reject(err);
    });
    lock.listen(windows ? '\\\\.\\pipe\\' + name : path.join(dir, name + '.sock'), () => resolve(() => lock.close()));
  });
}

function open(url) {
  if (process.platform === 'win32') execFile('explorer.exe', [url], { windowsHide: true }, () => {});
}

async function main(args, io = { running, acquire, start, delay, open, log: console.log, now: Date.now }) {
  const { url, openBrowser } = parseArgs(args);
  if (!await io.running()) {
    const release = await io.acquire();
    try {
      if (release && !await io.running()) io.start();
      const deadline = io.now() + 8000;
      while (!await io.running()) {
        if (io.now() >= deadline) throw Error('本地预览启动超时，请检查服务窗口');
        await io.delay(125);
      }
    } finally {
      release?.();
    }
  }
  io.log('Fathom Car  ' + url);
  if (openBrowser) io.open(url);
}

module.exports = { parseArgs, main, running };
if (require.main === module) main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exitCode = 1; });
