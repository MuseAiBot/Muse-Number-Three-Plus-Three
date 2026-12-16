'use strict';
// Minimal PDF text extraction for notepad import: inflate FlateDecode
// streams and pull text out of Tj and TJ operators. Enough for plain
// documents; scanned image PDFs have no text layer and return empty.
const zlib = require('node:zlib');

function unescapePdfString(s) {
  return s
    .replace(/\\n/g, '\n').replace(/\\r/g, '\r').replace(/\\t/g, '\t')
    .replace(/\\\(/g, '(').replace(/\\\)/g, ')').replace(/\\\\/g, '\\')
    .replace(/\\([0-7]{1,3})/g, (_m, oct) => String.fromCharCode(parseInt(oct, 8)));
}
function extractFromContent(content) {
  const parts = [];
  const tj = /\((?:\\.|[^()\\])*\)\s*Tj/g;
  const tjArray = /\[((?:\\.|[^\]])*)\]\s*TJ/g;
  const td = /(-?[\d.]+)\s+(-?[\d.]+)\s+T[dD]/g;
  let m;
  const events = [];
  while ((m = tj.exec(content))) events.push({ at: m.index, text: unescapePdfString(m[0].slice(1, m[0].lastIndexOf(')'))) });
  const hexTj = /<([0-9A-Fa-f\s]+)>\s*Tj/g;
  while ((m = hexTj.exec(content))) {
    const hex = m[1].replace(/\s/g, '');
    let text = '';
    if (/^feff/i.test(hex)) {
      for (let i = 4; i + 3 < hex.length; i += 4) text += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16));
    } else {
      for (let i = 0; i + 1 < hex.length; i += 2) text += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16));
    }
    events.push({ at: m.index, text });
  }
  while ((m = tjArray.exec(content))) {
    const strings = [...m[1].matchAll(/\((?:\\.|[^()\\])*\)/g)].map((x) => unescapePdfString(x[0].slice(1, -1)));
    events.push({ at: m.index, text: strings.join('') });
  }
  while ((m = td.exec(content))) {
    if (Number(m[2]) !== 0) events.push({ at: m.index, text: '\n' });
  }
  events.sort((a, b) => a.at - b.at);
  for (const e of events) parts.push(e.text);
  return parts.join(' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
function extractPdfText(buffer) {
  const raw = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || '');
  const latin = raw.toString('latin1');
  const chunks = [];
  const streamRe = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let m;
  while ((m = streamRe.exec(latin))) {
    const bytes = Buffer.from(m[1], 'latin1');
    let content = null;
    try { content = zlib.inflateSync(bytes, { maxOutputLength: 20 * 1024 * 1024 }).toString('latin1'); }
    catch { content = m[1]; }
    const text = extractFromContent(content);
    if (text) chunks.push(text);
  }
  return chunks.join('\n\n').trim();
}
module.exports = { extractPdfText, extractFromContent };
