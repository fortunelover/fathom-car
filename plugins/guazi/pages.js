'use strict';
const fs = require('node:fs');
const freshness = 10 * 60 * 1000;
const maxAge = 7 * 86400000;
const maxPages = 48;

// Only public page fields are cached. Never persist HTML, requests, keywords or personal notes.
function pageCache(file) {
  const pages = new Map(), pending = new Map();
  if (file) {
    try {
      const records = JSON.parse(fs.readFileSync(file, 'utf8'));
      for (const [path, data] of records.slice(-maxPages)) {
        if (!/^(\/[a-z0-9-]+){1,3}\/(?:\?page=[23])?$/.test(path) || !Array.isArray(data.cards) ||
            !data.cards.length || !data.cards.every(c=>/^\/car-detail\/c\d+\.html$/.test(c.href) && c.title)) continue;
        if (Date.now() - data.time < maxAge && data.time <= Date.now()) {
          pages.set(path, { ...data, choices:new Map(data.choices) });
        }
      }
    } catch (e) {
      if (e.code !== 'ENOENT') console.warn('[catalog] 样本缓存损坏，将重新读取原站');
    }
  }

  function store(path, page) {
    pages.delete(path);
    pages.set(path, page);
    while (pages.size > maxPages) pages.delete(pages.keys().next().value);
    if (!file) return;
    try {
      const data = [...pages].filter(([,v])=>Date.now()-v.time < maxAge)
        .map(([k,v])=>[k,{...v,choices:[...v.choices]}]);
      fs.writeFileSync(file+'.tmp',JSON.stringify(data));
      fs.renameSync(file+'.tmp',file);
    } catch { console.warn('[catalog] 无法保存样本缓存，本次结果仍可浏览'); }
  }

  return async function read(path, force, request) {
    if (pending.has(path)) return pending.get(path);
    const prev = pages.get(path);
    if (prev && !force && !prev.stale && Date.now()-prev.time < freshness) return prev;
    const task = Promise.resolve().then(request).then(result=>{
      const page = { ...result, time:Date.now() };
      store(path,page);
      return page;
    }).catch(()=>{
      if (!prev || Date.now()-prev.time >= maxAge) {
        throw new Error('瓜子页面暂时不可用，请稍后重试或贴单车详情链接');
      }
      prev.stale = true;
      return prev;
    }).finally(()=>pending.delete(path));
    pending.set(path,task);
    return task;
  };
}

module.exports={ pageCache };
