'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { execFile } = require('node:child_process');

// Use the system installation directly. Never resolve a local powershell.exe from the project.
const shell = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
const supported = process.platform === 'win32';
const maxBytes = 1024 * 1024;
const failure = '无法使用 Windows 当前用户保护凭据，请检查系统组件和运行账号';
const blocked = '请先解除已有的小红书账号绑定，再配置应用';

// Two prefix bytes select the operation and purpose. Secrets only pass over anonymous
// binary pipes, never via argv, environment variables, command text or plaintext files.
const command = [
  "$ErrorActionPreference='Stop'",
  'Add-Type -AssemblyName System.Security',
  '$src=[Console]::OpenStandardInput()',
  '$op=$src.ReadByte()',
  '$kind=$src.ReadByte()',
  '$buf=New-Object System.IO.MemoryStream',
  '$src.CopyTo($buf)',
  '$entropy=[Text.Encoding]::UTF8.GetBytes("FathomCar:XHS:v1:$kind")',
  '$scope=[Security.Cryptography.DataProtectionScope]::CurrentUser',
  'if ($op -eq 1) { $result=[Security.Cryptography.ProtectedData]::Protect($buf.ToArray(),$entropy,$scope) }',
  'else { $result=[Security.Cryptography.ProtectedData]::Unprotect($buf.ToArray(),$entropy,$scope) }',
  '[Console]::OpenStandardOutput().Write($result,0,$result.Length)',
].join('\n');

function dpapi(data, protect, app) {
  if (!supported || !data.length || data.length > maxBytes) throw new Error(failure);
  return new Promise((resolve,reject) => {
    const child = execFile(shell, ['-NoLogo','-NoProfile','-NonInteractive','-Command',command],
      { windowsHide:true, encoding:'buffer', timeout:15000, maxBuffer:maxBytes },
      (err,out) => {
        if (err || !out.length || out.length>maxBytes) reject(new Error(failure));
        else resolve(out);
      });
    child.stdin.on('error', () => reject(new Error(failure)));
    child.stdin.write(Buffer.from([Number(protect), Number(app)]));
    child.stdin.end(data);
  });
}

async function existing(file) {
  try {
    const stat=await fs.lstat(file);
    if (!stat.isFile() || stat.size>maxBytes) throw new Error(failure);
    return true;
  } catch (error) {
    if (error.code==='ENOENT') return false;
    throw error;
  }
}

function credentials(value) {
  const {app_id,app_secret}=value || {};
  if (![app_id,app_secret].every(s=>typeof s==='string' && s.trim() && !/[\r\n\0]/.test(s)))
    throw new Error('请填写有效的应用 ID 和密钥');
  return {app_id:app_id.trim(),app_secret:app_secret.trim()};
}

function openVault(dataDir) {
  const dir=path.resolve(dataDir);
  const appFile=path.join(dir,'xhs-app.dpapi');
  const accountFile=path.join(dir,'xhs-account.dpapi');
  let queue=Promise.resolve();
  function serialize(task) {
    const pending=queue.then(task);
    queue=pending.then(()=>{},()=>{});
    return pending;
  }

  async function read(file) {
    if (!await existing(file)) return null;
    const plain=await dpapi(await fs.readFile(file),false,file===appFile);
    try {
      const value=JSON.parse(plain.toString('utf8'));
      if (!value || typeof value!=='object' || Array.isArray(value)) throw new Error(failure);
      return file===appFile ? credentials(value) : value;
    } catch { throw new Error(failure); }
    finally { plain.fill(0); }
  }

  async function save(file,value) {
    const app=file===appFile;
    if (app && await existing(accountFile)) throw new Error(blocked);
    let plain, encrypted;
    try {
      if (!value || typeof value!=='object' || Array.isArray(value)) throw new Error();
      plain=Buffer.from(JSON.stringify(value),'utf8');
    } catch { throw new Error('授权资料格式无效'); }
    try { encrypted=await dpapi(plain,true,app); }
    finally { plain.fill(0); }
    await fs.mkdir(dir,{recursive:true});
    const temp=file+'.'+randomUUID()+'.tmp';
    const handle=await fs.open(temp,'wx',0o600);
    try {
      try { await handle.writeFile(encrypted); await handle.sync(); }
      finally { await handle.close(); }
      if (app && await existing(accountFile)) throw new Error(blocked);
      await fs.rename(temp,file);
    } finally { await fs.rm(temp,{force:true}); }
  }

  return {
    supported,
    app:()=>serialize(()=>read(appFile)),
    read:()=>serialize(()=>read(accountFile)),
    write:value=>serialize(()=>save(accountFile,value)),
    clear:()=>serialize(()=>fs.rm(accountFile,{force:true})),
    configure:value=>serialize(()=>save(appFile,credentials(value))),
  };
}
module.exports={openVault};
