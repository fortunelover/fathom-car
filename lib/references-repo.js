'use strict';
const { randomUUID } = require('node:crypto');

function clean(row) {
  if (!row || (row.group !== undefined && row.group !== 'car')) throw new Error('仅支持二手车成交参考');
  const text = (key, max = 120) => {
    const value = row[key] ?? '';
    if (typeof value !== 'string' && !(['price', 'km'].includes(key) && typeof value === 'number'))
      throw new Error('字段格式有误，请检查原文和金额');
    const s = String(value).trim();
    if (s.length > max) throw new Error('字段过长，请精简内容');
    return s;
  };
  const number = (key, label, optional = false) => {
    const s = text(key);
    if (!s && optional) return null;
    if (!/^\d{1,8}(\.\d{1,4})?$/.test(s) || (+s === 0 && key !== 'km')) throw new Error(label + '格式有误');
    return +s;
  };
  const name = text('name'), city = text('city', 40), note = text('note', 300), quote = text('quote', 800);
  const date = text('date'), source = text('source'), file = text('file', 240);
  if (!name || !source || !quote) throw new Error('请补全名称、信息来源和原文摘录');
  if (date) {
    const day = new Date(date);
    const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
    if (!/^\d{4}-\d\d-\d\d$/.test(date) || isNaN(+day) || day.toISOString().slice(0, 10) !== date || date > today)
      throw new Error('请填写有效成交日期，未披露可留空');
  }
  let url = text('url', 2000);
  if (url) {
    let parsed;
    try { parsed = new URL(url); } catch { throw new Error('原文链接无效'); }
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password)
      throw new Error('请使用不含账号密码的网页链接');
    url = parsed.href;
  }
  return {
    group: 'car', name, city, date, price: number('price', '成交价'),
    area: null, km: number('km', '里程', true),
    spec: text('spec'), note, source, url, file, quote,
  };
}

function identity(r) {
  const label = s => String(s ?? '').normalize('NFKC').replace(/\s+/g, '').toLowerCase();
  let sourceKey = r.url || label(r.source);
  if (r.url) {
    const url = new URL(r.url);
    if (/(^|\.)(xiaohongshu\.com|xhslink\.com)$/.test(url.hostname)) sourceKey = url.origin + url.pathname;
  }
  return JSON.stringify([r.group || 'car', label(r.name), label(r.city), r.date, r.price, null, r.km, label(r.spec), sourceKey]);
}

function rowToRecord(r) {
  return {
    id: r.id,
    group: 'car',
    name: r.name,
    city: r.city,
    date: r.date,
    price: r.price,
    area: null,
    km: r.km,
    spec: r.spec,
    note: r.note,
    source: r.source,
    url: r.url,
    file: r.file,
    quote: r.quote,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function createReferencesRepo(db) {
  function list() {
    return db.prepare('SELECT * FROM deal_references ORDER BY created_at DESC, rowid DESC').all().map(rowToRecord);
  }

  function importRaw(rows) {
    let count = 0;
    const insert = db.prepare(`
      INSERT OR IGNORE INTO deal_references (
        id, group_name, name, city, date, price, km, spec, note, source, url, file, quote, created_at, updated_at
      ) VALUES (?, 'car', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const r of rows) {
      if (!r || !r.name || !r.source || !r.quote || !(Number(r.price) > 0)) continue;
      const ts = r.createdAt || new Date().toISOString();
      const res = insert.run(
        r.id || randomUUID(),
        String(r.name), String(r.city || ''), String(r.date || ''),
        Number(r.price), r.km == null ? null : Number(r.km),
        String(r.spec || ''), String(r.note || ''), String(r.source),
        String(r.url || ''), String(r.file || ''), String(r.quote),
        ts, r.updatedAt || ts,
      );
      if (res.changes > 0) count++;
    }
    return count;
  }

  function change(body) {
    if (body?.remove) {
      const res = db.prepare('DELETE FROM deal_references WHERE id = ?').run(body.remove);
      if (!res.changes) throw new Error('该记录已移除，请刷新');
      return { rows: list(), saved: 0, skipped: 0 };
    }
    if (body?.reviewed !== true) throw new Error('请先逐条核对来源和金额');
    if (!Array.isArray(body.rows) || !body.rows.length || body.rows.length > 50)
      throw new Error('每次请核对 1 至 50 条');

    const currentRows = list();
    const seen = new Set(currentRows.map(identity));
    const now = new Date().toISOString();
    let skipped = 0, saved = 0;

    db.exec('BEGIN IMMEDIATE');
    try {
      const insertStmt = db.prepare(`
        INSERT INTO deal_references (
          id, group_name, name, city, date, price, km, spec, note, source, url, file, quote, created_at, updated_at
        ) VALUES (?, 'car', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const updateStmt = db.prepare(`
        UPDATE deal_references SET
          name = ?, city = ?, date = ?, price = ?, km = ?, spec = ?, note = ?,
          source = ?, url = ?, file = ?, quote = ?, updated_at = ?
        WHERE id = ?
      `);

      for (const input of body.rows) {
        const fields = clean(input);
        const key = identity(fields);
        if (input.id) {
          const prev = currentRows.find(r => r.id === input.id);
          if (!prev || body.rows.length !== 1 || prev.updatedAt !== input.updatedAt)
            throw new Error('资料有变化，请刷新后再编辑');
          if (seen.has(key) && key !== identity(prev))
            throw new Error('该来源已有相同记录');
          const updatedAt = now > prev.updatedAt ? now : new Date(Date.parse(prev.updatedAt) + 1).toISOString();
          updateStmt.run(
            fields.name, fields.city, fields.date, fields.price, fields.km,
            fields.spec, fields.note, fields.source, fields.url, fields.file,
            fields.quote, updatedAt, input.id,
          );
          saved++;
        } else {
          if (seen.has(key)) { skipped++; continue; }
          seen.add(key);
          insertStmt.run(
            randomUUID(), fields.name, fields.city, fields.date, fields.price, fields.km,
            fields.spec, fields.note, fields.source, fields.url, fields.file,
            fields.quote, now, now,
          );
          saved++;
        }
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    return { rows: list(), saved, skipped };
  }

  return { list, change, importRaw };
}

module.exports = { createReferencesRepo };
