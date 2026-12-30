'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { nowISO } = require('../plugins/base');

const VALID_STAGES = new Set(['watch', 'contact', 'visit', 'offer', 'hold']);
const CHECKLIST_IDS = [
  'accident', 'fire', 'flood', 'maintenance', 'insurance', 'mileage_check',
  'transfers', 'paint_glass', 'engine_gearbox', 'interior_tires', 'docs_mortgage', 'price_fees',
];
const VALID_CHECK_STATUS = new Set(['pending', 'pass', 'warn', 'fail']);
const KNOWN_BRANDS = [
  '梅赛德斯-奔驰', '宝马', '奥迪', '雷克萨斯', '保时捷', '沃尔沃', '凯迪拉克', '路虎', '林肯', '捷豹', '英菲尼迪', '讴歌', '玛莎拉蒂',
  '丰田', '本田', '日产', '马自达', '斯巴鲁', '三菱', '铃木',
  '大众', '别克', '雪佛兰', '福特', '现代', '起亚', '斯柯达', '标致', '雪铁龙', 'Jeep', 'JEEP', 'WEY', '领克', '红旗', '坦克',
  '比亚迪', '特斯拉', '理想', '蔚来', '小鹏', '问界', '极氪', '零跑', '哪吒', '埃安', '深蓝', '岚图', '银河',
  '吉利', '长安', '长城', '哈弗', '奇瑞', '荣威', '名爵', '传祺', '五菱', '宝骏', '奔腾', '创维', '方程豹', '仰望', '小米',
];

function itemId(source, url) {
  return createHash('sha1').update(source + '\n' + url).digest('hex').slice(0, 16);
}

function parsePriceWan(raw) {
  if (raw == null || raw === '') return null;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return Number(raw.toFixed(4));
  const s = String(raw).normalize('NFKC').replace(/[\s,]/g, '');
  const m = s.match(/^(\d+(?:\.\d+)?)(万元?|元|[wW])?$/);
  if (!m) return null;
  const val = Number(m[1]);
  if (!Number.isFinite(val) || val <= 0) return null;
  if (m[2] === '元') return Number((val / 10000).toFixed(4));
  if (!m[2] && val > 2000) return Number((val / 10000).toFixed(4));
  return Number(val.toFixed(4));
}

function parseMileageKm(raw) {
  if (raw == null || raw === '') return null;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) return Math.round(raw);
  const s = String(raw).normalize('NFKC').replace(/[\s,]/g, '');
  const m = s.match(/^(\d+(?:\.\d+)?)(万)?(?:公里|千米|km)?$/i);
  if (!m) return null;
  const km = Math.round(Number(m[1]) * (m[2] ? 10000 : 1));
  return Number.isFinite(km) && km >= 0 && km <= 2000000 ? km : null;
}

function parseYear(raw) {
  if (raw == null || raw === '') return null;
  const m = String(raw).match(/(19\d\d|20\d\d)/);
  return m ? Number(m[1]) : null;
}

function extractBrandSeries(title, hintBrand, hintSeries) {
  const cleanTitle = String(title || '').normalize('NFKC').trim();
  const short = cleanTitle.split(/\s+\d{4}款|\s+(?:xDrive|sDrive)\S+/i)[0].replace(/（平行进口）|\(平行进口\)/g, '').trim();
  let brand = String(hintBrand || '').trim();
  let series = String(hintSeries || '').trim();

  if (!brand) {
    const sorted = [...KNOWN_BRANDS].sort((a, b) => b.length - a.length);
    for (const b of sorted) {
      if (short.toLowerCase().startsWith(b.toLowerCase())) {
        brand = b;
        break;
      }
    }
  }
  if (!series && short) {
    const parts = short.split(/\s+/).filter(Boolean);
    if (brand && parts[0]?.toLowerCase() === brand.toLowerCase() && parts.length >= 2) {
      series = brand + ' ' + parts[1];
    } else if (brand && short.toLowerCase().startsWith(brand.toLowerCase())) {
      const rest = short.slice(brand.length).trim().split(/\s+/)[0];
      series = rest ? brand + ' ' + rest : brand;
    } else if (parts.length >= 2) {
      brand = brand || parts[0];
      series = parts[0] + ' ' + parts[1];
    } else {
      series = short;
    }
  }
  // Ensure series is normalized nicely: e.g. if hintSeries is "汉兰达" and brand is "丰田", store "丰田 汉兰达"
  if (brand && series && !series.toLowerCase().includes(brand.toLowerCase())) {
    series = brand + ' ' + series;
  }
  return { brand: brand || '', series: series || short || '' };
}

function safeJsonParse(raw, fallback) {
  if (!raw) return fallback;
  try { return JSON.parse(raw); } catch { return fallback; }
}

function computeLandedTotalWan(basePriceWan, costs) {
  if (!costs || typeof costs !== 'object') return null;
  const target = parsePriceWan(costs.targetPriceWan);
  const base = target ?? basePriceWan;
  if (base == null || base <= 0) return null;
  const feeKeys = ['serviceFeeYuan', 'transferFeeYuan', 'prepFeeYuan', 'insuranceYuan'];
  let extraYuan = 0;
  let hasAnyCost = target != null;
  for (const k of feeKeys) {
    const v = Number(costs[k]);
    if (Number.isFinite(v) && v > 0) {
      extraYuan += v;
      hasAnyCost = true;
    }
  }
  if (!hasAnyCost) return null;
  return Number((base + extraYuan / 10000).toFixed(4));
}

function quantile(sorted, q) {
  if (!sorted.length) return null;
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  const next = sorted[base + 1] ?? sorted[base];
  return Number((sorted[base] + rest * (next - sorted[base])).toFixed(2));
}

function validAttachmentImage(mime, buf) {
  if (!Buffer.isBuffer(buf) || !buf.length || buf.length > 10 * 1024 * 1024) return null;
  if (mime === 'image/jpeg' && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (mime === 'image/png' && buf.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'png';
  if (mime === 'image/webp' && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'webp';
  return null;
}

function daysBetween(isoStart, nowMs = Date.now()) {
  const start = Date.parse(isoStart);
  if (!Number.isFinite(start)) return 0;
  return Math.max(0, Math.floor((nowMs - start) / 86400000));
}

function compactName(s) {
  return String(s || '').normalize('NFKC').toLowerCase().replace(/[\s()（）·]/g, '');
}

function createListingsRepo(db, { covers, referencesRepo } = {}) {
  function getHistoryMap(ids) {
    const map = new Map();
    if (!ids.length) return map;
    const placeholders = ids.map(() => '?').join(',');
    const rows = db.prepare(`SELECT * FROM price_history WHERE listing_id IN (${placeholders}) ORDER BY observed_at ASC, id ASC`).all(...ids);
    for (const r of rows) {
      if (!map.has(r.listing_id)) map.set(r.listing_id, []);
      map.get(r.listing_id).push(r);
    }
    return map;
  }

  function getInspectionsMap(ids) {
    const map = new Map();
    if (!ids.length) return map;
    const placeholders = ids.map(() => '?').join(',');
    const rows = db.prepare(`SELECT * FROM inspections WHERE listing_id IN (${placeholders})`).all(...ids);
    for (const r of rows) map.set(r.listing_id, r);
    return map;
  }

  function getSeriesStatsMap() {
    const rows = db.prepare(`
      SELECT series, price_wan, list_price_wan, id
      FROM listings
      WHERE status = 'active' AND rejected = 0 AND series != ''
    `).all();
    const groups = new Map();
    for (const r of rows) {
      const p = r.price_wan ?? r.list_price_wan;
      if (p == null || p <= 0) continue;
      if (!groups.has(r.series)) groups.set(r.series, []);
      groups.get(r.series).push(p);
    }
    const stats = new Map();
    for (const [series, prices] of groups) {
      prices.sort((a, b) => a - b);
      stats.set(series, {
        count: prices.length,
        medianPriceWan: quantile(prices, 0.5),
        p25PriceWan: quantile(prices, 0.25),
        p75PriceWan: quantile(prices, 0.75),
      });
    }
    return stats;
  }

  function formatInspection(row) {
    if (!row) {
      return {
        stage: 'watch',
        note: '',
        overrideFields: {},
        costs: {},
        checklist: {},
        attachments: [],
        verifiedAt: null,
        updatedAt: null,
      };
    }
    return {
      stage: row.stage || 'watch',
      note: row.note || '',
      overrideFields: safeJsonParse(row.override_fields_json, {}),
      costs: safeJsonParse(row.costs_json, {}),
      checklist: safeJsonParse(row.checklist_json, {}),
      attachments: safeJsonParse(row.attachments_json, []),
      verifiedAt: row.verified_at || null,
      updatedAt: row.updated_at || null,
    };
  }

  function formatListing(row, history, inspRow, seriesStats, nowMs = Date.now()) {
    const inspection = formatInspection(inspRow);
    const overrides = inspection.overrideFields || {};
    const overridePriceWan = parsePriceWan(overrides.price);
    const platformPriceWan = row.price_wan ?? row.list_price_wan;
    const effectivePriceWan = overridePriceWan ?? platformPriceWan;

    const activePrices = (history || []).filter(h => h.price_wan != null && h.price_wan > 0);
    const initialPriceWan = activePrices.length ? activePrices[0].price_wan : platformPriceWan;
    const priceDropWan = (initialPriceWan != null && platformPriceWan != null)
      ? Number((initialPriceWan - platformPriceWan).toFixed(4))
      : 0;

    const checkEntries = Object.values(inspection.checklist || {});
    const checklistDone = checkEntries.filter(c => c && c.status && c.status !== 'pending').length;
    const checklistFails = checkEntries.filter(c => c && c.status === 'fail').length;
    const checklistWarns = checkEntries.filter(c => c && c.status === 'warn').length;
    const landedTotalWan = computeLandedTotalWan(effectivePriceWan, inspection.costs);

    const sStat = row.series ? seriesStats.get(row.series) : null;
    const marketPosition = (sStat && sStat.count >= 3 && effectivePriceWan != null && sStat.medianPriceWan > 0)
      ? {
          medianPriceWan: sStat.medianPriceWan,
          sampleCount: sStat.count,
          deviationPct: Number((((effectivePriceWan - sStat.medianPriceWan) / sStat.medianPriceWan) * 100).toFixed(1)),
        }
      : null;

    let media = safeJsonParse(row.media_json, []);
    if (covers && row.source === 'guazi' && media.length) {
      const reg = covers.register({ id: 'guazi', coverHosts: ['image-public.guazistatic.com', 'image-pub.guazistatic.com'] }, { source: 'guazi', url: row.url, media });
      media = reg.media || media;
    }

    const extra = safeJsonParse(row.extra_json, {});
    const effectiveCity = overrides.city || row.car_city || '';
    const isForeignCity = Boolean(
      (row.station_city && row.car_city && row.car_city !== row.station_city) ||
      (row.station_city && !row.car_city && row.display_city && row.display_city !== row.station_city)
    );

    return {
      id: row.id,
      source: row.source,
      sourceLabel: row.source_label || (row.source === 'guazi' ? '瓜子二手车' : row.source),
      url: row.url,
      listingId: row.listing_id || '',
      title: row.title,
      brand: row.brand || '',
      series: row.series || '',
      modelYear: row.model_year,
      registrationYear: row.registration_year,
      licenseDate: overrides.licenseDate || row.license_date || (row.registration_year ? row.registration_year + '年' : ''),
      platformLicenseDate: row.license_date || '',
      mileageKm: parseMileageKm(overrides.mileage) ?? row.mileage_km,
      mileageText: overrides.mileage || row.mileage_text || (row.mileage_km != null ? (row.mileage_km / 10000).toFixed(2) + '万公里' : ''),
      platformMileageText: row.mileage_text || '',
      listPriceWan: row.list_price_wan,
      priceWan: row.price_wan,
      platformPriceWan,
      effectivePriceWan,
      priceText: overrides.price || row.price_text || row.price_note || (effectivePriceWan != null ? effectivePriceWan + '万' : ''),
      platformPriceText: row.price_text || row.price_note || (platformPriceWan != null ? platformPriceWan + '万' : ''),
      priceNote: row.price_note || '',
      stationCity: row.station_city || '',
      displayCity: row.display_city || '',
      carCity: effectiveCity,
      platformCarCity: row.car_city || '',
      cityNote: row.city_note || '',
      isForeignCity,
      conditionText: overrides.condition || row.condition_text || '',
      transferCount: overrides.transferCount || row.transfer_count || '',
      gearbox: overrides.gearbox || row.gearbox || '',
      color: row.color || '',
      energy: row.energy || '',
      media,
      extra,
      status: row.status,
      detailVerified: Boolean(row.detail_verified),
      firstSeenAt: row.first_seen_at,
      lastSeenAt: row.last_seen_at,
      lastVerifiedAt: row.last_verified_at,
      checkedAt: row.checked_at,
      starred: Boolean(row.starred),
      rejected: Boolean(row.rejected),
      rejectReason: row.reject_reason || '',
      rejectedAt: row.rejected_at || null,
      daysOnMarket: daysBetween(row.first_seen_at, nowMs),
      initialPriceWan,
      currentPriceWan: platformPriceWan,
      priceDropWan,
      priceChangeCount: Math.max(0, activePrices.length - 1),
      inspectionSummary: {
        stage: inspection.stage,
        checklistDone,
        checklistTotal: CHECKLIST_IDS.length,
        checklistFails,
        checklistWarns,
        landedTotalWan,
        hasNotes: Boolean(inspection.note && inspection.note.trim()),
        attachmentsCount: (inspection.attachments || []).length,
      },
      marketPosition,
    };
  }

  function upsertListing(input, { kind = 'list', markStarred = false, observedAt, hintBrand, hintSeries, stationCity } = {}) {
    const source = String(input.source || 'guazi');
    const url = String(input.url || '').trim();
    if (!url) throw new Error('车源缺少链接');
    const id = itemId(source, url);
    const ts = observedAt || input.lastVerifiedAt || nowISO();
    const extra = input.extra || {};
    const title = String(input.title || '').trim() || '未命名车源';

    const existing = db.prepare('SELECT * FROM listings WHERE id = ?').get(id);
    const parsedBS = extractBrandSeries(
      title,
      hintBrand || extra.brand || existing?.brand,
      hintSeries || extra.series || existing?.series,
    );

    const listPriceWan = parsePriceWan(extra.listPrice) ?? existing?.list_price_wan ?? null;
    const detailPriceWan = kind === 'detail' ? parsePriceWan(extra.price) : null;
    const priceWan = kind === 'detail'
      ? (detailPriceWan ?? existing?.price_wan ?? null)
      : (existing?.detail_verified ? existing.price_wan : (existing?.price_wan ?? null));

    const effectivePriceWan = priceWan ?? listPriceWan;
    const priceText = kind === 'detail'
      ? (extra.price || '')
      : (existing?.detail_verified ? (existing.price_text || extra.listPrice || '') : (extra.listPrice || existing?.price_text || ''));
    const priceNote = kind === 'detail' ? (extra.priceNote || '') : (existing?.price_note || extra.priceNote || '');

    const mileageText = extra.mileage || existing?.mileage_text || '';
    const mileageKm = parseMileageKm(extra.mileage) ?? existing?.mileage_km ?? null;
    const licenseDate = extra.licenseDate || extra.registrationYear || existing?.license_date || '';
    const registrationYear = parseYear(extra.licenseDate || extra.registrationYear) ?? existing?.registration_year ?? null;
    const modelYear = parseYear(extra.modelYear || title.match(/(\d{4})款/)?.[1]) ?? existing?.model_year ?? null;

    const stCity = stationCity || extra.stationCity || existing?.station_city || '';
    const dispCity = extra.displayCity || existing?.display_city || '';
    const carCity = kind === 'detail' ? (extra.carCity || extra.city || '') : (existing?.car_city || extra.carCity || extra.city || '');
    const cityNote = kind === 'detail' ? (extra.cityNote || '') : (existing?.city_note || extra.cityNote || '');

    const prevMedia = existing ? safeJsonParse(existing.media_json, []) : [];
    const newMedia = (Array.isArray(input.media) ? input.media : []).filter(m => m && typeof m.url === 'string');
    const media = (kind === 'detail' && newMedia.length)
      ? newMedia
      : (prevMedia.some(m => m.local) ? prevMedia : (newMedia.length ? newMedia : prevMedia));

    const mergedExtra = { ...(existing ? safeJsonParse(existing.extra_json, {}) : {}), ...extra };
    const isNew = !existing;
    const prevEffectivePrice = existing ? (existing.price_wan ?? existing.list_price_wan) : null;

    if (!existing) {
      db.prepare(`
        INSERT INTO listings (
          id, source, source_label, url, listing_id, title, brand, series,
          model_year, registration_year, license_date, mileage_km, mileage_text,
          list_price_wan, price_wan, price_text, price_note,
          station_city, display_city, car_city, city_note,
          condition_text, transfer_count, gearbox, color, energy,
          media_json, extra_json, raw_json, status, detail_verified,
          first_seen_at, last_seen_at, last_verified_at, checked_at, starred
        ) VALUES (
          ?, ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?,
          ?, ?, ?, ?,
          ?, ?, ?, ?,
          ?, ?, ?, ?, ?,
          ?, ?, ?, 'active', ?,
          ?, ?, ?, ?, ?
        )
      `).run(
        id, source, input.sourceLabel || (source === 'guazi' ? '瓜子二手车' : source), url,
        extra.listingId || '', title, parsedBS.brand, parsedBS.series,
        modelYear, registrationYear, licenseDate, mileageKm, mileageText,
        listPriceWan, priceWan, priceText, priceNote,
        stCity, dispCity, carCity, cityNote,
        extra.condition || '', extra.transferCount || '', extra.gearbox || '', extra.color || '', extra.energy || '',
        JSON.stringify(media), JSON.stringify(mergedExtra), input.raw ? JSON.stringify(input.raw).slice(0, 4000) : null,
        kind === 'detail' ? 1 : 0,
        ts, ts, kind === 'detail' ? ts : null, ts, markStarred ? 1 : 0,
      );
    } else {
      const nextVerified = kind === 'detail' ? 1 : existing.detail_verified;
      const nextLastVerified = kind === 'detail' ? ts : existing.last_verified_at;
      const nextStarred = (existing.starred || markStarred) ? 1 : 0;
      const nextStatus = kind === 'detail' ? 'active' : (existing.status === 'unavailable' ? 'unavailable' : 'active');
      const nextLastSeen = ts > existing.last_seen_at ? ts : existing.last_seen_at;
      const nextFirstSeen = ts < existing.first_seen_at ? ts : existing.first_seen_at;

      db.prepare(`
        UPDATE listings SET
          source_label = ?, listing_id = ?, title = ?, brand = ?, series = ?,
          model_year = ?, registration_year = ?, license_date = ?, mileage_km = ?, mileage_text = ?,
          list_price_wan = ?, price_wan = ?, price_text = ?, price_note = ?,
          station_city = ?, display_city = ?, car_city = ?, city_note = ?,
          condition_text = ?, transfer_count = ?, gearbox = ?, color = ?, energy = ?,
          media_json = ?, extra_json = ?, raw_json = COALESCE(?, raw_json),
          status = ?, detail_verified = ?, first_seen_at = ?, last_seen_at = ?,
          last_verified_at = ?, checked_at = ?, starred = ?
        WHERE id = ?
      `).run(
        input.sourceLabel || existing.source_label || (source === 'guazi' ? '瓜子二手车' : source),
        extra.listingId || existing.listing_id || '',
        kind === 'detail' ? title : (existing.detail_verified ? existing.title : title),
        parsedBS.brand || existing.brand,
        parsedBS.series || existing.series,
        modelYear ?? existing.model_year,
        registrationYear ?? existing.registration_year,
        licenseDate || existing.license_date,
        mileageKm ?? existing.mileage_km,
        mileageText || existing.mileage_text,
        listPriceWan, priceWan, priceText, priceNote,
        stCity, dispCity, carCity, cityNote,
        extra.condition || existing.condition_text || '',
        extra.transferCount || existing.transfer_count || '',
        extra.gearbox || existing.gearbox || '',
        extra.color || existing.color || '',
        extra.energy || existing.energy || '',
        JSON.stringify(media), JSON.stringify(mergedExtra),
        input.raw ? JSON.stringify(input.raw).slice(0, 4000) : null,
        nextStatus, nextVerified, nextFirstSeen, nextLastSeen,
        nextLastVerified, ts, nextStarred, id,
      );
    }

    // Record price_history only when effective price or status changes.
    const latestHist = db.prepare('SELECT * FROM price_history WHERE listing_id = ? ORDER BY observed_at DESC, id DESC LIMIT 1').get(id);
    const statusAfter = kind === 'detail' ? 'active' : (existing?.status === 'unavailable' ? 'unavailable' : 'active');
    const shouldInsertHist = !latestHist ||
      latestHist.status !== statusAfter ||
      (effectivePriceWan != null && latestHist.price_wan !== effectivePriceWan) ||
      (kind === 'detail' && latestHist.kind === 'list' && latestHist.price_wan !== effectivePriceWan);

    if (shouldInsertHist && (effectivePriceWan != null || statusAfter === 'unavailable' || !latestHist)) {
      db.prepare(`
        INSERT INTO price_history(listing_id, price_wan, price_text, status, kind, observed_at)
        VALUES(?, ?, ?, ?, ?, ?)
      `).run(
        id,
        effectivePriceWan,
        priceText || (effectivePriceWan != null ? effectivePriceWan + '万' : ''),
        statusAfter,
        kind,
        ts,
      );
    }

    const priceDeltaWan = (!isNew && prevEffectivePrice != null && effectivePriceWan != null)
      ? Number((effectivePriceWan - prevEffectivePrice).toFixed(4))
      : 0;

    return { id, isNew, prevPriceWan: prevEffectivePrice, currentPriceWan: effectivePriceWan, priceDeltaWan };
  }

  function seedObservation(id, obs) {
    if (!obs || !obs.at) return;
    const priceWan = parsePriceWan(obs.value);
    const status = obs.unavailable ? 'unavailable' : 'active';
    db.prepare(`
      INSERT INTO price_history(listing_id, price_wan, price_text, status, kind, observed_at)
      VALUES(?, ?, ?, ?, 'detail', ?)
    `).run(id, priceWan, obs.value || '', status, obs.at);
  }

  function markUnavailable(id, at = nowISO()) {
    const existing = db.prepare('SELECT id FROM listings WHERE id = ?').get(id);
    if (!existing) throw new Error('找不到这条车源');
    db.prepare(`UPDATE listings SET status = 'unavailable', checked_at = ? WHERE id = ?`).run(at, id);
    const latest = db.prepare('SELECT status FROM price_history WHERE listing_id = ? ORDER BY observed_at DESC, id DESC LIMIT 1').get(id);
    if (!latest || latest.status !== 'unavailable') {
      db.prepare(`INSERT INTO price_history(listing_id, price_wan, price_text, status, kind, observed_at) VALUES(?, NULL, '已下架', 'unavailable', 'detail', ?)`).run(id, at);
    }
    return getListingDetail(id);
  }

  function queryListings(params = {}) {
    const q = String(params.q || '').trim().toLowerCase();
    const brand = String(params.brand || '').trim();
    const series = String(params.series || '').trim();
    const city = String(params.city || '').trim();
    const maxPrice = Number(params.maxPrice) > 0 ? Number(params.maxPrice) : null;
    const maxKmWan = Number(params.maxKm) > 0 ? Number(params.maxKm) : null;
    const minYear = Number(params.minYear) > 0 ? Number(params.minYear) : null;
    const starred = params.starred === '1' || params.starred === true;
    const rejected = params.rejected === '1' || params.rejected === true;
    const hideRejected = params.hideRejected === '1' || params.hideRejected === true;
    const priceDropOnly = params.priceDropOnly === '1' || params.priceDropOnly === true;
    const localOnly = params.localOnly === '1' || params.localOnly === true;
    const verifiedOnly = params.verifiedOnly === '1' || params.verifiedOnly === true;
    const stage = String(params.stage || '').trim();
    const sort = String(params.sort || 'newest');
    const page = Math.max(1, parseInt(params.page, 10) || 1);
    const pageSize = Math.min(100, Math.max(1, parseInt(params.pageSize, 10) || 12));

    const rows = db.prepare('SELECT * FROM listings ORDER BY last_seen_at DESC').all();
    const ids = rows.map(r => r.id);
    const histMap = getHistoryMap(ids);
    const inspMap = getInspectionsMap(ids);
    const seriesStats = getSeriesStatsMap();
    const nowMs = Date.now();

    const citiesSet = new Set();
    const brandsSet = new Set();
    const seriesSet = new Set();

    const formatted = rows.map(r => {
      if (r.station_city) citiesSet.add(r.station_city);
      if (r.display_city) citiesSet.add(r.display_city);
      if (r.car_city) citiesSet.add(r.car_city);
      if (r.brand) brandsSet.add(r.brand);
      if (r.series) seriesSet.add(r.series);
      return formatListing(r, histMap.get(r.id), inspMap.get(r.id), seriesStats, nowMs);
    });

    const terms = q.split(/\s+/).filter(Boolean);
    const filtered = formatted.filter(item => {
      if (starred && !item.starred) return false;
      if (rejected && !item.rejected) return false;
      if (hideRejected && !rejected && item.rejected) return false;
      if (brand && item.brand !== brand) return false;
      if (series && item.series !== series) return false;
      if (city && item.stationCity !== city && item.displayCity !== city && item.carCity !== city) return false;
      if (maxPrice != null && (item.effectivePriceWan == null || item.effectivePriceWan > maxPrice)) return false;
      if (maxKmWan != null && (item.mileageKm == null || item.mileageKm > maxKmWan * 10000)) return false;
      if (minYear != null && (item.registrationYear == null || item.registrationYear < minYear)) return false;
      if (priceDropOnly && !(item.priceDropWan > 0)) return false;
      if (localOnly && item.isForeignCity) return false;
      if (verifiedOnly && !item.detailVerified) return false;
      if (stage && item.inspectionSummary.stage !== stage) return false;
      if (terms.length) {
        const hay = [item.title, item.brand, item.series, item.displayCity, item.carCity, item.stationCity, item.rejectReason, item.sourceLabel].join(' ').toLowerCase();
        if (!terms.every(t => hay.includes(t))) return false;
      }
      return true;
    });

    const numSort = (getter, dir = 1) => (a, b) => {
      const x = getter(a), y = getter(b);
      if (x == null && y == null) return 0;
      if (x == null) return 1;
      if (y == null) return -1;
      return dir * (x - y);
    };

    if (sort === 'price_asc') filtered.sort(numSort(i => i.effectivePriceWan, 1));
    else if (sort === 'price_desc') filtered.sort(numSort(i => i.effectivePriceWan, -1));
    else if (sort === 'mileage_asc') filtered.sort(numSort(i => i.mileageKm, 1));
    else if (sort === 'year_desc') filtered.sort(numSort(i => i.registrationYear, -1));
    else if (sort === 'drop_desc') filtered.sort(numSort(i => i.priceDropWan, -1));
    else if (sort === 'days_desc') filtered.sort(numSort(i => i.daysOnMarket, -1));
    else if (sort === 'deviation_asc') filtered.sort(numSort(i => i.marketPosition?.deviationPct, 1));
    else if (rejected) filtered.sort((a, b) => String(b.rejectedAt || '').localeCompare(String(a.rejectedAt || '')));
    else filtered.sort((a, b) => String(b.lastSeenAt || '').localeCompare(String(a.lastSeenAt || '')));

    const total = filtered.length;
    const unpaged = params.unpaged === true;
    const totalPages = unpaged ? 1 : Math.max(1, Math.ceil(total / pageSize));
    const safePage = unpaged ? 1 : Math.min(totalPages, page);
    const items = unpaged ? filtered : filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

    return {
      items,
      total,
      page: safePage,
      pageSize: unpaged ? total : pageSize,
      totalPages,
      facets: {
        cities: [...citiesSet].sort(),
        brands: [...brandsSet].sort(),
        series: [...seriesSet].sort(),
      },
    };
  }

  function getListingDetail(id) {
    const row = db.prepare('SELECT * FROM listings WHERE id = ?').get(id);
    if (!row) return null;
    const history = db.prepare('SELECT * FROM price_history WHERE listing_id = ? ORDER BY observed_at ASC, id ASC').all(id);
    const inspRow = db.prepare('SELECT * FROM inspections WHERE listing_id = ?').get(id);
    const seriesStats = getSeriesStatsMap();
    const item = formatListing(row, history, inspRow, seriesStats);
    const inspection = formatInspection(inspRow);

    let matchedRefs = [];
    if (referencesRepo) {
      const refs = referencesRepo.list();
      const targetSeries = compactName(item.series || item.title.split(/\s+\d{4}款/)[0]);
      const localCity = compactName(item.carCity || item.displayCity).replace(/市$/, '');
      matchedRefs = refs.filter(r => {
        if (r.group !== 'car') return false;
        const rc = compactName(r.city).replace(/市$/, '');
        if (rc && localCity && rc !== localCity) return false;
        const rn = compactName(r.name);
        return rn && targetSeries && (rn === targetSeries || targetSeries.includes(rn) || rn.includes(targetSeries));
      });
    }

    return {
      item,
      priceHistory: history.map(h => ({
        id: h.id,
        priceWan: h.price_wan,
        priceText: h.price_text,
        status: h.status,
        kind: h.kind,
        observedAt: h.observed_at,
      })),
      inspection,
      references: matchedRefs,
    };
  }

  function setStarred(id, starred) {
    const existing = db.prepare('SELECT id FROM listings WHERE id = ?').get(id);
    if (!existing) throw new Error('找不到这条车源');
    db.prepare('UPDATE listings SET starred = ? WHERE id = ?').run(starred ? 1 : 0, id);
    return getListingDetail(id);
  }

  function setRejected(id, rejected, reason = '') {
    const existing = db.prepare('SELECT id FROM listings WHERE id = ?').get(id);
    if (!existing) throw new Error('找不到这条车源');
    const cleanReason = rejected ? String(reason || '暂不考虑').trim().slice(0, 200) : '';
    const at = rejected ? nowISO() : null;
    if (rejected) {
      db.prepare('UPDATE listings SET rejected = 1, reject_reason = ?, rejected_at = ?, starred = 0 WHERE id = ?').run(cleanReason, at, id);
    } else {
      db.prepare("UPDATE listings SET rejected = 0, reject_reason = '', rejected_at = NULL WHERE id = ?").run(id);
    }
    return getListingDetail(id);
  }

  function updateInspection(id, patch = {}) {
    const existing = db.prepare('SELECT id FROM listings WHERE id = ?').get(id);
    if (!existing) throw new Error('找不到这条车源');
    const curRow = db.prepare('SELECT * FROM inspections WHERE listing_id = ?').get(id);
    const cur = formatInspection(curRow);

    const stage = VALID_STAGES.has(patch.stage) ? patch.stage : cur.stage;
    const note = typeof patch.note === 'string' ? patch.note.trim().slice(0, 3000) : cur.note;

    const overrideFields = { ...cur.overrideFields };
    if (patch.overrideFields && typeof patch.overrideFields === 'object') {
      for (const k of ['price', 'licenseDate', 'mileage', 'city', 'condition', 'transferCount', 'gearbox']) {
        if (!Object.hasOwn(patch.overrideFields, k)) continue;
        const val = String(patch.overrideFields[k] ?? '').trim().slice(0, 120);
        if (val) overrideFields[k] = val;
        else delete overrideFields[k];
      }
      if (overrideFields.price && parsePriceWan(overrideFields.price) == null) {
        throw new Error('手填挂牌价格式有误，例如 12.8万 或 128000元');
      }
    }

    const costs = { ...cur.costs };
    if (patch.costs && typeof patch.costs === 'object') {
      for (const k of ['targetPriceWan', 'serviceFeeYuan', 'transferFeeYuan', 'prepFeeYuan', 'insuranceYuan', 'newCarMsrpWan']) {
        if (!Object.hasOwn(patch.costs, k)) continue;
        const raw = patch.costs[k];
        if (raw === '' || raw == null) {
          delete costs[k];
          continue;
        }
        const n = Number(raw);
        if (!Number.isFinite(n) || n < 0 || n > 1000000) throw new Error('费用数字格式有误');
        costs[k] = n;
      }
    }

    const checklist = { ...cur.checklist };
    if (patch.checklist && typeof patch.checklist === 'object') {
      for (const cid of CHECKLIST_IDS) {
        if (!Object.hasOwn(patch.checklist, cid)) continue;
        const entry = patch.checklist[cid];
        if (!entry || typeof entry !== 'object') continue;
        const status = VALID_CHECK_STATUS.has(entry.status) ? entry.status : 'pending';
        const itemNote = String(entry.note ?? '').trim().slice(0, 300);
        checklist[cid] = { status, note: itemNote };
      }
    }

    const updatedAt = nowISO();
    const verifiedAt = patch.verified === true
      ? (patch.verifiedAt || updatedAt)
      : (patch.verified === false ? null : cur.verifiedAt);

    db.prepare(`
      INSERT INTO inspections (listing_id, stage, note, override_fields_json, costs_json, checklist_json, attachments_json, verified_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(listing_id) DO UPDATE SET
        stage = excluded.stage,
        note = excluded.note,
        override_fields_json = excluded.override_fields_json,
        costs_json = excluded.costs_json,
        checklist_json = excluded.checklist_json,
        verified_at = excluded.verified_at,
        updated_at = excluded.updated_at
    `).run(
      id, stage, note,
      JSON.stringify(overrideFields),
      JSON.stringify(costs),
      JSON.stringify(checklist),
      JSON.stringify(cur.attachments || []),
      verifiedAt,
      updatedAt,
    );

    return getListingDetail(id);
  }

  function addAttachment(id, { filename, mime, buffer }, mediaDir) {
    const existing = db.prepare('SELECT id FROM listings WHERE id = ?').get(id);
    if (!existing) throw new Error('找不到这条车源');
    const ext = validAttachmentImage(mime, buffer);
    if (!ext) throw new Error('仅支持 10 MB 内的 JPG、PNG 或 WebP 图片');

    const attId = randomUUID().slice(0, 12);
    const dir = path.join(mediaDir, 'attachments', id);
    fs.mkdirSync(dir, { recursive: true });
    const storedName = attId + '.' + ext;
    fs.writeFileSync(path.join(dir, storedName), buffer);

    const curRow = db.prepare('SELECT * FROM inspections WHERE listing_id = ?').get(id);
    const cur = formatInspection(curRow);
    const safeName = String(filename || storedName).replace(/[\\/:*?"<>|]/g, '_').slice(0, 120);
    const nextAttachments = [...(cur.attachments || []), {
      id: attId,
      name: safeName,
      url: 'media/attachments/' + id + '/' + storedName,
      mime,
      addedAt: nowISO(),
    }];

    db.prepare(`
      INSERT INTO inspections (listing_id, stage, note, override_fields_json, costs_json, checklist_json, attachments_json, verified_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(listing_id) DO UPDATE SET attachments_json = excluded.attachments_json, updated_at = excluded.updated_at
    `).run(
      id, cur.stage, cur.note, JSON.stringify(cur.overrideFields),
      JSON.stringify(cur.costs), JSON.stringify(cur.checklist),
      JSON.stringify(nextAttachments), cur.verifiedAt, nowISO(),
    );

    return getListingDetail(id);
  }

  function removeAttachment(id, attId, mediaDir) {
    const curRow = db.prepare('SELECT * FROM inspections WHERE listing_id = ?').get(id);
    if (!curRow) throw new Error('未找到核查附件');
    const cur = formatInspection(curRow);
    const target = (cur.attachments || []).find(a => a.id === attId);
    if (!target) throw new Error('附件不存在或已删除');
    const nextAttachments = cur.attachments.filter(a => a.id !== attId);
    const rel = String(target.url || '').replace(/^media\//, '');
    const full = path.resolve(path.join(mediaDir, rel));
    if (full.startsWith(path.resolve(mediaDir) + path.sep) && fs.existsSync(full)) {
      fs.unlinkSync(full);
    }
    db.prepare('UPDATE inspections SET attachments_json = ?, updated_at = ? WHERE listing_id = ?')
      .run(JSON.stringify(nextAttachments), nowISO(), id);
    return getListingDetail(id);
  }

  function getMarketAnalytics({ series, city, minYear, maxPrice, maxKm } = {}) {
    const rows = db.prepare('SELECT * FROM listings ORDER BY last_seen_at DESC').all();
    const ids = rows.map(r => r.id);
    const histMap = getHistoryMap(ids);
    const inspMap = getInspectionsMap(ids);
    const seriesStats = getSeriesStatsMap();

    const seriesCounts = new Map();
    for (const r of rows) {
      if (!r.series) continue;
      seriesCounts.set(r.series, (seriesCounts.get(r.series) || 0) + 1);
    }
    const seriesOptions = [...seriesCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([name, count]) => ({ name, count }));

    const targetSeries = series || '';
    const minY = Number(minYear) > 0 ? Number(minYear) : null;
    const maxP = Number(maxPrice) > 0 ? Number(maxPrice) : null;
    const maxK = Number(maxKm) > 0 ? Number(maxKm) : null;

    const points = [];
    const activePrices = [];
    const activeKms = [];
    let droppedCount = 0;

    for (const r of rows) {
      const item = formatListing(r, histMap.get(r.id), inspMap.get(r.id), seriesStats);
      if (targetSeries && item.series !== targetSeries) continue;
      if (city && item.stationCity !== city && item.displayCity !== city && item.carCity !== city) continue;
      if (minY != null && (item.registrationYear == null || item.registrationYear < minY)) continue;
      if (maxP != null && (item.effectivePriceWan == null || item.effectivePriceWan > maxP)) continue;
      if (maxK != null && (item.mileageKm == null || item.mileageKm > maxK * 10000)) continue;
      if (item.effectivePriceWan == null || item.mileageKm == null) continue;

      if (!item.rejected && item.status === 'active') {
        activePrices.push(item.effectivePriceWan);
        activeKms.push(item.mileageKm / 10000);
        if (item.priceDropWan > 0) droppedCount++;
      }

      points.push({
        id: item.id,
        title: item.title,
        series: item.series,
        priceWan: item.effectivePriceWan,
        kmWan: Number((item.mileageKm / 10000).toFixed(2)),
        year: item.registrationYear,
        city: item.carCity || item.displayCity || item.stationCity,
        starred: item.starred,
        rejected: item.rejected,
        rejectReason: item.rejectReason,
        priceDropWan: item.priceDropWan,
        detailVerified: item.detailVerified,
        sourceLabel: item.sourceLabel,
      });
    }

    activePrices.sort((a, b) => a - b);
    let refs = [];
    if (referencesRepo) {
      const allRefs = referencesRepo.list();
      const targetCompact = compactName(targetSeries);
      refs = allRefs.filter(ref => {
        if (!targetSeries) return true;
        const rc = compactName(ref.name);
        return rc === targetCompact || rc.includes(targetCompact) || targetCompact.includes(rc);
      }).map(ref => ({
        id: ref.id,
        name: ref.name,
        spec: ref.spec,
        city: ref.city,
        priceWan: ref.price,
        kmWan: ref.km != null ? Number((ref.km / 10000).toFixed(2)) : null,
        date: ref.date,
        source: ref.source,
      }));
    }

    return {
      series: targetSeries,
      seriesOptions,
      points,
      references: refs,
      stats: {
        count: activePrices.length,
        medianPriceWan: quantile(activePrices, 0.5),
        p25PriceWan: quantile(activePrices, 0.25),
        p75PriceWan: quantile(activePrices, 0.75),
        lowestPriceWan: activePrices[0] ?? null,
        highestPriceWan: activePrices.at(-1) ?? null,
        avgKmWan: activeKms.length ? Number((activeKms.reduce((a, b) => a + b, 0) / activeKms.length).toFixed(2)) : null,
        droppedCount,
      },
    };
  }

  function getOverviewAnalytics() {
    const activeListings = db.prepare("SELECT COUNT(*) AS c FROM listings WHERE status = 'active' AND rejected = 0").get().c;
    const watchlistCount = db.prepare('SELECT COUNT(*) AS c FROM watch_targets').get().c;
    const starredCount = db.prepare('SELECT COUNT(*) AS c FROM listings WHERE starred = 1').get().c;
    const rejectedCount = db.prepare('SELECT COUNT(*) AS c FROM listings WHERE rejected = 1').get().c;
    const referencesCount = db.prepare('SELECT COUNT(*) AS c FROM deal_references').get().c;

    const allItems = queryListings({ hideRejected: true, unpaged: true, sort: 'newest' }).items;

    const droppedItems = allItems.filter(i => i.priceDropWan > 0).sort((a, b) => b.priceDropWan - a.priceDropWan);
    const seriesMap = new Map();
    for (const i of allItems) {
      if (!i.series) continue;
      seriesMap.set(i.series, (seriesMap.get(i.series) || 0) + 1);
    }
    const topSeries = [...seriesMap.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name, count]) => ({ name, count }));

    return {
      totals: {
        activeListings,
        watchlistCount,
        starredCount,
        rejectedCount,
        referencesCount,
        droppedCount: droppedItems.length,
      },
      topDrops: droppedItems.slice(0, 6),
      newestListings: allItems.slice(0, 6),
      topSeries,
    };
  }

  function findById(id) {
    return db.prepare('SELECT * FROM listings WHERE id = ?').get(id) || null;
  }

  return {
    itemId,
    upsertListing,
    seedObservation,
    markUnavailable,
    queryListings,
    getListingDetail,
    setStarred,
    setRejected,
    updateInspection,
    addAttachment,
    removeAttachment,
    getMarketAnalytics,
    getOverviewAnalytics,
    findById,
    CHECKLIST_IDS,
  };
}

module.exports = {
  createListingsRepo,
  itemId,
  parsePriceWan,
  parseMileageKm,
  parseYear,
  extractBrandSeries,
  computeLandedTotalWan,
  CHECKLIST_IDS,
};
