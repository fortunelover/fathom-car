'use strict';

// Compare catalogued model years, not first registration dates or presumed
// generations. Every pick indexes the original trims array, never a sorted copy.
const usable = v => v != null && !/^(?:[-—–/]+|暂无.*|未知|无报价|待定|未公布|未提供|无数据|null|nan)?$/i.test(String(v).trim());
const numeric = v => /^\d+(?:\.\d+)?$/.test(String(v)) && +v > 0 ? +v : null;
const unique = a => [...new Set(a.filter(usable))];
const interval = (lo, hi) => lo===hi ? String(lo) : lo+'–'+hi;
const join = (a, n=3) => a.slice(0,n).join('、')+(a.length>n?'等':'');
const trimName = t => t.title.replace(/^.*?(?:19|20)\d\d\s*款\s*/, '') || t.title;
const seats = s => numeric(s['座位数(个)']) || numeric(s['车身结构']?.match(/(?:门|^)(\d+)座/)?.[1]);
const difference = (x,y,key) => {
  const a=numeric(x[key]), b=numeric(y[key]);
  return a && b ? Number((b-a).toFixed(4)) : null;
};

// Only a single explicit MSRP is suitable for computing a price delta.
// Ranges may still contribute to the published price envelope for the year.
function guide(s) {
  const match = String(s['厂商指导价(元)']||'').trim().match(/^(\d+(?:\.\d+)?)万(?:元)?(?:\s*[~～—-]\s*(\d+(?:\.\d+)?)万(?:元)?)?$/);
  if (!match) return null;
  const low=+match[1], high=+(match[2]||match[1]);
  return low>0 && high>=low ? [low,high] : null;
}

const metrics = [
  ['CLTC纯电续航里程(km)','CLTC 纯电续航','km'],
  ['WLTC纯电续航里程(km)','WLTC 纯电续航','km'],
  ['NEDC纯电续航里程(km)','NEDC 纯电续航','km'],
  ['电池能量(kWh)','电池能量','kWh'],
  ['最大功率(kW)','最大功率','kW'],
  ['最大扭矩(N·m)','最大扭矩','N·m'],
  ['官方0-100km/h加速(s)','官方零百加速用时','秒'],
  ['轴距(mm)','轴距','mm'],
  ['长度(mm)','车长','mm'],
];
const preferred = [
  '主动刹车/主动安全系统','倒车视频影像','全景摄像头','自适应巡航','车道保持辅助系统','并线辅助',
  '后排独立空调','后座出风口','温度分区控制','座椅加热','腰部支撑调节','电动后备厢','空气悬架',
  'HUD抬头数字显示','后视镜加热','后视镜电动折叠','定速巡航','无钥匙进入系统','无钥匙启动系统'
];

function compare(a,b) {
  const x=a.specs, y=b.specs;
  const differences=[];
  const change=(label,before,after,unit='')=>{
    if (usable(before) && usable(after) && before!==after) {
      differences.push(label+' '+before+' → '+after+(unit?' '+unit:''));
    }
  };
  change('座位数',seats(x),seats(y),'座');
  for (const k of ['能源类型','驱动方式','驱动电机数']) change(k,x[k],y[k]);
  for (const [key,label,unit] of metrics) change(label,numeric(x[key]),numeric(y[key]),unit);
  for (const k of ['发动机','变速箱']) change(k,x[k],y[k]);
  if (seats(x)===seats(y)) change('车身结构',x['车身结构'],y['车身结构']);

  const adds=[],losses=[];
  for (const k of new Set([...preferred,...Object.keys(y)])) {
    if (y[k]==='●' && (x[k]==='○'||x[k]==='-')) adds.push(k+(x[k]==='○'?'由选配转为标配':'列为标配'));
    if (x[k]==='●' && (y[k]==='○'||y[k]==='-')) losses.push(k+(y[k]==='○'?'改为选配':'未列为标配'));
  }
  if (!differences.length && !adds.length) return null;
  const selected=[...adds.slice(0,2),...losses.slice(0,1)];
  const gains=[...differences.slice(0,5-selected.length),...selected];
  const delta='+'+Number((b.cost-a.cost).toFixed(4))+' 万元';
  const range=metrics.slice(0,3).find(([k])=>difference(x,y,k));
  const power=difference(x,y,'最大功率(kW)');
  const acceleration=difference(x,y,'官方0-100km/h加速(s)');
  let summary;
  if (seats(x) && seats(y) && seats(x)!==seats(y)) {
    summary=seats(y)>seats(x)
      ? '差价对应多出的 '+(seats(y)-seats(x))+' 个座位。常坐人数不超过 '+seats(x)+' 人，可优先看低价款。'
      : '高价款少了 '+(seats(x)-seats(y))+' 个座位，先确认常坐人数是否超过 '+seats(y)+' 人。';
  } else if (usable(x['能源类型']) && usable(y['能源类型']) && x['能源类型']!==y['能源类型']) {
    summary='这笔差价还涉及从'+x['能源类型']+'改选'+y['能源类型']+'。先看日常补能条件和年里程。';
  } else if (range && gains.some(v=>v.includes('纯电续航'))) {
    const km=difference(x,y,range[0]);
    summary='高价款的 '+range[1]+(km>0?'多 ':'少 ')+Math.abs(km)+' km。';
    if (power>0 && km<0) summary+='最大功率多 '+power+' kW，长途需求优先时别只看动力。';
    else if (acceleration>0 && km>0) summary+='官方零百加速用时也多了 '+acceleration+' 秒，适合更看重续航的人。';
    else summary+='可对照日常往返里程选择，标称值与实际路程会有差别。';
  } else if (power && gains.some(v=>v.includes('最大功率'))) {
    summary='高价款的最大功率'+(power>0?'多 ':'少 ')+Math.abs(power)+' kW。';
    if (acceleration) summary+='官方零百加速用时'+(acceleration>0?'增加 ':'缩短 ')+Math.abs(acceleration)+' 秒。';
    summary+='通勤为主可先试低价款。';
  } else if (adds.length) {
    summary='如果常用'+join(adds.slice(0,2).map(v=>v.replace(/由选配转为标配|列为标配$/,'')))+'，可重点看高价款。看二手车时还要核对实车配置。';
  } else {
    summary='两款的机械或车身规格不同。先确认用途，再对照同车况的二手报价。';
  }
  return {from:a.index,to:b.index,delta,gains,summary};
}

function yearProfile(year,rows,previous) {
  const configured=rows.filter(r=>r.hasSpecs);
  const values=key=>unique(configured.map(r=>r.specs[key]));
  const limits=key=>{
    const nums=values(key).map(numeric).filter(Boolean);
    return nums.length ? interval(Math.min(...nums),Math.max(...nums)) : '';
  };
  const bands=configured.map(r=>r.band).filter(Boolean);
  const price=bands.length ? interval(Math.min(...bands.map(b=>b[0])),Math.max(...bands.map(b=>b[1])))+' 万元' : '';
  const priced=configured.filter(r=>r.cost).sort((a,b)=>a.cost-b.cost);
  const pick=(priced[0]||configured[0]||rows[0]).index;
  let upgrade=null;
  // Start from the lowest priced trim. Skip cosmetic grades when no
  // equipment or mechanical difference is actually documented.
  for (const target of priced.slice(1)) {
    if (target.cost>priced[0].cost && (upgrade=compare(priced[0],target))) break;
  }

  const labels=[], notes=[], changes=[];
  const energies=values('能源类型'), engines=values('发动机型号'), gearboxes=values('变速箱');
  const seatsFound=unique(configured.map(r=>seats(r.specs))).sort((a,b)=>a-b);
  const power=limits('最大功率(kW)');
  if (energies.length) labels.push(join(energies));
  if (power) labels.push(power+' kW');
  if (seatsFound.length) labels.push(join(seatsFound)+' 座');
  const motors=values('驱动电机数');
  if (motors.length) labels.push(join(motors));
  const dates=values('上市时间').filter(v=>/^\d{4}\.(?:0[1-9]|1[0-2])$/.test(v)).sort();
  if (dates.length) notes.push('记录中最早的上市时间为 '+dates[0].replace(/\.0?/,' 年 ')+' 月。');
  if (!configured.length) {
    const samples=rows.map(trimName);
    notes.push('收录了 '+join(samples,2)+(samples.length>2?'版本':'')+'，暂缺可核对的技术参数。');
  } else {
    const range=metrics.slice(0,3).find(([key])=>limits(key));
    if (range) notes.push(range[1]+'为 '+limits(range[0])+' km。');
    const descriptions=values('发动机').filter(v=>!/^纯电动|^燃料电池/.test(v));
    if (descriptions.length) notes.push('发动机有 '+join(descriptions,2)+'。');
    else if (engines.length) notes.push('发动机型号有 '+join(engines,2)+'。');
    if (gearboxes.length) notes.push('变速箱有 '+join(gearboxes,2)+'。');
    if (!descriptions.length && !engines.length && limits('电池能量(kWh)')) notes.push('电池能量为 '+limits('电池能量(kWh)')+' kWh。');
    if (!notes.length) notes.push('可从'+trimName(rows.find(r=>r.index===pick))+'的配置表开始核对。');
    if (bands.length<rows.length && bands.length) notes.push('仅 '+bands.length+' 款有指导价。');
  }

  const fields = [
    ['能源类型',energies],['发动机型号',engines],['变速箱',gearboxes],
    ...metrics.filter(([,label])=>!['最大扭矩','官方零百加速用时'].includes(label)).map(([k,label,unit])=>[label,limits(k)?[limits(k)+' '+unit]:[]]),
    ['车身结构',values('车身结构')],['驱动方式',values('驱动方式')]
  ];
  const snapshot=new Map();
  for (const [field,items] of fields) {
    if (!items.length) continue;
    const current=join([...items].sort());
    snapshot.set(field,current);
    const old=previous?.snapshot.get(field);
    if (old && old!==current && changes.length<4) {
      changes.push(field+' · '+previous.year+' 款 '+old+' → '+current);
    }
  }
  return {year,snapshot,entry:{year,count:rows.length,configured:configured.length,labels,price,summary:notes.join(''),changes,pick,upgrade}};
}

function seriesHistory(row) {
  const groups=new Map();
  row.trims.forEach((t,index)=>{
    if (!Number.isInteger(t.year) || t.year<1800 || t.year>2199) return;
    const band=t.hasSpecs ? guide(t.specs) : null;
    const cost=band && band[0]===band[1] ? band[0] : null;
    if (!groups.has(t.year)) groups.set(t.year,[]);
    groups.get(t.year).push({...t,index,band,cost});
  });
  const years=[];
  let previous;
  for (const [year,rows] of [...groups].sort(([a],[b])=>a-b)) {
    const profile=yearProfile(year,rows,previous);
    years.push(profile.entry);
    if (profile.entry.configured) previous=profile;
  }
  return {years:years.reverse()};
}

module.exports={seriesHistory};
