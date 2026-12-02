// Generates the NSIS installer sidebar (164x314) and header (150x57) bitmaps from SVG.
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const markAt = (x, y, sc) => mark.replace('%T', `translate(${x - 253 * sc} ${y - 241 * sc}) scale(${sc})`);
const mark = `<g transform="%T"><path d="M720 300 H456 L312 444 V580 L456 724 H720" fill="none" stroke="#3B82F6" stroke-width="118" stroke-linecap="round" stroke-linejoin="round"/><path d="M588 618 L700 406" fill="none" stroke="#22D3EE" stroke-width="84" stroke-linecap="round"/></g>`;
const font = fs.existsSync('/usr/share/fonts/opentype/inter') ? 'Inter' : 'Segoe UI, Arial, sans-serif';
function sidebar() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="164" height="314" viewBox="0 0 164 314">
  <defs><linearGradient id="g" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" stop-color="#13213F"/><stop offset="1" stop-color="#070C18"/></linearGradient></defs>
  <rect width="164" height="314" fill="url(#g)"/>
  <circle cx="150" cy="10" r="90" fill="#2563EB" opacity="0.12"/>
  ${markAt(24, 64, 0.16)}
  <text x="24" y="190" font-family="${font}" font-weight="700" font-size="22" letter-spacing="2.5" fill="#E7ECF7">COD<tspan fill="#60A5FA">ERA</tspan></text>
  <text x="24" y="212" font-family="${font}" font-size="10.5" fill="#A9B4CC">Learn to code by</text>
  <text x="24" y="226" font-family="${font}" font-size="10.5" fill="#A9B4CC">writing real code.</text>
  <rect x="24" y="282" width="34" height="3" rx="1.5" fill="#3B82F6"/>
</svg>`;
}
function header() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="150" height="57" viewBox="0 0 150 57">
  <rect width="150" height="57" fill="#FFFFFF"/>
  ${markAt(10, 9, 0.072)}
  <text x="54" y="34" font-family="${font}" font-weight="700" font-size="15" letter-spacing="1.5" fill="#0F172A">COD<tspan fill="#2563EB">ERA</tspan></text>
</svg>`;
}
function toBmp(rgba, w, h) {
  const rowSize = Math.ceil((w * 3) / 4) * 4;
  const size = 54 + rowSize * h;
  const b = Buffer.alloc(size);
  b.write('BM', 0); b.writeUInt32LE(size, 2); b.writeUInt32LE(54, 10);
  b.writeUInt32LE(40, 14); b.writeInt32LE(w, 18); b.writeInt32LE(h, 22);
  b.writeUInt16LE(1, 26); b.writeUInt16LE(24, 28); b.writeUInt32LE(rowSize * h, 34);
  b.writeInt32LE(2835, 38); b.writeInt32LE(2835, 42);
  for (let y = 0; y < h; y++) {
    const row = 54 + (h - 1 - y) * rowSize;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4; const a = rgba[i + 3] / 255;
      b[row + x * 3] = Math.round(rgba[i + 2] * a + 255 * (1 - a));
      b[row + x * 3 + 1] = Math.round(rgba[i + 1] * a + 255 * (1 - a));
      b[row + x * 3 + 2] = Math.round(rgba[i] * a + 255 * (1 - a));
    }
  }
  return b;
}
for (const [name, svg, w, h] of [['installerSidebar', sidebar(), 164, 314], ['installerHeader', header(), 150, 57]]) {
  const r = new Resvg(svg, { font: { loadSystemFonts: true } }).render();
  fs.writeFileSync(path.join(root, `build/${name}.png`), r.asPng());
  fs.writeFileSync(path.join(root, `build/${name}.bmp`), toBmp(r.pixels, w, h));
}
console.log('installer art written');
