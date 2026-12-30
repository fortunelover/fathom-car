'use strict';
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { createHash } = require('node:crypto');
const { createChinaCatalog } = require('./china-catalog');

const metrics = [
  ['CLTC纯电续航里程(km)','CLTC 纯电续航','km',1,2000],
  ['官方0-100km/h加速(s)','官方零百加速','秒',1,60],
  ['最大功率(kW)','最大功率','kW',1,2000],
  ['WLTC综合油耗(L/100km)','WLTC 综合油耗','L/100km',0.1,50],
  ['轴距(mm)','轴距','mm',1200,6000],
  ['宽度(mm)','车宽','mm',1000,3000],
  ['长度(mm)','车长','mm',1500,10000],
];
const digest = file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const peerFile = file=>path.join(path.dirname(file),'china-peers.json.gz');

function sample(row,t,index) {
  const s=t?.specs;
  if(!t?.hasSpecs || !t.year || row.status==='pending' || !s['级别'] || !s['能源类型'] ||
    s['级别']==='-' || s['能源类型']==='-') return null;
  const price=Number(s['厂商指导价(元)']?.match(/^(\d+(?:\.\d+)?)万$/)?.[1]);
  if(!price || price>5000) return null;
  const group=[t.year,s['级别'],s['能源类型']].join(' · ');
  const values=metrics.map(([k,,,min,max])=>{
    const v=Number(s[k]);
    return v>=min && v<=max ? v : null;
  });
  const name=row.name.startsWith(row.marketBrand)?row.name:row.marketBrand+' '+row.name;
  return {group,record:{id:row.id,name,index,title:t.title,price,values}};
}

// One comparison per model line, using its nearest original MSRP. Never
// mix model years, segments or powertrain types, even for scarce cars.
function compare(row,index,groups) {
  const selected=sample(row,row.trims[index],index);
  if(!selected) return null;
  const {group,record}=selected;
  const bySeries=new Map();
  for (const other of groups.get(group)||[]) {
    if(other.id===row.id) continue;
    const diff=Math.abs(other.price-record.price);
    if(diff>record.price*0.2+1e-6) continue;
    const prev=bySeries.get(other.id);
    if(!prev || diff<prev.diff) bySeries.set(other.id,{...other,diff});
  }
  const rows=[...bySeries.values()].sort((a,b)=>a.diff-b.diff);
  if(!rows.length) return null;
  const contrasts=[];
  for(const [i,[key,label,unit]] of metrics.entries()) {
    const value=record.values[i];
    if(value===null) continue;
    const values=rows.map(x=>x.values[i]).filter(v=>v!==null).sort((a,b)=>a-b);
    if(values.length<3) continue;
    const mid=Math.floor(values.length/2);
    const median=Number(((values[mid]+values[Math.floor((values.length-1)/2)])/2).toFixed(2));
    const delta=Number((value-median).toFixed(2));
    contrasts.push({key,label,unit,value,median,delta,count:values.length});
  }
  return {group,price:record.price,count:rows.length,contrasts,
    nearest:rows.slice(0,4).map(({id,name,index,title,price})=>({id,name,index,title,price}))};
}

function buildPeers(file=path.join(__dirname,'../catalog/china.bin')) {
  const catalog=createChinaCatalog(file);
  const groups=new Map();
  const {total,pageSize}=catalog.search();
  let count=0;
  for(let page=1;page<=Math.ceil(total/pageSize);page++) {
    for(const {id} of catalog.search({page}).items) {
      const row=catalog.detail(id);
      row.trims.forEach((t,i)=>{
        const item=sample(row,t,i);
        if(!item) return;
        if(!groups.has(item.group)) groups.set(item.group,[]);
        groups.get(item.group).push(item.record);
        count++;
      });
    }
  }
  const dest=peerFile(file);
  const out=zlib.gzipSync(JSON.stringify({digest:digest(file),groups:[...groups]}));
  fs.writeFileSync(dest+'.tmp',out);
  fs.renameSync(dest+'.tmp',dest);
  return {count,groups:groups.size};
}

function loadPeers(file=path.join(__dirname,'../catalog/china.bin')) {
  const data=JSON.parse(zlib.gunzipSync(fs.readFileSync(peerFile(file))));
  if(data.digest!==digest(file)) throw Error('同级比较数据与车型库版本不一致，请运行 node lib/series-peers.js');
  return new Map(data.groups);
}

if(require.main===module) console.log(buildPeers());
module.exports={sample,compare,buildPeers,loadPeers};
