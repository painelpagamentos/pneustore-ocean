// Gera o site estático em dist/ a partir de data/*.json e public/
import fs from 'node:fs'; import path from 'node:path';
import { SITE, loadData, read, imgOf, pixPrice } from '../src/lib.mjs';
import { home, listing, catalog, product, simple } from '../src/pages.mjs';
import { UTMIFY } from '../src/layout.mjs';
const D = loadData();
const OUT = 'dist'; fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
fs.cpSync('public', OUT, { recursive: true });
const urls = [];
const write = (p, html, sitemap = true) => { const f = path.join(OUT, p.endsWith('/') ? p + 'index.html' : p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, html); if (sitemap) urls.push(p); };

write('/', home(D));
write('/pneus/', catalog(D));
D.medidas.forEach(m => write(`/pneus/${m.slug}/`, listing(`Pneus ${m.name}`, `/pneus/${m.slug}/`, m.products, [['Início', '/'], ['Pneus', '/pneus/'], [m.name, `/pneus/${m.slug}/`]], `Pneus medida ${m.name}: compare marcas e preços.`)));
D.marcas.forEach(m => write(`/marca/${m.slug}/`, listing(`Pneus ${m.name}`, `/marca/${m.slug}/`, m.products, [['Início', '/'], ['Pneus', '/pneus/'], [m.name, `/marca/${m.slug}/`]])));
D.products.forEach(p => write(`/produto/${p.slug}/`, product(D, p)));
for (const pg of read('data/pages.json')) write(`/${pg.slug}/`, simple(pg.title, `/${pg.slug}/`, pg.html));
write('/carrinho/', simple('Carrinho', '/carrinho/', '<div id="cart-root" class="cart"><p>Carregando…</p></div>', true), false);
write('/busca/', simple('Buscar', '/busca/', '<p class="count" id="s-count"></p><div class="grid" id="s-grid"></div>', true), false);
write('/404.html', simple('Página não encontrada', '/404.html', '<p>Não encontramos esta página. <a href="/pneus/">Ver todos os pneus</a>.</p>', true), false);
const rt = '<link rel="stylesheet" href="/assets/rastreio.css?v=3"><div id="rastreio-app"></div><script src="/assets/rastreio.js?v=5" defer></script>';
write('/rastreio/', simple('Rastrear pedido', '/rastreio/', rt, true), false);

// ---------- Checkout (mesmo da Casa Estrelada): catálogo para o servidor, checkout e obrigado ----------
// Contrato: dist/_data/variants.json { id: { id, productId, handle, productTitle, variantTitle, price(centavos), compare, image, available, sku } }
// O servidor SEMPRE recalcula o preço por aqui (nunca confia no navegador). Cada pneu é um item sem variação (id = id do produto).
const variants = {};
D.products.forEach(p => {
  variants[p.id] = { id: p.id, productId: p.id, handle: p.slug, productTitle: p.title, variantTitle: '', price: pixPrice(p.price), compare: p.regular > p.price ? p.regular : 0, image: imgOf(p), available: p.inStock, sku: p.sku || '' };
});
fs.mkdirSync(path.join(OUT, '_data'), { recursive: true });
fs.writeFileSync(path.join(OUT, '_data', 'variants.json'), JSON.stringify(variants));
fs.writeFileSync(path.join(OUT, '_data', 'reviews.json'), '{}');
const INJECT = UTMIFY + '<script src="/js/tracking.js?v=1"></script><script src="/assets/wa.js?v=1"></script><script src="/assets/rec/loader.js?v=5" defer></script>';
const fromTpl = f => fs.readFileSync(f, 'utf8').replace(/<head([^>]*)>/i, m => m + INJECT);
fs.writeFileSync(path.join(OUT, 'checkout.html'), fromTpl('src/checkout-page.html'));
fs.writeFileSync(path.join(OUT, 'obrigado.html'), fromTpl('src/obrigado-page.html'));

// busca e filtros no navegador
fs.writeFileSync(path.join(OUT, 'products-index.json'), JSON.stringify(D.products.map(p => ({ i: p.id, s: p.slug, b: p.brand, m: p.model, w: p.width, pf: p.profile, r: p.rim, li: p.load || '', sp: p.speed || '', t: p.type || '', p: pixPrice(p.price), rg: p.regular > p.price ? p.regular : 0, im: imgOf(p), st: p.inStock ? 1 : 0, ti: p.title, md: p.medida }))));
fs.writeFileSync(path.join(OUT, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(u => `<url><loc>${SITE.url}${u}</loc></url>`).join('\n')}\n</urlset>\n`);
fs.writeFileSync(path.join(OUT, 'robots.txt'), process.env.NOINDEX === '1' ? 'User-agent: *\nDisallow: /\n' : `User-agent: *\nAllow: /\nDisallow: /carrinho/\nDisallow: /checkout/\nDisallow: /busca/\nSitemap: ${SITE.url}/sitemap.xml\n`);
// Redirecionamentos das URLs antigas (SAP Commerce): preencher depois de ver o mapa de URLs do site atual
const redFile = 'data/redirects.txt';
fs.writeFileSync(path.join(OUT, '_redirects'), (fs.existsSync(redFile) ? fs.readFileSync(redFile, 'utf8').trim() + '\n' : '') + '/cart /carrinho/ 301\n/checkout/* /checkout 302\n');
fs.writeFileSync(path.join(OUT, '_headers'), ['/img/*', '/css/*', '/js/*'].map(r => r + '\n  Cache-Control: public, max-age=31536000, immutable').join('\n') + '\n/assets/*\n  Cache-Control: public, max-age=604800\n/_data/*\n  Cache-Control: public, max-age=300\n/products-index.json\n  Cache-Control: public, max-age=300\n/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n');
console.log('páginas', urls.length, 'medidas', D.medidas.length, 'marcas', D.marcas.length, 'produtos', D.products.length);
