// Catálogo extraído do site atual (pneustore-ref/catalog) → data/products.json (preços em centavos) e data/categories.json
// Uso: node scripts/normalize.mjs
import fs from 'node:fs';
import path from 'node:path';
const REF = 'pneustore-ref/catalog';
const all = JSON.parse(fs.readFileSync(`${REF}/all.json`, 'utf8'));
const det = {};
if (fs.existsSync(`${REF}/detail`)) for (const f of fs.readdirSync(`${REF}/detail`).filter(f => f.startsWith('b-'))) for (const d of JSON.parse(fs.readFileSync(`${REF}/detail/${f}`, 'utf8'))) det[d.id] = d;

export const slugify = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const cents = v => Math.round((Number(v) || 0) * 100);
const spec = (d, ...codes) => { if (!d) return ''; for (const c of codes) { const s = (d.specs || []).find(x => x.c && x.c.toLowerCase() === c.toLowerCase()); if (s && s.v != null && s.v !== '') return String(s.v); } return ''; };

const products = [];
for (const r of all) {
  if (!r.hasStock) continue; // só itens com estoque viram página (decisão a confirmar com o dono)
  const d = det[r.productId];
  const tree = (r.categoryTree || []).map(c => c.name);
  const m = r.title.match(/(\d{2,3}(?:[.,]\d+)?)\/(\d{2,3})\s?Z?R?F?\s?-?\s?(\d{2}(?:[.,]5)?)\b/i);
  const width = spec(d, 'Largura') || (m ? m[1] : '');
  const profile = spec(d, 'Perfil') || (m ? m[2] : '');
  const rim = spec(d, 'Aro') || ((r.title.match(/Aro (\d{1,2}(?:[.,]5)?)/) || [])[1] || (m ? m[3] : ''));
  const inst = r.installmentPrice || {};
  const cur = r.currentPrice || {};
  const pixDisc = ((cur.determinantCampaign || {}).discountConfig || {}).values;
  products.push({
    id: r.productId,
    slug: slugify(r.title) + '-' + r.productId,
    title: r.title,
    brand: r.brandName || '',
    brandImg: r.brandImageCDN || '',
    cat: tree,
    price: cents(cur.price || r.originalPrice), // preço no Pix (o que o checkout cobra)
    regular: cents(r.originalPrice),
    inst: { n: inst.installmentCount || 0, value: cents(inst.installmentValue), total: cents(inst.price), juros: !!inst.withInterest },
    pixOff: pixDisc && pixDisc[0] ? pixDisc[0].discountValue : 0,
    rating: (r.productRelevance || {}).rating || 0,
    ratingCount: (r.productRelevance || {}).ratingCount || 0,
    rel: (r.productRelevance || {}).relevance || 0,
    inmetro: ((r.certifications || {}).inmetro) || null,
    seal: (r.campaignSealUrls || [])[0] || r.campaignSealCdnLink || '',
    freeShip: !!r.hasFreeShipment,
    images: (r.images || []).map(i => i.cdnLink).filter(Boolean),
    width, profile, rim,
    load: spec(d, 'Índice de peso', 'Indice de peso'),
    speed: spec(d, 'Índice de velocidade', 'Indice de velocidade'),
    stock: d ? d.stock : null,
    ean: d ? d.ean || '' : '',
    about: d && d.about ? (typeof d.about === 'string' ? { title: r.title, text: d.about } : { title: d.about.title || r.title, text: d.about.text || '' }) : null,
    specs: d ? (d.specs || []).filter(s => s.c && s.v != null && s.v !== '' && !/^categoria$/i.test(s.c)) : [],
    veh: d && d.veh ? (Array.isArray(d.veh) ? d.veh : (d.veh.vehicles || d.veh.items || [])) : []
  });
}
products.sort((a, b) => b.rel - a.rel);

// Árvore de categorias (mesmos caminhos do site atual: /pneus/pneus-de-carro/passeio)
const cats = {};
for (const p of products) {
  let acc = '';
  p.cat.forEach((name, i) => {
    acc += '/' + slugify(name);
    if (!cats[acc]) cats[acc] = { path: acc, name, depth: i, count: 0 };
    cats[acc].count++;
  });
  p.catPath = acc;
}
fs.writeFileSync('data/products.json', JSON.stringify(products));
// produtos sem estoque (não viram página): o 404 manda o cliente para a categoria deles
const oos = {}; for (const r of all) if (!r.hasStock) oos[r.productId] = '/' + (r.categoryTree || []).map(c => slugify(c.name)).join('/');
fs.writeFileSync('data/oos.json', JSON.stringify(oos));
// vitrine da home: mesmos produtos do site atual (ordem da página inicial capturada)
const LK = 'pneustore-ref/links/home-1440.json';
if (fs.existsSync(LK)) fs.writeFileSync('data/featured.json', JSON.stringify([...new Set(JSON.parse(fs.readFileSync(LK, 'utf8')).map(l => (l.href.match(/-(\w*\d{6,})$/) || [])[1]).filter(Boolean))]));
fs.writeFileSync('data/categories.json', JSON.stringify(Object.values(cats).sort((a, b) => a.path.localeCompare(b.path)), null, 1));
console.log('produtos', products.length, 'com detalhe', products.filter(p => p.specs.length).length, 'categorias', Object.keys(cats).length);
