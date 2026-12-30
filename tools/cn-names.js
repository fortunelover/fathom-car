'use strict';

const fs = require('node:fs');
const path = require('node:path');

// MorganAlexanderW/vehicle-model-database, snapshot 91801fc.
// Only read public names. Upstream describes parameter values as illustrative.
function names(root, add) {
  const read = file => fs.readFileSync(path.join(root, file), 'utf8').replace(/^\uFEFF/, '');
  const index = JSON.parse(read('morg_series-index.json'));
  const series = new Map();
  let current;
  for (const line of read('morg_vehicles.ts').split(/\r?\n/)) {
    if (!/^\s*[bs]\(/.test(line)) continue;
    // Read the first three JSON string literals from b(...) / s(...). Never run the TS.
    const match = /^\s*([bs])\(\s*((?:"(?:\\.|[^"\\])*"\s*,\s*){2}"(?:\\.|[^"\\])*")\s*,/.exec(line);
    if (!match) throw new Error('无法解析品牌或车系名称，请检查 vehicles.ts 的格式');
    const [slug, name, en] = JSON.parse('[' + match[2] + ']');
    if (match[1] === 'b') {
      current = { slug, brand: name.trim(), brandEn: en.trim() };
      continue;
    }
    if (!current || index[slug] !== current.slug || series.has(slug)) {
      throw new Error('车系与品牌索引冲突：' + slug);
    }
    series.set(slug, { brand: current.brand, brandEn: current.brandEn, name: name.trim(), slug });
  }
  if (!series.size || series.size !== Object.keys(index).length) {
    throw new Error('车型名称文件与车系索引不完整');
  }

  const seen = new Set();
  for (const { seriesSlug, name, year } of JSON.parse(read('morg_models-index.json'))) {
    const row = series.get(seriesSlug);
    if (!row) throw new Error('年款缺少车系：' + seriesSlug);
    const title = typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : '';
    const match = /^(\d{4})款\s*(.+)$/.exec(title);
    if (!match || Number(match[1]) !== year) continue;
    if (/海外|概念|原型车|测试车|未上市|待定|暂无|演示/.test(row.name + title)) continue;
    if (/^(?:[-—]+|基本型|基本版|未知)$/.test(match[2])) continue;
    const key = seriesSlug + '|' + title.replace(/\s/g, '').toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    add({ ...row, title, year });
  }
}

module.exports = { names };
