'use strict';

// Public per-series summary on the owner-review page. No review text, owner
// IDs, cookies, private APIs or third-party executable code are retained.
const fs = require('node:fs/promises');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

const DAY = 86400000;
const MAX_PAGE = 1536 * 1024;
const urlFor = id => 'https://k.autohome.com.cn/' + id.slice(3) + '/';
const isId = id => typeof id === 'string' && /^cn-[1-9]\d{0,8}$/.test(id);
const label = value => typeof value === 'string' && !/[\x00-\x1f<>]/.test(value)
  ? value.replace(/\s+/g, ' ').trim().slice(0, 60) : '';
const list = value => Array.isArray(value) ? value : [];
const rating = value => {
  const n = Number(value);
  return n >= 1 && n <= 5 ? Math.round(n * 100) / 100 : null;
};
const positive = value => Number.isSafeInteger(value) && value > 0 ? value : null;

function photoUrl(value) {
  if (typeof value !== 'string' || value.length > 500) return '';
  const src = value.replace(/^http:/, 'https:');
  return /^https:\/\/car\d+\.autoimg\.cn\/cardfs\/(?:product|series)\/[a-zA-Z0-9/_-]+\.(?:jpe?g|png|webp)$/i.test(src) ? src : '';
}

function clean(id, raw, asOf) {
  const dimensions = list(raw.dimensions).slice(0, 16)
    .map(x => ({ name: label(x?.name), score: rating(x?.score) }))
    .filter(x => x.name && x.score);
  const groups = list(raw.groups).slice(0, 80)
    .map(x => ({ name: label(x?.name), count: positive(x?.count) }))
    .filter(x => x.name && x.count);
  // averagenum may cover just one model year, and "rowcount" describes
  // paginated posts. Sum only the series' explicit, disjoint year groups.
  const count = groups.reduce((n, g) => n + g.count, 0) || null;
  const score = rating(raw.score);
  const tags = list(raw.tags).slice(0, 12).map(x => ({
    name: label(x?.name), count: positive(x?.count),
    sentiment: ['positive', 'negative'].includes(x?.sentiment) ? x.sentiment : 'neutral',
  })).filter(x => x.name && x.name !== '全部' && x.count);
  return {
    series: label(raw.series), score, count, groups, tags, dimensions, photo: photoUrl(raw.photo),
    url: urlFor(id), asOf, stale: false, available: !!(score || count || dimensions.length || tags.length),
  };
}

function parseSeriesReviews(id, html, asOf = new Date().toISOString()) {
  if (!isId(id)) throw Error('车系编号有误');
  const match = /<script\b[^>]*\bid=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i.exec(html);
  if (!match) throw Error('缺少车系口碑摘要');
  const data = JSON.parse(match[1]);
  const page = data?.props?.pageProps;
  const b = page?.baseData;
  const expected = id.slice(3);
  if (!b || !label(b.seriesname) || String(b.seriesid) !== expected ||
      [page.seriesId, data.query?.seriesid].some(v => v != null && String(v) !== expected) ||
      Number(b.specid || 0) !== 0) throw Error('口碑数据与车系不符');

  const tags = [], names = new Set();
  // Classify only via explicitly named source headings. A top-N "全部"
  // list can be one-sided even when both headings have data.
  for (const [heading, sentiment] of [['最满意', 'positive'], ['最不满意', 'negative'], ['全部', 'neutral']]) {
    const group = list(b.structuredlist).find(x => x?.name === heading);
    let kept = 0;
    for (const t of list(group?.Summary)) {
      const name = label(t?.Combination);
      if (!name || name === '全部' || names.has(name) || !positive(t.Volume)) continue;
      names.add(name);
      tags.push({ name, count: t.Volume, sentiment });
      if (++kept === 4) break;
    }
    if (sentiment === 'negative' && tags.length) break;
  }
  return clean(id, {
    series: b.seriesname, score: rating(b.seriesAverage) ?? rating(b.average),
    dimensions: list(b.seriesScoreList).map(x => ({ name: x?.typeName, score: x?.score })),
    groups: list(b.specgroup).map(x => ({ name: x?.groupname, count: x?.count })),
    tags, photo: b.serieslogo,
  }, asOf);
}

async function htmlFrom(response) {
  if (!response.ok || !response.body || !/^text\/html\b/i.test(response.headers.get('content-type') || '') ||
      Number(response.headers.get('content-length')) > MAX_PAGE) {
    await response.body?.cancel();
    throw Error('未获取到车系口碑页');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > MAX_PAGE) throw Error('口碑响应过大');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function createSeriesReviews({ dir, request = fetch, now = Date.now, interval = 600 } = {}) {
  const pending = new Map(), memory = new Map();
  let queue = Promise.resolve(), scheduled = 0, nextStart = 0;

  async function cached(id) {
    if (memory.has(id)) return memory.get(id).data;
    if (!dir) return;
    try {
      const file = path.join(dir, id + '.json');
      if ((await fs.stat(file)).size > 32768) return;
      const raw = JSON.parse(await fs.readFile(file, 'utf8'));
      if (raw.url === urlFor(id) && typeof raw.asOf === 'string' && label(raw.series)) {
        return clean(id, raw, raw.asOf);
      }
    } catch { /* Missing or corrupt cache. */ }
  }

  function remember(id, data, expires) {
    if (memory.size >= 256) memory.delete(memory.keys().next().value);
    memory.set(id, { data, expires });
    return data;
  }

  async function refresh(id, fallback) {
    await delay(Math.max(0, nextStart - Date.now()));
    nextStart = Date.now() + interval;
    try {
      const response = await request(urlFor(id), {
        redirect: 'error', signal: AbortSignal.timeout(5000),
        headers: { Accept: 'text/html' },
      });
      const time = now();
      const fresh = parseSeriesReviews(id, await htmlFrom(response), new Date(time).toISOString());
      if (dir) {
        try {
          await fs.mkdir(dir, { recursive: true });
          await fs.writeFile(path.join(dir, id + '.json'), JSON.stringify(fresh));
        } catch { /* Read-only cache. Keep the usable response in memory. */ }
      }
      return remember(id, fresh, time + DAY);
    } catch {
      return remember(id, fallback, now() + 60000);
    }
  }

  async function load(id) {
    const current = memory.get(id);
    if (current && current.expires > now()) return current.data;
    const stored = await cached(id);
    const time = Date.parse(stored?.asOf);
    const age = now() - time;
    if (age >= 0 && age < DAY) return remember(id, stored, time + DAY);
    const fallback = age >= DAY && age < 7 * DAY ? { ...stored, stale: true } : clean(id, {}, '');
    if (scheduled >= 4) return fallback;
    scheduled++;
    const task = queue.then(() => refresh(id, fallback));
    queue = task.catch(() => {}).finally(() => { scheduled--; });
    return task;
  }

  return async function seriesReviews(id) {
    if (!isId(id)) throw Error('车系编号有误');
    if (!pending.has(id)) pending.set(id, load(id).finally(() => pending.delete(id)));
    return pending.get(id);
  };
}

module.exports = { createSeriesReviews, parseSeriesReviews };
