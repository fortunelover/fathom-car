'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {createSeriesSupplement,parseSeriesSupplement}=require('../lib/series-supplement');

function fixture(seriesid=123,extra={}) {
  const cell=(name,a,b,id=1)=>({name,id,valueitems:[
    {specid:2,value:b},{specid:1,value:a},{specid:3,value:'其他车款'},
  ]});
  const paramtypeitems=[
    {name:'基本参数',paramitems:[
      cell('车型名称','样例 2024款 混动版',"<span class='placeholder'></span> 2023款 运动版",-1),
      cell('厂商指导价(元)','16.80万',"19.8<span>未知</span>"),
      cell('最大功率(kW)','131','200'),cell('车身结构','5门5座SUV','3门2座跑车'),
      cell('变速箱','E-CVT','8挡自动'),cell('轴距(mm)','2760','2430'),
      cell('能源类型','油电混合','汽油'),cell('最大扭矩(N·m)','220','-'),
      cell('<i>不完整的标签</i>','屏蔽','屏蔽'),cell('混淆','甲','乙'),cell('混淆','丙','丁'),
    ]},
    {name:'发动机',paramitems:[cell('最大功率(kW)','113','200')]},
  ];
  const result={seriesid,specid:0,speclist:[{specid:1},{specid:2}],paramtypeitems,...extra};
  return '<script>var config = '+JSON.stringify({returncode:0,result})+';</script><script>throw Error("must never execute")</script>';
}
const res=html=>new Response(html,{headers:{'content-type':'text/html;charset=UTF-8'}});

test('公开参数样本按车系和车型编号对齐，保留完整明文，舍弃不完整的参数和冲突值',()=>{
  const info=parseSeriesSupplement('cn-123',fixture());
  const [first,next]=info.trims;
  assert.equal(info.trims.length,2);
  assert.equal(first.title,'样例 2024款 混动版');
  assert.equal(first.year,2024);
  assert.equal(first.specs['最大功率(kW)'],'131');
  assert.equal(first.specs['发动机最大功率(kW)'],'113');
  assert.equal(next.title,'2023款 · 配置样本 #2');
  assert.equal(next.source,'online');
  assert.equal(next.hasSpecs,true);
  assert.equal(next.specs['厂商指导价(元)'],undefined);
  assert.equal(next.specs['最大功率(kW)'],'200');
  assert.equal(next.specs['最大扭矩(N·m)'],undefined);
  assert.doesNotMatch(JSON.stringify(info),/placeholder|混淆|屏蔽|运动版|其他车款|script/);
});

test('拒绝不匹配车系、非系列页、缺资料页与非 JSON 脚本',()=>{
  for (const page of [fixture(100),fixture(123,{specid:1}),fixture(123,{speclist:[]}),
    '<html>暂无资料</html>', '<script>var config = {seriesid:123, result:untrusted()};</script>']) {
    assert.throws(()=>parseSeriesSupplement('cn-123',page));
  }
});

test('同车系并发只请求一次，重开缓存可读，失败短期标旧，过期清空',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'fathom-sample-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const start=Date.UTC(2026,11,1);
  let now=start, calls=0;
  const options={dir,interval:0,now:()=>now,request:async(url,init)=>{
    assert.equal(url,'https://car.autohome.com.cn/config/series/123.html');
    assert.equal(init.redirect,'error');
    assert.ok(init.signal instanceof AbortSignal);
    if (++calls>1) throw Error('private message');
    return res(fixture());
  }};
  const read=createSeriesSupplement(options);
  for (const bad of [null,'cn-01','cn-0','cn-1/../','cn-123&x','https://invalid.test']) await assert.rejects(read(bad));
  assert.equal(calls,0);
  const [a,b]=await Promise.all([read('cn-123'),read('cn-123')]);
  assert.equal(a.trims.length,2);
  assert.deepEqual(a,b);
  const reopened=createSeriesSupplement(options);
  assert.deepEqual(await reopened('cn-123'),a);
  assert.equal(calls,1);
  now+=86400000;
  assert.deepEqual(await reopened('cn-123'),{...a,stale:true});
  assert.equal(calls,2);
  now=start+7*86400000;
  assert.deepEqual(await reopened('cn-123'),{url:a.url,asOf:'',stale:false,trims:[]});
});

test('非正常响应、格式错误、超长或跨系页面不作为配置证据',async()=>{
  for(const response of [new Response(fixture(),{status:403}),new Response(fixture()),
    res('x'.repeat(3200000)+fixture()),res(fixture(124))]) {
    const read=createSeriesSupplement({request:async()=>response});
    assert.deepEqual((await read('cn-123')).trims,[]);
  }
});

test('不同车系限制同时执行数量和等候长度，超出时保留原站入口',async()=>{
  let active=0,peak=0,calls=0;
  const read=createSeriesSupplement({interval:0,request:async url=>{
    active++;calls++;
    peak=Math.max(active,peak);
    await new Promise(resolve=>setImmediate(resolve));
    active--;
    return res(fixture(Number(url.match(/(\d+)\.html$/)[1])));
  }});
  const rows=await Promise.all([1,2,3,4,5].map(n=>read('cn-'+n)));
  assert.equal(peak,1);
  assert.equal(calls,4);
  assert.equal(rows.filter(r=>r.trims.length).length,4);
  assert.equal((await read('cn-5')).trims.length,2);
});
