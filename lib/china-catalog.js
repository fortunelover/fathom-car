'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {gunzipSync}=require('node:zlib');
const {brandAliases,modelAliases}=require('./model-matching');

const key=value=>String(value||'').normalize('NFKC').toLowerCase().replace(/[\s·-]/g,'');
const stories={ 'cn-161':['e89','g29'], 'cn-159':['x5'], 'cn-771':['highlander'], 'cn-3462':['levin'] };
const codes={ 'cn-161':'E85 E86 E89 G29', 'cn-159':'F15', 'cn-771':'XU50', 'cn-3462':'E210' };
const generationYears={e89:[2009,2016],g29:[2018,2026],f15:[2014,2018],xu50:[2015,2021],e210:[2019,2023]};
const popular=['比亚迪','丰田','宝马','大众','小米汽车','本田','奥迪','奔驰','特斯拉','AITO 问界','理想汽车','吉利汽车','蔚来','小鹏汽车','保时捷','日产'];
const pin=['小米SU7','汉兰达','宝马Z4','秦PLUS','奥迪A6L','雷凌','Model Y','高尔夫','问界M9','理想L9','帕萨特','途达'];
const rank=(list,s)=>list.includes(s)?list.indexOf(s):list.length;
function createChinaCatalog(file=path.join(__dirname,'../catalog/china.bin')) {
  const buf=fs.readFileSync(file), start=4+buf.readUInt32LE();
  const read=(a,b)=>JSON.parse(gunzipSync(buf.subarray(a,b)));
  const {stats,list}=read(4,start);
  const records=new Map(),brands=new Map();
  for (const {terms,offset,size,brandEn,stopped,expected,flag,aliases:previous,...row} of list) {
    const {brand,name,id,letter,status}=row;
    const label=brand.replace(/^(小米|蔚来|理想|小鹏|比亚迪|吉利|奇瑞|长安|零跑|哪吒|深蓝)汽车$/,'$1').replace(/^AITO\s*/,'')||brand;
    const localName=(name.startsWith(label) && name!==label ? name.slice(label.length) : name).trim();
    row.marketBrand=label;
    row.marketModel=localName;
    const makes=[...new Set([brand,brandEn,...brandAliases(label)].filter(Boolean))];
    const models=[...new Set([name,localName,...(previous||[]),...modelAliases(label,localName)])];
    const full=models.flatMap(m=>makes.map(b=>key(b+m)));
    const aliases=[...makes,...models,...full,row.maker,codes[id],row.level].filter(Boolean).map(key);
    const entry={row,offset,size,aliases,terms:terms.map(key)};
    records.set(id,entry);
    if (!brands.has(brand)) brands.set(brand,{name:brand,letter,count:0,pending:0});
    brands.get(brand)[status==='pending'?'pending':'count']++;
  }
  const brandList=[...brands.values()].sort((a,b)=>a.letter.localeCompare(b.letter)||a.name.localeCompare(b.name,'zh'));
  const entries=[...records.values()].sort(({row:a},{row:b})=>
    rank(pin,a.name)-rank(pin,b.name)||b.specs-a.specs||a.name.localeCompare(b.name,'zh'));
  const popularBrands=brandList.filter(b=>b.count).sort((a,b)=>rank(popular,a.name)-rank(popular,b.name)||b.count-a.count).slice(0,14);
  function search(params={}) {
    const {brand,letter,scope,year,energy}=params;
    const query=String(params.q||'').slice(0,120).trim().split(/\s+/).map(key).filter(Boolean);
    const whole=query.join('');
    const generation=query.find(t=>Object.hasOwn(generationYears,t));
    const matches=[];
    for (const {row,aliases,terms} of entries) {
      if (brand && brand!==row.brand || letter && row.letter!==letter) continue;
      if (scope==='pending' ? row.status!=='pending' : scope!=='all' && row.status==='pending') continue;
      if (scope==='specs' && !row.specs || scope==='stopped' && row.status!=='stopped' ||
          scope==='priced' && row.status!=='priced' || scope==='import' && !/进口/.test(row.maker+row.name)) continue;
      if (year && !row.years.includes(+year)) continue;
      let index=-1;
      const extra=query.filter(q=>!aliases.some(a=>a.includes(q)));
      if (energy) extra.push(key(energy));
      const range=generation && codes[row.id]?.toLowerCase().split(' ').includes(generation) ? generationYears[generation] : null;
      if (extra.length || year || range) {
        index=terms.findIndex(t=>(!year||t.startsWith(year+'款')) && (!range || parseInt(t)>=range[0] && parseInt(t)<=range[1]) && extra.every(k=>t.includes(k)));
        if (index<0) continue;
      }
      const score=(aliases.includes(whole)?100:0)+query.reduce((n,q)=>n+(key(row.name)===q || key(row.marketModel)===q ? 10 : aliases.includes(q)?4:0),0);
      matches.push({row,index,score});
    }
    if(query.length) matches.sort((a,b)=>b.score-a.score);
    const pageSize=24,total=matches.length;
    const page=Math.min(Math.max(1,Math.ceil(total/pageSize)),Math.max(1,parseInt(params.page,10)||1));
    const items=matches.slice((page-1)*pageSize,page*pageSize).map(({row,index})=>({...row,hit:index}));
    return {stats,brands:brandList,popular:popularBrands,total,items,page,pageSize};
  }
  function detail(id) {
    const entry=records.get(id);
    if(!entry) return null;
    const {row,offset,size}=entry;
    return {...row,storyIds:stories[id]||[],trims:read(start+offset,start+offset+size)};
  }
  return {search,detail,has:id=>records.has(id)};
}
module.exports={createChinaCatalog};
