'use strict';

// Prepare a separate source directory. This command never writes the runtime catalog.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { promisify } = require('node:util');
const run = promisify(require('node:child_process').execFile);
const { build } = require('./cn-index');

const legacy = 'utf6/Cars_Data/6ef6168838cf0ec9ebfb9442b4203e7706edbad8/';
const names = 'MorganAlexanderW/vehicle-model-database/91801fcdf6ffb5c436c7d8e8ac97ed39ab9270cf/data/';
const current = 'a5eeb0dbecbbb007bb7ee1cd3afc0b7021f75a26';
const history = '5d791c2241a1e48f3be9251b913e41e500563f99';
const raw = 'https://raw.githubusercontent.com/';
const files = [
  ['utf_1.csv', legacy + 'csv/1.csv', 7251, 'e430791061f3c1e350378edc2a7df5f97295d9a9958eb09bd01f184b2db6668a'],
  ['utf_2.csv', legacy + 'csv/2.csv', 129495, '43e6ac7d034322efda22ddef7fe40956fe5aedf152ea1e4ab9097799b51c8aad'],
  ['utf_3.csv', legacy + 'csv/3.csv', 54794097, 'dda483e9bbaa3acea1c71f1715e269dcd06973d66556d6345a3ae45795630255'],
  ['utf_LICENSE', legacy + 'LICENSE', 1061, '537f1d3d7feb876617f9203532825e1dc88f9a5d52b7e4c59bfc2233b3242cd1'],
  ['morg_models-index.json', names + 'models-index.json', 16483911, '8f619f0bd11550cb8a2fa88909a17475130e3630e6f1b5b3d5304327ce48e057'],
  ['morg_series-index.json', names + 'series-index.json', 114422, 'af43548b1388c819b649611a226ea097afc7acb1aefc33f3b73c838b8211445f'],
  ['morg_vehicles.ts', names + 'vehicles.ts', 379050, 'a7fb1525b8829d0788da2bcca9a804ac4dfbce3c4c2ed312f6931b37c6f18d04'],
];
const win = process.platform === 'win32';
const options = { windowsHide: true, maxBuffer: 70 * 1024 * 1024 };

async function download(url, range) {
  const args = ['-fsSL', '--proto', '=https', '--retry', '2', '--max-time', '180'];
  if (range) args.push('--range', range);
  const { stdout } = await run(win ? 'curl.exe' : 'curl', [...args, url], { ...options, encoding: 'buffer' });
  return stdout;
}

// Some connections truncate large CSV files. Reassemble only exact byte ranges,
// then verify the digest of the whole file before installing it.
async function largeFile(url, size) {
  const bytes = Buffer.alloc(size);
  for (let start = 0; start < size; start += 1_000_000) {
    const end = Math.min(start + 1_000_000, size);
    const part = await download(url, start + '-' + (end - 1));
    if (part.length === size) return part;
    if (part.length !== end - start) throw Error('分段长度异常 ' + url + ' @' + start);
    part.copy(bytes, start);
  }
  return bytes;
}

function save(file, bytes) {
  const tmp = file + '.part';
  fs.writeFileSync(tmp, bytes);
  fs.renameSync(tmp, file);
}

async function ensure(file, url, size, hash) {
  function valid(buf) {
    if (buf.length !== size) return false;
    const digest = hash.length === 40
      ? createHash('sha1').update('blob ' + size + '\0') // Git blob ID from the tree API
      : createHash('sha256');
    return digest.update(buf).digest('hex') === hash;
  }
  if (fs.existsSync(file) && valid(fs.readFileSync(file))) return;
  console.log('下载', path.basename(file));
  let buf;
  try {
    buf = await download(url);
  } catch (err) {
    if (size < 10_000_000) throw err;
  }
  if ((!buf || buf.length !== size) && size >= 10_000_000) buf = await largeFile(url, size);
  if (!valid(buf)) throw Error('文件校验失败 ' + file);
  save(file, buf);
}

function vaultList(buf) {
  const data = JSON.parse(buf);
  const rows = data.tree.filter(t => /^vaults\/\d{6}\/data\.vault$/.test(t.path))
    .map(t => [t.path, t.size, t.sha]);
  const digest = createHash('sha256').update(JSON.stringify(rows)).digest('hex');
  if (data.sha !== history || data.truncated || rows.length !== 55 ||
      digest !== '08ae2cd8a5bf483ddc91d51c2b369704f97e24b0ebfd3c350a792855b82acfec') {
    throw Error('历史快照清单不符');
  }
  return rows;
}

async function months(root) {
  const file = path.join(root, 'ah_vtree.json');
  let rows;
  if (fs.existsSync(file)) {
    try { rows = vaultList(fs.readFileSync(file)); } catch { /* replace invalid cache */ }
  }
  if (!rows) {
    const tree = await download('https://api.github.com/repos/swoiow/autohome/git/trees/' + history + '?recursive=1');
    rows = vaultList(tree);
    save(file, tree);
  }
  const dir = path.join(root, 'monthly');
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, size, sha] of rows) {
    const dest = path.join(dir, name.split('/')[1] + '.vault');
    await ensure(dest, raw + 'swoiow/autohome/' + history + '/' + name, size, sha);
  }
}

// GitHub may regenerate its ZIP container. Pin the uncompressed tables instead.
function fingerprint(dir) {
  const files = ['LICENSE', 'brands.csv', ...fs.readdirSync(path.join(dir, 'data')).sort().map(f => 'data/' + f)];
  const hash = createHash('sha256');
  for (const file of files) {
    const content = fs.readFileSync(path.join(dir, file));
    hash.update(file + '\0').update(createHash('sha256').update(content).digest());
  }
  return hash.digest('hex');
}

async function snapshot(root) {
  const dir = path.join(root, 'autohome-main');
  const hash = 'a2a9b8aecee4c344a2e5d25399fbb0e257a27d01814a1a3d7b087c1de1a88d6b';
  if (fs.existsSync(dir)) {
    if (fingerprint(dir) === hash) return;
    throw Error('现有快照内容不符，请将该目录移出后重试 ' + dir);
  }
  console.log('下载 PyLab.me 配置快照');
  const tmp = fs.mkdtempSync(path.join(root, 'zip-'));
  try {
    const zip = path.join(tmp, 'source.zip');
    fs.writeFileSync(zip, await download('https://codeload.github.com/swoiow/autohome/zip/' + current));
    const prefix = 'autohome-' + current;
    const { stdout } = await run(win ? 'tar.exe' : 'unzip', win ? ['-tf', zip] : ['-Z1', zip], options);
    const entries = stdout.split(/\r?\n/).filter(Boolean);
    if (!entries.length || entries.some(s => !s.startsWith(prefix + '/') || /[\\:]|\.\./.test(s))) {
      throw Error('快照目录结构异常');
    }
    await run(win ? 'tar.exe' : 'unzip', win ? ['-xf', zip, '-C', tmp] : ['-q', zip, '-d', tmp], options);
    const folder = path.join(tmp, prefix);
    if (fingerprint(folder) !== hash) throw Error('快照数据校验失败');
    fs.renameSync(folder, dir);
  } finally {
    if (path.dirname(tmp) === root) fs.rmSync(tmp, { recursive: true, force: true });
  }
}

async function main() {
  if (!process.argv[2]) throw Error('用法 node tools/cn-download.js <原始数据目录>');
  const root = path.resolve(process.argv[2]);
  fs.mkdirSync(root, { recursive: true });
  const index = await build(path.join(root, 'cnlive-pages'));
  save(path.join(root, 'cn-index.json'), JSON.stringify(index));
  console.log(index.brands.length, '品牌', index.series.length, '车系条目');
  for (const [file, src, size, hash] of files) await ensure(path.join(root, file), raw + src, size, hash);
  await snapshot(root);
  await months(root);
  console.log('数据已备齐', root);
}

if (require.main === module) main().catch(err => {
  console.error(err.message);
  process.exitCode = 1;
});
