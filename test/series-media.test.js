'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const os=require('node:os');
const fs=require('node:fs');
const path=require('node:path');
const {createSeriesMedia,parseSeries,parseDrives}=require('../lib/series-media');

const origin='https://www.autohome.com.cn/161/';
const photo='https://car2.autoimg.cn/cardfs/product/g28/M0A/autohomecar__QalI647.jpg';
const cover='https://car3.autoimg.cn/cardfs/series/g28/M06/400x300_autohomecar__Y147.png';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRykAAAAASUVORK5CYII=','base64');

function series(changes={}) {
  const seriesBaseInfo={
    id:161,name:'宝马Z4',logo:photo,pngLogo:cover,
    brandLogo:'https://car3.autoimg.cn/cardfs/series/brand.png',
    minPrice:488800,maxPrice:928000,fctName:'宝马(进口)',levelName:'跑车',
    yearlist:[{yearname:'2023款'},{yearname:'720km'},{yearname:'2009款'},{yearname:'2009款'}],
    ...changes
  };
  const kouBeiData={average:4.4,seriesScoreList:[{typeName:'空间',score:3.1},{typeName:'续航',score:0}]};
  const doc={query:{seriesid:'161'},props:{pageProps:{seriesId:161,seriesBaseInfo,kouBeiData}}};
  return '<script>alert(1)</script><script id="__NEXT_DATA__" type="application/json">'+JSON.stringify(doc)+'</script>';
}

function drive(title='宝马 Z4 试驾') {
  return '<dd class="current"><a href="//www.autohome.com.cn/161/3/0-0-1-0/">评测</a></dd>'+
    '<li><h3><a href="/drive/202401/100.html">多车横评</a></h3></li>'+
    '<li><h3><a href="/drive/202009/123.html">'+title+'</a></h3><span>2020-09-10</span></li>'+
    '<li><h3><a href="/drive/202009/123.html">重复</a></h3></li>'+
    '<li><h3><a href="https://example.org/drive/202009/123.html">无效</a></h3></li>';
}

function setup(t) {
  const base=fs.realpathSync(os.tmpdir());
  const dir=fs.mkdtempSync(path.join(base,'fathom-media-'));
  t.after(()=>{
    assert.equal(path.dirname(fs.realpathSync(dir)),base);
    fs.rmSync(dir,{recursive:true,force:true});
  });
  return dir;
}
function response(content,type='text/html') {
  return new Response(content,{headers:{'Content-Type':type}});
}
// GBK labels. Keep all other mock content in the common ASCII subset.
const archive=Buffer.concat([Buffer.from('<dd class="current"><a href="//www.autohome.com.cn/161/3/0-0-1-0/">'),
  Buffer.from('c6c0b2e2','hex'),Buffer.from('</a></dd><li><h3><a href="/drive/201005/123.html">Z4</a></h3></li>')]);

test('实车照片只取对应车系，拒绝品牌标识、站外图片和跨车系数据',()=>{
  const r=parseSeries(series(),'161');
  assert.deepEqual(r.photos,[photo,cover]);
  assert.deepEqual(r.dimensions,[{name:'空间',score:3.1}]);
  assert.equal(r.facts.find(f=>f.label==='原站年款').value,'2009–2023 年，收录 2 个年款');
  assert.equal(r.facts.find(f=>f.label==='原站指导价').value,'48.88–92.80 万元');
  assert.equal(r.facts.find(f=>f.label==='原站续航分组').value,'720km');
  assert.throws(()=>parseSeries(series({id:771}),'161'),/不一致/);
  assert.throws(()=>parseSeries(series(),'771'),/不一致/);
  assert.throws(()=>parseSeries('<html>暂无数据</html>','161'));
  const missing=parseSeries(series({logo:photo.replace('cn/','cn.example.org/'),pngLogo:'http://localhost/',minPrice:0}),'161');
  assert.deepEqual(missing.photos,[]);
  assert.ok(!missing.facts.some(f=>f.label==='原站指导价'));
});

test('试驾专栏核对当前车系及类别，去重并优先保留同名车型文章',()=>{
  const rows=parseDrives(drive(),'161','宝马Z4');
  assert.equal(rows.length,2);
  assert.deepEqual(rows[0],{kind:'试驾评测',title:'宝马 Z4 试驾',date:'2020-09-10',url:'https://www.autohome.com.cn/drive/202009/123.html'});
  assert.throws(()=>parseDrives(drive(),'771','汉兰达'),/不匹配/);
  assert.throws(()=>parseDrives(drive().replace('评测','车闻'),'161','宝马Z4'),/不匹配/);
});

test('同一车系并发合并，封面按需下载，错误响应回退备用图，进程重启可离线查看',async t=>{
  const dir=setup(t);
  const calls=[];
  const load=createSeriesMedia({dir,fetchImpl:async(url,options)=>{
    calls.push(url);
    assert.equal(options.redirect,'error');
    if(url===origin) return response(series());
    if(url===origin+'3/0-0-1-0/') return response(archive,'text/html; charset=gb2312');
    if(url===photo) return response('<html>missing image</html>','image/jpeg');
    if(url===cover) return response(png,'image/png');
    throw Error('不应访问该 URL');
  }});
  const [a,b]=await Promise.all([load('cn-161'),load('cn-161')]);
  assert.deepEqual(a,b);
  assert.equal(a.photo,'/api/atlas/china/cn-161/photo');
  assert.equal(a.articles[0]?.title,'Z4');
  assert.equal(a.stale,false);
  assert.equal(calls.length,2);
  const [one,two]=await Promise.all([load.photo('cn-161'),load.photo('cn-161')]);
  assert.deepEqual(one,two);
  assert.deepEqual(one,{type:'image/png',bytes:png});
  assert.deepEqual(calls,[origin,origin+'3/0-0-1-0/',photo,cover]);
  let requests=0;
  const offline=createSeriesMedia({dir,fetchImpl:async()=>{requests++;throw Error('offline')}});
  assert.deepEqual(await offline('cn-161'),a);
  assert.deepEqual(await offline.photo('cn-161'),one);
  assert.equal(requests,0);
  const previous=createSeriesMedia({dir,fetchImpl:async()=>{throw Error('offline')},now:()=>Date.now()+2*86400000});
  const older=await previous('cn-161');
  assert.equal(older.stale,true);
  assert.deepEqual(older.articles,a.articles);
  assert.equal(older.asOf,a.asOf);
  assert.deepEqual(await previous.photo('cn-161'),one);
});

test('无效 ID 在本地拒绝，网络异常短暂退避，评测缺失仍可显示车系信息',async()=>{
  let calls=0;
  const offline=createSeriesMedia({fetchImpl:async()=>{calls++;throw Error('offline')}});
  for(const id of ['../cn-161','cn-0','cn-161/','cn-00161',null]) await assert.rejects(()=>offline(id),/无效/);
  assert.equal(calls,0);
  assert.equal((await offline('cn-161')).photo,null);
  assert.equal(await offline.photo('cn-161'),null);
  assert.equal(calls,1);
  const partial=createSeriesMedia({fetchImpl:async url=>response(url===origin?series():'<html>unavailable</html>')});
  const result=await partial('cn-161');
  assert.deepEqual(result.articles,[]);
  assert.ok(result.facts.length>0);
  assert.equal(result.stale,true);
});
