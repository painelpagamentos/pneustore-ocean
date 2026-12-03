import { SITE, esc, brl, img, pimg, gallery, slugify } from './lib.mjs';
import { head, header, footer, crumbs } from './layout.mjs';
import { I } from './icons.mjs';
const page = (D, meta, body) => head(meta) + header(D) + `<main id="main-content">${body}</main>` + footer() + '</body></html>';
export const purl = p => '/' + p.slug;

// ----- peças comuns -----
const INM = { e: '/img/s/images/icons/inmetro/resistencia-ao-rolamento.svg', w: '/img/s/images/icons/inmetro/aderencia-pista-molhada.svg', n: '/img/s/images/icons/inmetro/ruido-externo-2.png' };
export const inmetro = p => {
  const m = p.inmetro; if (!m || (!m.energyEfficiency && !m.waterAdhesion && !m.externalNoise)) return '';
  return `<div class="inm">${m.energyEfficiency ? `<span class="e ${esc(m.energyEfficiency)}"><img src="${INM.e}" alt=""><i>${esc(m.energyEfficiency)}</i></span>` : ''}${m.waterAdhesion ? `<span class="w ${esc(m.waterAdhesion)}"><img src="${INM.w}" alt=""><i>${esc(m.waterAdhesion)}</i></span>` : ''}${m.externalNoise ? `<span class="n"><img src="${INM.n}" alt=""><i>${esc(m.externalNoise)} db</i></span>` : ''}</div>`;
};
export const stars = (r, n) => `<span class="stars"><i class="bg">★★★★★<b style="width:${Math.round((r || 0) / 5 * 100)}%">★★★★★</b></i>${n != null ? `<span>(${n})</span>` : ''}</span>`;
const seal = p => p.promo && p.promo.tag ? `<span class="ptag">${esc(p.promo.tag)}</span>` : p.seal ? `<img class="seal" src="${img(p.seal)}" alt="" loading="lazy">` : '';
const isKit = p => p.promo && p.promo.qty > 1; // promoção de jogo (vários pneus); qty 1 = produto único em promoção (ex.: jogo já montado)
const kit = p => isKit(p) ? `<span class="kitq">${p.promo.qty} por</span>` : '';
const kitNote = p => isKit(p) ? `Jogo com ${p.promo.qty} pneus (${brl(p.promo.unit)} cada)` : '';
const blogo = p => p.brandImg ? `<img class="blogo" src="${img(p.brandImg)}" alt="${esc(p.brand)}" loading="lazy">` : `<span class="blogo" style="font-weight:700;font-size:14px">${esc(p.brand)}</span>`;
// Loja só com Pix (decisão do dono em 28/11/2026): sem parcelamento no cartão nos textos

export const card = p => `<article class="card"><a class="cimg" href="${purl(p)}" aria-label="${esc(p.title)}">${seal(p)}<img class="pi" src="${pimg(p, true)}" alt="${esc(p.title)}" width="230" height="230" loading="lazy">${inmetro(p)}<span class="cmp" title="Comparar">${I.cmp}</span></a><button type="button" class="btn btn-s hbuy" data-add="${esc(p.id)}">Comprar</button>
<div class="cb"><a class="ctop" href="${purl(p)}">${blogo(p)}<h3>${esc(p.title)}</h3></a><div style="display:flex;flex-direction:column;gap:4px;height:40px"><p class="cid">ID: ${esc(p.id)}</p>${stars(p.rating, p.ratingCount)}</div>
<div class="cpr">${p.regular > p.price ? `<span class="old">${brl(p.regular)}</span>` : '<span class="old" style="visibility:hidden">-</span>'}<div class="prc">${kit(p)}<b>${brl(p.price)}</b><span>no Pix</span></div><span class="inst">${isKit(p) ? kitNote(p) : 'Pagamento à vista no Pix'}</span></div></div></article>`;

export const lcard = p => `<article class="lc"><div class="li"><a href="${purl(p)}">${p.promo ? '' : seal(p)}<img src="${pimg(p, true)}" alt="${esc(p.title)}" width="100" height="120" loading="lazy"></a>${inmetro(p)}</div>
<div class="lb">${p.promo && p.promo.tag ? `<span class="ptag inl">${esc(p.promo.tag)}</span>` : ''}${blogo(p)}<a href="${purl(p)}"><h3>${esc(p.title)}</h3></a><div class="lid"><span>ID: ${esc(p.id)}</span>${stars(p.rating, p.ratingCount)}</div>
<div>${p.regular > p.price ? `<span class="old">${brl(p.regular)}</span>` : ''}<div class="prc">${kit(p)}<b>${brl(p.price)}</b><span>à vista no Pix</span></div>${isKit(p) ? `<span class="inst">${kitNote(p)}</span>` : ''}</div></div>
<div class="la"><span class="cmp" title="Comparar">${I.cmp}</span><button type="button" class="btn btn-s buy" data-add="${esc(p.id)}">${I.cartS}Comprar</button></div></article>`;

const carousel = (items, cls = '') => `<div class="car ${cls}" data-car><button class="pv" type="button" aria-label="Anterior" hidden>${I.left}</button><div class="car-vp"><div class="car-tr">${items}</div></div><button class="nx" type="button" aria-label="Próximo">${I.right}</button></div>`;

// ----- Buscador por medida (igual ao do site: medida / veículo / placa) -----
const TYPES = [['carros', 'Carros', I.carF], ['vans', 'Vans e utilitários', I.van], ['caminhao', 'Caminhão e ônibus', I.truck], ['moto', 'Moto', I.moto], ['trator', 'Trator', I.tractor], ['otr', 'OTR', I.otr], ['bicicleta', 'Bicicleta', I.bike]];
export const finder = () => `<section class="finder" aria-label="Busca de pneus"><div class="sec-in" id="finder">
<div class="ftabs"><div><button type="button" class="ftab on" data-ft="medida">${I.target}<span class="hide-m">Busca medida</span><span class="hide-d">Medida</span></button><span class="div"></span><button type="button" class="ftab" data-ft="veiculo">${I.carF}<span class="hide-m">Busca veículo</span><span class="hide-d">Veículo</span></button><span class="div"></span><button type="button" class="ftab" data-ft="placa">${I.plate}<span class="hide-m">Busca placa</span><span class="hide-d">Placa</span></button></div>
<a class="fhelp" href="/informacao-tecnica-pneus">${I.help}Como identifico a medida de pneu do meu veículo?</a></div>
<div class="ftypes">${TYPES.map((t, k) => `<button type="button" class="ftype${k ? '' : ' on'}" data-type="${t[0]}" aria-label="${t[1]}">${t[2]}<span>${t[1]}</span></button>`).join('')}</div>
<form class="frow" data-fpane="medida" action="/busca/" method="get"><input type="hidden" name="tipo" value="carros"><label class="sel"><select name="w" aria-label="Largura" class="ph"><option value="">Largura</option></select></label><label class="sel"><select name="p" aria-label="Perfil" class="ph"><option value="">Perfil</option></select></label><label class="sel"><select name="r" aria-label="Aro" class="ph"><option value="">Aro</option></select></label><button class="btn" type="submit">Buscar</button></form>
<p class="fmsg" data-fpane="veiculo" hidden>A busca por veículo ainda não está disponível nesta versão. Use a busca por medida (a medida está na lateral do pneu, ex.: 175/70 R14) ou fale com a gente no WhatsApp.</p>
<p class="fmsg" data-fpane="placa" hidden>A busca por placa ainda não está disponível nesta versão. Use a busca por medida ou fale com a gente no WhatsApp.</p>
<a class="fhelp hide-d" href="/informacao-tecnica-pneus" style="justify-content:center">${I.help}Como identifico a medida de pneu do meu veículo?</a></div></section>`;

// ----- Home -----
export const home = (D, featured) => {
  const s = D.site;
  const ban = (s.banners || []).map((b, k) => `<a href="${esc(b.href)}"${/^https?:/.test(b.href) ? ' target="_blank" rel="noopener"' : ''}><picture><source media="(min-width:1025px)" srcset="${img(b.desk)}"><source media="(min-width:768px)" srcset="${img(b.tab)}"><img src="${img(b.mob)}" alt="${esc(b.alt)}" ${k ? 'loading="lazy"' : 'fetchpriority="high"'} width="1440" height="300"></picture></a>`).join('');
  const brands = (s.brands || []).map(b => `<a class="br" href="${b.href || '/marca/' + slugify(b.name)}"><div><img src="${img(b.img)}" alt="Imagem de marca: ${esc(b.name)}" width="150" height="70" loading="lazy"><span>${esc(b.name)}</span></div></a>`).join('');
  const cats = (s.cats || []).map(c => `<a href="${c.href}"><img src="${img(c.img)}" alt="Navegar para categoria: ${esc(c.name)}" width="363" height="153" loading="lazy"><span>${esc(c.name)}</span></a>`).join('');
  const svc = [['Carro', 'Profissionais especializados para cuidar do seu carro', 'service_car'], ['Moto', 'Serviços completos com profissionais dedicados às duas rodas', 'service_bike'], ['Caminhão', 'Estrutura máxima com profissionais dedicados aos caminhões', 'service_truck']];
  return page(D, { title: 'PNEUSTORE | PIX até 18% OFF em Pneus Selecionados. Aproveite', desc: 'Compre pneus online com desconto no Pix e entrega para todo o Brasil. Pneus para carro, moto, caminhão e mais.', path: '/' },
    `<section class="hero" data-hero><div class="hero-track">${ban}</div><button class="arr l" type="button" aria-label="Slide anterior">${I.left}</button><button class="arr r" type="button" aria-label="Próximo slide">${I.right}</button></section>
${finder()}
<section class="hsec zebra"><div class="sec-in"><h2 class="t">Aproveite nossos descontos especiais</h2>${carousel(featured.map(card).join(''))}</div></section>
<section class="hsec"><div class="sec-in"><h3 class="t">Nossas marcas</h3>${carousel(`<div class="brs">${brands}</div>`, 'brcar')}</div></section>
<section class="hsec zebra"><div class="sec-in"><p class="t">Navegue por categoria</p><div class="cats">${cats}</div></div></section>
${s.mid ? `<a class="midb" href="${esc(s.mid.href)}"><img src="${img(s.mid.img)}" alt="Banner Frete Grátis" width="1152" height="279" loading="lazy"></a>` : ''}
<section class="hsec zebra"><div class="sec-in"><div class="svc"><div class="svc-txt"><p class="b">Montagem +<br>Balanceamento +<br>Alinhamento</p><p class="s">${I.tools}<span>Mais de <b>5.000</b> parceiros de montagem em todo Brasil</span></p></div>
<div class="svc-cards">${svc.map(x => `<div class="svc-card"><img src="/img/s/common/Commerce/Services/${x[2]}.webp" alt="${x[0]}" width="234" height="132" loading="lazy"><div><h4>${x[0]}</h4><p>${x[1]}</p></div><p>Confira a disponibilidade dos serviços em sua região consultando o CEP.</p></div>`).join('')}</div></div>
<div class="svc-go"><a class="btn" href="/vitrine-servicos">Contratar serviço</a></div></div></section>`);
};

// ----- Listagem (categoria, marca, busca, promoções) -----
const FILTERS = [['marca', 'Marca'], ['preco', 'Preço'], ['medida', 'Medida'], ['terreno', 'Tipo de Terreno'], ['aro', 'Tamanho de Aro'], ['peso', 'Índice de peso'], ['vel', 'Índice de velocidade'], ['rft', 'Run Flat']];
export const listing = (D, { title, path, items, trail, desc, scope }) => page(D, { title: `${title}: DESCONTO NO PIX`, desc: desc || `${title} com desconto no Pix e entrega para todo o Brasil. Compre na Pneustore.`, path },
  `${crumbs(trail)}<div class="plp" data-plp='${esc(JSON.stringify(scope))}'>
<aside class="plp-side" id="plp-side"><div class="hide-d" style="display:none;justify-content:space-between;align-items:center;margin-bottom:12px"><b>Filtros</b><button type="button" data-close-filters>${I.close}</button></div>
<label class="fship"><input type="checkbox" data-fship> FRETE GRÁTIS</label>
<div class="fbox open"><button type="button">Minha Garagem${I.down}</button><div class="fc"><div class="garage"><span>${I.info} Atenção</span><span>Não encontramos nenhum carro cadastrado na garagem.</span><a class="btn" href="#finder">Cadastrar meu carro</a></div></div></div>
${FILTERS.map(f => `<div class="fbox" data-f="${f[0]}"><button type="button">${f[1]}${I.down}</button><div class="fc"></div></div>`).join('')}</aside>
<div class="plp-main"><div class="plp-head"><div><h1>${esc(title)}</h1><span class="cnt" data-count-items>${items.length} Itens(s) encontrado(s)</span></div>
<div class="plp-ord"><button type="button" class="ffab" data-open-filters aria-label="Filtros">${I.filter}</button><div><span>Ordenação:</span><label class="sel"><select data-sort aria-label="Ordenação"><option value="rel">Relevância</option><option value="asc">Menor preço</option><option value="desc">Maior preço</option><option value="rate">Melhor Classificado</option><option value="az">Nome A-Z</option><option value="za">Nome Z-A</option></select></label></div><span class="vw hide-m">${I.grid}</span></div></div>
<div class="pl" data-list>${items.slice(0, 10).map(lcard).join('') || '<p class="empty">Nenhum produto encontrado.</p>'}</div><div class="pag" data-pag></div></div></div>`);

// ----- Produto -----
// Opiniões de clientes (data/avaliacoes.json): média, barras por nota e lista com "Ver mais" a cada 5
const starRow = (r, size) => `<span class="op-stars" style="font-size:${size || 14}px" aria-label="${r} de 5 estrelas">${'★★★★★'.slice(0, Math.round(r))}<i>${'★★★★★'.slice(Math.round(r))}</i></span>`;
const shortName = n => { const p = String(n || '').trim().split(/\s+/); return p.length > 1 ? p[0] + ' ' + p[p.length - 1][0] + '.' : p[0]; };
export const opinions = list => {
  if (!Array.isArray(list) || !list.length) return '';
  const n = list.length, avg = list.reduce((a, x) => a + x.r, 0) / n;
  const bars = [5, 4, 3, 2, 1].map(s => { const c = list.filter(x => x.r === s).length; return `<li><span>${s}</span><i class="op-bar"><b style="width:${Math.round(c / n * 100)}%"></b></i><small>${c}</small></li>`; }).join('');
  const items = list.map((x, k) => `<article class="op-item"${k >= 5 ? ' hidden' : ''}>${starRow(x.r)}<p>${esc(x.t.charAt(0).toUpperCase() + x.t.slice(1))}</p><small>${esc(shortName(x.n))}</small></article>`).join('');
  return `<section class="opin" id="opinioes" data-op><h2>Opiniões do produto</h2>
<div class="op-top"><div class="op-avg"><b>${avg.toFixed(1).replace('.', ',')}</b><div>${starRow(avg, 20)}<small>${n} avaliações</small></div></div><ul class="op-bars">${bars}</ul></div>
<div class="op-list">${items}</div>${n > 5 ? `<button type="button" class="btn btn-o op-more" data-op-more>Ver mais avaliações</button>` : ''}</section>`;
};
export const product = (D, p, related) => {
  const imgs = gallery(p);
  const cents = brl(p.price).split(',');
  const ld = { '@context': 'https://schema.org', '@type': 'Product', name: p.title, sku: p.id, gtin13: p.ean || undefined, brand: { '@type': 'Brand', name: p.brand }, image: imgs.map(u => u.startsWith('http') ? u : SITE.url + u), aggregateRating: p.ratingCount ? { '@type': 'AggregateRating', ratingValue: p.rating, reviewCount: p.ratingCount } : undefined, offers: { '@type': 'Offer', url: SITE.url + purl(p), priceCurrency: 'BRL', price: (p.price / 100).toFixed(2), availability: 'https://schema.org/InStock' } };
  const cat = p.cat.map((n, k) => [n, '/' + p.cat.slice(0, k + 1).map(slugify).join('/')]);
  const specs = p.specs.filter(s => !/^registro inmetro$/i.test(s.c) || s.v);
  const veh = (p.veh || []).map(v => typeof v === 'string' ? v : [v.brand || v.make, v.model, v.version, v.year || v.years].filter(Boolean).join(' ')).filter(Boolean);
  return page(D, { title: `${p.title} | PNEUSTORE`, desc: `${p.title} - Pneus com qualidade e preço baixo é Aqui na PneuStore. Desconto no Pix ✓ Aprovação na hora ✓ Compra segura e entrega garantida ✓ Compre Aqui!`, path: purl(p), image: imgs[0], noindex: !!p.hidden, extra: `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>` },
    `<div>${crumbs([...cat, [p.title]])}</div>
<section class="pdp" data-pdp="${esc(p.id)}"><div class="pdp-g"><div class="thumbs"><button class="up" type="button" aria-label="Anterior">${I.up}</button>${imgs.slice(0, 3).map((u, k) => `<button class="t${k ? '' : ' on'}" type="button" data-img="${esc(u)}"><img src="${esc(u)}" alt="" loading="lazy"></button>`).join('')}<button class="dn" type="button" aria-label="Próxima">${I.down}</button>
${p.inmetro && p.inmetro.energyEfficiency ? `<div class="inmb"><span class="inm-e" style="background:${({ A: '#00963f', B: '#52ae32', C: '#c8d400', D: '#ffed00', E: '#ffed00', F: '#f39200', G: '#e30613' })[p.inmetro.energyEfficiency] || '#c8d400'}"><img src="${INM.e}" alt="">${esc(p.inmetro.energyEfficiency)}</span><span style="background:${({ A: '#00963f', B: '#52ae32', C: '#c8d400', D: '#ffed00', E: '#ffed00', F: '#f39200', G: '#e30613' })[p.inmetro.waterAdhesion] || '#c8d400'}"><img src="${INM.w}" alt="">${esc(p.inmetro.waterAdhesion || '')}</span><span style="background:#8c8c8c"><img src="${INM.n}" alt="">${esc(p.inmetro.externalNoise || '')} db</span></div><a class="inml" href="/informacao-tecnica-pneus">Inmetro</a>` : ''}</div>
<div class="stage">${seal(p)}<img id="pimg" src="${esc(imgs[0])}" alt="${esc(p.title)}" width="420" height="420"><button class="arr l" type="button" data-step="-1" aria-label="Imagem anterior">${I.left}</button><button class="arr r" type="button" data-step="1" aria-label="Próxima imagem">${I.right}</button></div></div>
<div class="pdp-i">${p.promo && p.promo.tag ? `<p class="ptag big-tag">${esc(p.promo.tag)}</p>` : ''}${blogo(p)}<h1>${isKit(p) ? `Jogo com ${p.promo.qty} pneus: ` : ''}${esc(p.title)}</h1><div class="pid"><p>ID: ${esc(p.id)}</p>${stars(p.rating, p.ratingCount)}</div>
<div class="pbt"><button type="button" class="btn btn-o" data-tab-go="sobre">${I.plus}Informações</button><button type="button" class="btn btn-o" data-tab-go="veiculos">${I.carF}Veículos aplicáveis</button></div>
${p.regular > p.price ? `<s>${brl(p.regular)}</s>` : ''}<div class="big">${isKit(p) ? `<span class="kitq">${p.promo.qty} por</span>` : ''}<h2>${cents[0]}<sup>,${cents[1]}</sup></h2><p>no PIX</p></div>${isKit(p) ? `<p class="pinst"><b>${kitNote(p)}.</b> Vendido somente em jogo com ${p.promo.qty} pneus.</p>` : ''}
<p class="pinst">Pagamento à vista no Pix, com aprovação na hora${p.pixOff ? ` (${p.pixOff}% de desconto)` : ''}.</p>
<div class="pbuy"><div class="qty"><button type="button" data-q="-1" aria-label="Diminuir quantidade">${I.minus}</button><input id="qty" value="1" inputmode="numeric" aria-label="Quantidade"><button type="button" data-q="1" aria-label="Aumentar quantidade">${I.plus}</button></div><button type="button" class="btn btn-s" data-add="${esc(p.id)}" data-qty-input="#qty">${I.cartS}${isKit(p) ? `Comprar jogo` : 'Comprar'}</button></div>
${!p.promo && p.stock != null && p.stock < 20 ? `<p class="stockinfo">+${p.stock} unidades em estoque</p>` : ''}</div></section>
${related.length ? `<section class="rel"><h2>Confira outros produtos</h2>${carousel(related.map(card).join(''))}</section>` : ''}
<section class="ptabs" id="ptabs"><div class="tbar"><button type="button" class="on" data-tab="sobre">Sobre o produto</button><button type="button" data-tab="tecnicas">Informações técnicas</button><button type="button" data-tab="veiculos">Veículos Aplicáveis</button></div>
<div class="tp on" id="tab-sobre"><h3>${esc((p.about && p.about.title) || p.title)}</h3>${p.about && p.about.text ? esc(p.about.text).split(/\n+/).map(t => `<p>${t}</p>`).join('') : `<p>${esc(p.title)}.</p>`}<p style="margin-top:12px"><b>Forma de pagamento:</b> ${brl(p.price)} à vista no Pix${p.pixOff ? ` (${p.pixOff}% de desconto)` : ""}, com aprovação na hora.</p></div>
<div class="tp" id="tab-tecnicas">${specs.length ? `<table>${specs.map(s => `<tr><th>${esc(s.c)}</th><td>${esc(s.v)}</td></tr>`).join('')}</table>` : '<p>Informações técnicas indisponíveis no momento.</p>'}</div>
<div class="tp" id="tab-veiculos">${veh.length ? `<ul class="v">${veh.map(v => `<li>${esc(v)}</li>`).join('')}</ul>` : '<p>Confira no manual do veículo ou na lateral do pneu atual se a medida e os índices são compatíveis com o seu carro.</p>'}</div></section>
${opinions((D.reviews || {})[p.id])}`);
};

export const simple = (D, title, path, html, noindex) => page(D, { title: `${title} | PNEUSTORE`, path, noindex }, `<div class="simple">${crumbs([['Início', '/'], [title]])}<h1>${esc(title)}</h1><div class="txt">${html}</div></div>`);
