'use strict';
/*
 * Fathom 源插件：瓜子二手车（search + parseLink；kinds: card）
 * 城市、品牌和车系页只预览，收录前按单车链接查详情。
 * 详情页混有同款推荐，必须匹配 offers.url 或 detailClueId 后再取字段。
 */

const { catalog: readCatalog, stripTags } = require('./guazi/catalog');
const { makeItem, nowISO } = require('./base.js');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
const SITE = 'https://www.guazi.com';
const LINK_ERROR = '请贴瓜子二手车的单车详情链接（guazi.com/car-detail/c数字.html）';

function guaziURL(input) {
  try {
    const url = new URL(input);
    if (/^https?:$/.test(url.protocol) && /^(?:(?:www|m)\.)?guazi\.com$/.test(url.hostname) &&
        !url.username && !url.password && !url.port) return url;
  } catch { /* 不是网址 */ }
}

function listingURL(input) {
  const url = guaziURL(input);
  if (url && /^\/car-detail\/c\d+\.html$/.test(url.pathname)) return SITE + url.pathname;
}

const plugin = {
  id: 'guazi',
  name: '瓜子二手车',
  version: '0.3.0',
  observationKey: 'price',
  coverHosts: ['image-public.guazistatic.com','image-pub.guazistatic.com'],
  catalog,
  async recheck({ item, fetcher }) {
    if (!listingURL(item.url)) throw new Error('其他平台的车源请打开原帖手动核验');
    return this.prepareCollect({ item, fetcher });
  },
  roles: ['search', 'parseLink'],
  manualEntry: true,
  kinds: ['card'],

  canHandle(input) {
    return !!guaziURL(input);
  },

  normalizeManualURL(url, verified) {
    const link = listingURL(url.href);
    if (link) return link;
    if (/(^|\.)guazi\.com$/.test(url.hostname)) throw new Error(LINK_ERROR);
    // 保留其他平台的手工收录。现有懂车帝插件提供的车系、文章与视频都不能当作单车。
    if ((/(^|\.)dongchedi\.com$/.test(url.hostname) && !/^\/usedcar\/.+/.test(url.pathname)) ||
        url.hostname === 'dcd.zjbyte.cn' || url.pathname === '/') {
      throw new Error('请填写具体二手车的原始挂牌链接，不能使用首页、车系或资讯链接');
    }
    if (!verified) throw new Error('该平台暂不支持自动核对，请确认链接对应一辆二手车并勾选已核验');
    return url.href;
  },

  async prepareCollect({ item, fetcher }) {
    const [detail] = await parseLink(item.url, fetcher);
    return detail;
  },

  configSchema: {
    city: {
      type: 'string',
      title: '城市缩写',
      hint: '瓜子城市缩写：sz=深圳、bj=北京、sh=上海、gz=广州…（默认 sz）',
      default: 'sz',
    },
  },

  fieldHints: [
    { key: 'price', label: '挂牌价', type: 'string', noteKey: 'priceNote' },
    { key: 'licenseDate', label: '首次上牌', type: 'string' },
    { key: 'mileage', label: '表显里程', type: 'string' },
    { key: 'city', label: '车辆所在地', type: 'string', noteKey: 'cityNote' },
    { key: 'condition', label: '平台车况', type: 'string' },
    { key: 'transferCount', label: '过户次数', type: 'string' },
    { key: 'gearbox', label: '变速箱', type: 'string' },
    { key: 'listingId', label: '车源编号', type: 'string' },
  ],

  async resolve({ input, mode, config, fetcher }) {
    if (!fetcher) throw new Error('瓜子插件未拿到宿主 fetcher，无法请求（请联系开发）');
    if (mode === 'search') {
      const result = await catalog({ query: new URLSearchParams({ q: String(input || '').trim() }), config, fetcher });
      if (!result.items.length) throw new Error('瓜子' + result.scope + '的 ' + result.sampled + ' 条样本中没有匹配车源，可换品牌或贴单车链接');
      return result.items;
    }
    if (mode === 'parseLink') return parseLink(String(input || ''), fetcher);
    throw new Error('瓜子插件收到未知模式：' + mode);
  },
};

let cache;
async function catalog({ query, config, fetcher, dataDir }) {
  if (!cache && dataDir) cache = require('./guazi/pages').pageCache(require('node:path').join(dataDir,'guazi-pages.json'));
  const city = String(config?.city || 'sz').trim().toLowerCase() || 'sz';
  return readCatalog({ query, city, cache, request: url => httpText(fetcher, url, {
    headers: { 'User-Agent': UA, 'Accept': 'text/html', 'Accept-Language': 'zh-CN,zh;q=0.9' },
  }) });
}

/* ---------- parseLink：详情页 SSR ---------- */

async function parseLink(input, fetcher) {
  const url = listingURL(input);
  if (!url) throw new Error(LINK_ERROR);
  const html = await httpText(fetcher, url, {
    headers: { 'User-Agent': UA, 'Accept': 'text/html', 'Accept-Language': 'zh-CN,zh;q=0.9', 'Referer': SITE + '/' },
  });
  return [detailToItem(html, url)];
}

// 仅解析 JSON，不执行网页脚本。Next 的同一行数据可能跨多个 push 分片。
function listingData(html, url) {
  const clueId = new URL(url).pathname.split('/').pop().split('.')[0];
  const chunks = [];
  let car, info;
  for (const [, attrs, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    try {
      if (/type=["']application\/ld\+json["']/i.test(attrs)) {
        const data = JSON.parse(body);
        if (data?.['@type'] === 'Car' && listingURL(data.offers?.url) === url) car = data;
      } else {
        const push = body.trim().match(/^self\.__next_f\.push\((\[.*\])\);?$/s);
        if (!push) continue;
        const [type, text] = JSON.parse(push[1]);
        if (type === 1 && typeof text === 'string') chunks.push(text);
      }
    } catch { /* 忽略其他脚本及不完整的 JSON */ }
  }
  for (const line of chunks.join('').split('\n')) {
    if (!line.includes('detailClueId') || !line.includes(clueId)) continue;
    // 长度标记的文本块可能直接接在 React 行前面，中间没有换行。
    const row = line.match(/[a-f\d]+:(\["\$".*)$/i)?.[1] || line.replace(/^[a-f\d]+:/i, '');
    let data;
    try { data = JSON.parse(row); } catch { continue; }
    const stack = [data];
    while (stack.length) {
      const node = stack.pop();
      if (!node || typeof node !== 'object') continue;
      if (node.detailClueId === clueId && node.detail?.carCommodityInfo) {
        info = node.detail.carCommodityInfo;
        break;
      }
      for (const child of Object.values(node)) stack.push(child);
    }
    if (info) break;
  }
  return { car, info };
}

function yuan(value) {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : undefined;
}

function formatPrice(value) {
  return value % 100 ? value + '元' : (value / 10000).toFixed(2) + '万';
}

function detailToItem(html, url) {
  const { car, info } = listingData(html, url);
  const offer = car?.offers || {};
  const basic = info?.basicInfo || {};
  const other = info?.carOtherInfo || {};
  const record = info?.carRecordInfo || {};
  if (other.isNewCar || other.newCar4sSale || /\/NewCondition$/.test(offer.itemCondition)) {
    throw new Error('这是新车信息，只能收录具体的二手车挂牌');
  }
  if (/\/(OutOfStock|SoldOut|Discontinued)$/.test(offer.availability) || basic.productStatus === 5) {
    throw Object.assign(new Error('原站显示已下架或已售'), { code: 'LISTING_UNAVAILABLE' });
  }
  if (other.isNewCar !== false && !/\/UsedCondition$/.test(offer.itemCondition)) {
    throw new Error('未能在原站确认这条链接对应的二手车，请核对单车链接或稍后重试');
  }
  const title = stripTags(basic.titleDesc || car?.name?.replace(/二手车$/, '')).trim();
  if (!title) throw new Error('没有读到这辆车的名称，请检查原链接');

  const spec = {};
  for (const rows of [record.simpleSummary, record.archiveSummary, record.carParamsSummary]) {
    if (!Array.isArray(rows)) continue;
    for (const { label, value } of rows) {
      if (label && value && value !== '-') spec[label] = String(value).trim();
    }
  }
  if (other.clueId && spec['车源编号'] && String(other.clueId) !== spec['车源编号']) {
    throw new Error('原站返回了不同的车源编号，未收录');
  }
  // 两处单车报价均以元存储。页面上的首付、指导价和推荐卡片报价都不可兜底。
  const amounts = [...new Set([yuan(basic.finalPrice?.value),
    offer.priceCurrency === 'CNY' && yuan(offer.price)].filter(Boolean))];
  const price = amounts.length === 1 ? formatPrice(amounts[0]) : undefined;
  const displayCity = other.showCarCityName || spec['车源地'];
  const carCity = other.carCityName;
  const cities = [...new Set([displayCity, spec['车源地'], carCity].filter(Boolean))];
  const city = cities.length === 1 && carCity ? carCity : undefined;
  const licenseDate = spec['首次上牌'] || basic.licenseDate;
  const mileage = spec['表显里程'] || basic.roadHaul ||
    (car?.mileageFromOdometer?.unitCode === 'KMT' ? car.mileageFromOdometer.value + '公里' : undefined);
  const condition = record.carCondition;
  const conditionText = [condition?.conditionLevel, condition?.conditionDesc].filter(Boolean).join(' · ');
  const extra = {
    listingId: spec['车源编号'] || (other.clueId && String(other.clueId)),
    price, licenseDate, mileage, city, displayCity, carCity,
    condition: conditionText || undefined, transferCount: spec['过户次数'],
    gearbox: spec['变速箱'] || car?.vehicleTransmission, color: spec['车身颜色'] || car?.color,
    energy: spec['能源类型'], modelYear: title.match(/(\d{4})款/)?.[1],
    availability: offer.availability?.split('/').pop(),
  };
  if (!city) extra.cityNote = '所在地待核对' + (cities.length ? '（' + cities.join(' / ') + '）' : '');
  if (!price) extra.priceNote = '挂牌价待核对' + (amounts.length ? '（' + amounts.map(formatPrice).join(' / ') + '）' : '');
  const desc = [price || extra.priceNote || '挂牌价待核对', licenseDate && licenseDate + '上牌',
    mileage, city || extra.cityNote || '所在地待核对', conditionText && '平台车况 ' + conditionText]
    .filter(Boolean).join(' · ');
  const images = [car?.image, info?.detailImageIndList, basic.imageUrl].flat(2);
  const urls = [...new Set(images.filter(u => typeof u === 'string' &&
    /^https:\/\/image-(?:public|pub)\.guazistatic\.com\//i.test(u)))];
  return makeItem('guazi', 'card', {
    url, title, desc, extra, lastVerifiedAt: nowISO(),
    media: urls.slice(0, 6).map(url => ({ url, type: 'image', alt: title })),
    raw: { spec, amounts, displayCity, carCity, status: basic.productStatus },
  });
}

/* ---------- 通用小件 ---------- */

function httpText(fetcher, url, opts) {
  return fetcher(url, opts || {}).then(async (res) => {
    const text = typeof res.text === 'function' ? await res.text() : String(res);
    if (res.ok === false || res.status >= 400) throw new Error('瓜子请求失败，HTTP ' + (res.status || '?'));
    return text;
  });
}

module.exports = plugin;
