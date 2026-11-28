import { SITE, esc } from './lib.mjs';
const NOIDX = process.env.NOINDEX === '1'; // no endereço de teste (workers.dev) o site fica fora do Google
const UTMIFY_PIXEL_ID = process.env.UTMIFY_PIXEL_ID || ''; // ID público do pixel da Utmify (variável de build); vazio = sem pixel
export const UTMIFY = UTMIFY_PIXEL_ID ? `<script>window.pixelId="${UTMIFY_PIXEL_ID}";(function(){var s=document.createElement("script");s.async=true;s.defer=true;s.src="https://cdn.utmify.com.br/scripts/pixel/pixel.js";(document.head||document.documentElement).appendChild(s);})();</script><script src="https://cdn.utmify.com.br/scripts/utms/latest.js" data-utmify-prevent-xcod-sck data-utmify-prevent-subids data-utmify-ignore-classes="no-utm" async defer></script>` : '';
const bag = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 8h12l1 13H5z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg>';
const search = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>';
export const head = ({ title, desc, path, image, extra = '', noindex }) => `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>${desc ? `<meta name="description" content="${esc(desc)}">` : ''}
<link rel="canonical" href="${SITE.url}${path || '/'}">${noindex || NOIDX ? '<meta name="robots" content="noindex">' : ''}
<meta property="og:title" content="${esc(title)}"><meta property="og:type" content="website"><meta property="og:url" content="${SITE.url}${path || '/'}">${image ? `<meta property="og:image" content="${SITE.url}${image}">` : ''}
<link rel="icon" href="/img/site/favicon.png"><link rel="stylesheet" href="/css/site.css?v=1">${extra}${UTMIFY}<script src="/js/tracking.js?v=1" defer></script><script src="/assets/wa.js?v=1" defer></script><script src="/assets/rec/loader.js?v=5" defer></script>
</head><body>`;
export const finder = () => `<form class="finder" id="finder" action="/pneus/" method="get"><h2>Encontre o pneu pela medida</h2>
<div class="finder-row"><label>Largura<select name="w" id="f-w"><option value="">—</option></select></label><label>Perfil<select name="p" id="f-p"><option value="">—</option></select></label><label>Aro<select name="r" id="f-r"><option value="">—</option></select></label><button class="btn" type="submit">Buscar pneus</button></div>
<p class="finder-help">A medida está na lateral do pneu, ex.: <b>205/55 R16</b>.</p></form>`;
export const header = () => `<div class="topbar"><div class="wrap topbar-in"><span>Pagamento por Pix com confirmação na hora · ${esc(SITE.hours)}</span><a href="${SITE.wa}" target="_blank" rel="noopener">WhatsApp</a></div></div>
<header class="hdr"><div class="wrap hdr-in"><a class="logo" href="/"><img src="/img/site/logo.png" alt="${esc(SITE.name)}" width="168" height="44"></a>
<form class="hsearch" action="/busca/" method="get" role="search"><span>${search}</span><input name="q" type="search" placeholder="Busque por marca, modelo ou medida (205/55 R16)" aria-label="Buscar pneus" autocomplete="off"></form>
<nav class="hnav"><a href="/pneus/">Todos os pneus</a><a href="/pneus/?t=Passeio">Passeio</a><a href="/pneus/?t=SUV">SUV</a><a href="/pneus/?t=Caminhonete">Caminhonete</a><a href="/pneus/?t=Moto">Moto</a></nav>
<a class="hcart" href="/carrinho/" aria-label="Carrinho">${bag}<b id="cart-count">0</b></a></div></header>`;
export const footer = () => `<footer class="ftr"><div class="wrap ftr-in"><div><img src="/img/site/logo.png" alt="${esc(SITE.name)}" width="150" height="40"><p>${esc(SITE.company)}<br>CNPJ: ${esc(SITE.cnpj)}<br>${esc(SITE.addr)}</p></div>
<div><h3>Informações</h3><ul><li><a href="/sobre/">Sobre</a></li><li><a href="/frete/">Frete e entrega</a></li><li><a href="/trocas-e-devolucoes/">Trocas e garantia</a></li><li><a href="/termos/">Termos de uso</a></li><li><a href="/politica-de-privacidade/">Privacidade</a></li><li><a href="/rastreio/">Rastrear pedido</a></li></ul></div>
<div><h3>Atendimento</h3><ul><li><a href="${SITE.wa}" target="_blank" rel="noopener">WhatsApp</a></li><li><a href="/contato/">Fale conosco</a></li></ul><p class="pay">Pagamento: <b>Pix</b></p></div></div></footer>
<script src="/js/site.js?v=1" defer></script>`;
export const crumbs = items => `<nav class="crumbs" aria-label="Você está aqui">${items.map((i, k) => k < items.length - 1 ? `<a href="${i[1]}">${esc(i[0])}</a><span>›</span>` : `<span class="cur">${esc(i[0])}</span>`).join('')}</nav>`;
