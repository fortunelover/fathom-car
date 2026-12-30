'use strict';
const { randomUUID } = require('node:crypto');
const { nowISO } = require('../plugins/base');
const { runInTransaction } = require('./db');
const { parsePriceWan, parseMileageKm, parseYear } = require('./listings-repo');
const { matchModel, normalizeModelFilter, modelQuery } = require('./model-matching');

const VALID_CITIES = new Set(['sz', 'gz', 'dg', 'fs', 'huizhou', 'zh', 'zs', 'hz', 'bj', 'sh', 'cd', 'wh', 'nj', 'cq', 'tj']);

function formatTarget(row) {
  let cities = ['sz'];
  try { cities = JSON.parse(row.cities_json); } catch {}
  let lastSummary = {};
  try { lastSummary = JSON.parse(row.last_summary_json); } catch {}
  return {
    id: row.id,
    name: row.name,
    brand: row.brand || '',
    series: row.series || '',
    keyword: row.keyword || '',
    modelFilter: row.model_filter_json ? normalizeModelFilter(JSON.parse(row.model_filter_json)) : null,
    cities: Array.isArray(cities) && cities.length ? cities : ['sz'],
    maxPriceWan: row.max_price_wan,
    maxKmWan: row.max_km_wan,
    minYear: row.min_year,
    pagesPerCity: row.pages_per_city || 2,
    lastRunAt: row.last_run_at || null,
    lastSummary,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function cleanTarget(body) {
  if (!body || typeof body !== 'object') throw new Error('盯车目标格式有误');
  const name = String(body.name || '').trim().slice(0, 60);
  if (!name) throw new Error('请填写盯车目标名称，例如「汉兰达 2.0T 四驱」');
  const brand = String(body.brand || '').trim().slice(0, 40);
  const series = String(body.series || '').trim().slice(0, 40);
  const modelFilter = body.modelFilter == null ? null : normalizeModelFilter(body.modelFilter);
  const keyword = modelFilter ? modelQuery(modelFilter) : String(body.keyword || '').trim().slice(0, 80);
  if (!brand && !series && !keyword) {
    throw new Error('请至少填写关键词、品牌或车系');
  }
  const rawCities = Array.isArray(body.cities) ? body.cities : ['sz'];
  const cities = [...new Set(rawCities.map(c => String(c || '').trim().toLowerCase()).filter(c => VALID_CITIES.has(c)))];
  if (!cities.length) throw new Error('请至少选择一个有效城市');

  const optNum = (v, min, max, label) => {
    if (v === '' || v == null) return null;
    const n = Number(v);
    if (!Number.isFinite(n) || n < min || n > max) throw new Error(label + '数值范围有误');
    return n;
  };
  const maxPriceWan = optNum(body.maxPriceWan, 0.1, 2000, '预算上限');
  const maxKmWan = optNum(body.maxKmWan, 0.1, 200, '里程上限');
  const minYear = body.minYear === '' || body.minYear == null ? null : Math.round(optNum(body.minYear, 1990, new Date().getFullYear() + 1, '最早上牌'));
  const pagesPerCity = Math.min(3, Math.max(1, parseInt(body.pagesPerCity, 10) || 2));

  return { name, brand, series, keyword, modelFilter, cities, maxPriceWan, maxKmWan, minYear, pagesPerCity };
}

function createWatchlistRepo(db) {
  function list() {
    return db.prepare('SELECT * FROM watch_targets ORDER BY updated_at DESC, created_at DESC').all().map(formatTarget);
  }

  function get(id) {
    const row = db.prepare('SELECT * FROM watch_targets WHERE id = ?').get(id);
    return row ? formatTarget(row) : null;
  }

  function create(body) {
    const data = cleanTarget(body);
    const id = randomUUID().slice(0, 12);
    const ts = nowISO();
    db.prepare(`
      INSERT INTO watch_targets (
        id, name, brand, series, keyword, cities_json, max_price_wan, max_km_wan, min_year, pages_per_city, created_at, updated_at,
        model_filter_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, data.name, data.brand, data.series, data.keyword,
      JSON.stringify(data.cities), data.maxPriceWan, data.maxKmWan, data.minYear, data.pagesPerCity, ts, ts,
      data.modelFilter ? JSON.stringify(data.modelFilter) : null,
    );
    return get(id);
  }

  function update(id, body) {
    const prev = get(id);
    if (!prev) throw new Error('未找到该盯车目标');
    const data = cleanTarget({ ...prev, ...body });
    const reset = JSON.stringify(prev.modelFilter) !== JSON.stringify(data.modelFilter);
    const ts = nowISO();
    db.prepare(`
      UPDATE watch_targets SET
        name = ?, brand = ?, series = ?, keyword = ?, cities_json = ?,
        max_price_wan = ?, max_km_wan = ?, min_year = ?, pages_per_city = ?, updated_at = ?,
        model_filter_json = ?, last_run_at = ?, last_summary_json = ?
      WHERE id = ?
    `).run(
      data.name, data.brand, data.series, data.keyword, JSON.stringify(data.cities),
      data.maxPriceWan, data.maxKmWan, data.minYear, data.pagesPerCity, ts,
      data.modelFilter ? JSON.stringify(data.modelFilter) : null,
      reset ? null : prev.lastRunAt, reset ? '{}' : JSON.stringify(prev.lastSummary), id,
    );
    return get(id);
  }

  function remove(id) {
    const res = db.prepare('DELETE FROM watch_targets WHERE id = ?').run(id);
    if (!res.changes) throw new Error('未找到该盯车目标');
    return { removed: id };
  }

  async function scan(target, { catalogMultiFn, listingsRepo, request, cache }) {
    const summary = {
      ranAt: nowISO(),
      cities: target.cities,
      fetched: 0,
      matched: 0,
      added: 0,
      priceDropped: 0,
      priceRaised: 0,
      errors: [],
    };
    const review = new Map();
    if (target.modelFilter) summary.staleCities = [];
    const changedIds = [];
    const seenUrls = new Set();

    for (const city of target.cities) {
      try {
        const query = new URLSearchParams();
        if (target.keyword) query.set('q', target.keyword);
        // Guazi brand/series are site-specific URL slugs. Resolve a model by
        // keyword and apply generation, trim and model-year constraints locally.
        if (!target.modelFilter && target.brand) query.set('brand', target.brand);
        if (!target.modelFilter && target.series) query.set('series', target.series);
        query.set('refresh', '1');

        const result = await catalogMultiFn({
          city,
          query,
          pages: target.pagesPerCity,
          request,
          cache,
        });
        summary.fetched += result.items.length;
        if (target.modelFilter && result.stale) {
          summary.staleCities.push(city);
          summary.errors.push(city + ': 刷新失败，仅有旧样本，本轮已跳过');
          continue;
        }

        // Counts and deduplication take effect only after the city commits.
        const saved = new Map();
        runInTransaction(db, () => {
          for (const item of result.items) {
            if (seenUrls.has(item.url) || saved.has(item.url)) continue;

            const price = parsePriceWan(item.extra?.listPrice || item.extra?.price);
            const km = parseMileageKm(item.extra?.mileage);
            const year = parseYear(item.extra?.licenseDate || item.extra?.registrationYear);

            if (target.maxPriceWan != null && (price == null || price > target.maxPriceWan)) continue;
            if (target.maxKmWan != null && (km == null || km > target.maxKmWan * 10000)) continue;
            if (target.minYear != null && (year == null || year < target.minYear)) continue;

            if (target.modelFilter) {
              const decision = matchModel({
                ...item,
                brand: item.brand || item.extra?.brand || result.brandLabel,
              }, target.modelFilter);
              if (decision.status === 'exclude') continue;
              if (decision.status === 'review') {
                review.set(item.url, {
                  title: item.title, url: item.url, stationCity: result.station,
                  priceWan: price, reasons: decision.reasons,
                });
                continue;
              }
            }
            const res = listingsRepo.upsertListing(item, {
              kind: 'list',
              observedAt: result.observedAt,
              stationCity: result.station,
              hintBrand: result.brandLabel || '',
              hintSeries: result.seriesLabel || '',
            });
            saved.set(item.url, res);
          }
        });
        for (const [url, res] of saved) {
          seenUrls.add(url);
          review.delete(url);
          summary.matched++;
          if (res.isNew) summary.added++;
          else if (res.priceDeltaWan < 0) summary.priceDropped++;
          else if (res.priceDeltaWan > 0) summary.priceRaised++;
          if (res.isNew || res.priceDeltaWan < 0) changedIds.push(res.id);
        }
      } catch (err) {
        summary.errors.push(city + ': ' + String(err.message || err).slice(0, 120));
      }
    }

    if (target.modelFilter) {
      summary.review = review.size;
      summary.reviewCandidates = [...review.values()];
    }
    return { summary, changedIds };
  }

  async function runOnce(body, deps) {
    if (body?.modelFilter == null) throw new Error('请选择要匹配的车型');
    return scan(cleanTarget({ ...body, name: '车型查找' }), deps);
  }

  async function runTarget(id, deps) {
    const target = get(id);
    if (!target) throw new Error('未找到该盯车目标');
    const result = await scan(target, deps);
    const { summary } = result;
    db.prepare('UPDATE watch_targets SET last_run_at = ?, last_summary_json = ?, updated_at = ? WHERE id = ? AND updated_at = ?')
      .run(summary.ranAt, JSON.stringify(summary), summary.ranAt, id, target.updatedAt);
    return { target: get(id), ...result };
  }

  return { list, get, create, update, remove, runTarget, runOnce, VALID_CITIES };
}

module.exports = { createWatchlistRepo, VALID_CITIES };
