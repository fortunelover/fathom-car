'use strict';

const { matchModel, normalizeModelFilter } = require('./model-matching');
const { getMeta, setMeta, runInTransaction } = require('./db');

// Personal records stay in the user's DB, independent of the replaceable public catalogue.
function createAtlas(db, listings) {
  db.exec(`CREATE TABLE IF NOT EXISTS atlas_notes (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    favorite INTEGER NOT NULL,
    note TEXT NOT NULL,
    modified TEXT NOT NULL,
    revision INTEGER NOT NULL
  )`);
  const listNotes = () => db.prepare('SELECT * FROM atlas_notes ORDER BY modified DESC, id').all()
    .map(row => ({ ...row, favorite: Boolean(row.favorite) }));

  function saveNote(body) {
    const { id, title, favorite, note, revision } = body || {};
    if (typeof id !== 'string' || !/^[a-zA-Z0-9._~-]{1,180}$/.test(id) ||
      typeof title !== 'string' || !title.trim() || title.length > 250 ||
      typeof favorite !== 'boolean' || typeof note !== 'string' || note.length > 12000 ||
      !Number.isSafeInteger(revision) || revision < 0) {
      throw new Error('车型笔记内容或版本号有误');
    }
    return runInTransaction(db, () => {
      const prev = db.prepare('SELECT revision FROM atlas_notes WHERE id = ?').get(id);
      if ((prev?.revision ?? 0) !== revision) throw new Error('此篇笔记已在其他页面修改，请复制内容后刷新重试');
      // Clients use 0 for absent notes. Retain only the last deleted revision so
      // a stale tab cannot overwrite a later note that reuses the same model ID.
      const deletedKey = 'atlas_note_deleted_revision:' + id;
      if (!note.trim() && !favorite) {
        if (prev) {
          setMeta(db, deletedKey, prev.revision);
          db.prepare('DELETE FROM atlas_notes WHERE id = ?').run(id);
        }
        return null;
      }
      const lastRevision = prev?.revision ?? Number(getMeta(db, deletedKey) ?? 0);
      const record = { id, title: title.trim(), favorite, note: note.trim(), modified: new Date().toISOString(), revision: lastRevision + 1 };
      db.prepare(`INSERT INTO atlas_notes (id,title,favorite,note,modified,revision) VALUES (?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET title=excluded.title, favorite=excluded.favorite,
        note=excluded.note, modified=excluded.modified, revision=excluded.revision`)
        .run(id, record.title, Number(favorite), record.note, record.modified, record.revision);
      return record;
    });
  }

  function matches(query) {
    const filter = normalizeModelFilter(query);
    if (!filter) throw new Error('请指定品牌和车型');
    const all = listings.queryListings({
      hideRejected: true, unpaged: true, maxPrice: query.maxPrice,
      maxKm: query.maxKm, minYear: query.minYear, city: query.city, sort: 'price_asc',
    });
    const matched = [], review = [];
    for (const item of all.items) {
      if (item.status === 'unavailable') continue;
      const { status, reasons } = matchModel(item, filter);
      if (status === 'exclude') continue;
      const group = status === 'match' ? matched : review;
      group.push({ item, reasons });
    }
    const prices = matched.map(r => r.item.effectivePriceWan).filter(v => v > 0);
    const middle = Math.floor(prices.length / 2);
    const median = prices.length < 3 ? null : Number(((prices[middle] + prices[(prices.length - 1) >> 1]) / 2).toFixed(2));
    return { matched, review, median, priced: prices.length };
  }

  return { listNotes, saveNote, matches };
}

module.exports = { createAtlas };
