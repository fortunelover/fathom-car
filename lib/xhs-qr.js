'use strict';
const QRCode = require('../vendor/QRCode');
const levels = require('../vendor/QRCode/QRErrorCorrectLevel');

// The authorization client checks the issuer and allowed origin. Preserve its
// complete URL byte for byte. The bundled encoder accepts single-byte input.
function qrDataUrl(verificationUriComplete) {
  const value = verificationUriComplete;
  if (typeof value !== 'string' || value.length > 2331 ||
      !/^https:\/\/[!-~]+$/i.test(value) || !URL.canParse(value)) {
    throw new Error('授权地址无法生成二维码');
  }
  const url = new URL(value);
  if (url.username || url.password) throw new Error('授权地址不能包含账号密码');

  const qr = new QRCode(0, levels.M); // Automatic size, up to version 40-M in byte mode.
  qr.addData(value);
  qr.make();
  const count = qr.getModuleCount(), border = 4, side = count + 2 * border;
  const segments = [];
  for (let y = 0; y < count; y++) {
    for (let x = 0; x < count;) {
      if (!qr.isDark(y, x)) { x++; continue; }
      const start = x;
      while (x < count && qr.isDark(y, x)) x++;
      const width = x - start;
      segments.push('M' + (start + border) + ' ' + (y + border) + 'h' + width + 'v1h-' + width + 'z');
    }
  }
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + side*8 + '" height="' + side*8 +
    '" viewBox="0 0 ' + side + ' ' + side + '" shape-rendering="crispEdges">' +
    '<rect width="100%" height="100%" fill="#fff"/><path fill="#000" d="' + segments.join('') + '"/></svg>';
  return 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
}

module.exports = { qrDataUrl };
