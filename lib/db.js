'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { nowISO } = require('../plugins/base');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS listings (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  source_label TEXT,
  url TEXT NOT NULL,
  listing_id TEXT,
  title TEXT NOT NULL,
  brand TEXT,
  series TEXT,
  model_year INTEGER,
  registration_year INTEGER,
  license_date TEXT,
  mileage_km INTEGER,
  mileage_text TEXT,
  list_price_wan REAL,
  price_wan REAL,
  price_text TEXT,
  price_note TEXT,
  station_city TEXT,
  display_city TEXT,
  car_city TEXT,
  city_note TEXT,
  condition_text TEXT,
  transfer_count TEXT,
  gearbox TEXT,
  color TEXT,
  energy TEXT,
  media_json TEXT NOT NULL DEFAULT '[]',
  extra_json TEXT NOT NULL DEFAULT '{}',
  raw_json TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  detail_verified INTEGER NOT NULL DEFAULT 0,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  last_verified_at TEXT,
  checked_at TEXT,
  starred INTEGER NOT NULL DEFAULT 0,
  rejected INTEGER NOT NULL DEFAULT 0,
  reject_reason TEXT NOT NULL DEFAULT '',
  rejected_at TEXT,
  UNIQUE(source, url)
);

CREATE TABLE IF NOT EXISTS price_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  price_wan REAL,
  price_text TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  kind TEXT NOT NULL DEFAULT 'list',
  observed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS inspections (
  listing_id TEXT PRIMARY KEY REFERENCES listings(id) ON DELETE CASCADE,
  stage TEXT NOT NULL DEFAULT 'watch',
  note TEXT NOT NULL DEFAULT '',
  override_fields_json TEXT NOT NULL DEFAULT '{}',
  costs_json TEXT NOT NULL DEFAULT '{}',
  checklist_json TEXT NOT NULL DEFAULT '{}',
  attachments_json TEXT NOT NULL DEFAULT '[]',
  verified_at TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS watch_targets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  brand TEXT NOT NULL DEFAULT '',
  series TEXT NOT NULL DEFAULT '',
  keyword TEXT NOT NULL DEFAULT '',
  cities_json TEXT NOT NULL DEFAULT '["sz"]',
  max_price_wan REAL,
  max_km_wan REAL,
  min_year INTEGER,
  pages_per_city INTEGER NOT NULL DEFAULT 2,
  model_filter_json TEXT,
  last_run_at TEXT,
  last_summary_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS deal_references (
  id TEXT PRIMARY KEY,
  group_name TEXT NOT NULL DEFAULT 'car',
  name TEXT NOT NULL,
  city TEXT NOT NULL DEFAULT '',
  date TEXT NOT NULL DEFAULT '',
  price REAL NOT NULL,
  km INTEGER,
  spec TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL,
  url TEXT NOT NULL DEFAULT '',
  file TEXT NOT NULL DEFAULT '',
  quote TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_listings_series ON listings(series);
CREATE INDEX IF NOT EXISTS idx_listings_brand ON listings(brand);
CREATE INDEX IF NOT EXISTS idx_listings_starred ON listings(starred);
CREATE INDEX IF NOT EXISTS idx_listings_rejected ON listings(rejected);
CREATE INDEX IF NOT EXISTS idx_listings_station ON listings(station_city);
CREATE INDEX IF NOT EXISTS idx_listings_last_seen ON listings(last_seen_at);
CREATE INDEX IF NOT EXISTS idx_price_history_listing ON price_history(listing_id, observed_at);
CREATE INDEX IF NOT EXISTS idx_deal_references_name ON deal_references(name);
`;

function openDatabase(dataDir) {
  let dbPath = ':memory:';
  if (dataDir !== ':memory:') {
    fs.mkdirSync(dataDir, { recursive: true });
    dbPath = path.join(dataDir, 'fathom-car.sqlite3');
  }
  const db = new DatabaseSync(dbPath);
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA synchronous = NORMAL;');
  }
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);
  // Keep existing keyword targets untouched when upgrading a v2 database.
  if (!db.prepare('PRAGMA table_info(watch_targets)').all().some(c => c.name === 'model_filter_json')) {
    db.exec('ALTER TABLE watch_targets ADD COLUMN model_filter_json TEXT');
  }
  return db;
}

function runInTransaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch {}
    throw err;
  }
}

function getMeta(db, key) {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key);
  return row ? row.value : null;
}

function setMeta(db, key, value) {
  db.prepare('INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, String(value));
}

function readJsonSafe(file) {
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    console.warn('[migrate] 无法读取旧文件 ' + path.basename(file) + '：' + err.message);
    return null;
  }
}

const CITY_LABELS = {
  sz: '深圳', gz: '广州', dg: '东莞', fs: '佛山', huizhou: '惠州', zh: '珠海', zs: '中山',
  hz: '杭州', bj: '北京', sh: '上海', cd: '成都', wh: '武汉', nj: '南京', cq: '重庆', tj: '天津',
};
const SITE = 'https://www.guazi.com';

function migrateLegacyJson(db, dataDir, { listingsRepo, referencesRepo }) {
  if (!dataDir || dataDir === ':memory:') return { skipped: true };
  if (getMeta(db, 'migrated_v1')) return { skipped: true };

  const stats = { references: 0, items: 0, cachedCards: 0 };

  // 1. Migrate car deal references
  const legacyRefs = readJsonSafe(path.join(dataDir, 'references.json'));
  const legacyItems = readJsonSafe(path.join(dataDir, 'items.json'));
  const legacyPages = readJsonSafe(path.join(dataDir, 'guazi-pages.json'));

  runInTransaction(db, () => {
    if (Array.isArray(legacyRefs)) {
      const carRefs = legacyRefs.filter(r => r && (!r.group || r.group === 'car'));
      if (carRefs.length) {
        stats.references = referencesRepo.importRaw(carRefs);
      }
    }

    // 2. Migrate saved items.json (candidates & manual entries)
    if (Array.isArray(legacyItems)) {
      for (const it of legacyItems) {
        if (!it || !it.url || it.source !== 'guazi') continue;
        const isDetail = Boolean(it.lastVerifiedAt && it.extra?.price);
        const { id } = listingsRepo.upsertListing(it, {
          kind: isDetail ? 'detail' : 'list',
          markStarred: Boolean(it.starred),
          observedAt: it.lastVerifiedAt || it.collectedAt || nowISO(),
        });
        if (it.observations && Array.isArray(it.observations)) {
          for (const obs of it.observations) {
            listingsRepo.seedObservation(id, obs);
          }
        }
        if (it.decision) {
          listingsRepo.updateInspection(id, {
            stage: it.decision.stage,
            note: it.decision.note,
            overrideFields: it.decision.fields || {},
            verified: Boolean(it.decision.verifiedAt),
            verifiedAt: it.decision.verifiedAt || null,
          });
        }
        if (it.unavailable) {
          listingsRepo.markUnavailable(id, it.checkedAt || it.lastVerifiedAt || nowISO());
        }
        stats.items++;
      }
    }

    // 3. Migrate cached Guazi pages (guazi-pages.json)
    if (Array.isArray(legacyPages)) {
      // Process city pages first, then brand, then series so series labels enrich earlier rows.
      const sorted = legacyPages
        .filter(entry => Array.isArray(entry) && typeof entry[0] === 'string' && Array.isArray(entry[1]?.cards))
        .sort((a, b) => a[0].split('/').length - b[0].split('/').length);

      const brandLabels = new Map();
      const seriesLabels = new Map();
      for (const [pagePath, data] of sorted) {
        const parts = pagePath.split('/').filter(Boolean);
        const choices = Array.isArray(data.choices) ? data.choices : [];
        if (parts.length === 1) {
          for (const [slug, label] of choices) brandLabels.set(slug, label);
        } else if (parts.length === 2) {
          for (const [slug, label] of choices) seriesLabels.set(parts[1] + '/' + slug, label);
        }
      }

      for (const [pagePath, data] of sorted) {
        const parts = pagePath.split('/').filter(Boolean);
        const cityCode = parts[0] || '';
        const stationCity = CITY_LABELS[cityCode] || cityCode;
        const brandLabel = parts[1] ? (brandLabels.get(parts[1]) || '') : '';
        const seriesLabel = parts[2] ? (seriesLabels.get(parts[1] + '/' + parts[2]) || '') : '';
        const observedAt = data.observedAt || nowISO();

        for (const c of data.cards) {
          if (!c || !/^\/car-detail\/c\d+\.html$/.test(c.href) || !c.title) continue;
          const [year, mileage, area] = String(c.desc || '').split(/\s*\|\s*/);
          const media = /^https:\/\/image-(?:public|pub)\.guazistatic\.com\//i.test(c.img || '')
            ? [{ url: c.img, type: 'image', alt: c.title }]
            : [];
          listingsRepo.upsertListing({
            source: 'guazi',
            sourceLabel: '瓜子二手车',
            url: SITE + c.href,
            title: c.title.trim(),
            media,
            extra: {
              listPrice: c.price || undefined,
              displayCity: area || undefined,
              stationCity,
              registrationYear: year || undefined,
              mileage: mileage || undefined,
              brand: brandLabel || undefined,
              series: seriesLabel || undefined,
            },
          }, { kind: 'list', observedAt });
          stats.cachedCards++;
        }
      }
    }

    setMeta(db, 'migrated_v1', JSON.stringify({ at: nowISO(), ...stats }));
  });
  return { skipped: false, ...stats };
}

module.exports = { openDatabase, runInTransaction, getMeta, setMeta, migrateLegacyJson, CITY_LABELS };
