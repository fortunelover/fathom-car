'use strict';
const { execFile } = require('node:child_process');
const path = require('node:path');
let busy = false;
function recognize(png) {
  if (process.platform!=='win32') throw new Error('此服务器没有 Windows 中文识别，请粘贴文字继续');
  if (busy) throw new Error('正在读另一张截图，请稍后重试');
  if (typeof png!=='string' || png.length>12*1024*1024) throw new Error('截图过大，请截取交易部分');
  const bytes=Buffer.from(png,'base64');
  if (bytes.length<32 || bytes.subarray(0,8).toString('hex')!=='89504e470d0a1a0a' ||
      bytes.toString('ascii',12,16)!=='IHDR' || bytes.readUInt32BE(16)>3200 || bytes.readUInt32BE(20)>3200)
    throw new Error('请截取不超过 3200 像素的 PNG 图片');
  busy=true;
  return new Promise((resolve,reject)=>{
    const child=execFile('powershell.exe',['-NoLogo','-NonInteractive','-NoProfile','-Command',require('node:fs').readFileSync(path.join(__dirname,'ocr.ps1'),'utf8')],
      {windowsHide:true,timeout:24000,maxBuffer:128*1024,encoding:'utf8'}, (error,out)=>{
        if (error || !out.trim()) reject(new Error('本机未识别出文字，检查中文 OCR 组件或粘贴原文继续'));
        else resolve(out.trim());
      });
    child.stdin.on('error',()=>{}); // A missing runtime can exit before reading the image.
    child.stdin.end(bytes.toString('base64'));
  }).finally(()=>{busy=false;});
}
module.exports={recognize};
