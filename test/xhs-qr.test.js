'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { qrDataUrl } = require('../lib/xhs-qr');
const QRUtil = require('../vendor/QRCode/QRUtil');

function matrix(dataUrl) {
  assert.match(dataUrl,/^data:image\/svg\+xml;base64,[A-Za-z0-9+/]+=*$/);
  const svg = Buffer.from(dataUrl.split(',')[1],'base64').toString();
  assert.match(svg,/shape-rendering="crispEdges"/);
  assert.match(svg,/<rect width="100%" height="100%" fill="#fff"\/>/);
  assert.doesNotMatch(svg,/href|script|example\.invalid|https:/i);
  const size = +svg.match(/viewBox="0 0 (\d+) \1"/)[1] - 8;
  const rows = Array.from({length:size},()=>new Array(size).fill(0));
  const path = svg.match(/<path fill="#000" d="([^"]+)"/)[1];
  const remainder = path.replace(/M(\d+) (\d+)h(\d+)v1h-\3z/g,(_,left,top,width)=>{
    const x = left-4, y = top-4, end = x+Number(width);
    assert.ok(x>=0 && end<=size && y>=0 && y<size, '四周各留四个模块的静区');
    rows[y].fill(1,x,end);
    return '';
  });
  assert.equal(remainder,'');
  for (const [x,y] of [[0,0],[size-7,0],[0,size-7]]) {
    assert.equal(rows[y].slice(x,x+7).join(''),'1111111');
    assert.equal(rows[y+3].slice(x,x+7).join(''),'1011101');
  }
  return rows;
}

test('离线从 SVG 模块读回版本 1-M 的单段 ASCII 地址',()=>{
  const sample = 'https://a.test';
  const rows = matrix(qrDataUrl(sample));
  assert.equal(rows.length,21);
  // Decode the first five column pairs of this small symbol, skipping finder patterns.
  const format = parseInt(rows[8].slice(0,5).join(''),2) ^ (0x5412 >> 10);
  assert.equal(format >> 3,0);
  let bits = '';
  for (let pair=0; pair<5; pair++) {
    for (let i=0; i<(pair===4 ? 14 : 12); i++) {
      const y = pair%2 ? 9+i : 20-i;
      for (const x of [20-pair*2,19-pair*2]) {
        bits += rows[y][x] ^ Number(QRUtil.getMask(format & 7,y,x));
      }
    }
  }
  assert.equal(bits.slice(0,4),'0100');
  assert.equal(parseInt(bits.slice(4,12),2),sample.length);
  const bytes = bits.slice(12).match(/.{8}/g).map(s=>parseInt(s,2));
  assert.equal(Buffer.from(bytes).toString(),sample);
});

test('带参数的地址生成固定黑白图，保留参数顺序和转义字符',()=>{
  const url = 'https://example.invalid/verify?a=b%2Bc&lang=zh-CN';
  const image = qrDataUrl(url);
  assert.ok(matrix(image).length>21);
  assert.equal(qrDataUrl(url),image);
  assert.notEqual(qrDataUrl(url.replace('%2B','+')),image);
  assert.notEqual(qrDataUrl('https://example.invalid/verify?lang=zh-CN&a=b%2Bc'),image);
});

test('拒绝非 HTTPS、非 ASCII、用户信息和超长输入，错误不回显地址',()=>{
  for (const value of [null,{},'','http://example.invalid','https://','https://example.invalid/中文',
    'https://example.invalid/a b','https://demo@example.invalid','https://example.invalid/'.padEnd(2332,'a')]) {
    assert.throws(()=>qrDataUrl(value),e=>/^授权地址/.test(e.message) && !e.message.includes('example.invalid'));
  }
});
