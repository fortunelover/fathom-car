'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const {createChinaCatalog}=require('../lib/china-catalog');
const {seriesHistory}=require('../lib/series-history');
const catalog=createChinaCatalog();
const yearFor=(row,year)=>seriesHistory(row).years.find(y=>y.year===year);

test('小米 SU7 按年款而非价格或上牌日期排序，同一标准下的续航、动力和差价可回查到原车款',()=>{
  const row=catalog.detail('cn-6962');
  const before=JSON.stringify(row.trims);
  const {years}=seriesHistory(row);
  const y=years.find(r=>r.year===2026);
  assert.deepEqual(years.map(r=>r.year),[...row.years].sort((a,b)=>b-a));
  assert.equal(y.price,'21.99–30.39 万元');
  assert.match(y.changes.join(' '),/CLTC 纯电续航.*2024 款 700–830 km → 720–902 km/);
  assert.equal(y.pick,y.upgrade.from);
  assert.match(row.trims[y.upgrade.from].title,/标准版/);
  assert.match(row.trims[y.upgrade.to].title,/Pro/);
  assert.equal(y.upgrade.delta,'+3 万元');
  assert.ok(y.upgrade.gains.includes('电池能量 73 → 96.3 kWh'));
  assert.match(y.upgrade.summary,/多 182 km/);
  assert.match(y.upgrade.summary,/0\.42 秒/);
  assert.equal(JSON.stringify(row.trims),before);
});

test('宝马 Z4 年款缺配置时保留款名，跳过空年比较，区分动力与实测结论',()=>{
  const row=catalog.detail('cn-161');
  const y=yearFor(row,2013);
  assert.match(row.trims[y.upgrade.from].title,/20i/);
  assert.match(row.trims[y.upgrade.to].title,/28i/);
  assert.ok(y.upgrade.gains.includes('最大功率 135 → 180 kW'));
  assert.match(y.upgrade.summary,/45 kW/);
  assert.equal(y.upgrade.delta,'+8.8 万元');
  const gap=yearFor(row,2020);
  assert.equal(gap.configured,0);
  assert.equal(gap.price,'');
  assert.equal(gap.upgrade,null);
  assert.match(gap.summary,/银霜限量版/);
  assert.deepEqual(gap.changes,[]);
  const next=yearFor(row,2022);
  assert.ok(next.changes.every(s=>s.includes('2019 款')));
});

test('汉兰达的上市月份与车型年份分开展示，低价七座对照五座，缺年份不推断上市时间',()=>{
  const row=catalog.detail('cn-771');
  const y=yearFor(row,2026);
  assert.match(y.summary,/2025 年 9 月/);
  assert.equal(y.upgrade.delta,'+0.8 万元');
  assert.ok(y.upgrade.gains.includes('座位数 5 → 7 座'));
  assert.match(y.upgrade.summary,/2 个座位/);
  assert.deepEqual(seriesHistory({trims:[{year:null,title:'2009 款',specs:{'上市时间':'2009.01'}}]}),{years:[]});
  assert.deepEqual(seriesHistory({trims:[]}),{years:[]});
});

test('来源价缺失、相同或区间重叠时不计算精确差价，同款缺项不推断配置增减',()=>{
  const trim=(price,specs)=>({year:2021,hasSpecs:true,title:'2021款 甲',specs:{'厂商指导价(元)':price,...specs}});
  const trims=[trim('9.98万~10.38万',{'倒车视频影像':'-'}),trim('10.98万',{'倒车视频影像':'●'}),
    trim('暂无报价',{'倒车视频影像':'-'}),trim('10.98万',{'倒车视频影像':'-'}),trim('11.98万',{'空气悬架':'●'})];
  const y=yearFor({trims},2021);
  assert.equal(y.pick,1);
  assert.equal(y.price,'9.98–11.98 万元');
  assert.equal(y.upgrade,null);
  assert.match(y.summary,/仅 4 款有指导价/);
});

test('同年纯电续航按工况分别对照，选配转标配需两边都有明确证据',()=>{
  const base={year:2022,title:'2022款 标准版',hasSpecs:true,specs:{'厂商指导价(元)':'9.99万','全景摄像头':'○','WLTC纯电续航里程(km)':'400'}};
  const next={year:2022,title:'2022款 升级版',hasSpecs:true,specs:{'厂商指导价(元)':'11.49万','全景摄像头':'●','CLTC纯电续航里程(km)':'500'}};
  const y=yearFor({trims:[next,base]},2022);
  assert.deepEqual(y.upgrade.gains,['全景摄像头由选配转为标配']);
  assert.equal(y.upgrade.delta,'+1.5 万元');
  assert.doesNotMatch(y.upgrade.summary,/100 km/);
});
