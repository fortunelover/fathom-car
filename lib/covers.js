'use strict';
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

const maxFile = 4 * 1024 * 1024;
const maxDiskCovers = 512;
const lifetime = 14 * 86400000;

function validImage(type, body) {
  if (!Buffer.isBuffer(body) || body.length > maxFile) return false;
  switch (type) {
    case 'image/jpeg': return body[0] === 0xff && body[1] === 0xd8 && body[2] === 0xff;
    case 'image/png': return body.toString('hex', 0, 8) === '89504e470d0a1a0a';
    case 'image/webp': return body.toString('ascii', 0, 4) === 'RIFF' && body.toString('ascii', 8, 12) === 'WEBP';
    case 'image/avif': return /^ftypavi[fs]$/.test(body.toString('ascii', 4, 12));
    default: return false;
  }
}

function diskCache(dir) {
  async function read(key) {
    if (!dir) return;
    try {
      const file = path.join(dir, key), stat = await fs.stat(file);
      if (!stat.isFile() || stat.size > maxFile + 30 || Date.now() - stat.mtimeMs > lifetime) return;
      const data = await fs.readFile(file), end = data.indexOf(10);
      if (end < 1 || end > 24 || end === data.length - 1) return;
      const type = data.toString('ascii', 0, end);
      const body = data.subarray(end + 1);
      if (validImage(type, body)) return { type, body, expires: stat.mtimeMs + lifetime };
    } catch { /* cold cache */ }
  }
  async function store(key, { type, body }) {
    if (!dir) return;
    try {
      await fs.mkdir(dir, { recursive: true });
      const file = path.join(dir, key);
      await fs.writeFile(file + '.part', Buffer.concat([Buffer.from(type + '\n'), body]));
      await fs.rename(file + '.part', file);
      const keys = (await fs.readdir(dir)).filter(k => /^[a-f0-9]{32}$/.test(k));
      if (keys.length <= maxDiskCovers) return;
      const files = await Promise.all(keys.map(async k => ({ k, time: (await fs.stat(path.join(dir, k))).mtimeMs })));
      for (const { k } of files.sort((a, b) => b.time - a.time).slice(maxDiskCovers)) {
        await fs.unlink(path.join(dir, k)).catch(() => {});
      }
    } catch { /* read-only or full disk */ }
  }
  return { read, store };
}

// Fast thumbnail proxy with persistent disk cache, separate concurrency queue & abort handling.
function covers({ pluginById, pluginEnabled, makeFetcher, findSaved, directory }) {
  const disk = diskCache(directory);
  const sources = new Map(), pending = new Map(), cache = new Map();
  let bytes = 0;

  function register(plugin, item) {
    if (!plugin.coverHosts) return item;
    const saved = findSaved ? findSaved(item) : null;
    const media = (item.media || []).map((m, index) => {
      if (m.local) return m;
      if (saved?.media?.[index]?.local && index === 0 && !item.id) return { ...m, preview: saved.media[index].local };
      let url;
      try { url = new URL(m.url); } catch { return m; }
      if (url.protocol !== 'https:' || !plugin.coverHosts.includes(url.host) || url.username || url.password) return m;
      const key = createHash('sha256').update(plugin.id + url.href).digest('hex').slice(0, 32);
      sources.set(key, { source: plugin.id, url: url.href });
      if (sources.size > 8192) sources.delete(sources.keys().next().value);
      return { ...m, preview: 'api/covers/' + key };
    });
    return { ...item, media };
  }

  async function download(spec) {
    const response = await makeFetcher(pluginById(spec.source))(spec.url,
      { accept: 'image/*', redirects: 0, timeout: 10000 });
    const type = response.headers['content-type']?.split(';')[0].trim().toLowerCase();
    const body = response.body;
    if (response.status !== 200 || !validImage(type, body)) throw new Error('暂时无法读取图片');
    return { type, body, expires: Date.now() + lifetime };
  }

  async function load(key, spec) {
    const hit = await disk.read(key);
    const { type, body, expires } = hit || await download(spec);
    if (!hit) await disk.store(key, { type, body });
    bytes += body.length;
    cache.set(key, { type, body, expires });
    while (bytes > 48 * 1024 * 1024) {
      const oldest = cache.keys().next().value;
      bytes -= cache.get(oldest).body.length;
      cache.delete(oldest);
    }
    return cache.get(key);
  }

  async function serve(res, key) {
    const spec = sources.get(key);
    if (!spec || !pluginEnabled(spec.source)) { res.writeHead(404); res.end(); return; }
    let closed = false;
    if (typeof res.on === 'function') res.on('close', () => { closed = true; });
    try {
      if (cache.get(key)?.expires <= Date.now()) {
        bytes -= cache.get(key).body.length;
        cache.delete(key);
      }
      if (!cache.has(key) && !pending.has(key)) {
        pending.set(key, load(key, spec).finally(() => pending.delete(key)));
      }
      const { type, body } = cache.get(key) || await pending.get(key);
      if (closed || res.writableEnded) return;
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
      res.end(body);
    } catch {
      if (closed || res.writableEnded) return;
      res.writeHead(502); res.end();
    }
  }

  return { register, serve };
}

module.exports = { covers };
