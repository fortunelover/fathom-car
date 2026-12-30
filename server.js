/* Fathom 看车 v3 —— 个人二手车决策工作台后端
 * Node 24 原生 node:sqlite 持久化 · 零后端 npm 依赖
 * 职责：静态托管 dist/ + SQLite 车库/盯车/核查/成交参考 API
 *      + 插件装载 + 受控 HTML 限速 fetcher + 并发缩略图缓存 + 小红书授权/调研
 */
'use strict';
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const DATA = path.resolve(process.env.FATHOM_CAR_DATA || path.join(ROOT, 'data'));
fs.mkdirSync(DATA, { recursive: true });
const DIST = path.join(ROOT, 'dist');
const PLUGINS_DIR = path.join(ROOT, 'plugins');
const CFG_PATH = path.join(DATA, 'config.json');
const PLUGIN_CFG_PATH = path.join(DATA, 'plugin-config.json');
const MEDIA_DIR = path.join(DATA, 'media');
const VENDOR_DIR = path.join(ROOT, 'vendor');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = (tag, msg) => console.log(new Date().toISOString().slice(11, 19) + ' [' + tag + '] ' + msg);

function readJSON(p, def) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return def; }
}
function writeJSON(p, obj) {
  const tmp = p + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 1), 'utf8');
  fs.renameSync(tmp, p);
}
function config() {
  const cfg = readJSON(CFG_PATH, null) || {};
  cfg.server = cfg.server || {};
  cfg.fetch = cfg.fetch || {};
  return cfg;
}

const { nowISO } = require('./plugins/base');
const { openDatabase, runInTransaction, migrateLegacyJson, CITY_LABELS } = require('./lib/db');
const { createReferencesRepo } = require('./lib/references-repo');
const { createListingsRepo, parsePriceWan } = require('./lib/listings-repo');
const { createWatchlistRepo } = require('./lib/watchlist-repo');
const { catalogMultiPage, cityMap } = require('./plugins/guazi/catalog');
const { pageCache } = require('./plugins/guazi/pages');

/* ---------- 插件装载器 ---------- */
let plugins = [];
function loadPlugins() {
  const out = [];
  let files = [];
  try { files = fs.readdirSync(PLUGINS_DIR); } catch (e) { console.error('[plugins] 目录读不了：' + e.message); }
  for (const f of files.sort()) {
    if (!f.endsWith('.js') || f === 'base.js') continue;
    const full = path.join(PLUGINS_DIR, f);
    try {
      delete require.cache[require.resolve(full)];
      const mod = require(full);
      if (!mod || typeof mod.id !== 'string' || !mod.id ||
          typeof mod.name !== 'string' || !Array.isArray(mod.roles) ||
          typeof mod.canHandle !== 'function' || typeof mod.resolve !== 'function') {
        log('plugins', '形状不对，跳过 ' + f); continue;
      }
      out.push(mod);
    } catch (e) {
      log('plugins', '装载失败 ' + f + '：' + e.message);
    }
  }
  plugins = out;
  return out;
}
const pluginById = id => plugins.find(p => p.id === id);
function pluginEnabled(id) { return pluginConfig(id)._enabled !== false; }

const pluginErrors = new Map();
function notePluginError(id, e) {
  pluginErrors.set(id, { error: String((e && e.message) || e).slice(0, 200), at: nowISO() });
}

/* ---------- HTTP 请求与限速队列 ---------- */
const DEFAULT_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
const hostGates = new Map();

function serializeHost(host, minMs, task) {
  let g = hostGates.get(host);
  if (!g) { g = { chain: Promise.resolve(), lastAt: 0 }; hostGates.set(host, g); }
  const p = g.chain.then(async () => {
    const wait = g.lastAt + minMs - Date.now();
    if (wait > 0) await sleep(wait);
    g.lastAt = Date.now();
    return task();
  });
  g.chain = p.then(() => {}, () => {});
  return p;
}

// Separate concurrency pool for image thumbnails (max 3 concurrent, 250ms polite spacing).
const imgGates = new Map();
function scheduleImageHost(host, maxConc, minGapMs, task) {
  let g = imgGates.get(host);
  if (!g) { g = { active: 0, queue: [], lastAt: 0 }; imgGates.set(host, g); }
  return new Promise((resolve, reject) => {
    const run = async () => {
      g.active++;
      const wait = g.lastAt + minGapMs - Date.now();
      if (wait > 0) await sleep(wait);
      g.lastAt = Date.now();
      try { resolve(await task()); }
      catch (err) { reject(err); }
      finally {
        g.active--;
        if (g.queue.length) g.queue.shift()();
      }
    };
    if (g.active < maxConc) run();
    else g.queue.push(run);
  });
}

function httpGet(url, { headers = {}, timeout = 30000, redirects = 5, method = 'GET' } = {}) {
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(url); } catch { return reject(new Error('链接不合法：' + url.slice(0, 80))); }
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.request({
      hostname: u.hostname, port: u.port || (u.protocol === 'https:' ? 443 : 80),
      path: u.pathname + u.search, method, headers,
      timeout,
    }, res => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects > 0) {
        res.resume();
        let next;
        try { next = new URL(res.headers.location, url).toString(); }
        catch { return reject(new Error('重定向地址不合法')); }
        return resolve(httpGet(next, { headers, timeout, redirects: redirects - 1, method: res.statusCode === 303 ? 'GET' : method }));
      }
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({
        status: res.statusCode,
        headers: res.headers,
        body: Buffer.concat(chunks),
        json() { return JSON.parse(this.body.toString('utf8')); },
        text() { return this.body.toString('utf8'); },
      }));
    });
    req.on('timeout', () => req.destroy(new Error('请求超时（' + timeout + 'ms）：' + u.host)));
    req.on('error', reject);
    req.end();
  });
}

function pluginConfig(id) { return (readJSON(PLUGIN_CFG_PATH, {}) || {})[id] || {}; }
function savePluginConfig(id, patch) {
  const all = readJSON(PLUGIN_CFG_PATH, {}) || {};
  all[id] = Object.assign({}, all[id], patch);
  writeJSON(PLUGIN_CFG_PATH, all);
  return all[id];
}

function makeFetcher(mod) {
  const minMs = Math.max(3000, Number(config().fetch.min_interval_ms) || 3000);
  const wantCookie = !!(mod.configSchema && mod.configSchema.cookie);
  return function fetcher(url, opts = {}) {
    let host = '';
    try { host = new URL(url).host; } catch { return Promise.reject(new Error('链接不合法：' + String(url).slice(0, 80))); }
    return serializeHost(host, minMs, () => {
      const headers = {
        'User-Agent': DEFAULT_UA,
        'Accept': opts.accept || 'application/json, text/plain, */*',
        'Accept-Language': 'zh-CN,zh;q=0.9',
      };
      if (wantCookie) {
        const ck = pluginConfig(mod.id).cookie;
        if (ck) headers['Cookie'] = ck;
      }
      Object.assign(headers, opts.headers || {});
      return httpGet(url, { headers, redirects: opts.redirects, timeout: opts.timeout || Number(config().fetch.timeout_ms || 30000) });
    });
  };
}

function makeImageFetcher() {
  return function fetcher(url, opts = {}) {
    let host = '';
    try { host = new URL(url).host; } catch { return Promise.reject(new Error('图片链接不合法')); }
    return scheduleImageHost(host, 3, 250, () => httpGet(url, {
      headers: {
        'User-Agent': DEFAULT_UA,
        'Accept': opts.accept || 'image/avif,image/webp,image/*,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9',
      },
      redirects: opts.redirects ?? 0,
      timeout: opts.timeout || 10000,
    }));
  };
}

/* ---------- SQLite 初始化 & 自动迁移 ---------- */
const db = openDatabase(DATA);
const references = createReferencesRepo(db);
const guaziPageCache = pageCache(path.join(DATA, 'guazi-pages.json'));

const covers = require('./lib/covers').covers({
  pluginById, pluginEnabled,
  makeFetcher: () => makeImageFetcher(),
  directory: path.join(DATA, 'covers'),
});

const listings = createListingsRepo(db, { covers, referencesRepo: references });
const watchlist = createWatchlistRepo(db);
const atlas = require('./lib/atlas').createAtlas(db, listings);
const knowledge = require('./lib/knowledge').readStories(undefined,
  (file,error) => log('knowledge', '跳过无效专题 ' + file + ' ' + error.message));
function sendDetail(res, detail) {
  const stories = knowledge.recommend(detail.item);
  const related = stories.length ? [] : modelCatalog().related(detail.item);
  return sendJSON(res, {ok:true, ...detail, stories, related});
}
let catalog, chinaCatalog, peerGroups, seriesMedia, seriesReviews, seriesSupplement;
const {seriesHistory} = require('./lib/series-history');
const {guide} = require('./lib/series-guide');
const {loadPeers} = require('./lib/series-peers');
function modelCatalog() {
  catalog ??= require('./lib/model-catalog').createModelCatalog();
  return catalog;
}
const migrated = migrateLegacyJson(db, DATA, { listingsRepo: listings, referencesRepo: references });
if (!migrated.skipped) {
  log('migrate', `已迁移旧数据：成交参考 ${migrated.references} 条，收藏 ${migrated.items} 条，缓存车源 ${migrated.cachedCards} 条`);
}

const { createAccount, permittedHere } = require('./lib/xhs-account');
const { createLauncher, marketOptions } = require('./lib/market-launch');
const researchOptions = marketOptions(ROOT, DATA);
const launchResearch = createLauncher(researchOptions);
const xhsAccount = createAccount({ vault: require('./lib/xhs-vault').openVault(DATA) });

/* ---------- 输入分类器 ---------- */
const URL_RE = /https?:\/\/[^\s"'<>]+/i;
function extractLink(text) {
  const m = String(text || '').match(URL_RE);
  if (!m) return null;
  return m[0].replace(/[)\]}>.,;:!?"」』）】》、，。！？；：]+$/, '');
}
async function handleResolve(input, sources) {
  const link = extractLink(input);
  const inScope = p => pluginEnabled(p.id) && (!Array.isArray(sources) || sources.includes(p.id));
  if (link) {
    const claimers = plugins.filter(p => inScope(p) && p.roles.includes('parseLink') && (() => { try { return p.canHandle(link); } catch { return false; } })());
    if (!claimers.length) {
      const names = plugins.filter(p => inScope(p) && p.roles.includes('parseLink')).map(p => p.name);
      return { ok: false, error: names.length ? '当前支持自动解析的来源为' + names.join('、') : '没有可用的链接解析来源', results: [] };
    }
    const results = [];
    for (const p of claimers) {
      try {
        const items = await p.resolve({ input: link, mode: 'parseLink', config: pluginConfig(p.id), fetcher: makeFetcher(p) }) || [];
        pluginErrors.delete(p.id);
        results.push({ pluginId: p.id, ok: true, items: items.map(item => covers.register(p, item)) });
      } catch (e) {
        notePluginError(p.id, e);
        results.push({ pluginId: p.id, ok: false, error: String(e && e.message || e) });
      }
    }
    return { ok: results.some(r => r.ok), results };
  }
  const searchers = plugins.filter(p => inScope(p) && p.roles.includes('search'));
  if (!searchers.length) return { ok: false, error: '没有可用的搜索源插件', results: [] };
  const settled = await Promise.allSettled(searchers.map(p =>
    p.resolve({ input: String(input).trim(), mode: 'search', config: pluginConfig(p.id), fetcher: makeFetcher(p) })));
  const results = settled.map((r, i) => {
    const pid = searchers[i].id;
    if (r.status === 'fulfilled') {
      pluginErrors.delete(pid);
      return { pluginId: pid, ok: true, items: Array.isArray(r.value) ? r.value : [] };
    }
    notePluginError(pid, r.reason);
    return { pluginId: pid, ok: false, error: String(r.reason && r.reason.message || r.reason) };
  });
  return { ok: true, results };
}

/* ---------- HTTP 工具 ---------- */
const MIME = {
  '.mjs': 'text/javascript; charset=utf-8',
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.gif': 'image/gif', '.avif': 'image/avif', '.svg': 'image/svg+xml', '.mp4': 'video/mp4',
  '.ico': 'image/x-icon', '.json': 'application/json; charset=utf-8', '.woff2': 'font/woff2',
};
function serveFile(res, full, root) {
  const rel = path.resolve(full);
  if (!rel.startsWith(path.resolve(root) + path.sep)) { res.writeHead(403); res.end('不许越界'); return; }
  if (!fs.existsSync(rel) || !fs.statSync(rel).isFile()) { res.writeHead(404); res.end('not found'); return; }
  const isAsset = rel.includes(path.sep + 'assets' + path.sep);
  res.writeHead(200, {
    'Content-Type': MIME[path.extname(rel).toLowerCase()] || 'application/octet-stream',
    'Cache-Control': isAsset ? 'public, max-age=31536000, immutable' : 'no-store',
  });
  fs.createReadStream(rel).pipe(res);
}
function sendJSON(res, obj, code = 200) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}
function readBody(req, limit = 20 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', c => { size += c.length; if (size > limit) { req.destroy(); return reject(new Error('请求体太大')); } chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
async function readBodyJSON(req) {
  const t = await readBody(req);
  if (!t.trim()) throw new Error('请求体是空的');
  try { return JSON.parse(t); } catch { throw new Error('请求体不是合法 JSON'); }
}

function sameOriginAllowed(req) {
  return /^application\/json\b/i.test(req.headers['content-type'] || '') &&
    (!req.headers.origin || new URL(req.headers.origin).host === req.headers.host);
}

const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://x');
    const p = decodeURIComponent(u.pathname);

    if (req.method === 'GET' && p === '/api/health') {
      return sendJSON(res, { ok: true, app: 'fathom-car', version: '3.0.0', db: 'sqlite' });
    }

    /* ---------- 静态文件与 SPA 托管 ---------- */
    if (req.method === 'GET' && p.startsWith('/media/')) {
      return serveFile(res, path.join(MEDIA_DIR, '.' + p.slice('/media'.length)), MEDIA_DIR);
    }
    if (req.method === 'GET' && p.startsWith('/vendor/')) {
      return serveFile(res, path.join(VENDOR_DIR, '.' + p.slice('/vendor'.length)), VENDOR_DIR);
    }
    if (req.method === 'GET' && !p.startsWith('/api/')) {
      if (researchOptions && (p === '/' || p === '/index.html')) {
        res.setHeader('X-Frame-Options', 'DENY');
      }
      const target = p === '/' ? path.join(DIST, 'index.html') : path.join(DIST, '.' + p);
      if (fs.existsSync(target) && fs.statSync(target).isFile()) {
        return serveFile(res, target, DIST);
      }
      const fallback = path.join(DIST, 'index.html');
      if (fs.existsSync(fallback)) return serveFile(res, fallback, DIST);
      res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('前端尚未构建，请先运行 npm run build');
      return;
    }

    /* ---------- 车型馆 ---------- */
    if (req.method === 'GET' && p === '/api/atlas/stories') {
      const items = listings.queryListings({unpaged:true, hideRejected:true}).items;
      return sendJSON(res, {ok:true, stories:knowledge.index(items)});
    }
    if (req.method === 'GET' && p.startsWith('/api/atlas/stories/')) {
      const story = knowledge.get(p.slice('/api/atlas/stories/'.length));
      if (!story) return sendJSON(res, {ok:false, error:'未找到这篇车型专题'}, 404);
      return sendJSON(res, {ok:true, story});
    }
    if (req.method === 'GET' && p === '/api/atlas/data') {
      const root = path.join(ROOT, 'catalog');
      res.setHeader('Content-Disposition', 'attachment; filename="fathom-catalog.json"');
      return serveFile(res, path.join(root, 'vehicles.json'), root);
    }
    if (req.method === 'GET' && (p === '/api/atlas/china' || p.startsWith('/api/atlas/china/'))) {
      chinaCatalog ??= require('./lib/china-catalog').createChinaCatalog();
      if (p === '/api/atlas/china') {
        const params = Object.fromEntries(u.searchParams);
        return sendJSON(res, {ok:true, ...chinaCatalog.search(params),
          stories:params.q ? knowledge.search(params.q,params.brand) : []});
      }
      const route = /^\/api\/atlas\/china\/(cn-[1-9]\d{0,8})(?:\/(guide|reviews|media|photo|supplement))?$/.exec(p);
      if (!route || !chinaCatalog.has(route[1])) return sendJSON(res, {ok:false, error:'找不到这个车系'},404);
      const [,id,section] = route;
      if (section==='supplement') {
        seriesSupplement ??= require('./lib/series-supplement').createSeriesSupplement({dir:path.join(DATA,'series-supplement')});
        const sample=await seriesSupplement(id);
        // Keep online samples separate from local trim identities and counts.
        const group={trims:sample.trims,status:'pending'};
        return sendJSON(res,{ok:true,data:{...sample,
          profiles:sample.trims.map((_,i)=>guide(group,i,new Map())),
          timeline:seriesHistory(group).years}});
      }
      if (section==='reviews') {
        seriesReviews ??= require('./lib/series-reviews').createSeriesReviews({dir:path.join(DATA,'series-reviews')});
        return sendJSON(res,{ok:true,data:await seriesReviews(id)});
      }
      if (section==='media' || section==='photo') {
        seriesMedia ??= require('./lib/series-media').createSeriesMedia({dir:path.join(DATA,'series-media')});
        if (section==='media') return sendJSON(res,{ok:true,data:await seriesMedia(id)});
        const photo=await seriesMedia.photo(id);
        if (!photo) { res.writeHead(404); return res.end(); }
        res.writeHead(200,{'Content-Type':photo.type,'Cache-Control':'private, max-age=86400','X-Content-Type-Options':'nosniff'});
        return res.end(photo.bytes);
      }
      const data = chinaCatalog.detail(id);
      if (section==='guide') {
        const pick=u.searchParams.get('pick') ?? '0';
        if(!/^(?:0|[1-9]\d{0,5})$/.test(pick) || Number(pick)>=Math.max(1,data.trims.length))
          return sendJSON(res,{ok:false,error:'该车系未收录此版本'},400);
        if (!peerGroups) {
          try { peerGroups=loadPeers(); }
          catch (e) { log('guide',e.message); peerGroups=new Map(); }
        }
        return sendJSON(res,{ok:true,data:guide(data,Number(pick),peerGroups)});
      }
      data.timeline=seriesHistory(data).years;
      data.stories = knowledge.index([]).filter(s=>data.storyIds.includes(s.id));
      return sendJSON(res, {ok:true,data});
    }
    if (req.method === 'GET' && p === '/api/atlas/catalog') {
      const { q, brand, page, pageSize } = Object.fromEntries(u.searchParams);
      return sendJSON(res, { ok: true, stories: knowledge.search(q,brand), ...modelCatalog().search({
        q: (q || '').slice(0, 120), brand: (brand || '').slice(0, 100),
        page: Math.max(1, parseInt(page, 10) || 1),
        pageSize: Math.min(60, Math.max(1, parseInt(pageSize, 10) || 18)),
      }) });
    }
    if (req.method === 'GET' && p.startsWith('/api/atlas/catalog/')) {
      const data = modelCatalog().detail(p.slice('/api/atlas/catalog/'.length));
      if (!data) return sendJSON(res, { ok: false, error: '找不到这个车型档案' }, 404);
      data.stories = knowledge.search(data.name,data.brand).filter(s => s.model === data.name);
      return sendJSON(res, { ok: true, data });
    }
    if (req.method === 'GET' && p === '/api/atlas/matches') {
      return sendJSON(res, { ok: true, ...atlas.matches(Object.fromEntries(u.searchParams)) });
    }
    if (req.method === 'GET' && p === '/api/atlas/notes') {
      return sendJSON(res, { ok: true, notes: atlas.listNotes() });
    }
    if (req.method === 'POST' && (p === '/api/atlas/notes' || p === '/api/atlas/scan')) {
      if (!sameOriginAllowed(req)) return sendJSON(res, { ok: false, error: '仅接受本站 JSON 请求' }, 403);
      const body = await readBodyJSON(req);
      if (p === '/api/atlas/notes') return sendJSON(res, { ok: true, note: atlas.saveNote(body) });
      if (!pluginEnabled('guazi')) throw new Error('瓜子插件未启用');
      const result = await watchlist.runOnce(body, { catalogMultiFn: catalogMultiPage, listingsRepo: listings, request, cache: guaziPageCache });
      return sendJSON(res, { ok: true, ...result });
    }

    /* ---------- v2 分析总览 API ---------- */
    if (req.method === 'GET' && p === '/api/analytics/overview') {
      return sendJSON(res, { ok: true, ...listings.getOverviewAnalytics(), cities: CITY_LABELS });
    }
    if (req.method === 'GET' && p === '/api/analytics/market') {
      const data = listings.getMarketAnalytics({
        series: u.searchParams.get('series') || '',
        city: u.searchParams.get('city') || '',
        minYear: u.searchParams.get('minYear') || '',
        maxPrice: u.searchParams.get('maxPrice') || '',
        maxKm: u.searchParams.get('maxKm') || '',
      });
      return sendJSON(res, { ok: true, ...data });
    }

    /* ---------- v2 持久化车库 API ---------- */
    if (req.method === 'GET' && p === '/api/listings') {
      const query = Object.fromEntries(u.searchParams.entries());
      return sendJSON(res, { ok: true, ...listings.queryListings(query) });
    }

    if (req.method === 'POST' && p === '/api/listings/import-url') {
      const body = await readBodyJSON(req);
      const link = extractLink(body?.url);
      if (!link) throw new Error('请粘贴有效的单车详情链接');
      const guazi = pluginById('guazi');
      if (!guazi || !pluginEnabled('guazi')) throw new Error('瓜子插件未启用');
      if (!guazi.canHandle(link)) throw new Error('暂仅支持自动解析瓜子单车详情链接，其他平台请切换到「线索建档」');
      const [detail] = await guazi.resolve({ input: link, mode: 'parseLink', config: pluginConfig('guazi'), fetcher: makeFetcher(guazi) });
      const { id } = listings.upsertListing(detail, { kind: 'detail', markStarred: body?.star === true });
      return sendDetail(res, listings.getListingDetail(id));
    }

    if (req.method === 'POST' && p === '/api/listings/manual') {
      const body = await readBodyJSON(req);
      const title = String(body?.title || '').trim().slice(0, 160);
      if (!title) throw new Error('请填写车型及配置名称');
      if (body?.verified !== true) throw new Error('请勾选确认该线索对应一辆具体二手车');
      let url = String(body?.url || '').trim().slice(0, 1500);
      if (url) {
        let parsed;
        try { parsed = new URL(url); } catch { throw new Error('请输入有效的 HTTP/HTTPS 原链接，或留空'); }
        if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) {
          throw new Error('请使用不含账号密码的网页链接');
        }
        url = parsed.href;
      } else {
        url = 'manual://clue/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
      }
      const sourceLabel = String(body?.sourceLabel || (url.startsWith('http') ? new URL(url).hostname : '手工线索')).trim().slice(0, 60);
      const priceWan = parsePriceWan(body?.price);
      if (body?.price && priceWan == null) throw new Error('报价请填写数字或金额，如 12.8万 或 128000元');
      const priceText = priceWan != null ? (String(body.price).trim().match(/万|元/) ? String(body.price).trim() : priceWan + '万') : '';

      const { id } = listings.upsertListing({
        source: 'manual',
        sourceLabel,
        url,
        title,
        media: [],
        extra: {
          price: priceText || undefined,
          mileage: body?.mileage ? String(body.mileage).trim().slice(0, 40) : undefined,
          licenseDate: body?.licenseDate ? String(body.licenseDate).trim().slice(0, 40) : undefined,
          carCity: body?.city ? String(body.city).trim().slice(0, 40) : undefined,
          displayCity: body?.city ? String(body.city).trim().slice(0, 40) : undefined,
          condition: body?.condition ? String(body.condition).trim().slice(0, 120) : undefined,
          transferCount: body?.transferCount ? String(body.transferCount).trim().slice(0, 40) : undefined,
          gearbox: body?.gearbox ? String(body.gearbox).trim().slice(0, 40) : undefined,
        },
      }, { kind: 'detail', markStarred: true });

      const detail = listings.updateInspection(id, {
        stage: body?.stage || 'watch',
        note: body?.note || '',
        verified: true,
      });
      return sendDetail(res, detail);
    }

    let m;
    if (req.method === 'GET' && (m = p.match(/^\/api\/listings\/([0-9a-f]{16})$/))) {
      const detail = listings.getListingDetail(m[1]);
      if (!detail) return sendJSON(res, { ok: false, error: '找不到这条车源' }, 404);
      return sendDetail(res, detail);
    }
    if (req.method === 'POST' && (m = p.match(/^\/api\/listings\/([0-9a-f]{16})\/star$/))) {
      const body = await readBodyJSON(req);
      return sendDetail(res, listings.setStarred(m[1], Boolean(body?.starred)));
    }
    if (req.method === 'POST' && (m = p.match(/^\/api\/listings\/([0-9a-f]{16})\/reject$/))) {
      const body = await readBodyJSON(req);
      return sendDetail(res, listings.setRejected(m[1], Boolean(body?.rejected), body?.reason));
    }
    if (req.method === 'POST' && (m = p.match(/^\/api\/listings\/([0-9a-f]{16})\/inspection$/))) {
      const body = await readBodyJSON(req);
      return sendDetail(res, listings.updateInspection(m[1], body));
    }
    if (req.method === 'POST' && (m = p.match(/^\/api\/listings\/([0-9a-f]{16})\/recheck$/))) {
      const row = listings.findById(m[1]);
      if (!row) return sendJSON(res, { ok: false, error: '找不到这条车源' }, 404);
      const plugin = pluginById(row.source);
      if (!plugin || typeof plugin.recheck !== 'function') {
        return sendJSON(res, { ok: false, error: '手工线索请打开原帖手动核验' }, 400);
      }
      if (!pluginEnabled(plugin.id)) throw new Error('该来源已停用');
      try {
        const snapshot = await plugin.recheck({ item: { url: row.url, source: row.source }, config: pluginConfig(plugin.id), fetcher: makeFetcher(plugin) });
        if (!snapshot || snapshot.url !== row.url) throw new Error('原站返回编号不匹配，已保留原记录');
        listings.upsertListing(snapshot, { kind: 'detail' });
      } catch (err) {
        if (err.code === 'LISTING_UNAVAILABLE') listings.markUnavailable(row.id);
        else throw err;
      }
      return sendDetail(res, listings.getListingDetail(row.id));
    }
    if (req.method === 'POST' && (m = p.match(/^\/api\/listings\/([0-9a-f]{16})\/attachments$/))) {
      const body = await readBodyJSON(req);
      const b64 = String(body?.base64 || '').replace(/^data:image\/[a-z]+;base64,/i, '');
      const mime = String(body?.mime || '').toLowerCase();
      const buffer = Buffer.from(b64, 'base64');
      return sendDetail(res, listings.addAttachment(m[1], { filename: body?.filename, mime, buffer }, MEDIA_DIR));
    }
    if (req.method === 'DELETE' && (m = p.match(/^\/api\/listings\/([0-9a-f]{16})\/attachments\/([0-9a-zA-Z_-]+)$/))) {
      return sendDetail(res, listings.removeAttachment(m[1], m[2], MEDIA_DIR));
    }

    /* ---------- v2 盯车目标 API ---------- */
    if (req.method === 'GET' && p === '/api/watchlist') {
      return sendJSON(res, { ok: true, targets: watchlist.list(), cities: CITY_LABELS });
    }
    if (req.method === 'POST' && p === '/api/watchlist') {
      const body = await readBodyJSON(req);
      return sendJSON(res, { ok: true, target: watchlist.create(body) });
    }
    if (req.method === 'POST' && p === '/api/watchlist/run-all') {
      const guazi = pluginById('guazi');
      if (!guazi || !pluginEnabled('guazi')) throw new Error('瓜子插件未启用');
      const fetcher = makeFetcher(guazi);
      const request = url => fetcher(url, { headers: { Accept: 'text/html', 'Accept-Language': 'zh-CN,zh;q=0.9' } }).then(r => {
        if (r.status >= 400) throw new Error('HTTP ' + r.status);
        return r.text();
      });
      const results = [];
      for (const t of watchlist.list()) {
        results.push(await watchlist.runTarget(t.id, { catalogMultiFn: catalogMultiPage, listingsRepo: listings, request, cache: guaziPageCache }));
      }
      return sendJSON(res, { ok: true, results });
    }
    if ((m = p.match(/^\/api\/watchlist\/([0-9a-zA-Z_-]+)\/run$/)) && req.method === 'POST') {
      const guazi = pluginById('guazi');
      if (!guazi || !pluginEnabled('guazi')) throw new Error('瓜子插件未启用');
      const fetcher = makeFetcher(guazi);
      const request = url => fetcher(url, { headers: { Accept: 'text/html', 'Accept-Language': 'zh-CN,zh;q=0.9' } }).then(r => {
        if (r.status >= 400) throw new Error('HTTP ' + r.status);
        return r.text();
      });
      const resRun = await watchlist.runTarget(m[1], { catalogMultiFn: catalogMultiPage, listingsRepo: listings, request, cache: guaziPageCache });
      return sendJSON(res, { ok: true, ...resRun });
    }
    if ((m = p.match(/^\/api\/watchlist\/([0-9a-zA-Z_-]+)$/))) {
      if (req.method === 'PUT' || req.method === 'POST') {
        const body = await readBodyJSON(req);
        return sendJSON(res, { ok: true, target: watchlist.update(m[1], body) });
      }
      if (req.method === 'DELETE') {
        return sendJSON(res, { ok: true, ...watchlist.remove(m[1]) });
      }
    }

    /* ---------- 小红书账号授权 & 手动调研 ---------- */
    if (p.startsWith('/api/xhs-account/')) {
      if (!permittedHere(req) || process.env.FATHOM_CAR_HOST !== '127.0.0.1')
        return sendJSON(res, { ok: false, error: '绑定仅在本机预览中可用' }, 403);
      const action = p.slice('/api/xhs-account/'.length);
      if (!['status', 'start', 'poll', 'cancel', 'check', 'revoke', 'forget'].includes(action))
        return sendJSON(res, { ok: false, error: '账号操作不存在' }, 404);
      let body;
      try { body = JSON.parse(await readBody(req, 2048)); }
      catch { return sendJSON(res, { ok: false, error: '账号请求格式错误' }, 400); }
      const state = await xhsAccount.run(action, body);
      return sendJSON(res, { ok: true, state });
    }
    if (p === '/api/market/launch') {
      if (!researchOptions || !permittedHere(req) || req.headers['sec-fetch-site'] !== 'same-origin')
        return sendJSON(res, { ok: false, error: '仅可从本机预览启动调研' }, 403);
      let input;
      try { input = JSON.parse(await readBody(req, 256)); }
      catch { return sendJSON(res, { ok: false, error: '调研请求格式错误' }, 400); }
      try { return sendJSON(res, await launchResearch(input)); }
      catch (e) { return sendJSON(res, { ok: false, error: e.message }); }
    }
    if (p === '/api/market/review') {
      if (process.env.FATHOM_CAR_HOST !== '127.0.0.1' || DATA !== path.join(ROOT, 'data') || !permittedHere(req))
        return sendJSON(res, { ok: false, error: '调研导入仅限本机预览' }, 403);
      const { importMarket } = await import('./lib/market-import.mjs');
      let input;
      try { input = JSON.parse(await readBody(req, 1024 * 1024)); }
      catch { return sendJSON(res, { ok: false, error: '调研数据格式错误' }, 400); }
      return sendJSON(res, { ok: true, ...importMarket(input, references) });
    }
    if (p === '/api/references' && req.method === 'GET') {
      return sendJSON(res, { ok: true, rows: references.list(), ocr: process.platform === 'win32', canResearch: !!researchOptions });
    }
    if (req.method === 'POST' && (p === '/api/references' || p === '/api/references/ocr')) {
      if (!sameOriginAllowed(req)) return sendJSON(res, { ok: false, error: '仅接受本站 JSON 请求' }, 403);
      const body = await readBodyJSON(req);
      if (p.endsWith('/ocr')) {
        return sendJSON(res, { ok: true, text: await require('./lib/ocr').recognize(body.png) });
      }
      return sendJSON(res, { ok: true, ...references.change(body) });
    }

    /* ---------- 插件与封面兼容面 ---------- */
    if (req.method === 'GET' && p === '/api/plugins') {
      const count = db.prepare('SELECT COUNT(*) AS c FROM listings').get().c;
      return sendJSON(res, {
        ok: true,
        cities: CITY_LABELS,
        plugins: plugins.map(mod => ({
          id: mod.id, name: mod.name, version: mod.version || '',
          roles: mod.roles, kinds: mod.kinds || [],
          hasConfig: !!(mod.configSchema && Object.keys(mod.configSchema).length),
          configSchema: mod.configSchema || null,
          fieldHints: Array.isArray(mod.fieldHints) ? mod.fieldHints : [],
          manualEntry: !!mod.manualEntry,
          hasCatalog: typeof mod.catalog === 'function',
          canRecheck: typeof mod.recheck === 'function',
          enabled: pluginEnabled(mod.id),
          itemCount: mod.id === 'guazi' ? count : 0,
          lastError: pluginErrors.get(mod.id) || null,
        })),
      });
    }
    if (req.method === 'POST' && p === '/api/plugins/reload') {
      const list = loadPlugins();
      log('plugins', '热重载：' + list.map(mod => mod.id).join(', '));
      return sendJSON(res, { ok: true, plugins: list.map(mod => mod.id) });
    }
    if (req.method === 'GET' && (m = p.match(/^\/api\/covers\/([a-f0-9]{32})$/))) {
      return covers.serve(res, m[1]);
    }
    if (req.method === 'GET' && (m = p.match(/^\/api\/plugins\/([^/]+)\/catalog$/))) {
      const mod = pluginById(m[1]);
      if (!mod || typeof mod.catalog !== 'function') return sendJSON(res, { ok: false, error: '该源未提供此功能' });
      if (!pluginEnabled(mod.id)) return sendJSON(res, { ok: false, error: '该源已停用' });
      const overrideCity = u.searchParams.get('city');
      const cfg = overrideCity ? { ...pluginConfig(mod.id), city: overrideCity } : pluginConfig(mod.id);
      const rows = await mod.catalog({ query: u.searchParams, config: cfg, fetcher: makeFetcher(mod), dataDir: DATA });
      let added = 0, dropped = 0;
      const station = rows.station || (overrideCity ? cityMap(overrideCity) : '');
      runInTransaction(db, () => {
        for (const item of rows.items || []) {
          const resUp = listings.upsertListing(item, {
            kind: 'list',
            observedAt: rows.observedAt,
            stationCity: station,
            hintBrand: rows.brandLabel || '',
            hintSeries: rows.seriesLabel || '',
          });
          if (resUp.isNew) added++;
          else if (resUp.priceDeltaWan < 0) dropped++;
        }
      });
      if (mod.coverHosts) rows.items = (rows.items || []).map(item => covers.register(mod, item));
      return sendJSON(res, { ok: true, rows, synced: { total: (rows.items || []).length, added, dropped } });
    }
    if ((m = p.match(/^\/api\/plugins\/([^/]+)\/config$/))) {
      const mod = pluginById(m[1]);
      if (!mod) return sendJSON(res, { ok: false, error: '没有这个源插件：' + m[1] });
      if (req.method === 'GET') return sendJSON(res, { ok: true, id: m[1], config: pluginConfig(m[1]), configSchema: mod.configSchema || null });
      if (req.method === 'POST') {
        const body = await readBodyJSON(req);
        const schema = mod.configSchema || {};
        const patch = {};
        for (const k of Object.keys(schema)) if (k in body) patch[k] = String(body[k] == null ? '' : body[k]);
        if (!Object.keys(patch).length) return sendJSON(res, { ok: false, error: '这个源没有可设置的项' });
        const saved = savePluginConfig(m[1], patch);
        return sendJSON(res, { ok: true, id: m[1], config: saved });
      }
    }
    if ((m = p.match(/^\/api\/plugins\/([^/]+)\/enabled$/)) && req.method === 'POST') {
      const mod = pluginById(m[1]);
      if (!mod) return sendJSON(res, { ok: false, error: '没有这个源插件：' + m[1] });
      const body = await readBodyJSON(req);
      savePluginConfig(m[1], { _enabled: !!(body && body.enabled) });
      return sendJSON(res, { ok: true, id: m[1], enabled: pluginEnabled(m[1]) });
    }

    if (req.method === 'POST' && p === '/api/resolve') {
      const body = await readBodyJSON(req);
      if (!body || typeof body.input !== 'string' || !body.input.trim()) return sendJSON(res, { ok: false, error: 'input 是空的' });
      const out = await handleResolve(body.input, body.sources);
      return sendJSON(res, out);
    }

    sendJSON(res, { ok: false, error: '没有这个接口：' + p }, 404);
  } catch (e) {
    log('http', (req.url || '').split('?')[0] + ' 出错：' + String(e && e.message || e).slice(0, 200));
    sendJSON(res, { ok: false, error: String(e && e.message || e) }, 400);
  }
});

loadPlugins();
const PORT = Number(process.env.PORT || config().server.port || 13024);
server.listen(PORT, process.env.FATHOM_CAR_HOST, () => log('boot', 'Fathom Car v3 listening on ' + PORT + ' · SQLite · 插件：' + plugins.map(mod => mod.id).join(', ')));
