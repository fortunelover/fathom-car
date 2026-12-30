'use strict';

// node tools/import-china.js <input directory>. No user DB is opened.
const fs = require('node:fs');
const path = require('node:path');
const { gzipSync } = require('node:zlib');
const { parse, snapshots } = require('./cn-snapshots');
const { legacy } = require('./cn-legacy');
const { names } = require('./cn-names');

const norm = s=>String(s||'').normalize('NFKC').replace(/[\s·]/g,'').toLowerCase();
const labelKey = title=>norm(title).replace(/^.*?((?:19|20)\d\d款)/,'$1');
const valid = v=>!!v && !/^(-|暂无|无报价|0\.00万)$/.test(v);
const positive = t=>Object.values(t.specs).filter(v=>valid(v)).length>=5;
const pack = value=>gzipSync(JSON.stringify(value),{level:6});

function build(root, dest) {
  const raw=JSON.parse(fs.readFileSync(path.join(root,'cn-index.json'),'utf8'));
  if (raw.missing.length || raw.letters.length!==26) throw Error('字母索引不全');
  const letters = new Map(raw.brands.map(b=>[b.name,b.letter]));
  const series = new Map(), lookup = new Map(), ids = new Map();
  function alias(row,name) {
    const key=norm(name);
    if (!lookup.has(key)) lookup.set(key,new Set());
    lookup.get(key).add(row);
  }
  function ensure(id,name,brand,extra={}) {
    if (!series.has(id)) series.set(id,{id:'cn-'+id,brand,name,maker:'',guide:'',...extra,trims:new Map()});
    const row=series.get(id);
    row.brand ||= brand;
    alias(row,name);
    return row;
  }
  for (const r of raw.series) ensure(r.id,r.name,r.brand,{maker:r.maker,guide:r.guide,flag:r.flag});
  if (series.size!==raw.series.length) throw Error('车系重复');
  const file=path.join(root,'autohome-main','brands.csv');
  for (const [full,key] of parse(fs.readFileSync(file,'utf8'))) {
    if (!key?.startsWith('series_')) continue;
    const [,name,discontinued,count]=full.match(/^(.*?) (\(停售\) )?\((\d+)\)$/);
    const row=ensure(+key.slice(7),name,'');
    row.expected=+count;
    row.stopped=!!discontinued;
  }
  function resolve(name,brand) {
    const list=Array.from(lookup.get(norm(name))||[]);
    if (list.length<2) return list[0];
    // Prefer the current name to an old alias (X5 imported vs China-built).
    const current=list.filter(r=>norm(r.name)===norm(name));
    if (current.length===1) return current[0];
    const exact=list.filter(r=>norm(r.brand)===norm(brand));
    if (exact.length===1) return exact[0];
  }
  function put(row,t) {
    const k=labelKey(t.title);
    const prev=row.trims.get(k);
    if (!prev || (!prev.hasSpecs && t.hasSpecs)) row.trims.set(k,t);
  }
  legacy(root,parse,r=>{
    const row=ensure(r.seriesId,r.name,r.brand);
    letters.set(r.brand,r.letter);
    const t={id:r.id,title:r.title,year:r.year,specs:r.specs,source:'utf6',hasSpecs:positive(r)};
    ids.set(r.id,row);
    if (t.hasSpecs) put(row,t);
  });
  const noSeries = new Set();
  names(root,r=>{
    const correction={'MG5':532,'魏牌 蓝山':6979,'东风福瑞通':8576};
    const row=series.get(correction[r.name]) || resolve(r.name,r.brand);
    if (!row) { noSeries.add(r.name); return; }
    row.brand ||= r.brand;
    row.brandEn ||= r.brandEn;
    (row.supplement ||= []).push(r);
  });
  // Renames in the public directories. Use a series ID only for known
  // name changes. The import flag or an exact year + trim label separates
  // a historic import from a later locally manufactured namesake.
  function renamed(r) {
    const fixes={'长安启源A05':7314,'哈弗大狗':5770,'MG5':532,'东风纳米EX1':6003,
      '北京BJ90':3972,'WEY VV6':4631,'途观L新能源':4746,'帕萨特新能源':4904,
      '发现运动版':5536,'发现运动版新能源':5828,'深蓝S7':6817,'海狮06新能源':8087};
    if (Object.hasOwn(fixes,r.name)) return series.get(fixes[r.name]);
    if (r.name==='奔奔E-Star' && r.id!==63074) return series.get(5619);
    if (r.name==='魏牌 高山' && /插电/.test(r.specs['能源类型'])) return series.get(7076);
    if (r.name==='魏牌 蓝山' && /插电/.test(r.specs['能源类型'])) return series.get(6979);
    if (r.name==='东风福瑞通' && /纯电/.test(r.specs['能源类型'])) return series.get(8576);
    if (r.name==='金海狮' && r.id<1000000) return series.get(6132);
    if (r.name==='金海狮M' && r.id<1000000) return series.get(6739);
    if (/^上汽(?:大通)?(?:MAXUS)?\s*(?:T|D|V|G|E)\d/.test(r.name))
      return resolve(r.name.replace(/^上汽(?:大通)?(?:MAXUS)?\s*/,'大通'),'大通');
  }
  const unmatched = new Set();
  const months=snapshots(root,r=>{
    // Some vendor files contain several unrelated series after their own
    // last column. Never let their filename override the model label.
    const stated=r.title.match(/^(.+?)\s+(?:19|20)\d\d款/)?.[1];
    if (stated && norm(stated)!==norm(r.name)) return false;
    let row=ids.get(r.id) || renamed(r) || resolve(stated || r.name,r.brand);
    if (row && !ids.has(r.id) && !/进口/.test(row.maker+row.name)) {
      const imported=resolve(row.name+'(进口)',r.brand);
      const hasTitle=x=>x.supplement?.some(t=>labelKey(t.title)===labelKey(r.title));
      if (imported && imported.brand===row.brand &&
          (/进口/.test(r.specs['厂商']) || hasTitle(imported) && !hasTitle(row))) row=imported;
    }
    if (!row) { unmatched.add(r.name); return false; }
    row.brand ||= r.brand;
    const t={id:r.id,title:r.title,year:r.year,specs:r.specs,source:r.source,hasSpecs:positive(r)};
    // The numeric key is more stable than punctuation or renamed model lines.
    if (ids.has(r.id)) {
      const found=Array.from(row.trims).find(([,v])=>v.id===r.id);
      if (found) {
        if (found[1].hasSpecs) return true;
        row.trims.delete(found[0]);
      }
    }
    put(row,t);
    ids.set(r.id,row);
    return t.hasSpecs;
  },new Set());
  const list=[], blocks=[];
  let offset=0;
  for (const row of series.values()) {
    // Only fill missing year rows. Newer name lists sometimes expand a
    // single trim's label with drive or range without creating another trim.
    const supplements=row.supplement||[];
    const simplified=s=>labelKey(s).replace(/\d{3,4}km|[后前四]驱|版$/g,'');
    const current=[...row.trims.values()];
    const byYear=new Map();
    for (const t of current) byYear.set(t.year,(byYear.get(t.year)||0)+1);
    for (const r of supplements) {
      if (current.some(t=>simplified(t.title)===simplified(r.title))) continue;
      if ((byYear.get(r.year)||0)>=supplements.filter(t=>t.year===r.year).length) continue;
      const before=row.trims.size;
      put(row,{title:r.title,year:r.year,source:'names',hasSpecs:false,specs:{}});
      if(row.trims.size>before) byYear.set(r.year,(byYear.get(r.year)||0)+1);
    }
    delete row.supplement;
    const a=Array.from(row.trims.values()).sort((a,b)=>(b.year||0)-(a.year||0)||(a.id||Infinity)-(b.id||Infinity));
    delete row.trims;
    for (const t of a) {
      if (t.title.startsWith(row.name+' ')) t.title=t.title.slice(row.name.length).trim();
      if (!t.hasSpecs) t.specs={};
    }
    row.aliases=[...new Set(a.map(t=>t.title.match(/^(.+?)\s+(?:19|20)\d\d款/)?.[1]).filter(n=>n&&n!==row.name))];
    const vals=key=>[...new Set(a.map(t=>t.specs[key]).filter(valid))];
    const years=[...new Set(a.map(t=>t.year).filter(Boolean))];
    const isExtra=/海外|概念|原型车/.test(row.name);
    const history=vals('厂商指导价(元)').some(v=>/[\d.]+万/.test(v));
    const domestic=!isExtra && !!(row.brand || vals('厂商').length) &&
      !!(row.expected && row.flag!=='将上市' || row.guide || history || row.flag==='新车上市');
    const status=!domestic ? 'pending' : row.stopped ? 'stopped' : row.guide ? 'priced' : 'record';
    row.maker ||= vals('厂商')[0] || '';
    row.brand ||= row.maker || '待归类';
    const letter=letters.get(row.brand) || (/^[a-z]/i.test(row.brand) ? row.brand[0].toUpperCase() : '#');
    const specs=a.filter(t=>t.hasSpecs).length;
    const b=pack(a);
    const terms=a.map(t=>[t.year ? t.year+'款' : '',t.title,t.specs['发动机型号'],t.specs['发动机'],t.specs['变速箱'],t.specs['驱动方式'],t.specs['能源类型']].filter(valid).join(' '));
    list.push({...row,letter,status,models:a.length,specs,years,level:vals('级别')[0]||'',
      energy:vals('能源类型'),offset,size:b.length,terms});
    offset+=b.length;
    blocks.push(b);
  }
  const main=list.filter(r=>r.status!=='pending');
  const stats={brands:new Set(main.map(r=>r.brand)).size,series:main.length,
    models:main.reduce((n,r)=>n+r.models,0),specs:main.reduce((n,r)=>n+r.specs,0),
    configured:main.filter(r=>r.specs).length,empty:main.filter(r=>!r.models).length,
    pending:list.length-main.length,sourceCount:raw.series.length,months,collectedAt:raw.collectedAt};
  console.log(stats, {unmatched:unmatched.size,missingNames:noSeries.size,bytes:offset});
  if (months!==55 || main.length<3800 || stats.specs<30000) throw Error('快照不完整，保留原有车型库');
  fs.mkdirSync(dest,{recursive:true});
  const header=pack({stats,list});
  const length=Buffer.alloc(4); length.writeUInt32LE(header.length);
  const target=path.join(dest,'china.bin');
  fs.writeFileSync(target+'.tmp',Buffer.concat([length,header,...blocks]));
  fs.renameSync(target+'.tmp',target);
  require('../lib/series-peers').buildPeers(target);
  fs.copyFileSync(path.join(root,'utf_LICENSE'),path.join(dest,'LICENSE-utf6'));
  fs.copyFileSync(path.join(root,'autohome-main','LICENSE'),path.join(dest,'LICENSE-PyLab'));
  fs.writeFileSync(path.join(root,'china-audit.json'),JSON.stringify({
    unmatched:[...unmatched],missingNames:[...noSeries],
    partial:main.filter(r=>r.specs<r.expected).map(r=>[r.name,r.expected,r.models,r.specs]),
    unbranded:main.filter(r=>r.brand==='待归类').map(r=>r.name),
  },null,2));
}

if (require.main===module) build(path.resolve(process.argv[2]),path.resolve(__dirname,'../catalog'));
module.exports={build};
