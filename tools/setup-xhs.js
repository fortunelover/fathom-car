'use strict';
const path = require('node:path');
const fs = require('node:fs/promises');
const readline = require('node:readline/promises');
const { Writable } = require('node:stream');
const { openVault } = require('../lib/xhs-vault');

const dir = path.resolve(__dirname, '../data');
async function stat(file) {
  try { return await fs.lstat(file); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}

async function main() {
  const { stdin, stdout } = process;
  if (process.argv.length !== 2 || !stdin.isTTY || !stdout.isTTY) {
    console.error('请双击「配置小红书授权.cmd」，仅在本机交互输入。');
    process.exitCode = 1;
    return;
  }
  const vault = openVault(dir);
  if (!vault.supported) throw new Error();
  const root = await stat(dir);
  if (root && !root.isDirectory()) throw new Error();
  if (await stat(path.join(dir, 'xhs-account.dpapi'))) {
    console.error('已有小红书账号绑定，请先在预览站解除绑定，再配置应用。');
    process.exitCode = 1;
    return;
  }
  const configured = await stat(path.join(dir, 'xhs-app.dpapi'));
  if (configured && !configured.isFile()) throw new Error();

  const sink = new Writable({ write(chunk, encoding, done) { done(); } });
  const rl = readline.createInterface({ input: stdin, output: sink, terminal: true, historySize: 0 });
  const abort = new AbortController();
  rl.on('SIGINT', () => abort.abort());
  rl.on('close', () => abort.abort());
  const ask = async label => {
    stdout.write(label + '　');
    try { return (await rl.question('', { signal: abort.signal })).trim(); }
    finally { stdout.write('\n'); }
  };
  console.log('Fathom 看车 · 配置小红书应用授权');
  console.log('仅用于本机预览，使用当前 Windows 账号加密保存。');
  console.log('输入内容全部隐藏，按回车提交，按 Ctrl+C 退出。');
  let app_id, app_secret;
  try {
    if (configured && await ask('已存在应用配置，确认替换请输入 YES') !== 'YES') {
      console.log('已取消，原配置未更改。');
      return;
    }
    app_id = await ask('请输入应用 ID（app_id）');
    app_secret = await ask('请输入应用密钥（app_secret）');
  } finally { rl.close(); }
  if (!app_id || !app_secret) {
    console.error('应用 ID 或密钥为空，未保存配置。');
    process.exitCode = 1;
    return;
  }
  await vault.configure({ app_id, app_secret });
  console.log('应用配置已保存。请返回本机预览站，继续扫码授权。');
}

main().catch(error => {
  if (error.name === 'AbortError') console.log('已取消。');
  else console.error('未能保存配置，请检查当前 Windows 账号、写入权限和已有绑定。');
  process.exitCode = 1;
});
