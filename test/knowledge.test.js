'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const {readStories,validateStory} = require('../lib/knowledge');
const {matchModel,normalizeModelFilter} = require('../lib/model-matching');
const {createModelCatalog} = require('../lib/model-catalog');

const library = readStories();
const archive = id => library.get(id);
function filter(id,variant='') {
  const {brand,model,code,from,to}=archive(id);
  return {brand,model,from,to,variant,generation:code,storyId:id};
}

test('每篇精选档案都带有可用的本地照片、明确归属和分条出处',()=>{
  const all=library.search();
  for (const id of ['e89','g29','x5','highlander','levin']) assert.ok(archive(id),id);
  assert.equal(archive('../e89'),null);
  for (const {id} of all) {
    const story=archive(id);
    assert.ok(story.photos.length>0,id);
    for(const pic of story.photos) {
      const bytes=fs.readFileSync(path.join(__dirname,'../frontend/public',pic.src));
      assert.ok(bytes.length>8192,pic.src);
      if (/\.jpe?g$/i.test(pic.src)) assert.equal(bytes.readUInt16BE(0),0xffd8,pic.src);
    }
    assert.ok(story.variants.length>=2);
    assert.ok(story.history.length>=3 && story.reviews.length>=2 && story.ownership.length>=3);
    for(const v of story.variants) {
      const f=filter(id,v.id);
      assert.deepEqual(normalizeModelFilter(f),f);
      assert.ok(v.specYear >= f.from && v.specYear <= f.to,v.id);
    }
  }
  const e89=structuredClone(archive('e89'));
  e89.reviews[0].sources=['missing'];
  assert.throws(()=>validateStory(e89),/sources/);
  const levin=structuredClone(archive('levin'));
  levin.photos[0].src='/atlas/levin/../hidden.jpg';
  assert.throws(()=>validateStory(levin),/photo/);
  assert.throws(()=>normalizeModelFilter({...filter('e89'),storyId:'../escape'}));
});

test('专题检索定位到正确的专题、尾标、年款及段落',()=>{
  assert.deepEqual(library.search('宝马Z4').map(s=>s.id),['e89','g29']);
  assert.equal(library.search('E89 35is')[0].hit.variant,'35is');
  assert.equal(library.search('E89 35i')[0].hit.variant,'35i');
  assert.equal(library.search('E89 N52 35i').length,0);
  assert.equal(library.search('雷凌 185T')[0].hit.variant,'185t');
  assert.equal(library.search('雷凌','BMW').length,0);
  assert.equal(library.search('E89 蓝牙')[0].hit.topic,'ownership');
  assert.equal(library.search('丰田汉兰达')[0].id,'highlander');
  const hit=library.search('2010 30i 领先型')[0].hit;
  assert.equal(hit.variant,'30i');
  assert.equal(archive('e89').variants.find(v=>v.id===hit.variant).trims[hit.index].year,2010);
});

test('本地匹配与从车源反查专题一致，待核实、淘汰和下架记录不计入首页',()=>{
  const list=[
    {title:'丰田 雷凌 2022款 185T CVT运动版'},
    {title:'丰田 雷凌 2022款 TNGA 1.5L CVT进取版'},
    {title:'丰田 雷凌 2023款 智能电混双擎 1.8L 运动版'},
  ];
  assert.deepEqual(list.map(item=>library.recommend(item)[0].variant),['185t','15l','hev']);
  assert.deepEqual(library.recommend({title:'丰田 雷凌 2023款 185T 双擎'}),[]);
  assert.equal(library.recommend(list[0])[0].trim.priceWan,13.58);
  assert.equal(library.recommend({title:'丰田 雷凌 2022款 185T'})[0].trim,null);
  assert.equal(library.recommend({title:'宝马 Z4 2009款 sDrive30i 锋尚型'})[0].trim.year,2009);
  const counts=library.index([...list,{...list[0],rejected:true},{...list[1],status:'unavailable'},{title:'丰田 雷凌',registrationYear:2022}]);
  assert.equal(counts.find(s=>s.id==='levin').count,3);
  assert.deepEqual(library.recommend({title:'宝马 X5（平行进口） xDrive35i',registrationYear:2016}),[]);
  assert.equal(library.recommend({title:'宝马 X5 2016款 xDrive35i'})[0].variant,'35i');
  assert.equal(library.recommend({title:'宝马 Z4 2019款 M40i M运动性能版'})[0].variant,'m40i');
  assert.equal(library.recommend({title:'宝马 Z4 2019款 sDrive25i M运动套装'})[0].variant,'25i');
  assert.equal(library.recommend({title:'宝马 Z4 2009款 sDrive30i 锋尚型'})[0].id,'e89');
});

test('汉兰达过渡年份分清两代车型，排量与年款矛盾时不作为同款',()=>{
  const decide=(title,v)=>matchModel({title},filter('highlander',v)).status;
  assert.equal(decide('丰田 汉兰达 2021款 2.0T 四驱豪华版','2t'),'match');
  assert.equal(decide('丰田 汉兰达 2021款 2.5L 双擎','2t'),'exclude');
  assert.equal(decide('丰田 汉兰达 2021款 四驱豪华版'),'review');
  assert.equal(decide('丰田 汉兰达 2015款 3.5L V6','35v6'),'match');
  assert.equal(decide('丰田 汉兰达 2018款 3.5L V6','35v6'),'review');
  assert.equal(decide('丰田 汉兰达 2012款 3.5L V6'),'exclude');
  assert.equal(decide('丰田 汉兰达 2018款 2.0T','35v6'),'exclude');
});

test('车系沿革只合并同一厂牌同一车系，保留同年不同车身，缺参数不填零',()=>{
  const c=createModelCatalog();
  for (const q of ['Z4','汉兰达','Mazda MX-5','Porsche 911','BMW X5']) {
    const first=c.search({q}).items[0];
    const {family}=c.detail(first.id);
    assert.ok(family.length>1,q);
    assert.ok(family.every(r=>r.brand===first.brand && r.name===first.name));
    assert.ok(family.every((r,i)=>!i||r.from>=family[i-1].from));
    assert.ok(family.every(r=>r.minHp==null||r.maxHp>=r.minHp));
    if (q==='Z4') assert.equal(family.length,8);
  }
  const cx = c.related({title:'马自达 CX-5 2024款',brand:'马自达',series:'马自达 CX-5'});
  assert.equal(cx.length,1);
  assert.equal(cx[0].name,'CX-5');
  assert.equal(c.related({title:'马自达 CX-5',brand:'马自达',series:'马自达 CX-5',registrationYear:2024}).length,0);
  const missing=c.search({q:'M5',brand:'AITO'}).items[0];
  assert.equal(c.detail(missing.id).family[0].minHp,null);
});

test('一篇损坏的专题可隔离，其他车系和私人车库仍可使用',t=>{
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'fathom-library-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  fs.writeFileSync(path.join(dir,'e89.json'),JSON.stringify(archive('e89')));
  fs.writeFileSync(path.join(dir,'broken.json'),'{');
  assert.throws(()=>readStories(dir));
  const bad=[];
  const good=readStories(dir,(name)=>bad.push(name));
  assert.deepEqual(bad,['broken.json']);
  assert.equal(good.get('e89').name,'BMW Z4');
});
