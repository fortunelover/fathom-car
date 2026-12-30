'use strict';
const { makeItem, nowISO } = require('../base');
const SITE = 'https://www.guazi.com';
const textKey = s => String(s || '').normalize('NFKC').replace(/\s+/g, '').toLowerCase();
const memory = require('./pages').pageCache();
const seriesBrands = new Map();

const hints = [
  ['宝马', 'Z4|X5|X6'],
  ['丰田', '汉兰达|凯美瑞|卡罗拉|雷凌|RAV4荣放|皇冠陆放|普拉多|赛那'],
  ['比亚迪', '秦PLUS|海鸥|海狮08|海豹|海豚|秦L|唐DM|宋PLUS|元PLUS'],
  ['本田', '思域|雅阁|飞度|CR-V|奥德赛'], ['特斯拉', 'Model 3|Model Y|Model S|Model X'],
  ['大众', '迈腾|帕萨特|途观|速腾|高尔夫|朗逸'], ['日产', '轩逸|天籁|奇骏|途达'],
];
for (const [brand, words] of hints) for (const word of words.split('|')) seriesBrands.set(textKey(word), brand);

const CITY_MAP = {
  sz: '深圳', gz: '广州', dg: '东莞', fs: '佛山', huizhou: '惠州', zh: '珠海', zs: '中山',
  hz: '杭州', bj: '北京', sh: '上海', cd: '成都', wh: '武汉', nj: '南京', cq: '重庆', tj: '天津',
};

function longestPrefix(entries, term, make = '') {
  let match, length = 0;
  for (const [key, name] of entries) {
    const prefix = withoutMake(name, make);
    if (prefix.length > length && term.startsWith(prefix)) {
      match = key;
      length = prefix.length;
    }
  }
  return match;
}

function withoutMake(name, make) {
  const label = textKey(name);
  return label.startsWith(make) ? label.slice(make.length) : label;
}

function termsAfter(text, prefix) {
  let i = 0, count = 0;
  while (count < prefix.length && i < text.length) {
    if (!/\s/.test(text[i++])) count++;
  }
  return text.slice(i).split(/\s+/).filter(Boolean);
}

function links(html, prefix) {
  const values = new Map();
  for (const [, href, label] of html.matchAll(/<a\b[^>]*\shref="(\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    if (!href.startsWith(prefix)) continue;
    const slug = href.slice(prefix.length).match(/^([a-z0-9-]+)\/$/)?.[1];
    const name = stripTags(label);
    if (slug && name && name.length <= 40) values.set(slug, name);
  }
  return values;
}

function readBrands(html, prefix) {
  const values = links(html, prefix);
  const hot = html.replace(/\\"/g, '"').match(/"hotBrand":\[(.*?)\]/s)?.[1] || '';
  for (const [, name, slug] of hot.matchAll(/"name":"([^"]+)","value":"([a-z0-9-]+)","logo":/g)) {
    values.set(slug, name);
  }
  return values;
}

function choices(map) {
  return [...map].map(([value, label]) => ({ value, label }));
}

async function catalog({ query, city, request, cache = memory }) {
  function load(pagePath, force) {
    return cache(pagePath, force, async () => {
      const html = await request(SITE + pagePath);
      const cards = parseLandingCards(html);
      if (!cards.length) throw new Error('暂时没有读到可识别的单车挂牌');
      const path = pagePath.split('?')[0];
      // Current public car-list buttons navigate to ?page=N. Older pages use
      // /oN/ links. Do not confuse the owner-review carousel with car listings.
      const paging = /class="[^"]*\b(?:car-list-pagination|pagination-page)\b/.test(html);
      const pageCount = Number(html.match(/\\?"totalPage\\?"\s*:\s*(\d+)/)?.[1]) || null;
      return {
        cards,
        observedAt: nowISO(),
        choices: path.split('/').length === 3 ? readBrands(html, path) : links(html, path),
        queryPaging: paging || !!pageCount,
        pageCount,
      };
    });
  }
  if (!/^[a-z0-9-]{1,24}$/.test(city)) throw new Error('请检查瓜子城市缩写');
  const text = (query.get('q') || '').slice(0, 80).normalize('NFKC').toLowerCase();
  const keyword = textKey(text);
  const refresh = query.get('refresh') === '1';
  const pageNum = Math.min(3, Math.max(1, parseInt(query.get('page'), 10) || 1));
  const base = '/' + city + '/';
  let pagePath = base;
  let brand = query.get('brand') || '';
  let series = query.get('series') || '';
  let page = await load(pagePath, refresh && !brand && !keyword && pageNum === 1);
  const brands = page.choices;
  if (!brand && keyword) {
    const hint = longestPrefix([...seriesBrands].map(([model, make]) => [make, model]), keyword);
    brand = longestPrefix(brands, keyword) || [...brands].find(([, label]) => label === hint)?.[0] || '';
  }
  let models = new Map(), make = '';
  if (brand) {
    if (!brands.has(brand)) throw new Error('品牌已不在该站点的列表中，请重新选择');
    pagePath += brand + '/';
    page = await load(pagePath, refresh && !series && pageNum === 1);
    models = page.choices;
    make = textKey(brands.get(brand));
    for (const name of models.values()) {
      const key = withoutMake(name, make);
      if (key.length >= 2 && !seriesBrands.has(key)) seriesBrands.set(key, brands.get(brand));
    }
    const withoutBrand = withoutMake(keyword, make);
    if (!series && withoutBrand) series = longestPrefix(models, withoutBrand, make) || '';
    if (series) {
      if (!models.has(series)) throw new Error('车系已不在该品牌列表中，请重新选择');
      pagePath += series + '/';
      page = await load(pagePath, refresh && pageNum === 1);
    }
  } else if (series) throw new Error('请先选择品牌');

  let finalPath = pagePath;
  const pageCount = page.pageCount || null;
  if (pageNum > 1) {
    const queryPaging = page.queryPaging;
    finalPath = pagePath + (queryPaging ? '?page=' + pageNum : 'o' + pageNum + '/');
    try {
      page = await load(finalPath, refresh);
    } catch (err) {
      // A known, advertised page that failed to load is not an empty market.
      if (queryPaging && pageCount && pageNum <= pageCount) throw err;
      return {
        items: [], sampled: 0, scope: [cityMap(city) + '站', brands.get(brand), models.get(series), '第' + pageNum + '页'].filter(Boolean).join(' · '),
        station: cityMap(city), url: SITE + finalPath, observedAt: page.observedAt, stale: !!page.stale,
        brand, brandLabel: brands.get(brand) || '', series, seriesLabel: models.get(series) || '',
        page: pageNum, brands: choices(brands), models: choices(models),
      };
    }
  }

  const scope = [cityMap(city) + '站', brands.get(brand), models.get(series)].filter(Boolean);
  const model = withoutMake(models.get(series), make);
  const prefix = (keyword.startsWith(make) ? make : '') +
    (withoutMake(keyword, make).startsWith(model) ? model : '');
  const tokens = termsAfter(text, prefix);
  const selected = page.cards.filter(c => {
    const title = textKey(c.title);
    if (brand && !title.startsWith(make)) {
      if (longestPrefix(brands, title) || !longestPrefix(models, title, make)) return false;
    }
    if (series && longestPrefix(models, withoutMake(title, make), make) !== series) return false;
    const desc = textKey(c.desc);
    return tokens.every(token => title.includes(token) || desc.includes(token));
  });
  return {
    items: selected.map(cardToItem),
    sampled: page.cards.length,
    scope: scope.join(' · '),
    station: cityMap(city),
    url: SITE + finalPath,
    observedAt: page.observedAt,
    stale: !!page.stale,
    brand,
    brandLabel: brands.get(brand) || '',
    series,
    seriesLabel: models.get(series) || '',
    page: pageNum,
    pageCount,
    brands: choices(brands),
    models: choices(models),
  };
}

async function catalogMultiPage({ query, city, pages = 2, request, cache = memory }) {
  const maxPages = Math.min(3, Math.max(1, parseInt(pages, 10) || 1));
  const seen = new Set();
  const items = [];
  let baseResult = null;
  let stale = false;
  let pagesFetched = 0;

  for (let p = 1; p <= maxPages; p++) {
    if (baseResult?.pageCount && p > baseResult.pageCount) break;
    const pageQuery = new URLSearchParams(query);
    pageQuery.set('page', String(p));
    const res = await catalog({ city, query: pageQuery, request, cache });
    if (!baseResult) baseResult = res;
    stale ||= res.stale;
    if (!res.sampled) break;
    pagesFetched++;
    if (!res.items.length) continue;
    let addedOnPage = 0;
    for (const item of res.items) {
      if (seen.has(item.url)) continue;
      seen.add(item.url);
      items.push(item);
      addedOnPage++;
    }
    if (p > 1 && addedOnPage === 0) break;
  }

  return {
    ...baseResult,
    items,
    stale,
    sampled: items.length,
    pagesFetched,
  };
}

function parseLandingCards(html) {
  if (!html) return [];
  const blocks = html.split(/class="car-item(?: [^"]*)?"/).slice(1);
  const cards = [];
  for (const b of blocks) {
    const card = b.split('</a>', 1)[0];
    const href = (card.match(/href="(\/car-detail\/c\d+\.html)"/) || [])[1];
    const img = (card.match(/src="(https?:\/\/[^"]+\.(?:jpg|png|webp)[^"]*)"/) || [])[1];
    const title = stripTags((card.match(/class="car-item-info-title">([\s\S]*?)<\/div>/) || [])[1] || '');
    const desc = stripTags((card.match(/class="car-item-info-desc">([\s\S]*?)<\/div>/) || [])[1] || '');
    const priceVal = card.match(/class="car-item-info-price-value">(\d+(?:\.\d+)?)<\/span>\s*<span class="car-item-info-price-unit">(万|元)<\/span>/);
    if (!href || !title) continue;
    cards.push({ href, img, title, desc, price: priceVal && priceVal[1] + priceVal[2] });
  }
  return [...new Map(cards.map(card => [card.href, card])).values()];
}

function cardToItem(c) {
  const [year, mileage, area] = c.desc.split(/\s*\|\s*/);
  return makeItem('guazi', 'card', {
    url: SITE + c.href,
    title: c.title.trim(),
    desc: [c.price && '列表价 ' + c.price, year, mileage, area && '展示地 ' + area].filter(Boolean).join(' · '),
    media: /^https:\/\/image-(?:public|pub)\.guazistatic\.com\//i.test(c.img) ? [{ url: c.img, type: 'image', alt: c.title }] : [],
    extra: { listPrice: c.price, displayCity: area, registrationYear: year, mileage },
    raw: null,
  });
}

function stripTags(s) {
  return String(s == null ? '' : s).replace(/<[^>]*>/g, '').replace(/<!-- -->/g, '').replace(/\s+/g, ' ').trim();
}

function cityMap(c) { return CITY_MAP[c] || c; }

module.exports = { catalog, catalogMultiPage, stripTags, CITY_MAP };
