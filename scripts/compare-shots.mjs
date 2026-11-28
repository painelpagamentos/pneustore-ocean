// Monta imagens "lado a lado" (site atual × nova vitrine) a partir de pares de screenshots.
// Uso: node scripts/compare-shots.mjs pares.json  -> pneustore-ref/compare/NN-nome.jpg
// pares.json: [{ "name": "home-1", "a": "caminho/atual.jpg", "b": "caminho/nova.jpg", "w": 824 }]
import fs from 'node:fs';
import sharp from 'sharp';
const pairs = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
fs.mkdirSync('pneustore-ref/compare', { recursive: true });
const label = (t, w, bg) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="34"><rect width="100%" height="100%" fill="${bg}"/><text x="12" y="23" font-family="Arial" font-size="17" font-weight="700" fill="#fff">${t}</text></svg>`);
let n = 0;
for (const p of pairs) {
  n++;
  const ma = await sharp(p.a).metadata(), mb = await sharp(p.b).metadata();
  const w = p.w || Math.min(ma.width, mb.width);
  const h = Math.min(ma.height, mb.height);
  const A = await sharp(p.a).extract({ left: 0, top: 0, width: Math.min(w, ma.width), height: h }).toBuffer();
  const B = await sharp(p.b).extract({ left: 0, top: 0, width: Math.min(w, mb.width), height: h }).toBuffer();
  const gap = 16, W = w * 2 + gap, H = h + 34;
  await sharp({ create: { width: W, height: H, channels: 3, background: '#ffffff' } })
    .composite([
      { input: label('ATUAL  (pneustore.com.br)', w, '#555'), left: 0, top: 0 },
      { input: label('NOVA  (Cloudflare, teste local)', w, '#4e008e'), left: w + gap, top: 0 },
      { input: A, left: 0, top: 34 }, { input: B, left: w + gap, top: 34 }
    ]).jpeg({ quality: 82 }).toFile(`pneustore-ref/compare/${String(n).padStart(2, '0')}-${p.name}.jpg`);
}
console.log('comparativos', n);
