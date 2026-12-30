'use strict';

const { createHash } = require('node:crypto');
const { brandAliases, modelAliases, matchModel } = require('./model-matching');

const FUELS = {
  Gasoline: '汽油', Petrol: '汽油', Diesel: '柴油', Electric: '纯电动',
  'Mild Hybrid': '轻混', 'Hybrid Gasoline': '油电混动', Hybrid: '混动',
  'Plug-in Hybrid': '插电混动', 'Mild Hybrid Diesel': '柴油轻混',
  'Hybrid Diesel': '柴油混动', 'Natural Gas': '天然气', Ethanol: '乙醇',
  'Hydrogen Fuel Cell': '氢燃料电池',
};
const DRIVE = { 'Rear Wheel Drive': '后驱', 'Front Wheel Drive': '前驱', 'All Wheel Drive': '四驱' };
const FIELDS = {
  fuelType: ['燃料'], cylinders: ['气缸数', '缸'], displacementCc: ['排量', 'cm³'],
  powerHp: ['功率', 'HP'], torqueNm: ['扭矩', 'N·m'], transmission: ['变速箱'], drivetrain: ['驱动方式'],
  zeroToHundredKmhS: ['0–100 km/h', '秒'], topSpeedKmh: ['最高车速', 'km/h'],
  fuelEconomyCombinedL100: ['综合油耗', 'L/100km'], lengthMm: ['车长', 'mm'],
  widthMm: ['车宽', 'mm'], heightMm: ['车高', 'mm'], wheelbaseMm: ['轴距', 'mm'], curbWeightKg: ['整备质量', 'kg'],
};

function format(key, value) {
  if (key === 'fuelType') return FUELS[value] || value;
  if (key === 'drivetrain') return DRIVE[value] || value;
  if (key === 'transmission') {
    return value.replace(/^(\d+)-speed automatic/i, '$1 挡自动').replace(/^(\d+)-speed manual/i, '$1 挡手动');
  }
  return String(value) + ' ' + FIELDS[key][1];
}

function normalize(value) {
  return String(value ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[-_·/()]/g, '').replace(/\s+/g, ' ').trim()
    .replace(/([sx]drive)\s+(?=\d)/g, '$1');
}

function chassis(brand, model, generation, from) {
  if (brand !== 'BMW' || model !== 'Z4') return '';
  if (from === 2009 || from === 2013) return 'E89';
  if (from >= 2018) return 'G29';
  if (from === 2002 || from === 2006) return generation.includes('Coupe') ? 'E86' : 'E85';
  return '';
}

function positiveInt(value, fallback) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : fallback;
}

function createModelCatalog() {
  const { stats, engineFields, rows } = require('../catalog/vehicles.json');
  const index = Object.fromEntries(engineFields.map((key, i) => [key, i]));
  const byId = new Map();
  const makeIndex = new Map();
  const knownModels = new Set();
  const fields = Object.keys(FIELDS);

  function engineText(engine, code) {
    const cc = engine[index.displacementCc];
    // Chassis-specific search aliases only. Do not add inferred specs to the source.
    let alias = '';
    if (code === 'E89') {
      const label = engine[index.label];
      if (/23i|30i/i.test(label)) alias = 'N52 自吸 直六';
      else if (/35i/i.test(label)) alias = 'N54 双涡轮 直六 3.0T';
      else if (/18i|2\.?0i|28i/i.test(label)) alias = 'N20 涡轮 直四 2.0T';
    }
    return normalize([
      alias, engine[index.label], engine[index.transmission], FUELS[engine[index.fuelType]],
      DRIVE[engine[index.drivetrain]], cc ? (cc / 1000).toFixed(1) + 'L ' + cc + 'cc' : '',
      engine[index.cylinders] ? engine[index.cylinders] + '缸' : '',
    ].join(' '));
  }

  function engineInfo(engine) {
    const specs = {};
    for (const key of fields) {
      const value = engine[index[key]];
      if (value != null) specs[FIELDS[key][0]] = format(key, value);
    }
    return { name: engine[index.label], specs };
  }

  for (const [brand, name, gen, from, to, engines] of rows) {
    if (!makeIndex.has(brand)) {
      makeIndex.set(brand, new Set([normalize(brand), ...brandAliases(brand).map(normalize)]));
    }
    // A few rows share a generation name and years. Keep every group independently
    // addressable. Do not use the global row number, which changes with other makes.
    const key = JSON.stringify([brand, name, gen, from, to]);
    const base = createHash('sha256').update(key).digest('hex').slice(0, 20);
    let id = base;
    for (let n = 2; byId.has(id); n++) id = base + '-' + n;
    const generation = gen || '代际未收录';
    const modelNames = name.split(/\s+\/\s+/).flatMap(part => modelAliases(brand, part));
    const code = chassis(brand, name, generation, from);
    const local = modelAliases(brand, name)[0];
    const localModel = /[\p{Script=Han}]/u.test(local) ? local : '';
    const text = normalize([name, generation, code, from, to, ...modelNames, ...makeIndex.get(brand)].join(' '));
    const names = new Set([name, ...modelNames].map(normalize));
    for (const term of names) knownModels.add(term);
    byId.set(id, {
      item: { id, brand, name, generation, chassis: code, localModel, from, to, engineCount: engines.length },
      text, names, engines, engineTexts: engines.map(engine => engineText(engine, code)),
    });
  }

  const brands = Array.from(makeIndex.keys());
  const prefixes = [...new Set([...makeIndex.values()].flatMap(set => [...set]))]
    .filter(name => /[\p{Script=Han}]/u.test(name) || name.length >= 3)
    .sort((a, b) => b.length - a.length);
  function detail(id) {
    const row = byId.get(id);
    if (!row) return null;
    // Keep overlapping generations and facelifts separate; model years vary by market.
    const family = [];
    for (const {item,engines} of byId.values()) {
      if (row.item.brand !== item.brand || row.item.name !== item.name) continue;
      const fuels = new Set(), drive = new Set(), power = [];
      for (const engine of engines) {
        const fuel = engine[index.fuelType], drivetrain = engine[index.drivetrain], hp = engine[index.powerHp];
        if (fuel) fuels.add(FUELS[fuel] || fuel);
        if (drivetrain) drive.add(DRIVE[drivetrain] || drivetrain);
        if (Number.isFinite(hp) && hp > 0) power.push(hp);
      }
      family.push({...item, fuels:[...fuels], drive:[...drive],
        minHp:power.length ? Math.min(...power) : null, maxHp:power.length ? Math.max(...power) : null});
    }
    family.sort((a,b)=>(a.from || 0) - (b.from || 0));
    return { ...row.item, engines: row.engines.map(engineInfo), family };
  }

  function search({ q, brand, page, pageSize } = {}) {
    const size = Math.min(100, positiveInt(pageSize, 24));
    const make = normalize(brand);
    let query = normalize(String(q ?? '').slice(0, 200));
    // Separate joined brand/model names such as 宝马Z4 or 丰田汉兰达.
    const prefix = prefixes.find(name => query.startsWith(name) &&
      (!query[name.length] || /[^\da-z]/.test(query[name.length]) || /[\p{Script=Han}]/u.test(name) ||
       knownModels.has(query.slice(name.length).split(' ')[0])));
    if (prefix) query = query.slice(prefix.length).trim();
    const model = knownModels.has(query) ? query : '';
    const terms = model ? [] : query.replace(/z4(?=e8[569]|g29)/g, 'z4 ').split(/\s+/).filter(Boolean);
    const tests = terms.map(term => {
      // A model family such as 911 must not match an engine's 1911 cc displacement.
      if (/^\d{3}$/.test(term)) {
        const re = new RegExp('(?:^| )' + term + '(?: |$)');
        return text => re.test(text);
      }
      // 30i must not select a 330i and 35i must not select a 35is.
      if (/^\d{2,3}[id]s?$/.test(term)) {
        const re = new RegExp('(?:^|[^0-9])' + term + '(?![a-z0-9])');
        return text => re.test(text);
      }
      return text => text.includes(term);
    });
    const found = [];
    for (const row of byId.values()) {
      const labels = makeIndex.get(row.item.brand);
      if ((make && !labels.has(make)) || (prefix && !labels.has(prefix))) continue;
      if (model && !row.names.has(model)) continue;
      // All remaining terms must refer to the same engine, not separate versions.
      if (tests.length) {
        const rest = tests.filter(test => !test(row.text));
        if (rest.length && !row.engineTexts.some(text => rest.every(test => test(text)))) continue;
      }
      found.push(row.item);
    }
    const current = Math.min(positiveInt(page, 1), Math.max(1, Math.ceil(found.length / size)));
    const items = found.slice((current - 1) * size, current * size).map(item => ({ ...item }));
    return { total: found.length, page: current, pageSize: size, items, brands: [...brands], stats: { ...stats } };
  }
  function related(item) {
    const q = String(item.series || '').trim();
    if (!item.brand || !q || normalize(q) === normalize(item.brand)) return [];
    const candidates = search({q,brand:item.brand,pageSize:100}).items;
    return candidates.filter(row => row.from && matchModel(item, {
      brand:row.brand,model:row.name,from:row.from,to:row.to,generation:row.chassis
    }).status === 'match');
  }
  return { search, detail, related };
}

module.exports = { createModelCatalog };
