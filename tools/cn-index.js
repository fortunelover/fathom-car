'use strict';

// node tools/cn-index.js [输出 JSON] [字母页缓存目录]。更新时指定新的空目录。
const fs = require('node:fs');
const path = require('node:path');
const { promisify } = require('node:util');
const invoke = promisify(require('node:child_process').execFile);
const source = 'https://www.autohome.com.cn/grade/carhtml/';
const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];

async function fetchLetter(letter, dir) {
  const target = path.join(dir, letter + '.html');
  if (fs.existsSync(target)) return parseLetter(letter, fs.readFileSync(target));
  const url = source + letter + '.html';
  const { stdout } = await invoke(process.platform === 'win32' ? 'curl.exe' : 'curl', ['-fSs', '--max-time', '30', '--retry', '1', '--compressed', url], {
    windowsHide: true, maxBuffer: 12 * 1024 * 1024, encoding: 'buffer'
  });
  const rows = parseLetter(letter, stdout);
  fs.writeFileSync(target, stdout);
  return rows;
}

async function fetchAll(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const pages = new Map();
  const queue = [...letters];
  async function worker() {
    while (queue.length) {
      const l = queue.shift();
      try {
        pages.set(l, await fetchLetter(l, dir));
      } catch (err) {
        console.warn(l, err.message.slice(0, 200));
      }
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  return pages;
}

function clean(html) {
  return html.replace(/<[^>]+>/g, '').replace(/&(?:amp|quot|#39|nbsp|lt|gt);/g, entity =>
    ({'&amp;':'&', '&quot;':'"', '&#39;':"'", '&nbsp;':' ', '&lt;':'<', '&gt;':'>'})[entity]
  ).trim();
}

function parseLetter(letter, buffer) {
  let html;
  try {
    html = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    html = new TextDecoder('gb18030', { fatal: true }).decode(buffer);
  }
  const brands = [], series = [];
  for (const [, rawId, block] of html.matchAll(/<dl id="(\d+)"[^>]*>([\s\S]*?)<\/dl>/g)) {
    const brandId = Number(rawId);
    const brand = clean(block.match(/<dt>([\s\S]*?)<\/dt>/)?.[1] || '');
    if (!brand) throw Error('品牌解析异常 ' + brandId);
    brands.push({ id: brandId, name: brand, letter });
    let makerId, maker;
    const tokens = /<div class="h3-tit"><a [^>]*brand-\d+-(\d+)\.html[^>]*>([^<]+)<\/a>|<li id="s(\d+)">([\s\S]*?)<\/li>/g;
    for (const [, factoryId, factory, rawSeriesId, row] of block.matchAll(tokens)) {
      if (factoryId) {
        makerId = Number(factoryId);
        maker = clean(factory);
        continue;
      }
      const id = Number(rawSeriesId);
      const name = clean(row.match(/<h4[^>]*>([\s\S]+?)<\/h4>/)?.[1] || '');
      if (!name || !makerId) throw Error('车系解析异常 ' + id);
      const guide = clean(row.match(/指导价：\s*<a[^>]*>([^<]+)<\/a>/)?.[1] || '');
      const hasQuote = row.includes('/price/series-' + id + '.html');
      const hasReview = row.includes('//k.autohome.com.cn/' + id + '/');
      // 灰色条目还涵盖海外及概念车，不能等同于停售。
      const flag = row.match(/title=['"](新车上市|将上市)['"]/)?.[1]
        || (row.includes('greylink') ? '灰色条目' : hasQuote ? '有报价' : '未标价');
      series.push({ id, brandId, brand, makerId, maker, name, guide, flag, hasQuote, hasReview });
    }
  }
  if (!series.length || series.length !== (html.match(/<li id="s/g) || []).length ||
      brands.length !== (html.match(/<dl id="/g) || []).length) {
    throw Error('条目数校验失败 ' + letter);
  }
  return { brands, series };
}

async function build(dir) {
  const pages = await fetchAll(dir);
  const brands = [], series = [];
  const missing = letters.filter(l => !pages.has(l));
  if (missing.length) throw Error('字母页不全，请重试 ' + missing.join(','));
  for (const l of letters) {
    const rows = pages.get(l);
    brands.push(...rows.brands);
    series.push(...rows.series);
  }
  for (const rows of [brands, series]) {
    if (new Set(rows.map(r => r.id)).size !== rows.length) throw Error('字母页 ID 重复，请核验缓存目录');
  }
  const collectedAt = new Date(Math.max(...letters.map(l =>
    fs.statSync(path.join(dir, l + '.html')).mtimeMs))).toISOString();
  return { source, collectedAt, letters, missing, brands, series };
}

if (require.main === module) {
  const base = process.env.ORCA_CHAT_SCRATCH_DIR || require('node:os').tmpdir();
  const target = process.argv[2] || path.join(base, 'cn-index.json');
  const cache = process.argv[3] || path.join(path.dirname(target), 'cnlive-pages');
  build(cache).then(data => {
    fs.writeFileSync(target, JSON.stringify(data));
    console.log(target, data.brands.length, '品牌', data.series.length, '车系');
  }).catch(err => {
    console.error(err.message);
    process.exitCode = 1;
  });
}

module.exports = { parseLetter, build };
