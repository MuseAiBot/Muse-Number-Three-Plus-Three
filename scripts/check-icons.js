'use strict';
// Fail the build if icons are missing or the .ico is a single stretched image.
const fs = require('node:fs');
const path = require('node:path');
const assets = path.join(__dirname, '..', 'assets');
for (const f of ['icon.png', 'icon.ico', 'icon.icns', 'tray.png']) {
  const p = path.join(assets, f);
  if (!fs.existsSync(p) || fs.statSync(p).size < 100) { console.error(`Missing icon: ${f}`); process.exit(1); }
}
const ico = fs.readFileSync(path.join(assets, 'icon.ico'));
const count = ico.readUInt16LE(4);
if (count < 5) { console.error(`icon.ico has only ${count} sizes, need at least 5`); process.exit(1); }
console.log(`Icons OK. icon.ico carries ${count} sizes.`);
