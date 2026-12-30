'use strict';

// Monthly archives published by PyLab.me (CC BY 4.0). Read regular CSV
// entries from the tar stream in memory. No archive paths touch the filesystem.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

function decodeVault(encoded) {
  const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz!#$%&()*+-;<=>?@^_\x60{|}~';
  const s = encoded.toString().trim();
  const bytes = Buffer.alloc(Math.floor(s.length * 4 / 5));
  for (let i=0,j=0; i<s.length; i+=5) {
    let n=0;
    for (let k=0; k<5; k++) {
      const v = i+k<s.length ? alphabet.indexOf(s[i+k]) : 84;
      if (v<0) throw Error('无效的 Base85 存档');
      n = n*85 + v;
    }
    if (n>0xffffffff) throw Error('Base85 长度不符');
    for (let k=0; k<4; k++) bytes[j++] = n >>> (24-8*k);
  }
  const limits = { maxOutputLength: 128*1024*1024 };
  return zlib.zstdDecompressSync(zlib.inflateSync(bytes, limits), limits);
}

function* files(tar) {
  let filename;
  for (let pos=0; pos+512<=tar.length;) {
    const hdr = tar.subarray(pos,pos+512);
    if (!hdr[0]) break;
    const name = hdr.subarray(0,100).toString().split('\0')[0];
    const len = parseInt(hdr.subarray(124,136).toString(),8);
    pos += 512;
    if (!(len>=0)) throw Error('tar 长度异常');
    // Some published archives stop mid-entry. Never parse a partial CSV.
    if (pos+len>tar.length) { console.warn('已跳过月度归档末尾不完整条目',name); break; }
    const file = tar.subarray(pos,pos+len);
    pos += Math.ceil(len/512)*512;
    if (hdr[156]===120) {
      filename=file.toString().match(/\d+ path=(.*)\n/)?.[1];
      continue;
    }
    if (hdr[156]===48) yield [filename || name,file];
    filename = null;
  }
}

function* parse(csv) {
  let field='', row=[], quoted=false;
  for (let i=csv.charCodeAt(0)===0xfeff ? 1 : 0; i<csv.length; i++) {
    const ch=csv[i];
    if (ch==='"') {
      if (quoted && csv[i+1]==='"') { field+='"'; i++; }
      else quoted=!quoted;
    } else if (!quoted && (ch===',' || ch==='\n')) {
      row.push(field); field='';
      if (ch==='\n') { yield row; row=[]; }
    } else if (ch!=='\r') field+=ch;
  }
  if (quoted) throw Error('CSV 引号未闭合');
  if (field || row.length) yield [...row,field];
}

function snapshots(root, add, seen) {
  const main=path.join(root,'autohome-main','data');
  const monthly=path.join(root,'monthly');
  function table(file,buf,source) {
    if (!file.endsWith('.csv') || buf.length<25) return;
    const csv=buf.toString();
    const ids=csv.slice(0,csv.indexOf('\n')).trim().split(',').slice(1).map(Number);
    if (ids.every(id=>!id || seen.has(id))) return;
    const rows=[...parse(csv)], titles=rows.find(r=>r[0]==='车型名称');
    if (!titles) return;
    const parts=path.basename(file,'.csv').split('_');
    const name=parts.pop().replace(/\s*\(停售\)$/,'');
    const brand=parts.join(' ');
    for (let i=1;i<titles.length;i++) {
      const id=ids[i-1], title=titles[i].trim().replace(/\s+/g,' ');
      if (!Number.isSafeInteger(id) || id<=0 || seen.has(id) || !title) continue;
      const specs=Object.create(null);
      const detail=new Map();
      for (let j=1;j<rows.length;j++) {
        const key=rows[j][0].replace(/_[xy]$/,'').trim();
        const val=rows[j][i]?.replace(/&nbsp;|<br\s*\/?>/gi,' ').trim();
        if (!key || !val || key==='车型名称' || val==='暂无报价' || val==='暂无' || val==='nan') continue;
        if (rows[j][0].endsWith('_y')) detail.set(key,val);
        else if (!specs[key] || specs[key]==='-') specs[key]=val;
      }
      // In dual powertrains the basic _x value is the vehicle rating,
      // while the engine's _y can be substantially lower.
      for (const [key,val] of detail) {
        if (val===specs[key] || val==='-') continue;
        if (/^最大(功率|扭矩)/.test(key)) specs['发动机'+key]=val;
        else if (specs[key] && key==='车身结构') specs['车身形式']=val;
        else if (!specs[key] || specs[key]==='-') specs[key]=val;
      }
      const year=Number(title.match(/((?:19|20)\d{2})\s*款/)?.[1]) || null;
      if (add({id,brand,name,title,year,specs,source})) seen.add(id);
    }
  }
  const dates=fs.readdirSync(monthly).filter(f=>/^\d{6}\.vault$/.test(f)).sort().reverse();
  for (const f of dates) {
    for (const [file,buf] of files(decodeVault(fs.readFileSync(path.join(monthly,f))))) table(file,buf,f.slice(0,6));
  }
  for (const f of fs.readdirSync(main).sort()) table(f,fs.readFileSync(path.join(main,f)),'main');
  return dates.length;
}
module.exports={parse,snapshots,files,decodeVault};
