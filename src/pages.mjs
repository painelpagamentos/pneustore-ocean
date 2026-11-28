import { SITE, esc, brl, medida, imgOf, pixPrice, PIX_OFF } from './lib.mjs';
import { head, header, footer, finder, crumbs } from './layout.mjs';
const wrap = (meta, body) => head(meta) + header() + `<main class="wrap">${body}</main>` + footer() + '</body></html>';
const off = p => (p.regular > p.price ? Math.round((1 - p.price / p.regular) * 100) : 0);
export const card = p => `<article class="card"><a class="c-img" href="/produto/${p.slug}/"><img src="${imgOf(p)}" alt="${esc(p.title)}" loading="lazy" width="320" height="320">${off(p) ? `<i class="tag">-${off(p)}%</i>` : ''}</a>
<div class="c-body"><span class="c-brand">${esc(p.brand)}</span><h3><a href="/produto/${p.slug}/">${esc(p.model)}</a></h3><p class="c-med">${esc(p.medida)}${p.load ? ' · ' + esc(p.load + (p.speed || '')) : ''}</p>
<div class="c-price">${p.regular > p.price ? `<s>${brl(p.regular)}</s>` : ''}<b>${brl(pixPrice(p.price))}</b>${PIX_OFF ? `<small>no Pix</small>` : ''}</div>
${p.inStock ? `<button class="btn btn-sm" data-add="${p.id}">Comprar</button>` : '<span class="out">Indisponível</span>'}</div></article>`;
const grid = ps => `<div class="grid">${ps.map(card).join('')}</div>`;
export const home = D => wrap({ title: `${SITE.name}: pneus para carro, SUV, caminhonete e moto`, desc: 'Compre pneus online pela medida, com Pix e entrega para todo o Brasil.', path: '/' },
  `<section class="hero"><div><h1>Pneus com o melhor preço, direto na sua porta</h1><p>Escolha pela medida, pague no Pix e acompanhe a entrega.</p></div>${finder()}</section>
<section><h2 class="sec">Marcas</h2><div class="chips">${D.marcas.map(m => `<a href="/marca/${m.slug}/">${esc(m.name)} <small>${m.products.length}</small></a>`).join('')}</div></section>
<section><h2 class="sec">Medidas mais procuradas</h2><div class="chips">${D.medidas.slice(0, 12).map(m => `<a href="/pneus/${m.slug}/">${esc(m.name)}</a>`).join('')}</div></section>
<section><h2 class="sec">Ofertas</h2>${grid([...D.products].filter(p => p.inStock).sort((a, b) => off(b) - off(a)).slice(0, 8))}</section>`);
export const listing = (title, path, ps, trail, desc) => wrap({ title: `${title} | ${SITE.name}`, desc: desc || `${title}: preço, estoque e entrega para todo o Brasil.`, path },
  `${crumbs(trail)}<h1>${esc(title)}</h1><p class="count">${ps.length} produto${ps.length === 1 ? '' : 's'}</p>${grid(ps)}`);
export const catalog = D => wrap({ title: `Todos os pneus | ${SITE.name}`, path: '/pneus/', desc: 'Filtre por medida, marca e tipo.' },
  `${crumbs([['Início', '/'], ['Pneus', '/pneus/']])}<h1>Pneus</h1>${finder()}
<div class="filters" id="filters"><label>Marca<select id="x-b"><option value="">Todas</option>${D.marcas.map(m => `<option>${esc(m.name)}</option>`).join('')}</select></label><label>Tipo<select id="x-t"><option value="">Todos</option>${[...new Set(D.products.map(p => p.type))].map(t => `<option>${esc(t)}</option>`).join('')}</select></label><label>Ordenar<select id="x-o"><option value="">Relevância</option><option value="a">Menor preço</option><option value="d">Maior preço</option></select></label></div>
<p class="count" id="x-count"></p><div class="grid" id="x-grid">${D.products.map(card).join('')}</div>`);
export const product = (D, p) => {
  const rel = D.products.filter(x => x.id !== p.id && (x.mslug === p.mslug || x.bslug === p.bslug)).slice(0, 4);
  const ld = { '@context': 'https://schema.org', '@type': 'Product', name: p.title, sku: p.sku, brand: { '@type': 'Brand', name: p.brand }, image: SITE.url + imgOf(p), offers: { '@type': 'Offer', priceCurrency: 'BRL', price: (pixPrice(p.price) / 100).toFixed(2), availability: p.inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock', url: `${SITE.url}/produto/${p.slug}/` } };
  const spec = [['Marca', p.brand], ['Modelo', p.model], ['Medida', p.medida], ['Índice de carga', p.load], ['Índice de velocidade', p.speed], ['Tipo', p.type], ['Código (SKU)', p.sku]].filter(r => r[1]);
  return wrap({ title: `${p.title} | ${SITE.name}`, desc: `${p.title}. Compre com Pix e receba em casa.`, path: `/produto/${p.slug}/`, image: imgOf(p), extra: `<script type="application/ld+json">${JSON.stringify(ld)}</script>` },
    `${crumbs([['Início', '/'], ['Pneus', '/pneus/'], [p.medida, `/pneus/${p.mslug}/`], [p.model, `/produto/${p.slug}/`]])}
<section class="pdp"><div class="pdp-img"><img src="${imgOf(p)}" alt="${esc(p.title)}" width="520" height="520"></div>
<div class="pdp-info"><span class="c-brand">${esc(p.brand)}</span><h1>${esc(p.title)}</h1><p class="sku">SKU ${esc(p.sku || p.id)}</p>
<div class="pdp-price">${p.regular > p.price ? `<s>${brl(p.regular)}</s> <i class="tag">-${off(p)}%</i>` : ''}<b>${brl(pixPrice(p.price))}</b><small>${PIX_OFF ? `no Pix (${PIX_OFF}% de desconto)` : 'à vista no Pix'}</small></div>
${p.inStock ? `<div class="qty"><button type="button" data-q="-1" aria-label="Menos">−</button><input id="qty" value="${p.stock >= 4 || p.stock == null ? 4 : 1}" inputmode="numeric" aria-label="Quantidade"><button type="button" data-q="1" aria-label="Mais">+</button></div>
<button class="btn btn-lg" data-add="${p.id}" data-qty-input="#qty">Adicionar ao carrinho</button><p class="stock">${p.stock != null && p.stock <= 8 ? `Restam ${p.stock} unidades` : 'Em estoque'}</p>` : '<p class="out">Indisponível no momento</p>'}
<div class="cep"><label>Calcule o frete<input id="cep" placeholder="CEP" inputmode="numeric" maxlength="9"></label><button type="button" class="btn btn-ghost" id="cep-go">Calcular</button><p id="cep-out"></p></div></div></section>
<section class="specs"><h2 class="sec">Especificações</h2><table>${spec.map(r => `<tr><th>${esc(r[0])}</th><td>${esc(r[1])}</td></tr>`).join('')}</table>${p.desc ? `<p>${esc(p.desc)}</p>` : ''}</section>
${rel.length ? `<section><h2 class="sec">Você também pode gostar</h2>${grid(rel)}</section>` : ''}`);
};
export const simple = (title, path, html, noindex) => wrap({ title: `${title} | ${SITE.name}`, path, noindex }, `${crumbs([['Início', '/'], [title, path]])}<h1>${esc(title)}</h1>${html}`);
