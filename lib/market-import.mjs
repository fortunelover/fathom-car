import { reviewMarket } from './market-review.mjs';

// Use the running service's in-memory store. Check and commit in the same event-loop turn.
export function importMarket(input, store, now = Date.now()) {
  if (input?.group && input.group !== 'car') throw Error('仅支持二手车调研导入');
  if (typeof input?.apply !== 'boolean' || !Array.isArray(input.rows) ||
      input.rows.length < 1 || input.rows.length > 50) throw Error('请指定核对模式，每次提交 1 至 50 条记录');
  const today = new Date(now + 8 * 3600000).toISOString().slice(0, 10);
  const tag = '〔' + today.slice(0, 4) + '年' + Number(today.slice(5, 7)) + '月调研〕';
  const { rows } = input;
  const { accepted, flagged, skipped } = reviewMarket({ group: 'car', rows, existing: store.list(), today });
  const excluded = new Set([...flagged, ...skipped].map(i => i.index));
  const indices = rows.map((_, i) => i).filter(i => !excluded.has(i));
  const clean = [];
  for (const [i, row] of accepted.entries()) {
    const note = [row.note, tag].filter(Boolean).join('\n');
    if (note.length > 300) flagged.push({ index: indices[i], reason: '请精简备注，为调研月份留出空间' });
    else clean.push({ ...row, note });
  }
  const result = input.apply && clean.length ? store.change({ reviewed: true, rows: clean }) : { saved: 0, skipped: 0 };
  const preview = clean.map(({ name, date, km, price, source, url }) => ({ name, date, km, price, source, url }));
  return {
    group: 'car', apply: input.apply, reviewed: rows.length, saved: result.saved, skipped, flagged,
    storeDuplicates: result.skipped, accepted: preview,
  };
}
