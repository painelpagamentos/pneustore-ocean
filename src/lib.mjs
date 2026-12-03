import fs from 'node:fs';
// DADOS DA LOJA (iguais aos do site atual; confira antes da virada)
export const SITE = {
  name: 'Pneustore', url: process.env.SITE_URL || 'https://www.pneustore.com.br',
  wa: 'https://wa.me/5516997648401', waText: 'Whatsapp (16) 99764-8401', tel: 'Televendas (47) 3046-2551',
  fb: 'https://www.facebook.com/PneuStore/', ig: 'https://www.instagram.com/pneustore/', yt: 'https://www.youtube.com/channel/UCy0OhkL_min2OoFiEykb-PA',
  company: 'CPX Distribuidora S/A', cnpj: '10.158.356/0001-01',
  addr: 'Rodovia SC 486 - Antonio Heil, 800 - Bairro Itaipava - CEP 88316001 - Itajaí/SC'
};
export const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const brl = c => 'R$ ' + (c / 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
export const read = f => JSON.parse(fs.readFileSync(f, 'utf8'));
export const slugify = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Imagens: usa a cópia local (public/img) quando existe; senão, o endereço original
const MAP = fs.existsSync('data/image-map.json') ? read('data/image-map.json') : {};
// (o Windows junta pastas que só mudam maiúsculas, como "Brands" e "brands": por isso a busca também ignora maiúsculas)
const LMAP = {}; for (const k in MAP) LMAP[k.toLowerCase()] = MAP[k];
const look = u => MAP[u] || LMAP[u.toLowerCase()];
export const img = u => { if (!u) return ''; let d = u; try { d = decodeURI(u); } catch (e) { } return look(u) || look(u.replace(/ /g, '%20')) || look(d) || u; };
export const pimg = p => { const u = p.images && p.images[0]; return (u && MAP[u]) || '/img/site/sem-foto.svg'; };
// galeria: só as fotos já copiadas em public/img (nada carregado do servidor da plataforma antiga)
export const gallery = p => { const g = p.images.slice(0, 3).map(u => MAP[u]).filter(Boolean); return g.length ? g : ['/img/site/sem-foto.svg']; };

export function loadData() {
  const products = read('data/products.json');
  // Promoção (data/promos.json): o produto passa a ser vendido só em jogo de N pneus por um preço fechado.
  // O carrinho e o checkout cobram esse preço (variants.json); "de" = N x o preço cheio de 1 pneu.
  const PR = fs.existsSync('data/promos.json') ? read('data/promos.json') : null;
  const hidden = []; // produtos da promoção: ficam fora do menu, listas, busca e sitemap; só abrem pelo link direto
  const clones = {}; // id da promoção -> id do produto normal (preço cheio)
  if (PR && Array.isArray(PR.items)) for (const it of PR.items) {
    const p = products.find(x => x.id === String(it.id)); if (!p || !(it.qty > 0) || !(it.price > 0)) continue;
    // Versão normal (fora da promoção), no catálogo e com o preço cheio: jogo de N pneus por N x o preço cheio de 1 pneu (sem tag, sem "de/por")
    const cid = 'J' + p.id, c = JSON.parse(JSON.stringify(p));
    c.id = cid; c.slug = (p.slug.endsWith(p.id) ? p.slug.slice(0, -p.id.length) : p.slug + '-') + cid;
    if (it.qty > 1) {
      const full = Math.max(p.regular, p.price) * it.qty;
      c.promo = { qty: it.qty, price: full, tag: '', unit: Math.round(full / it.qty) };
      c.regular = full; c.price = full; c.pixOff = 0;
    }
    products.splice(products.indexOf(p), 1, c); clones[p.id] = cid;
    p.hidden = true; hidden.push(p);
    p.promo = { qty: it.qty, price: it.price, tag: it.tag || PR.tag || '', unit: Math.round(it.price / it.qty) };
    p.regular = Math.max(p.regular, p.price) * it.qty;
    p.price = it.price;
    p.pixOff = 0;
  }
  const categories = read('data/categories.json');
  const site = fs.existsSync('data/site.json') ? read('data/site.json') : {};
  const reviews = fs.existsSync('data/avaliacoes.json') ? read('data/avaliacoes.json') : {}; // avaliações de clientes por id do produto
  for (const k in clones) if (reviews[k]) reviews[clones[k]] = reviews[k]; // mesmas avaliações na versão normal
  const byCat = {};
  for (const p of products) {
    let acc = '';
    for (const n of p.cat) { acc += '/' + slugify(n); (byCat[acc] = byCat[acc] || []).push(p); }
    p.bslug = slugify(p.brand);
  }
  const brands = {};
  for (const p of products) (brands[p.bslug] = brands[p.bslug] || { slug: p.bslug, name: p.brand, products: [] }).products.push(p);
  return { products, hidden, categories, site, reviews, byCat, brands: Object.values(brands).sort((a, b) => a.name.localeCompare(b.name)) };
}
