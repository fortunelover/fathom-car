'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { catalog } = require('../plugins/guazi/catalog');
const { pageCache } = require('../plugins/guazi/pages');
const { covers } = require('../lib/covers');

function listing(id, title) {
  return '<div class="car-item"><a href="/car-detail/c'+id+'.html">'+
    '<div class="car-item-info-title">'+title+'</div>'+
    '<div class="car-item-info-desc">2022年 | 5.6万公里 | 深圳</div></a></div>';
}
const pages = {
  '/sz/':'<a href="/sz/toyota/">丰田</a><a href="/sz/honda/">本田</a>'+listing(1,'本田 雅阁'),
  '/sz/toyota/':'<a href="/sz/toyota/han/">汉兰达</a><a href="/sz/toyota/import/">汉兰达(进口)</a>'+
    '<a href="/sz/toyota/chr/">丰田C-HR</a>'+listing(2,'丰田 雷凌'),
  '/sz/toyota/han/':listing(3,'丰田 汉兰达 2021款 2.0T 四驱')+listing(3,'丰田 汉兰达 2021款 2.0T 四驱')+
    listing(4,'汉兰达 2018款 2.0T 两驱')+listing(5,'丰田 汉兰达 2023款 2.5L')+
    listing(6,'丰田 凯美瑞 2021款 2.0T')+listing(7,'丰田 汉兰达(进口) 2019款 2.0T')+
    listing(8,'本田 雅阁 2021款 2.0T'),
  '/sz/toyota/import/':listing(7,'丰田 汉兰达(进口) 2019款 2.0T'),
  '/sz/toyota/chr/':listing(9,'丰田C-HR 2019款 2.0L'),
};
async function search(q) {
  const calls=[];
  const result=await catalog({
    city:'sz',query:new URLSearchParams({q}),cache:pageCache(),
    request:async url=>{
      const key=new URL(url).pathname;
      calls.push(key);
      return pages[key];
    },
  });
  return {...result,calls,ids:result.items.map(it=>it.url.split('/').pop())};
}

test('车系前缀选页一致，配置词全部命中，排除重复挂牌和其他车系推荐',async()=>{
  for (const q of ['汉兰达 2.0T','丰田 汉兰达 2.0T','汉兰达2.0t','丰田汉兰达２.０Ｔ']) {
    const result=await search(q);
    assert.deepEqual(result.calls,['/sz/','/sz/toyota/','/sz/toyota/han/'],q);
    assert.deepEqual(result.ids,['c3.html','c4.html'],q);
    assert.equal(result.sampled,6);
  }
  assert.deepEqual((await search('汉兰达 2.0T 四驱')).ids,['c3.html']);
  assert.deepEqual((await search('丰田 汉兰达 3.5L')).ids,[]);
});

test('优先选中完整的长车系名，兼容中英文括号及自带品牌的车系标签',async()=>{
  assert.deepEqual((await search('汉兰达（进口）2.0T')).ids,['c7.html']);
  assert.deepEqual((await search('丰田 C-HR 2.0L')).ids,['c9.html']);
  assert.deepEqual((await search('C-HR 2.0L')).ids,['c9.html']);
});

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
const plugin={id:'guazi',coverHosts:['image.example.test']};
const url='https://image.example.test/car.png';
function setup(t) {
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'fathom-covers-'));
  t.after(()=>{
    for (const name of fs.readdirSync(directory)) fs.unlinkSync(path.join(directory,name));
    fs.rmdirSync(directory);
  });
  const fake={status:200,headers:{'content-type':'image/png; charset=binary'},body:png};
  const calls=[];
  const restart=()=>covers({
    directory, pluginById:()=>plugin, pluginEnabled:()=>true,findSaved:()=>null,
    makeFetcher:()=>async (src,options)=>{calls.push({src,options});return fake;},
  });
  return {directory,calls,fake,restart};
}
function register(service,src=url) {
  const result=service.register(plugin,{media:[{url:src}]});
  return result.media[0].preview?.split('/').pop();
}
async function get(service,key) {
  const res={writeHead(status,headers){this.status=status;this.headers=headers;},end(body){this.body=body;}};
  await service.serve(res,key);
  return res;
}

test('封面请求合并，重启后须重新登记才能命中磁盘，异常或过期时重新下载',async t=>{
  const {directory,calls,restart}=setup(t);
  const initial=restart(),key=register(initial);
  const results=await Promise.all([get(initial,key),get(initial,key)]);
  for (const r of results) {
    assert.equal(r.status,200);
    assert.equal(r.headers['Content-Type'],'image/png');
    assert.deepEqual(r.body,png);
  }
  assert.equal(calls.length,1);
  assert.equal(calls[0].src,url);
  assert.equal(calls[0].options.redirects,0);
  const after=restart();
  assert.equal((await get(after,key)).status,404);
  assert.deepEqual((await get(after,register(after))).body,png);
  assert.equal(calls.length,1);
  const file=path.join(directory,key);
  fs.writeFileSync(file,'image/png\n<html>');
  const repair=restart();
  assert.deepEqual((await get(repair,register(repair))).body,png);
  assert.equal(calls.length,2);
  const expired=new Date(Date.now()-15*86400000);
  fs.utimesSync(file,expired,expired);
  const refresh=restart();
  assert.deepEqual((await get(refresh,register(refresh))).body,png);
  assert.equal(calls.length,3);
});

test('非来源图片不登记，错误内容、错误类型和空响应不进入缓存',async t=>{
  const {directory,calls,fake,restart}=setup(t);
  const service=restart();
  for (const bad of ['https://other.example.test/x','http://image.example.test/x','invalid']) {
    assert.equal(register(service,bad),undefined);
  }
  assert.equal((await get(service,'0'.repeat(32))).status,404);
  assert.equal(calls.length,0);
  const key=register(service);
  for (const [type,body] of [['image/png',Buffer.from('<html>')],['text/html',png],['image/jpeg',png],['image/png',Buffer.alloc(0)]]) {
    fake.headers['content-type']=type;
    fake.body=body;
    assert.equal((await get(service,key)).status,502);
  }
  assert.equal(calls.length,4);
  assert.deepEqual(fs.readdirSync(directory),[]);
});
