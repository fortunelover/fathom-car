'use strict';

// Rebuild the standalone, ODbL-licensed projection. Never touches a user's database.
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const version = 'v1.0.4';
const source = 'https://github.com/gor3a/vehicle-makes-models/releases/download/' + version + '/vehicle-data-json.zip';
const zipSha256 = '635e44539797b3a8219d4cb2b425adcd72ebb129e57e27dfef3a53ac603ebaab';
const output = path.join(__dirname, '..', 'catalog', 'vehicles.json');

async function download() {
  const response = await fetch(source, { signal: AbortSignal.timeout(180_000) });
  if (!response.ok) throw Error('下载车型库失败，HTTP ' + response.status);
  return Buffer.from(await response.arrayBuffer());
}

function readSnapshot(zip) {
  if (createHash('sha256').update(zip).digest('hex') !== zipSha256) {
    throw Error('车型库压缩包校验失败，请使用 ' + source);
  }
  const options = { maxBuffer: 128 * 1024 * 1024, windowsHide: true };
  if (process.platform === 'win32') {
    return JSON.parse(execFileSync('tar.exe', ['-xOf', '-', 'json/all.json'], { ...options, input: zip }));
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fathom-catalog-'));
  const file = path.join(dir, 'snapshot.zip');
  try {
    fs.writeFileSync(file, zip);
    return JSON.parse(execFileSync('unzip', ['-p', file, 'json/all.json'], options));
  } finally {
    fs.rmSync(file, { force: true });
    fs.rmdirSync(dir);
  }
}

// Suppress obviously malformed numbers (e.g. values concatenated in the source).
// An omitted value is unknown, never zero. All rows, including empty ones, survive.
const bounds = {
  cylinders: [1, 16], displacementCc: [50, 16000], powerHp: [1, 5000], torqueNm: [1, 10000],
  zeroToHundredKmhS: [1, 120], topSpeedKmh: [10, 600], fuelEconomyCombinedL100: [0.1, 90],
  lengthMm: [1000, 10000], widthMm: [500, 3500], heightMm: [500, 4000],
  wheelbaseMm: [500, 6500], curbWeightKg: [100, 10000],
};
const engineFields = ['label', 'fuelType', 'transmission', 'drivetrain', ...Object.keys(bounds)];

function compactEngine(engine) {
  return engineFields.map(key => {
    const value = engine[key];
    if (bounds[key]) {
      const [min, max] = bounds[key];
      return Number.isFinite(value) && value >= min && value <= max ? value : null;
    }
    return value && value !== 'Unknown' ? value.trim() : null;
  });
}

function compile(groups) {
  const stats = { brands: 0, models: 0, generations: 0, engines: 0 };
  const rows = [];
  for (const group of groups) for (const make of group.makes) {
    stats.brands++;
    for (const model of make.models) {
      stats.models++;
      if (!model.generations.length) {
        rows.push([make.name, model.name, null, model.yearStart, model.yearEnd, []]);
      }
      for (const generation of model.generations) {
        const { name, yearStart, yearEnd, engines } = generation;
        stats.generations++;
        stats.engines += engines.length;
        rows.push([make.name, model.name, name, yearStart, yearEnd, engines.map(compactEngine)]);
      }
    }
  }
  const metadata = {
    version, source, zipSha256,
    attribution: 'vehicle-makes-models by gor3a, compiled primarily from autoevolution.com. Adapted by Fathom Car.',
    license: 'https://opendatacommons.org/licenses/odbl/1-0/',
    stats, fields: ['brand', 'model', 'generation', 'from', 'to', 'engines'], engineFields,
  };
  // One row per line keeps diffs readable without pretty-printing millions of values.
  return JSON.stringify(metadata).slice(0, -1) + ',"rows":[\n' + rows.map(row => JSON.stringify(row)).join(',\n') + '\n]}\n';
}

async function main(file) {
  const zip = file ? fs.readFileSync(path.resolve(file)) : await download();
  const data = compile(readSnapshot(zip));
  fs.mkdirSync(path.dirname(output), { recursive: true });
  const temp = output + '.' + process.pid + '.tmp';
  try {
    fs.writeFileSync(temp, data);
    fs.renameSync(temp, output);
  } finally {
    fs.rmSync(temp, { force: true });
  }
  console.log('已导入', version, JSON.parse(data).stats, output, Buffer.byteLength(data), 'bytes');
}

if (require.main === module) {
  main(process.argv[2]).catch(error => { console.error(error.message); process.exitCode = 1; });
}
module.exports = { compile, readSnapshot };
