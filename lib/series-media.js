'use strict';

// Read the public model page and its test-drive section only when a reader
// opens a series. Never evaluate remote scripts or use an article as a cover.
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');

const origin = 'https://www.autohome.com.cn';
const day = 86400000;
const maxImage = 4 * 1024 * 1024;
const maxPage = 2 * 1024 * 1024;
const list = v => Array.isArray(v) ? v : [];
const clean = s => typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '';
const rating = v => Number(v)>0 && Number(v)<=5 ? Number(v) : null;
const safePhoto = url => typeof url === 'string' && url.length < 500 &&
  /^https:\/\/car[1-9]\.autoimg\.cn\/cardfs\/(?:product|series)\/[\w/-]+\.(?:png|jpe?g|webp)$/i.test(url);
const safeArticle = url => typeof url === 'string' &&
  /^https:\/\/www\.autohome\.com\.cn\/(?:drive|advice|news)\/\d{6}\/\d+\.html$/.test(url);

function seriesNumber(id) {
  if (typeof id!=='string' || !/^cn-[1-9]\d{0,8}$/.test(id)) throw Error('无效的车系编号');
  return id.slice(3);
}

function parseSeries(html, number) {
  const json = html.match(/<script\b[^>]*\bid=["']__NEXT_DATA__["'][^>]*>([^<]+)<\/script>/i)?.[1];
  const data = JSON.parse(json);
  const props = data.props?.pageProps;
  const b = props?.seriesBaseInfo;
  if (String(data.query?.seriesid)!==number || String(props?.seriesId)!==number ||
      String(b?.id)!==number || !clean(b?.name)) throw Error('车系信息不一致');
  const facts = [];
  function fact(label, value) {
    if (value && value.length<=160 && value!=='-') facts.push({label,value});
  }
  fact('厂商',clean(b.fctName));
  fact('级别',clean(b.levelName));
  if (Number.isFinite(b.minPrice) && b.minPrice>0 && Number.isFinite(b.maxPrice) && b.maxPrice>=b.minPrice) {
    const prices = [...new Set([b.minPrice,b.maxPrice])].map(p=>(p/10000).toFixed(2));
    fact('原站指导价',prices.join('–')+' 万元');
  }
  const tags = list(b.yearlist).map(y=>clean(y?.yearname));
  const years = [...new Set(tags.filter(t=>/^(?:19|20)\d\d款$/.test(t)).map(t=>parseInt(t)))].sort((a,b)=>a-b);
  if (years.length) fact('原站年款',years.length>1 ? years[0]+'–'+years.at(-1)+' 年，收录 '+years.length+' 个年款' : years[0]+' 款');
  const ranges = [...new Set(tags.filter(t=>/^\d{2,4}\s*km$/i.test(t)))];
  if (ranges.length) fact('原站续航分组',ranges.join(' / '));
  if (b.hotSpecId>0) fact('热门车款',clean(b.hotSpecName));
  const dimensions = list(props.kouBeiData?.seriesScoreList)
    .map(s=>({name:clean(s?.typeName),score:rating(s?.score)})).filter(x=>x.name && x.score).slice(0,12);
  const photos = [b.logo,b.pngLogo].filter(safePhoto);
  return {name:clean(b.name),facts,photos,score:rating(props.kouBeiData?.average),dimensions};
}

// The GBK archive identifies its active series AND category. Require both;
// a generic fallback or another model's search result must not get through.
function parseDrives(html, number, seriesName) {
  const current = html.match(/<dd\s+class=["']current["']>\s*<a\b[^>]*\bhref=["'](?:https?:)?\/\/www\.autohome\.com\.cn\/(\d+)\/3\/0-0-1-0\/["'][^>]*>\s*评测\s*<\/a>/i);
  if (current?.[1]!==number) throw Error('评测栏目不匹配');
  const articles = [];
  const ids = new Set();
  const norm = s=>s.normalize('NFKC').replace(/[\s-]+/g,'').toUpperCase();
  const model = norm(seriesName);
  for (const part of html.split(/<\/li>/i)) {
    const match = part.match(/<h3>\s*<a\s+href=["'](\/drive\/\d{6}\/\d+\.html)["']>([^<]{1,240})<\/a>\s*<\/h3>/i);
    if (!match || ids.has(match[1])) continue;
    const url = origin+match[1];
    const title = clean(match[2].replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/&quot;/g,'"'));
    if (!safeArticle(url) || !title) continue;
    const date = part.match(/<span>(\d{4}-\d\d-\d\d)<\/span>/)?.[1] || '';
    ids.add(match[1]);
    articles.push({title,url,date,kind:'试驾评测'});
  }
  // Some archive rows are multi-car tests. Give the ones explicitly naming
  // the model priority. Preserve the publisher's ordering within each group.
  const explicit = item=>norm(item.title).includes(model);
  return articles.sort((a,b)=>Number(explicit(b))-Number(explicit(a))).slice(0,12);
}

function imageType(bytes) {
  if (bytes.length<64 || bytes.length>maxImage) return null;
  if (bytes.toString('hex',0,3)==='ffd8ff' && bytes.toString('hex',bytes.length-2)==='ffd9') return 'image/jpeg';
  if (bytes.toString('hex',0,8)==='89504e470d0a1a0a') return 'image/png';
  if (bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP') return 'image/webp';
  return null;
}

function createSeriesMedia({dir,fetchImpl=globalThis.fetch,now=Date.now}={}) {
  const pending = new Map(), memory = new Map();
  const page = n=>origin+'/'+n+'/';
  const empty = n=>({url:page(n),asOf:'',photo:null,facts:[],articles:[],score:null,dimensions:[]});
  async function download(url, image=false) {
    const res = await fetchImpl(url,{redirect:'error',signal:AbortSignal.timeout(image?6000:4000)});
    const type = res.headers.get('content-type')?.split(';')[0].toLowerCase().trim();
    const max = image?maxImage:maxPage;
    if (res.status!==200 || (image?!['image/jpeg','image/png','image/webp'].includes(type):type!=='text/html') ||
        Number(res.headers.get('content-length'))>max) {
      await res.body?.cancel();
      throw Error('资源不可用');
    }
    const chunks = [];
    let size=0;
    for await (const chunk of res.body) {
      size+=chunk.length;
      if (size>max) throw Error('文件过大');
      chunks.push(chunk);
    }
    const bytes = Buffer.concat(chunks);
    if (image && imageType(bytes)!==type) throw Error('非图片内容');
    return bytes;
  }
  async function read(name,max) {
    if (!dir) return;
    const target = path.join(dir,name);
    try {
      const stat=await fs.stat(target);
      if (stat.isFile() && stat.size<=max && now()-stat.mtimeMs<30*day) return await fs.readFile(target);
    } catch { /* No disk cache. */ }
  }
  async function save(name,bytes) {
    if (!dir) return;
    const file=path.join(dir,name);
    const tmp=file+'.'+randomUUID()+'.tmp';
    try {
      await fs.mkdir(dir,{recursive:true});
      await fs.writeFile(tmp,bytes);
      await fs.rename(tmp,file);
      if (name.endsWith('.img')) {
        const names=(await fs.readdir(dir)).filter(n=>/^cn-\d+-[0-9a-f]{16}\.img$/.test(n));
        if (names.length<=200) return;
        const stats=await Promise.all(names.map(async n=>({n,time:(await fs.stat(path.join(dir,n))).mtimeMs})));
        for (const x of stats.sort((a,b)=>b.time-a.time).slice(200)) await fs.unlink(path.join(dir,x.n)).catch(()=>{});
      }
    } catch { await fs.unlink(tmp).catch(()=>{}); }
  }
  function once(key,task,fallback) {
    if (pending.has(key)) return pending.get(key);
    if (pending.size>=8) return Promise.resolve(fallback);
    const p=task().finally(()=>pending.delete(key));
    pending.set(key,p);
    return p;
  }
  function remember(id,result,ttl) {
    if (memory.size>=256) memory.delete(memory.keys().next().value);
    memory.set(id,{result,until:now()+ttl});
    return result;
  }
  async function metadata(id,n) {
    const hit=memory.get(id);
    if (hit?.until>now()) return hit.result;
    let previous=hit?.result;
    if (!previous) {
      try {
        const cached=JSON.parse(await read(id+'.json',64*1024));
        if (cached.url===page(n) && cached.articles.every(a=>safeArticle(a.url)) &&
            cached.photos.every(safePhoto) && Array.isArray(cached.facts) && Array.isArray(cached.dimensions)) previous=cached;
      } catch { /* Rebuild corrupt or absent cache. */ }
    }
    const age=now()-Date.parse(previous?.asOf);
    if (age>=0 && age<day && !previous.stale) return remember(id,previous,day-age);
    try {
      const b=parseSeries((await download(page(n))).toString(),n);
      let articles=[],stale=false;
      try {
        const archive=await download(page(n)+'3/0-0-1-0/');
        articles=parseDrives(new TextDecoder('gb18030').decode(archive),n,b.name);
      } catch {
        articles=previous?.articles || [];
        stale=true;
      }
      const result={...b,url:page(n),asOf:new Date(now()).toISOString(),articles,stale};
      await save(id+'.json',JSON.stringify(result));
      return remember(id,result,stale?30*60000:day);
    } catch {
      return remember(id,previous?.asOf ? {...previous,stale:true} : empty(n),5*60000);
    }
  }
  async function lookup(id) {
    const n=seriesNumber(id);
    return once(id,()=>metadata(id,n),empty(n));
  }
  async function load(id) {
    const {photos,...result}=await lookup(id);
    return {...result,photo:photos?.length ? '/api/atlas/china/'+id+'/photo' : null};
  }
  load.photo=async id=>{
    const {photos}=await lookup(id);
    if (!photos?.length) return null;
    return once('photo-'+id,async()=>{
      const candidates=photos.filter(safePhoto).map(url=>({
        url,key:id+'-'+createHash('sha256').update(url).digest('hex').slice(0,16)+'.img'
      }));
      // A previously downloaded fallback is usable even if the main image
      // is unavailable. Inspect all local candidates before going online.
      for (const {key} of candidates) {
        const cached=await read(key,maxImage);
        if (cached && imageType(cached)) return {type:imageType(cached),bytes:cached};
      }
      for (const {url,key} of candidates) {
        try {
          const bytes=await download(url,true);
          await save(key,bytes);
          return {type:imageType(bytes),bytes};
        } catch { /* Try the other official series photograph, if present. */ }
      }
      return null;
    },null);
  };
  return load;
}

module.exports={createSeriesMedia,parseSeries,parseDrives};
