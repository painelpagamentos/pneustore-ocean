import { SITE, esc, img } from './lib.mjs';
import { I } from './icons.mjs';
import { SHIELD } from './shield.mjs';
import { TRAP } from '../server/guard.js';
const NOIDX = process.env.NOINDEX === '1'; // no endereço de teste (workers.dev) o site fica fora do Google
const UTMIFY_PIXEL_ID = process.env.UTMIFY_PIXEL_ID || ''; // ID público do pixel da Utmify (variável de build); vazio = sem pixel
export const UTMIFY = UTMIFY_PIXEL_ID ? `<script>window.pixelId="${UTMIFY_PIXEL_ID}";(function(){var s=document.createElement("script");s.async=true;s.defer=true;s.src="https://cdn.utmify.com.br/scripts/pixel/pixel.js";(document.head||document.documentElement).appendChild(s);})();</script><script src="https://cdn.utmify.com.br/scripts/utms/latest.js" data-utmify-prevent-xcod-sck data-utmify-prevent-subids data-utmify-ignore-classes="no-utm" async defer></script>` : '';
export const V = process.env.ASSET_V || String(Date.now()).slice(-6);

export const head = ({ title, desc, path, image, extra = '', noindex }) => `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${SHIELD}
<title>${esc(title)}</title>${desc ? `<meta name="description" content="${esc(desc)}">` : ''}
<link rel="canonical" href="${SITE.url}${path || '/'}">${noindex || NOIDX ? '<meta name="robots" content="noindex">' : ''}
<meta property="og:title" content="${esc(title)}"><meta property="og:type" content="website"><meta property="og:url" content="${SITE.url}${path || '/'}"><meta property="og:image" content="${image ? (image.startsWith('http') ? image : SITE.url + image) : SITE.url + '/img/site/logo.png'}">
<link rel="icon" href="/favicon.ico"><link rel="stylesheet" href="/css/site.css?v=${V}">${extra}${UTMIFY}<script src="/js/tracking.js?v=${V}" defer></script><script src="/assets/wa.js?v=1" defer></script><script src="/assets/rec/loader.js?v=5" defer></script>
</head><body>`;

// ----- Menu (mesma ordem e itens do site atual) -----
const MARCAS = ['Advance', 'Aeolus', 'Atlas', 'Barum', 'BFGoodrich', 'Borilli', 'Bridgestone', 'Ceat', 'Continental', 'Cooper', 'DRC', 'Dynamo', 'Evergreen', 'Farroad', 'Fate', 'Firestone', 'Firemax', 'General Tire', 'Goodyear', 'Gripmaster', 'Hankook', 'Ira', 'Itaro', 'JK Tyre', 'Kelly', 'Kenda', 'Koogar', 'Kumho', 'Levorin', 'Maggion', 'Maxxis', 'Metzeler', 'Michelin', 'Mitas', 'Ni-pon', 'Nexen', 'Onyx', 'Otrmax', 'Pirelli', 'Roadx', 'Rinaldi', 'SpeedMax', 'Technic', 'Tornado', 'Tornel', 'Tortuga', 'Trazano', 'Vipal', 'Westlake'];
const bslug = n => n.toLowerCase().replace(/\s+/g, '-');
export function menuData(site) {
  const m = (site.menu || []).reduce((a, x) => (a[x.name] = x, a), {});
  const pneus = m.Pneus ? m.Pneus.groups.slice() : [];
  if (!pneus.some(g => g.name === 'Outros')) pneus.push({ name: 'Outros', href: '/pneus', items: [{ name: 'Pneus de OTR', href: '/pneus/pneus-de-otr' }, { name: 'Bicicleta', href: '/pneus/pneus-de-bicicleta' }, { name: 'Agricola', href: '/pneus/pneus-agricolas' }, { name: 'Quadriciclo', href: '/pneus/pneus-de-quadriciclo' }] });
  return [
    { name: 'Pneus', href: '/pneus', groups: pneus },
    { name: 'Acessórios', href: '/acessorios', groups: (m['Acessórios'] || {}).groups || [] },
    { name: 'Rodas', href: '/rodas', groups: (m.Rodas || {}).groups || [] },
    { name: 'Marcas', brands: MARCAS.map(n => ({ name: n, href: '/marca/' + bslug(n) })) },
    { name: 'Promoções', href: '/promocoes' },
    { name: 'Revenda', href: 'https://www.speedmaxpneus.com.br/', ext: true },
    { name: 'Serviços', groups: [{ name: 'Contratar serviço', href: '/vitrine-servicos', items: [] }, { name: 'Seja um parceiro', href: 'https://parceiro.pneustore.com.br/', items: [] }] },
    { name: 'Nossas lojas', href: '/nossas-lojas' }
  ];
}
const ext = h => /^https?:/.test(h) ? ' target="_blank" rel="noopener"' : '';

export const header = D => {
  const menu = menuData(D.site);
  const t = D.site.testeira || {};
  const nav = menu.map(it => {
    const has = it.groups && it.groups.length || it.brands;
    const top = has ? `<button type="button" aria-expanded="false">${esc(it.name)}${I.down}</button>` : `<a href="${it.href}"${ext(it.href)}>${esc(it.name)}</a>`;
    if (!has) return `<div class="nav-it">${top}</div>`;
    const drop = it.brands ? `<div class="drop brands">${it.brands.map(b => `<a href="${b.href}">${esc(b.name)}</a>`).join('')}</div>`
      : `<div class="drop">${it.groups.map(g => `<div class="grp"><a class="h" href="${g.href}"${ext(g.href)}>${esc(g.name)}</a>${g.items.map(x => `<a href="${x.href}">${esc(x.name)}</a>`).join('')}</div>`).join('')}</div>`;
    return `<div class="nav-it" data-drop>${top}${drop}</div>`;
  }).join('');
  const side = menu.map((it, k) => {
    const has = it.groups && it.groups.length || it.brands;
    if (!has) return `<a href="${it.href}"${ext(it.href)}>${esc(it.name)}</a>`;
    const sub = it.brands ? it.brands.map(b => `<a href="${b.href}">${esc(b.name)}</a>`).join('') : it.groups.map(g => `<a href="${g.href}"${ext(g.href)}><b style="padding:0;color:var(--p)">${esc(g.name)}</b></a>${g.items.map(x => `<a href="${x.href}">${esc(x.name)}</a>`).join('')}`).join('');
    return `<button type="button" class="it" data-sub="${k}">${esc(it.name)}${I.right}</button><div class="sub" id="sub-${k}">${sub}</div>`;
  }).join('');
  const searchForm = cls => `<form class="${cls}" action="/busca/" method="get" role="search"><input name="q" type="search" placeholder="O que está buscando hoje?" aria-label="campo de busca" autocomplete="off"><button aria-label="buscar">${I.search}</button></form>`;
  return `<a href="#main-content" class="skip">Pular para o conteúdo principal</a>
<header id="header-items">
<div class="topbar"><div><a href="https://www.speedmaxpneus.com.br/" target="_blank" rel="noopener">Quero revender</a><i></i><a href="https://blog.pneustore.com.br/" target="_blank" rel="noopener">Blog</a><i></i></div><div><i></i><a href="${SITE.wa}" target="_blank" rel="noopener">${esc(SITE.waText)}</a><i></i><span>${esc(SITE.tel)}</span></div></div>
${t.desk ? `<div class="testeira"><a href="/promocoes"><picture><source media="(max-width:1024px)" srcset="${img(t.mob)}"><img src="${img(t.desk)}" alt="${esc(t.alt)}" width="1240" height="58"></picture></a></div>` : ''}
<div class="hdr-row"><a class="logo" href="/"><img src="/img/site/logo.png" alt="logo" width="224" height="30"></a>${searchForm('hsearch')}
<div class="hicons"><a href="/rastreio/">${I.user}<span>Entrar</span></a><button type="button" data-cart aria-label="cart-badge">${I.cart}<span class="badge" data-count>0</span></button></div></div>
<nav class="nav"><div class="nav-in"><div class="nav-l">${nav}</div><button type="button" class="cep-btn" data-cep>${I.pin}<span>Insira seu CEP</span></button></div></nav>
<div class="mhdr"><div class="mrow"><button type="button" data-side aria-label="menu">${I.menu}</button><a class="logo" href="/"><img src="/img/site/logo.png" alt="logo" width="120" height="16"></a><div class="hicons"><a href="/rastreio/" aria-label="Entrar">${I.user}</a><button type="button" data-cart aria-label="cart-badge">${I.cart}<span class="badge" data-count>0</span></button></div></div>
${searchForm('msearch')}<button type="button" class="mcep" data-cep>${I.pin}<span>Insira seu CEP</span></button></div>
</header>
<div class="shade" id="shade"></div>
<aside class="side" id="side" aria-label="Menu"><div class="side-h">Menu<button type="button" data-close aria-label="fechar">${I.close}</button></div>${side}</aside>`;
};

export const footer = () => `<section class="news" aria-label="Newsletter"><h2>Fique por dentro das ações que acontecem na PNEUSTORE</h2>
<form id="news"><input class="inp" name="nome" placeholder="Seu nome" autocomplete="name"><input class="inp" name="email" type="email" placeholder="E-mail" required autocomplete="email"><button class="btn" type="submit">Me inscrever</button></form>
<p>Ao assinar, aceito receber emails com promoções e ofertas da PneuStore</p></section>
<footer class="ftr">
<div class="f1"><div class="flogo"><img src="/img/site/logo-white.png" alt="Pneustore Logo footer" width="213" height="29"><div class="soc hide-d" style="display:none"></div></div>
<div class="fcol"><b>Institucional</b><ul><li><a href="/politica-de-garantia">Garantia</a></li><li><a href="/politica-de-privacidade">Política de privacidade</a></li><li><a href="https://cantustore.gupy.io/" target="_blank" rel="noopener">Trabalhe conosco</a></li><li><a href="/marcas">Marcas</a></li><li><a href="https://checkout.verumsales.com.br" target="_blank" rel="noopener">Portal Renegocie</a></li></ul></div>
<div class="fcol"><b>Ajuda</b><ul><li><a href="https://pneustoreatendimento.zendesk.com/hc/pt-br" target="_blank" rel="noopener">Suporte PneuStore</a></li><li><a href="/faq">Perguntas frequentes</a></li><li><a href="/faq/entrega">Entrega</a></li><li><a href="/rastreio/">Meus pedidos</a></li><li><a href="/informacao-tecnica-pneus">Informações técnica de pneus</a></li><li><a href="/politica-de-troca-e-devolucao">Trocas e devoluções</a></li></ul></div>
<div class="fcol"><b>Serviço</b><ul><li><a href="https://parceiro.pneustore.com.br/" target="_blank" rel="noopener">Seja um parceiro de serviços</a></li><li><a href="/montagem-em-parceiros">Montagem em nossos parceiros</a></li><li><a href="/protect">Proteção para seus pneus</a></li></ul></div>
<div class="fcol cr"><b>Central de relacionamento</b><ul style="display:flex;flex-direction:column;gap:8px"><li><a class="ph" href="tel:+554730462551">(47) 3046-2551</a><small>(Ligações de qualquer origem - Cobrança de Acordo com Operadora)</small></li><li><a class="ph" href="tel:40002313">4000-2313</a><small>(Para capitais e regiões metropolitanas) ou 0800-602-2013 (Demais regiões)</small></li></ul></div></div>
<div class="f2"><div><b>Segurança</b><div class="row"><a href="https://confi.com.vc/103829" target="_blank" rel="noopener"><img src="/img/s/images/footer/logoConfi.png" alt="Ecossistema de e-commerces confiáveis" width="56" height="56" loading="lazy"></a></div></div>
<div><b>Avaliações</b><div class="row"><a href="https://www.reclameaqui.com.br/empresa/pneustore/" target="_blank" rel="noopener"><img src="/img/s/images/footer/reclameAwardlogo.png" alt="Reclame Aqui" width="106" height="56" loading="lazy"></a><img src="/img/s/images/footer/complainHerelogo.png" alt="Reclame Aqui - Bom" width="44" height="56" loading="lazy"><img src="/img/s/images/footer/logoBsi.png" alt="Sistema de gestão de segurança" width="168" height="56" loading="lazy"><img src="/img/s/images/footer/clinteRecommendsLogo.png" alt="O Cliente Recomenda" width="52" height="56" loading="lazy"></div></div>
<div><b>Certificado de Destinação Final</b><div class="row"><a href="https://resetdescarte.com.br/" target="_blank" rel="noopener"><img src="/img/s/images/footer/resetLogo.png" alt="Reset descate tecnologia" width="196" height="52" loading="lazy"></a></div></div>
<div><b>Redes Sociais</b><div class="soc"><a href="${SITE.fb}" target="_blank" rel="noopener" aria-label="facebook">${I.fb}</a><a href="${SITE.ig}" target="_blank" rel="noopener" aria-label="instagram">${I.ig}</a><a href="${SITE.yt}" target="_blank" rel="noopener" aria-label="youtube">${I.yt}</a></div></div></div>
<div class="f3"><h3>Projetos que apoiamos</h3><div class="row"><a href="https://criaslab.com/" target="_blank" rel="noopener"><img src="/img/s/other/Pneustore/RotatingBanner/criasLabLogo.webp" alt="Cria Labs" width="170" height="48" loading="lazy"></a><a href="https://www.somosconexaosocial.org/" target="_blank" rel="noopener"><img src="/img/s/other/Pneustore/RotatingBanner/acsLogo.webp" alt="ACS" width="48" height="48" loading="lazy"></a><a href="https://www.erastinho.com.br/" target="_blank" rel="noopener"><img src="/img/s/other/Pneustore/RotatingBanner/erastinhoLogo.webp" alt="Erastinho" width="48" height="48" loading="lazy"></a><a href="https://erastogaertner.com.br/" target="_blank" rel="noopener"><img src="/img/s/other/Pneustore/RotatingBanner/erastoGaertnerLogo.webp" alt="Erasto Gaertner" width="48" height="48" loading="lazy"></a><a href="https://institutoayrtonsenna.org.br/" target="_blank" rel="noopener"><img src="/img/s/other/Pneustore/RotatingBanner/ArytonSena2.webp" alt="Aryton Sena" width="66" height="48" loading="lazy"></a></div></div>
<div class="f4"><h3>Formas de pagamento</h3><div class="row"><svg width="72" height="26" viewBox="0 0 72 26" role="img" aria-label="Pix"><g fill="#32bcad"><path d="M13 2.2 21.8 11a2.8 2.8 0 0 1 0 4L13 23.8a2.8 2.8 0 0 1-4 0L.2 15a2.8 2.8 0 0 1 0-4L9 2.2a2.8 2.8 0 0 1 4 0zm-2 5.3L7.5 11a2.8 2.8 0 0 0 0 4l3.5 3.5 3.5-3.5a2.8 2.8 0 0 0 0-4z"/><text x="27" y="19" font-family="Arial" font-size="18" font-weight="700">pix</text></g></svg><p>Pagamento à vista no Pix, com aprovação na hora e desconto nos produtos selecionados</p></div>
<p class="cp">© 2022 PneuStore. ${esc(SITE.company)}. ${esc(SITE.addr)}. CNPJ: ${esc(SITE.cnpj)}.</p></div>
</footer>
<a class="hp" href="${TRAP}" rel="nofollow" tabindex="-1" aria-hidden="true">Vitrine completa</a>
<div class="wa"><a href="${SITE.wa}" target="_blank" rel="noopener" aria-label="Abrir conversa no WhatsApp">${I.wa}<span class="hide-d">WhatsApp</span></a></div>
<div class="shade" id="shade-cart"></div>
<aside class="drawer" id="drawer" aria-label="Carrinho"><div class="dr-h"><button type="button" data-close-cart aria-label="fechar">${I.close}</button>Carrinho</div><div class="dr-b" id="dr-b"></div><div class="dr-f" id="dr-f"></div></aside>
<div class="toast" id="toast"></div>
<script src="/js/site.js?v=${V}" defer></script>`;

export const crumbs = items => `<nav class="crumbs" aria-label="breadcrumb">${items.map((i, k) => k < items.length - 1 ? `${i[1] ? `<a href="${i[1]}">${esc(i[0])}</a>` : `<span>${esc(i[0])}</span>`}<span class="s">/</span>` : `<span class="cur">${esc(i[0])}</span>`).join('')}</nav>`;
