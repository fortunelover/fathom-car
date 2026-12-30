'use strict';

// Validate every local guide without contacting an external site. Remote
// coverage is deliberately not counted from the existence of a link.
const assert=require('node:assert/strict');
const catalog=require('../lib/china-catalog').createChinaCatalog();
const {seriesHistory}=require('../lib/series-history');
const {guide}=require('../lib/series-guide');
const peers=require('../lib/series-peers').loadPeers();
const {total,pageSize,stats}=catalog.search({scope:'all'});
const report={series:0,models:0,withParams:0,timeline:0,yearChanges:0,upgrade:0,withPeers:0,withBenchmarks:0,withCommentary:0,withChecks:0};
for(let page=1;page<=Math.ceil(total/pageSize);page++) {
  for(const item of catalog.search({scope:'all',page}).items) {
    const row=catalog.detail(item.id);
    const {years}=seriesHistory(row);
    for(const y of years) {
      assert.equal(row.trims[y.pick].year,y.year);
      if (y.upgrade) {
        assert.equal(row.trims[y.upgrade.from].year,y.year);
        assert.equal(row.trims[y.upgrade.to].year,y.year);
      }
    }
    const flags=new Set();
    row.trims.forEach((t,i)=>{
      const g=guide(row,i,peers);
      if (g.peers?.count) flags.add('withPeers');
      if (g.peers?.contrasts.length) flags.add('withBenchmarks');
      if (g.notes.length) flags.add('withCommentary');
      if (g.checks.length) flags.add('withChecks');
      if (!t.hasSpecs) {
        assert.equal(g.facts.length,0);
        assert.equal(g.notes.length,0);
        assert.equal(g.peers,null);
      }
      assert(!/undefined|NaN/.test(JSON.stringify(g)),row.id+' '+i);
    });
    if(row.status==='pending') continue;
    report.series++;
    report.models+=row.models;
    if(row.specs) report.withParams++;
    if(years.length) report.timeline++;
    if(years.some(t=>t.changes.length)) report.yearChanges++;
    if(years.some(t=>t.upgrade)) report.upgrade++;
    for(const k of flags) report[k]++;
  }
}
assert.equal(report.models,stats.models);
assert.equal(report.series,stats.series);
console.log({checked:total,domestic:report});
