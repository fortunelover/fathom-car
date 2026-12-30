'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { openVault } = require('../lib/xhs-vault');

const windows = process.platform==='win32';
const app = { app_id:'synthetic-123', app_secret:'fake-secret-示例-1234#$%"' };
const account = { uid:'fake', nickname:'演示 🌱', token:'fake-token-updated', nested:{expires:123} };
const appFile='xhs-app.dpapi', accountFile='xhs-account.dpapi';

async function setup(t) {
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'fathom-vault-test-'));
  t.after(async()=>{
    for (const name of [appFile,accountFile]) await fs.rm(path.join(dir,name),{force:true});
    await fs.rmdir(dir);
  });
  return { dir, vault:openVault(dir) };
}

test('空目录返回未配置，无效输入不落盘，重复解除无副作用',async t=>{
  const {dir,vault}=await setup(t);
  assert.equal(vault.supported,windows);
  assert.equal(await vault.app(),null);
  assert.equal(await vault.read(),null);
  await assert.rejects(vault.configure({...app,app_id:'  '}),/应用/);
  await assert.rejects(vault.write(null),/格式/);
  await vault.clear();await vault.clear();
  assert.deepEqual(await fs.readdir(dir),[]);
});

test('DPAPI 保存后重开，拒绝覆盖已绑定应用，解除时保留应用配置',{skip:!windows},async t=>{
  const {dir,vault}=await setup(t);
  await vault.configure(app);
  await vault.write({...account,token:'old-token'});
  await vault.write(account);
  await assert.rejects(vault.configure({...app,app_id:'replacement'}),/解除/);
  const reopened=openVault(dir);
  assert.deepEqual(await reopened.app(),app);
  assert.deepEqual(await reopened.read(),account);
  assert.deepEqual((await fs.readdir(dir)).sort(),[accountFile,appFile]);
  for (const name of [appFile,accountFile]) {
    const bytes=await fs.readFile(path.join(dir,name));
    for (const s of [app.app_id,app.app_secret,account.token]) {
      assert.equal(bytes.includes(Buffer.from(s)),false);
      assert.equal(bytes.includes(Buffer.from(s,'utf16le')),false);
    }
  }
  await reopened.clear();
  assert.equal(await reopened.read(),null);
  assert.deepEqual(await reopened.app(),app);
  assert.deepEqual(await fs.readdir(dir),[appFile]);
});

test('两种凭据不能调换，损坏文件不会输出内容或回退到明文',{skip:!windows},async t=>{
  const {dir,vault}=await setup(t);
  await vault.configure(app);
  const file=path.join(dir,accountFile);
  await fs.copyFile(path.join(dir,appFile),file);
  await assert.rejects(vault.read(),/Windows/);
  await fs.writeFile(file,JSON.stringify(account));
  await assert.rejects(vault.read(),err=>err.message.includes('Windows') && !err.message.includes(account.token));
  assert.equal(await fs.readFile(file,'utf8'),JSON.stringify(account));
  await vault.clear();
});
