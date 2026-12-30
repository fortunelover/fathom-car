'use strict';

// Offline audit and Excel-friendly coverage sheet. Keep unverified series
// separate, and check every block against the quantities displayed in the UI.
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {createChinaCatalog}=require('../lib/china-catalog');

function report() {
  const catalog=createChinaCatalog();
  const {stats, total,pageSize}=catalog.search({scope:'all'});
  const rows=[], series=new Set(), seen=new Set();
  const status={priced:'有报价',stopped:'停售',record:'有记录',pending:'待核实'};
  let models=0, specs=0, domestic=0;
  for(let page=1; page<=Math.ceil(total/pageSize); page++) {
    for(const r of catalog.search({scope:'all',page}).items) {
      assert(!series.has(r.id));
      series.add(r.id);
      const {trims}=catalog.detail(r.id);
      assert.equal(trims.length,r.models);
      assert.equal(trims.filter(t=>t.hasSpecs).length,r.specs);
      for(const t of trims) {
        if(t.id) {
          assert(!seen.has(t.id),'跨车系重复车款编号 '+t.id);
          seen.add(t.id);
        }
        if(t.hasSpecs) assert(Object.keys(t.specs).length>=5);
        else assert.equal(Object.keys(t.specs).length,0);
      }
      if (r.status!=='pending') { models+=r.models; specs+=r.specs; domestic++; }
      rows.push([r.status==='pending'?'待核实':'国内目录',r.brand,r.maker,r.name,status[r.status],
        r.models,r.specs,r.models-r.specs,r.years.join(' / '),r.energy.join(' / '),r.guide,
        'http://127.0.0.1:13024/#model/'+r.id,'https://www.autohome.com.cn/'+r.id.slice(3)+'/']);
    }
  }
  assert.deepEqual([rows.length,domestic,models,specs],[stats.series+stats.pending,stats.series,stats.models,stats.specs]);
  rows.sort((a,b)=>(a[0]===b[0]?0:a[0]==='国内目录'?-1:1)||a[1].localeCompare(b[1],'zh')||a[3].localeCompare(b[3],'zh'));
  rows.unshift(['分类','品牌','厂商','车系','快照状态','车款记录','有参数','仅款名','收录年款','能源类型','车系指导价','本地详情','原站车系页']);
  const cell=v=>typeof v==='number'?String(v):'"'+v.replace(/^([=+@-])/,"'$1").replaceAll('"','""')+'"';
  fs.writeFileSync(path.join(__dirname,'../docs/国内车系覆盖.csv'),'\ufeff'+rows.map(r=>r.map(cell).join(',')).join('\r\n')+'\r\n');
  console.log('已核对',series.size,'个车系，国内目录',domestic,'个，车款记录',models,'条，有参数',specs,'条');
}
if(require.main===module) report();
