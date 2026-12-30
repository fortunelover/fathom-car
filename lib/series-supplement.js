'use strict';

// A small, independent sample from the public series configuration table.
// Never run page scripts or reconstruct any masked name, price or parameter.
const fs = require('node:fs/promises');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

const DAY = 86400000;
const MAX_PAGE = 3 * 1024 * 1024;
const validId = id => typeof id==='string' && /^cn-[1-9]\d{0,8}$/.test(id);
const urlFor = id => 'https://car.autohome.com.cn/config/series/'+id.slice(3)+'.html';
const items = value => Array.isArray(value) ? value : [];
const validSpec = n => Number.isSafeInteger(n) && n>0;
const plain = v => {
  const text = typeof v==='string' || typeof v==='number' ? String(v).trim() : '';
  return text.length<=140 && !/[<>\x00-\x1f\uFFFD]|&(?:#\w+|\w+);|^[-–—/]+$|^(?:暂无.*|未公布|待定|无报价|null|nan)$/i.test(text)
    ? text : '';
};

function asTrim(id, rawName, fields) {
  const specs = {};
  for (const [key,v] of Object.entries(fields)) {
    if (plain(key) && !Object.hasOwn(Object.prototype,key) && plain(v)) specs[key]=plain(v);
  }
  if (Object.keys(specs).length<5) return null;
  const years = String(rawName||'').match(/(?:19|20)\d\d\s*款/g) || [];
  const year = years.length===1 ? parseInt(years[0],10) : null;
  const title = plain(rawName) || (year ? year+'款 · ' : '')+'配置样本 #'+id;
  return { id, title, year, hasSpecs:true, specs, source:'online' };
}

function parseSeriesSupplement(id, html, asOf = new Date().toISOString()) {
  if (!validId(id)) throw Error('车系编号有误');
  const match = /\bvar\s+config\s*=\s*(\{[^\n\r]*?\})\s*;/.exec(html);
  if (!match) throw Error('未找到公开配置表');
  const data = JSON.parse(match[1]);
  const config = data?.result;
  if (Number(data.returncode)!==0 || String(config?.seriesid)!==id.slice(3) ||
      Number(config.specid||0)!==0) throw Error('配置表与车系不匹配');
  const trims = new Map();
  for (const spec of items(config.speclist)) {
    if (validSpec(spec?.specid) && trims.size<48) {
      trims.set(spec.specid,{name:'',fields:new Map()});
    }
  }
  const groups = items(config.paramtypeitems);
  const heading = groups[0]?.paramitems?.[0];
  if (!heading || (heading.id!==-1 && heading.name!=='车型名称')) throw Error('配置表结构有变');
  for (const v of items(heading.valueitems)) {
    if (trims.has(v?.specid)) trims.get(v.specid).name=v.value;
  }
  for (const group of groups) {
    for (const item of items(group?.paramitems)) {
      let key = plain(item?.name);
      if (item===heading || !key || key==='车型名称') continue;
      // The engine's own rating is distinct from that of the whole car.
      if (group.name==='发动机' && /^最大(?:功率|扭矩)\(/.test(key)) key='发动机'+key;
      if (group.name==='车身' && key==='车身结构') key='车身形式';
      for (const v of items(item.valueitems)) {
        const t = trims.get(v?.specid), value=plain(v?.value);
        if (!t || !value) continue;
        if (!t.fields.has(key)) t.fields.set(key,value);
        else if (t.fields.get(key)!==value) t.fields.set(key,null);
      }
    }
  }
  const result = [];
  for (const [specId,t] of trims) {
    const trim = asTrim(specId,t.name,Object.fromEntries(t.fields));
    if (trim) result.push(trim);
  }
  if (!result.length) throw Error('没有可用的明文配置样本');
  return {url:urlFor(id),asOf,stale:false,trims:result};
}

async function getHtml(response) {
  const type = response.headers.get('content-type')||'';
  if (!response.ok || !response.body || !/^text\/html\b/i.test(type) ||
      Number(response.headers.get('content-length'))>MAX_PAGE) {
    await response.body?.cancel();
    throw Error('配置表响应异常');
  }
  const chunks=[];
  let size=0;
  for await (const chunk of response.body) {
    size+=chunk.byteLength;
    if (size>MAX_PAGE) throw Error('配置表超限');
    chunks.push(chunk);
  }
  const text=Buffer.concat(chunks);
  const enc=/charset\s*=\s*["']?(?:gbk|gb2312|gb18030)/i.test(type+' '+text.subarray(0,1024).toString('ascii'))
    ? 'gb18030' : 'utf-8';
  return new TextDecoder(enc).decode(text);
}

function createSeriesSupplement({dir,request=fetch,now=Date.now,interval=800}={}) {
  const memory=new Map(), pending=new Map();
  let queue=Promise.resolve(), scheduled=0, next=0;
  const file=id=>path.join(dir,id+'-sample.json');

  async function stored(id) {
    if (memory.has(id)) return memory.get(id).value;
    if (!dir) return;
    try {
      if ((await fs.stat(file(id))).size>512*1024) return;
      const raw=JSON.parse(await fs.readFile(file(id),'utf8'));
      if (raw.url!==urlFor(id) || typeof raw.asOf!=='string') return;
      const trims=items(raw.trims).slice(0,48).filter(t=>validSpec(t?.id) && t?.source==='online')
        .map(t=>asTrim(t.id,t.title,t.specs)).filter(Boolean);
      if (trims.length) return {url:urlFor(id),asOf:raw.asOf,stale:false,trims};
    } catch { /* Ignore missing or incomplete cache files. */ }
  }

  function remember(id,value,expires) {
    if (memory.size>=64) memory.delete(memory.keys().next().value);
    memory.set(id,{value,expires});
    return value;
  }

  async function refresh(id, fallback) {
    await delay(Math.max(0,next-Date.now()));
    next=Date.now()+interval;
    try {
      const response=await request(urlFor(id),{
        redirect:'error',signal:AbortSignal.timeout(5000),headers:{Accept:'text/html'},
      });
      const value=parseSeriesSupplement(id,await getHtml(response),new Date(now()).toISOString());
      if (dir) {
        try {
          await fs.mkdir(dir,{recursive:true});
          await fs.writeFile(file(id),JSON.stringify(value));
        } catch { /* Still return the current sample in a read-only workspace. */ }
      }
      return remember(id,value,Date.parse(value.asOf)+DAY);
    } catch {
      return remember(id,fallback,now()+60000);
    }
  }

  async function load(id) {
    const cached=memory.get(id);
    if (cached && cached.expires>now()) return cached.value;
    const raw=await stored(id), time=Date.parse(raw?.asOf), age=now()-time;
    if (age>=0 && age<DAY) return remember(id,raw,time+DAY);
    const fallback=age>=DAY && age<7*DAY ? {...raw,stale:true} :
      {url:urlFor(id),asOf:'',stale:false,trims:[]};
    if (scheduled>=4) return fallback;
    scheduled++;
    const task=queue.then(()=>refresh(id,fallback));
    queue=task.catch(()=>{}).finally(()=>{scheduled--});
    return task;
  }

  return async function read(id) {
    if (!validId(id)) throw Error('车系编号有误');
    if (!pending.has(id)) pending.set(id,load(id).finally(()=>pending.delete(id)));
    return pending.get(id);
  };
}
module.exports={createSeriesSupplement,parseSeriesSupplement};
