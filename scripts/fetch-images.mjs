// Converte as imagens baixadas do site atual (pneustore-ref/cdn e pneustore-ref/img) para public/img
//  - produtos: public/img/p/<nome>.webp (500px) e miniatura <nome>-s.webp (256px)
//  - banners, marcas, selos e ícones: public/img/s/<caminho> (cópia)
// Gera data/image-map.json { urlOriginal: caminhoLocal }. Uso: node scripts/fetch-images.mjs
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
const REF = 'pneustore-ref';
const CDN = 'https://static.verumcommerce.com.br';
const map = fs.existsSync('data/image-map.json') ? JSON.parse(fs.readFileSync('data/image-map.json', 'utf8')) : {};
const walk = d => fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]) : [];
const web = p => p.split(path.sep).join('/');
const safe = s => s.replace(/[^\w.\/-]+/g, '-');

// 1) arquivos de site (tudo fora de /product)
let nSite = 0;
for (const f of walk(`${REF}/cdn`)) {
  const rel = web(path.relative(`${REF}/cdn`, f));
  if (rel.startsWith('product/') || !rel.includes('/')) continue; // só arquivos de imagem do CDN (as listas .txt da raiz ficam de fora)
  const out = `public/img/s/${safe(rel)}`;
  fs.mkdirSync(path.dirname(out), { recursive: true });
  if (!fs.existsSync(out)) fs.copyFileSync(f, out);
  map[`${CDN}/${rel}`] = '/' + web(path.relative('public', out));
  map[`${CDN}/${rel.replace(/ /g, '%20')}`] = map[`${CDN}/${rel}`];
  nSite++;
}
for (const f of walk(`${REF}/img/images`)) {
  const rel = web(path.relative(`${REF}/img`, f));
  const out = `public/img/s/${safe(rel)}`;
  fs.mkdirSync(path.dirname(out), { recursive: true });
  if (!fs.existsSync(out)) fs.copyFileSync(f, out);
  map[`/${rel}`] = '/' + web(path.relative('public', out));
  nSite++;
}

// 2) imagens de produto usadas no site: banners/categorias que moram em /product e a 1ª foto de cada produto
const products = JSON.parse(fs.readFileSync('data/products.json', 'utf8'));
const site = fs.existsSync('data/site.json') ? JSON.parse(fs.readFileSync('data/site.json', 'utf8')) : {};
const want = new Map(); // url -> tipo
for (const p of products) if (p.images[0]) want.set(p.images[0], 'p');
const siteUrls = JSON.stringify(site).match(/https:\/\/static\.verumcommerce\.com\.br\/product\/[^"]+/g) || [];
for (const u of siteUrls) want.set(u, 's');
fs.mkdirSync('public/img/p', { recursive: true });
let done = 0, miss = 0, conv = 0;
const list = [...want];
const work = async ([u, kind]) => {
  const rel = decodeURIComponent(new URL(u).pathname).slice(1);
  const src = `${REF}/cdn/${rel}`;
  if (!fs.existsSync(src)) { miss++; return; }
  const name = path.basename(rel).replace(/\.\w+$/, '');
  if (kind === 's') {
    const out = `public/img/s/${safe(rel)}`;
    fs.mkdirSync(path.dirname(out), { recursive: true });
    if (!fs.existsSync(out)) fs.copyFileSync(src, out);
    map[u] = '/' + web(path.relative('public', out));
  } else {
    const big = `public/img/p/${name}.webp`, small = `public/img/p/${name}-s.webp`;
    if (!fs.existsSync(big) || !fs.existsSync(small)) {
      try {
        const img = sharp(src).flatten({ background: '#ffffff' });
        await img.clone().resize(500, 500, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 72 }).toFile(big);
        await img.clone().resize(256, 256, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 70 }).toFile(small);
        conv++;
      } catch (e) { miss++; return; }
    }
    map[u] = `/img/p/${name}.webp`;
  }
  done++;
};
let i = 0;
await Promise.all(Array.from({ length: 8 }, async () => { while (i < list.length) await work(list[i++]); }));
fs.writeFileSync('data/image-map.json', JSON.stringify(map));
console.log('site', nSite, 'produtos/banners ok', done, 'convertidas agora', conv, 'faltando', miss);
