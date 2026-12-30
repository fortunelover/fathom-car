'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { matchModel, modelQuery, brandAliases } = require('./model-matching');

const normalize = value => String(value ?? '').normalize('NFKC').toLowerCase().replace(/[\s·/_-]/g,'');
const storyOrder = ['e89','g29','highlander','x5','levin'];

function validateStory(input) {
  const { id, name, from, to, variants, photos, sources } = input;
  function check(ok, field) { if (!ok) throw new Error('专题 ' + id + ' 字段有误 ' + field); }
  const text = v => typeof v === 'string' && v.trim().length;
  const url = v => { try { const u = new URL(v); return ['https:', 'http:'].includes(u.protocol) && !u.username && !u.password; } catch { return false; } };
  const number = v => v == null || (Number.isFinite(v) && v > 0);
  check(/^[a-z0-9-]+$/.test(id) && [name,input.brand,input.model,input.code,input.subtitle,input.intro].every(text), 'identity');
  check(Number.isInteger(from) && Number.isInteger(to) && to >= from && to - from < 50, 'years');
  check(sources && typeof sources === 'object', 'sources');
  for (const [key, s] of Object.entries(sources)) check(text(s.label) && url(s.url), key);
  const cite = r => check(Array.isArray(r.sources) && r.sources.length && r.sources.every(k => Object.hasOwn(sources,k)), 'sources ' + (r.title || r.name));
  check(Array.isArray(photos) && photos.length, 'photos');
  for (const p of photos) {
    check([p.alt,p.credit,p.label].every(text) && url(p.url) && (!p.license || url(p.license)) && p.src.startsWith('/atlas/' + id + '/') &&
      /^\/atlas\/[a-z0-9-]+\/[a-zA-Z0-9_.-]+\.(jpg|jpeg|png|webp)$/i.test(p.src), 'photo');
  }
  check(variants?.length && new Set(variants.map(v => v.id)).size === variants.length, 'variants');
  if (input.defaultVariant) check(variants.some(v => v.id === input.defaultVariant), 'defaultVariant');
  for (const v of variants) {
    check(/^[a-z0-9.-]+$/.test(v.id) && v.id !== 'all' &&
      [v.name,v.engine,v.layout,v.displacement,v.gearbox,v.years,v.headline,v.description].every(text), 'variant ' + v.id);
    check(Number.isInteger(v.specYear) && [v.ps, v.torque, v.zeroTo100].every(number), 'specs ' + v.id);
    cite(v);
    for (const t of v.trims) {
      check(Number.isInteger(t.year) && text(t.name) && text(t.note) && number(t.priceWan), 'trim ' + t.name);
      cite(t);
    }
  }
  for (const topic of ['history','reviews','ownership']) {
    check(input[topic]?.length, topic);
    for (const r of input[topic]) {
      check([r.label,r.title,r.body].every(text), topic);
      cite(r);
    }
  }
  return input;
}

function readStories(dir = path.resolve(__dirname, '../catalog/stories'), onInvalid = null) {
  const entries = new Map();
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.json'));
  const order = id => storyOrder.includes(id) ? storyOrder.indexOf(id) : storyOrder.length;
  for (const file of files.sort((a,b) => order(a.slice(0,-5)) - order(b.slice(0,-5)))) {
    let data;
    try {
      data = validateStory(JSON.parse(fs.readFileSync(path.join(dir,file),'utf8')));
      if (file !== data.id + '.json') throw new Error('专题文件名与编号不一致 ' + file);
    } catch (error) {
      if (!onInvalid) throw error;
      onInvalid(file, error);
      continue;
    }
    const {id,code,name,brand,model,from,to,subtitle,intro,variants,photos,sources} = data;
    const filter = {brand,model,generation:code,from,to};
    const summary = {id,code,name,brand,model,from,to,subtitle,intro,cover:photos[0] || null,
      variants:variants.length, trims:variants.reduce((n,v)=>n+v.trims.length,0), sources:Object.keys(sources).length,
      history:data.history.length, reviews:data.reviews.length, ownership:data.ownership.length};
    const key = normalize([code, name, brand, model, modelQuery(filter)].join(' '));
    const lead = data.reviews[0];
    summary.reading = {title:lead.title,body:lead.body,label:lead.label};
    const pages = [];
    const add = (topic, title, content, variant, index) => pages.push({topic,title,variant,index,content:key + ' ' + content.toLowerCase().normalize('NFKC') + ' ' + normalize(content)});
    for (const v of variants) {
      const words = [v.id,v.name,v.engine,v.layout,v.displacement,v.gearbox,v.ps].join(' ');
      add('specs',v.headline,[words,v.years,v.headline,v.description].join(' '),v.id);
      v.trims.forEach((t,i) => add('specs',t.year + ' 款 ' + t.name,[words,t.year,t.name,t.note,t.priceWan].join(' '),v.id,i));
    }
    for (const topic of ['history','reviews','ownership']) {
      data[topic].forEach((r,i) => add(topic,r.title,[r.label,r.title,r.body].join(' '),undefined,i));
    }
    entries.set(id,{data,summary,filter,key,pages});
  }
  function search(q='',brand='') {
    const terms = String(q).slice(0,120).normalize('NFKC').toLowerCase().trim().split(/\s+/).map(normalize).filter(Boolean);
    const items = [];
    for (const {summary,key,pages} of entries.values()) {
      if (brand && !brandAliases(summary.brand).some(b => normalize(b) === normalize(brand))) continue;
      const includes = text => terms.every(t => /^\d{2,3}[id]s?$/.test(t)
        ? new RegExp('(?<![0-9])' + t + '(?![a-z])').test(text) : text.includes(t));
      if (includes(key)) items.push(summary);
      else {
        const variants = terms.filter(t => /^(?:(?:s|x)drive)?m?\d{2,3}(?:i|is|d|e|t)$/.test(t))
          .map(t => t.replace(/^[sx]drive/,''));
        const yearTerms = terms.filter(t=>/^(?:19|20)\d{2}款?$/.test(t)).map(t=>parseInt(t,10));
        const candidates = pages.filter(p=>includes(p.content) &&
          (!variants.length || variants.every(t=>t===p.variant)));
        const found = candidates.find(p=>p.topic==='specs' && p.index!=null &&
          yearTerms.some(y=>p.title.startsWith(String(y)))) || candidates[0];
        if (!found) {
          if (includes(key+normalize(summary.subtitle))) items.push(summary);
          continue;
        }
        const plain = ({topic,title,variant,index}) => ({topic,title,variant,index});
        const more = candidates.filter(p=>p!==found && (!yearTerms.length || !p.variant || p.index==null ||
          yearTerms.some(y=>p.title.startsWith(String(y))))).map(plain);
        items.push({...summary,hit:plain(found),more});
      }
    }
    return items;
  }
  // Only show historical guide prices when one year, powertrain and named
  // equipment grade agree. Do not infer a trim merely from its price.
  function identifyTrim(item, variant) {
    const title = String(item.title||'').normalize('NFKC');
    if (!variant || /平行进口|美规|中东版|改装/.test(title)) return null;
    const year = Number(item.modelYear || title.match(/(20\d\d)\s*年?款/)?.[1]);
    if (!year) return null;
    const clean = s => normalize(s).replace(/e?cvt|自动挡|手自一体/g,'');
    const listing = clean(title);
    const matches = variant.trims.map((t,i)=>({...t,index:i})).filter(t=>{
      const label = clean(t.name);
      if (t.year!==year || label.length<3 || label===clean(variant.name)) return false;
      if (/改款/.test(t.name)!==/改款/.test(title)) return false;
      return listing.includes(label);
    });
    if (matches.length!==1) return null;
    const {year:yearFound,index,name,priceWan}=matches[0];
    return {year:yearFound,index,name,priceWan};
  }
  function recommend(item) {
    const recommendations = [];
    for (const {summary,filter,data} of entries.values()) {
      if (matchModel(item,filter).status !== 'match') continue;
      const found = data.variants.filter(v => matchModel(item,{...filter,variant:v.id}).status === 'match');
      recommendations.push({id:summary.id,name:summary.name,code:summary.code,
        variant:found.length === 1 ? found[0].id : null, label:found.length === 1 ? found[0].name : '',
        trim:found.length===1 ? identifyTrim(item,found[0]) : null});
    }
    return recommendations;
  }
  function index(listings) {
    const counts = new Map();
    for (const item of listings) {
      if (item.status === 'unavailable' || item.rejected) continue;
      for (const [id,{filter}] of entries) {
        if (matchModel(item,filter).status === 'match') counts.set(id,(counts.get(id)||0)+1);
      }
    }
    return [...entries.values()].map(({summary})=>({...summary,count:counts.get(summary.id)||0}));
  }
  return { search, index, recommend, get: id => entries.get(id)?.data || null };
}

module.exports = { readStories, validateStory };
