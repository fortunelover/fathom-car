'use strict';

// utf6/Cars_Data, 2018 snapshot. The three files share the original numeric IDs.
const fs = require('node:fs');
const path = require('node:path');

function* records(root, parse, index) {
  const file = path.join(root, 'utf_' + index + '.csv');
  const text = new TextDecoder('gb18030', { fatal: true }).decode(fs.readFileSync(file));
  let headers;
  for (const row of parse(text)) {
    if (!headers) {
      headers = row.map(s => s.trim().replace(/^[^_]*_/, ''));
      continue;
    }
    if (row.length === 1 && !row[0]) continue;
    if (row.length !== headers.length) throw new Error(file + ' 列数异常，记录 ' + row[0]);
    yield [row, headers];
  }
}

function colors(text) {
  // This export repeats the same colour/code pairs across multiple trims.
  const values = text.split(',').map(s => s.replace(/#[0-9a-f]{6}(?:\/#[0-9a-f]{6})*/ig, '').trim());
  return [...new Set(values.filter(Boolean))].join('、');
}

function configuration(row, headers) {
  // Some placeholder rows have 200 dashes and a default fabric seat. A row
  // with no basic parameters cannot establish the presence of equipment.
  if (!row.slice(9, 21).some(value => value && value !== '-')) return {};
  const specs = {};
  for (let i = 6; i < row.length; i++) {
    if (!row[i]) continue;
    let name = headers[i];
    const value = i <= 7 ? colors(row[i]) : row[i].replace(/&nbsp;/g, ' ').trim();
    if (!value || (name === '厂商指导价(元)' && /^0(?:\.0+)?万$/.test(value))) continue;
    if (name === '简称') name = '变速箱';
    if (name === '快充电量百分比') name = '快充电量(%)';
    if (specs[name] && specs[name] !== '-') {
      if (specs[name] === value || value === '-') continue;
      if (name === '车身结构') name = '车身形式';
      else if (name.startsWith('最大')) name = '发动机' + name;
      else continue;
    }
    specs[name] = value;
  }
  return specs;
}

function legacy(root, parse, add) {
  const brands = new Map();
  const series = new Map();
  for (const [[letter, id, brand]] of records(root, parse, 1)) {
    brands.set(+id, { letter, brand: brand.trim() });
  }
  for (const [[id, brandId, name]] of records(root, parse, 2)) {
    series.set(+id, { brandId: +brandId, name: name.trim() });
  }
  for (const [row, headers] of records(root, parse, 3)) {
    const id = +row[0], seriesId = +row[2], brandId = +row[3];
    const model = series.get(seriesId);
    if (!id || !brands.has(brandId) || model?.brandId !== brandId) {
      throw new Error('历史车款关联失败 ' + row[0]);
    }
    const { name } = model;
    const label = row[1].trim();
    // A few label years disagree with the grouping column. Keep the named year.
    const statedYear = label.match(/\d{4}款/);
    const year = parseInt(statedYear?.[0] || row[5], 10);
    const title = label.startsWith(name + ' ') ? label
      : [name, !statedYear && year + '款', label].filter(Boolean).join(' ');
    add({ id, brandId, ...brands.get(brandId), seriesId, name, title, year,
      specs: configuration(row, headers) });
  }
}

module.exports = { legacy };
