// Gera o site estático em dist/ a partir de data/*.json e public/
import fs from 'node:fs'; import path from 'node:path';
import { SITE, loadData, read, img, pimg, slugify, esc } from '../src/lib.mjs';
import { home, listing, product, simple, purl } from '../src/pages.mjs';
import { UTMIFY, V } from '../src/layout.mjs';
import { SHIELD } from '../src/shield.mjs';
import { TRAP } from '../server/guard.js';
import { BUCKETS, bucketOf } from '../server/vbucket.js';
const D = loadData();
const OUT = 'dist'; fs.rmSync(OUT, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); fs.mkdirSync(OUT, { recursive: true });
fs.cpSync('public', OUT, { recursive: true });
// arquivos do painel saem de /assets (público) e vão para /velocidade/_a, que o Worker só entrega para quem entrou no painel
fs.mkdirSync(path.join(OUT, 'velocidade', '_a'), { recursive: true });
for (const f of fs.readdirSync(path.join(OUT, 'assets')).filter(f => /^admin[\w-]*\.(js|css)$/.test(f))) fs.renameSync(path.join(OUT, 'assets', f), path.join(OUT, 'velocidade', '_a', f));
const urls = [];
// "/a/b" vira dist/a/b.html (servido em /a/b, sem barra no fim, igual ao site atual); "/x/" vira dist/x/index.html
const write = (p, html, sitemap = true) => { const f = path.join(OUT, p === '/' ? 'index.html' : p.endsWith('/') ? p + 'index.html' : p.endsWith('.html') ? p : p + '.html'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, html); if (sitemap) urls.push(p); };
const byId = new Map(D.products.map(p => [p.id, p]));
const HID = D.hidden || [];
const title = s => s.replace(/\b\w/g, c => c.toUpperCase());

// Home: mesmos produtos da vitrine "Aproveite nossos descontos especiais" do site atual (quando ainda têm estoque)
let featured = (fs.existsSync('data/featured.json') ? read('data/featured.json') : []).map(id => byId.get(id)).filter(Boolean);
if (featured.length < 8) featured = featured.concat(D.products.filter(p => !featured.includes(p)).slice(0, 12 - featured.length));
write('/', home(D, featured.slice(0, 16)));

// Categorias (mesmos caminhos do site atual)
for (const c of D.categories) {
  const items = D.byCat[c.path] || [];
  const segs = c.path.split('/').filter(Boolean);
  const trail = [['Todas as Categorias', '/todos'], ...segs.map((s, k) => [s, '/' + segs.slice(0, k + 1).join('/')])];
  const name = c.depth === 0 ? c.name : title(c.name);
  write(c.path, listing(D, { title: c.depth === 0 ? name : `${name}`, path: c.path, items, trail, scope: { cat: c.path } }));
}
write('/todos', listing(D, { title: 'Todos os produtos', path: '/todos', items: D.products, trail: [['Todas as Categorias', '/todos']], scope: {} }));
const promo = D.products.filter(p => p.regular > p.price).sort((a, b) => ((b.promo ? 1 : 0) - (a.promo ? 1 : 0)) || (b.regular - b.price) / b.regular - (a.regular - a.price) / a.regular); // jogos da Queima de Estoque primeiro
// /promocoes não existe mais (menu removido); os produtos da promoção só abrem pelo link direto

for (const b of D.brands) write(`/marca/${b.slug}`, listing(D, { title: `Pneus ${b.name}`, path: `/marca/${b.slug}`, items: b.products, trail: [['Todas as Categorias', '/todos'], ['marca'], [b.slug]], scope: { brand: b.name } }));
write('/busca/', listing(D, { title: 'Resultado da busca', path: '/busca/', items: [], trail: [['Todas as Categorias', '/todos'], ['busca']], scope: { search: 1 } }), false);

// Produtos (URL igual à do site atual: /pneu-marca-...-ID)
for (const p of D.products) {
  const same = D.products.filter(x => x.id !== p.id && x.width && x.width === p.width && x.profile === p.profile && x.rim === p.rim);
  const rel = (same.length >= 4 ? same : same.concat(D.products.filter(x => x.id !== p.id && x.catPath === p.catPath && !same.includes(x)))).slice(0, 8);
  write(purl(p), product(D, p, rel));
}
// produtos da promoção: a página existe (link direto), mas fora do sitemap, das listas e da busca (e com noindex)
for (const p of HID) {
  const rel = D.products.filter(x => x.catPath === p.catPath && x.width && x.width === p.width && x.profile === p.profile && x.rim === p.rim).slice(0, 8);
  write(purl(p), product(D, p, rel), false);
}

// Páginas institucionais: texto copiado do site atual (data/pages.json, gerado por scripts/import-pages.mjs)
const pages = fs.existsSync('data/pages.json') ? read('data/pages.json') : [];
for (const pg of pages) write('/' + pg.slug, simple(D, pg.title, '/' + pg.slug, pg.html));
const INST = [['/politica-de-garantia', 'Política de garantia'], ['/politica-de-privacidade', 'Política de privacidade'], ['/faq', 'Perguntas frequentes'], ['/informacao-tecnica-pneus', 'Informações técnicas de pneus'], ['/politica-de-troca-e-devolucao', 'Trocas e devoluções'], ['/montagem-em-parceiros', 'Montagem em nossos parceiros'], ['/protect', 'Proteção para seus pneus'], ['/vitrine-servicos', 'Contratar serviço'], ['/nossas-lojas', 'Nossas lojas']];
for (const [p, t] of INST) if (!pages.some(x => '/' + x.slug === p)) write(p, simple(D, t, p, `<p>Fale com a gente pelo <a href="${SITE.wa}" style="color:var(--p);text-decoration:underline">WhatsApp</a> ou pelo telefone (47) 3046-2551.</p>`));
write('/marcas', simple(D, 'Marcas', '/marcas', `<ul style="columns:4;font-size:14px;line-height:28px">${D.brands.map(b => `<li><a href="/marca/${b.slug}" style="color:var(--p)">${esc(b.name)}</a> <small style="color:rgba(0,0,0,.45)">(${b.products.length})</small></li>`).join('')}</ul>`));
write('/carrinho/', simple(D, 'Carrinho', '/carrinho/', '<div id="cart-root"><p>Carregando…</p></div>', true), false);
write('/404.html', simple(D, 'Página não encontrada', '/404.html', '<p id="nf">Não encontramos esta página. <a href="/todos" style="color:var(--p)">Ver todos os produtos</a>.</p><script>(function(){var m=location.pathname.match(/-(\\w*\\d{6,})\\/?$/);if(!m)return;document.getElementById("nf").textContent="Procurando o produto…";fetch("/_data/oos.json").then(function(r){return r.json()}).then(function(o){location.replace(o[m[1]]||"/todos")}).catch(function(){location.replace("/todos")})})();</script>', true), false);
const rt = '<link rel="stylesheet" href="/assets/rastreio.css?v=4"><div id="rastreio-app"></div><script src="/assets/rastreio.js?v=6" defer></script>';
write('/rastreio/', simple(D, 'Meus pedidos', '/rastreio/', rt, true), false);

// ---------- Checkout (mesmo da Casa Estrelada) ----------
// Contrato: dist/_data/variants.json { id: { id, productId, handle, productTitle, variantTitle, price(centavos), compare, image, available, sku } }
// O servidor SEMPRE recalcula o preço por aqui. Cada pneu é um item sem variação (id = id do produto). Preço = preço no Pix do site atual.
const variants = {};
for (const p of D.products.concat(HID)) variants[p.id] = { id: p.id, productId: p.id, handle: p.slug, productTitle: (p.promo && p.promo.qty > 1) ? `Jogo com ${p.promo.qty} pneus - ${p.title}` : p.title, variantTitle: (p.promo && p.promo.qty > 1) ? `${p.promo.qty} unidades` : '', price: p.price, compare: p.regular > p.price ? p.regular : 0, image: pimg(p, true), available: true, sku: p.id };
fs.mkdirSync(path.join(OUT, '_data'), { recursive: true });
fs.writeFileSync(path.join(OUT, '_data', 'variants.json'), JSON.stringify(variants));
// o mesmo catálogo em 64 partes: o Worker lê só a parte dos produtos do carrinho (server/vbucket.js)
fs.mkdirSync(path.join(OUT, '_data', 'vb'), { recursive: true });
{ const parts = Array.from({ length: BUCKETS }, () => ({})); for (const id in variants) parts[bucketOf(id)][id] = variants[id]; parts.forEach((o, n) => fs.writeFileSync(path.join(OUT, '_data', 'vb', n + '.json'), JSON.stringify(o))); }
fs.writeFileSync(path.join(OUT, '_data', 'reviews.json'), '{}');
// produtos sem estoque (sem página): o 404 manda para a categoria deles
fs.copyFileSync('data/oos.json', path.join(OUT, '_data', 'oos.json'));
const INJECT = SHIELD + UTMIFY + `<script src="/js/tracking.js?v=${V}"></script><script src="/js/cupom.js?v=${V}"></script><script src="/assets/wa.js?v=${V}"></script><script src="/assets/rec/loader.js?v=${V}" defer></script>`;
const fromTpl = f => fs.readFileSync(f, 'utf8').replace(/<head([^>]*)>/i, m => m + INJECT).replace(/(\/assets\/[\w.-]+\.(?:js|css))\?v=\w+/g, (m, f2) => f2 + '?v=' + V);
fs.writeFileSync(path.join(OUT, 'checkout.html'), fromTpl('src/checkout-page.html'));
fs.writeFileSync(path.join(OUT, 'obrigado.html'), fromTpl('src/obrigado-page.html'));

// Índice para busca, filtros e paginação no navegador
const sp = (p, ...c) => { const s = p.specs.find(x => c.includes(x.c)); return s ? String(s.v) : ''; };
const IDX = D.products.map((p, k) => ({ i: p.id, s: p.slug, t: p.title, b: p.brand, bi: p.brandImg ? img(p.brandImg) : '', c: p.catPath, p: p.price, r: p.regular, rt: p.rating, rc: p.ratingCount, im: pimg(p, true), se: p.seal ? img(p.seal) : '', e: p.inmetro ? p.inmetro.energyEfficiency || '' : '', w: p.inmetro ? p.inmetro.waterAdhesion || '' : '', nz: p.inmetro ? p.inmetro.externalNoise || '' : '', wd: p.width, pf: p.profile, rm: p.rim, ld: (p.load || '').split(' ')[0], vl: (p.speed || '').split(' ')[0], tr: sp(p, 'Tipo de Terreno'), rf: sp(p, 'RFT - Run Flat'), fs: p.freeShip ? 1 : 0, k, kq: p.promo ? p.promo.qty : 0, tg: p.promo ? p.promo.tag : '', ku: p.promo ? p.promo.unit : 0 }));
fs.writeFileSync(path.join(OUT, 'products-index.json'), JSON.stringify(IDX));
fs.writeFileSync(path.join(OUT, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(u => `<url><loc>${SITE.url}${u}</loc></url>`).join('\n')}\n</urlset>\n`);
// robots.txt: buscadores entram; robôs de IA e de SEO que copiam conteúdo ficam de fora (o Worker também bloqueia pelo user-agent).
// A armadilha (TRAP) fica proibida aqui: robô educado não entra, robô de cópia entra e é bloqueado. O caminho do painel NÃO aparece aqui de propósito.
const NOBOTS = ['GPTBot', 'ChatGPT-User', 'OAI-SearchBot', 'CCBot', 'ClaudeBot', 'Claude-Web', 'anthropic-ai', 'Google-Extended', 'PerplexityBot', 'Bytespider', 'Amazonbot', 'Applebot-Extended', 'cohere-ai', 'Diffbot', 'Omgilibot', 'ImagesiftBot', 'Timpibot', 'AhrefsBot', 'SemrushBot', 'MJ12bot', 'DotBot', 'PetalBot', 'DataForSeoBot', 'BLEXBot', 'serpstatbot', 'ia_archiver', 'archive.org_bot'];
fs.writeFileSync(path.join(OUT, 'robots.txt'), process.env.NOINDEX === '1' ? 'User-agent: *\nDisallow: /\n' : `${NOBOTS.map(b => `User-agent: ${b}\nDisallow: /\n`).join('\n')}\nUser-agent: *\nAllow: /\nDisallow: /carrinho/\nDisallow: /checkout\nDisallow: /busca/\nDisallow: /_data/\nDisallow: /products-index.json\nDisallow: ${TRAP}\nSitemap: ${SITE.url}/sitemap.xml\n`);
const redFile = 'data/redirects.txt';
fs.writeFileSync(path.join(OUT, '_redirects'), (fs.existsSync(redFile) ? fs.readFileSync(redFile, 'utf8').trim() + '\n' : '') + '/cart /carrinho/ 301\n/promocoes /todos 302\n/checkout/v2/* /checkout 302\n/conta/* /rastreio/ 302\n');
fs.writeFileSync(path.join(OUT, '_headers'), ['/img/*', '/css/*', '/js/*'].map(r => r + '\n  Cache-Control: public, max-age=31536000, immutable').join('\n') + '\n/assets/*\n  Cache-Control: public, max-age=604800\n/_data/*\n  Cache-Control: public, max-age=300\n/products-index.json\n  Cache-Control: public, max-age=300\n/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n  X-Frame-Options: SAMEORIGIN\n  Content-Security-Policy: frame-ancestors \'self\'; base-uri \'self\'; object-src \'none\'\n  Permissions-Policy: camera=(), microphone=(), geolocation=()\n');
// Tira do dist/ as imagens de site (img/s) que nenhuma página usa: o plano grátis do Workers aceita até 20.000 arquivos
{
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
  let txt = ''; for (const f of walk(OUT)) if (/\.(html|css|js|json)$/.test(f) && !f.includes(path.join(OUT, 'img'))) txt += fs.readFileSync(f, 'utf8');
  let rm = 0; for (const f of walk(path.join(OUT, 'img', 's'))) { const web = '/' + path.relative(OUT, f).split(path.sep).join('/'); if (!txt.includes(web) && !txt.includes(encodeURI(web))) { fs.unlinkSync(f); rm++; } }
  console.log('imagens de site sem uso retiradas do dist', rm);
}
const count = d =>fs.readdirSync(d, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? count(path.join(d, e.name)) : 1), 0);
console.log('páginas', urls.length, 'categorias', D.categories.length, 'marcas', D.brands.length, 'produtos', D.products.length, 'arquivos em dist', count(OUT));
