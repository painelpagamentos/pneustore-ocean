// Checkout próprio: Pix por gateway (Iron Pay, Pixzy ou InvictusPay — ver gateways.js), vendas na UTMify e envio de comprovante.
// Doc Iron Pay: https://docs.ironpayapp.com.br/  Pixzy: https://docs.pixzypay.com/  InvictusPay: https://app.invictuspayv2.com.br/docs
// Doc UTMify:   https://docs.utmify.com.br/envio-de-vendas  (POST /api-credentials/orders, header x-api-token)
//
// Variáveis (Cloudflare > Settings > Variables and Secrets):
//   IRONPAY_API_TOKEN (secret)  IRONPAY_OFFER_HASH  IRONPAY_PRODUCT_HASH  [IRONPAY_API_BASE]
//   PIXZY_API_TOKEN (secret)    INVICTUS_API_KEY (secret)     [PAYMENT_GATEWAYS] [GATEWAY_WEIGHTS]  (ver gateways.js)
//   UTMIFY_API_TOKEN (secret)   [UTMIFY_PLATFORM] [UTMIFY_TEST=1]
//   ADMIN_TOKEN (secret, painel de comprovantes)   [NOTIFY_WEBHOOK_URL]
// Armazenamento (D1, ver db.js): dados do pedido (UTMs/IP) e comprovantes. Sem D1 o checkout continua funcionando,
// mas o envio de comprovante fica indisponível.

import { touchLead, getLead, saveLead, addEvent, validSid, shippingFor, shippingOptions, ctxFrom, SHIPPING, resolveSid } from './leads.js';
import { kvGet, kvPut, dbSaveReceipt, db } from './db.js';
import { getBumpCfg } from './bump.js';
import { couponInfo, couponPrice } from './roleta.js';
import { sendLeadMail } from './mail.js';

// e-mails (Resend) em segundo plano quando possível; nunca atrapalham o pagamento
const mailLater = (env, sid, type, ctx) => { const job = sendLeadMail(env, sid, type).catch(() => {}); if (ctx && ctx.waitUntil) { ctx.waitUntil(job); return null; } return job; };
import { getLink, linkVariant, linkShip, markLinkPaid } from './links.js';
import { GATEWAYS, GatewayError, gatewayOf, activeGateways, pickOrder, normStatus, withSettings, readGatewayConfig } from './gateways.js';

export { normStatus };
const UTMIFY_URL = 'https://api.utmify.com.br/api-credentials/orders';
const RECEIPT_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const digits = s => String(s == null ? '' : s).replace(/\D+/g, '');
const clip = (s, n) => String(s == null ? '' : s).trim().slice(0, n);

// PRIVACIDADE: o gateway recebe o NOME e o CPF reais do cliente; e-mail, telefone, endereço, IP, produtos e UTMs NUNCA vão (ficam só aqui).
// Recebe também o valor, uma linha genérica ("Pedido XXXX") e e-mail/telefone/endereço neutros da LOJA (variáveis GATEWAY_CONTACT_*).
// Os dados reais ficam só no nosso banco (ficha, painel, e-mail e WhatsApp da loja) e na UTMify.
function cpfFrom(seed) {
  const d = String(seed).replace(/\D/g, '').padEnd(9, '7').slice(0, 9).split('').map(Number);
  if (d.every(x => x === d[0])) d[8] = (d[8] + 1) % 10;
  for (let n = 0; n < 2; n++) { let t = 0; for (let i = 0; i < 9 + n; i++) t += d[i] * (10 + n - i); d.push((t * 10) % 11 % 10); }
  return d.join('');
}
function gatewayIdentity(env, origin, ref, real) {
  // Privacidade: nunca usar o domínio da loja nem o e-mail real do cliente no que vai ao gateway.
  // E-mail fictício no formato nomedocliente+<id do pedido>@gmail.com (nome e CPF reais continuam indo).
  const seed = parseInt(String(ref).slice(0, 8), 16) || 123456789;
  const doc = digits(env.GATEWAY_CONTACT_DOCUMENT || '') || cpfFrom(String(seed).padStart(9, '3'));
  const nameSlug = String((real && real.name) || 'cliente').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 40) || 'cliente';
  const fakeEmail = nameSlug + '+' + String(ref).slice(0, 12) + '@gmail.com';
  return {
    customer: {
      name: (real && real.name) || clip(env.GATEWAY_CONTACT_NAME || 'Cliente Pedido', 120), // nome real do cliente
      email: String(env.GATEWAY_CONTACT_EMAIL || '').trim() || fakeEmail,
      phone: digits(env.GATEWAY_CONTACT_PHONE || '').replace(/^55(?=\d{10,11}$)/, '') || '11900000000',
      document: (real && digits(real.document)) || doc // CPF real do cliente
    },
    address: { zip: digits(env.GATEWAY_CONTACT_ZIP || '') || '01001000', street: clip(env.GATEWAY_CONTACT_STREET || 'Rua Principal', 120), number: '1', complement: '', neighborhood: 'Centro', city: clip(env.GATEWAY_CONTACT_CITY || 'São Paulo', 80), state: String(env.GATEWAY_CONTACT_STATE || 'SP').toUpperCase().slice(0, 2) }
  };
}

// ------------------------------------------------------------ validações
export function validCPF(v) {
  const c = digits(v);
  if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;
  const calc = len => { let s = 0; for (let i = 0; i < len; i++) s += Number(c[i]) * (len + 1 - i); const r = (s * 10) % 11; return r === 10 ? 0 : r; };
  return calc(9) === Number(c[9]) && calc(10) === Number(c[10]);
}
const validEmail = v => /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(String(v || '')) && String(v).length <= 120;
const validPhone = v => { const d = digits(v).replace(/^55(?=\d{10,11}$)/, ''); return /^\d{2}9?\d{8}$/.test(d) && !/^(\d)\1+$/.test(d); };

function validate(c, a) {
  const e = {};
  if (clip(c.name, 120).split(/\s+/).filter(Boolean).length < 2) e.name = 'Informe seu nome completo';
  if (!validEmail(c.email)) e.email = 'E-mail inválido';
  if (!validPhone(c.phone)) e.phone = 'Celular inválido (com DDD)';
  if (!validCPF(c.document)) e.document = 'CPF inválido';
  if (digits(a.zip).length !== 8) e.zip = 'CEP inválido';
  if (clip(a.street, 120).length < 2) e.street = 'Informe a rua';
  if (!clip(a.number, 12)) e.number = 'Informe o número';
  if (clip(a.neighborhood, 80).length < 2) e.neighborhood = 'Informe o bairro';
  if (clip(a.city, 80).length < 2) e.city = 'Informe a cidade';
  if (!/^[A-Za-z]{2}$/.test(String(a.state || ''))) e.state = 'UF inválida';
  return e;
}

// "YYYY-MM-DD HH:MM:SS" sem fuso = horário de Brasília (UTC-3); com Z/offset respeita o fuso
function toUtcString(v, fallback) {
  let d;
  if (!v) d = fallback || new Date();
  else if (/Z|[+-]\d\d:?\d\d$/.test(v)) d = new Date(v);
  else d = new Date(v.replace(' ', 'T') + '-03:00');
  if (isNaN(d)) d = fallback || new Date();
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

// ------------------------------------------------------------ UTMify
function trackingFrom(t) {
  const g = k => (t && t[k] && !/\{\{|\}\}/.test(String(t[k])) ? clip(t[k], 300) : null); // {{campaign.name}}… (variável do Meta não preenchida) vira vazio
  return { src: g('src'), sck: g('sck'), utm_source: g('utm_source'), utm_campaign: g('utm_campaign'), utm_medium: g('utm_medium'), utm_content: g('utm_content'), utm_term: g('utm_term') };
}

async function sendUtmify(env, rec, tx, status) {
  if (!env.UTMIFY_API_TOKEN) return { skipped: true };
  const total = tx.amount || rec.amount;
  const fee = tx.liquid != null && tx.liquid > 0 && tx.liquid <= total ? total - tx.liquid : 0;
  const body = {
    orderId: rec.orderId,
    platform: env.UTMIFY_PLATFORM || 'Pneustore',
    paymentMethod: 'pix',
    status,
    createdAt: rec.createdAt,
    approvedDate: status === 'paid' || status === 'refunded' || status === 'chargedback' ? (rec.approvedDate || toUtcString(tx.paidAt)) : null,
    refundedAt: status === 'refunded' ? toUtcString('') : null,
    customer: { name: rec.customer.name, email: rec.customer.email, phone: digits(rec.customer.phone), document: digits(rec.customer.document), country: 'BR', ...(rec.ip ? { ip: rec.ip } : {}) },
    products: rec.items.map(i => ({ id: String(i.id), name: String(i.name).slice(0, 200), planId: null, planName: null, quantity: i.quantity, priceInCents: i.price })),
    trackingParameters: trackingFrom(rec.tracking),
    commission: { totalPriceInCents: total, gatewayFeeInCents: fee, userCommissionInCents: Math.max(1, total - fee) },
    ...(env.UTMIFY_TEST ? { isTest: true } : { isTest: false })
  };
  try {
    const res = await fetch(env.UTMIFY_API_URL || UTMIFY_URL, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-token': env.UTMIFY_API_TOKEN }, body: JSON.stringify(body) });
    if (!res.ok) console.error('UTMify HTTP', res.status, (await res.text()).slice(0, 200));
    return { ok: res.ok };
  } catch (err) { console.error('UTMify erro:', err.message); return { ok: false }; }
}

// ------------------------------------------------------------ armazenamento de pedido (D1; ver db.js)
// Sem D1 o checkout continua funcionando, mas o painel e o envio de comprovante ficam indisponíveis.

// Reconstrói o registro do pedido (D1, ou a partir da consulta no gateway)
async function recordFor(env, hash, tx) {
  const saved = await kvGet(env, 'order:' + hash);
  if (saved) return saved;
  const c = tx.customer || {};
  return {
    orderId: hash, amount: tx.amount, createdAt: toUtcString(tx.createdAt), approvedDate: null, ip: null,
    customer: { name: c.name || 'Cliente', email: c.email || 'sem-email@pneustore.com.br', phone: c.phone_number || c.phone || '', document: c.document || '' },
    items: (tx.cart || []).filter(i => !/^Frete\b/i.test(i.title || '')).map((i, n) => ({ id: i.product_hash || 'item-' + n, name: i.title || 'Produto', quantity: Number(i.quantity) || 1, price: Number(i.price) || 0 })),
    tracking: tx.tracking || {}
  };
}

// Consulta a transação, atualiza a UTMify quando muda de estado (uma vez por estado) e devolve o resumo
export async function syncOrder(env, hash) {
  const { gw, id } = gatewayOf(hash);
  if (!gw.canFetch(env)) return { error: 'upstream', status: 0 };
  let r;
  try { r = await gw.fetch(env, id); } catch (err) { console.error(gw.label + ' consulta:', err.message); return { error: 'upstream', status: 0 }; }
  if (!r.ok) return { error: r.status === 404 ? 'not_found' : 'upstream', status: r.status };
  const tx = r.tx;
  tx.hash = hash; // id completo do pedido no site (com prefixo do gateway)
  if (tx.status !== 'waiting') {
    const ord = await kvGet(env, 'order:' + hash);
    if (ord && ord.sid) {
      const m = { paid: ['paid', 4, 'paid', 'Pagamento confirmado'], refunded: ['refunded', 4, 'refunded', 'Pedido reembolsado'], chargedback: ['refunded', 4, 'chargeback', 'Chargeback'], failed: ['failed', null, 'failed', 'Pagamento recusado/expirado'] }[tx.status];
      if (m) await touchLead(env, ord.sid, { status: m[0], step: m[1] }, { k: m[2], x: m[3] }); // sem mudança = sem gravação (ver touchLead)
      if (m && tx.status === 'paid' && !ord.test) await mailLater(env, ord.sid, 'paid');
      if (tx.status === 'paid' && ord.linkId) await markLinkPaid(env, ord.linkId);
    }
    const flag = `utm:${hash}:${tx.status}`;
    if (!(await kvGet(env, flag))) {
      const rec = await recordFor(env, hash, tx);
      if (tx.status === 'paid') { rec.approvedDate = toUtcString(tx.paidAt); }
      const sent = rec.test ? { skipped: true } : await sendUtmify(env, rec, tx, tx.status === 'failed' ? 'refused' : tx.status);
      if (sent.ok || sent.skipped) await kvPut(env, flag, 1, 60 * 60 * 24 * 40);
    }
  }
  return { tx };
}

// Upsell para quem já comprou: o cliente que PAGOU o Kit com 6 Taças Base Esfera Sphere 450 ml e volta ao site leva o Kit com 6 Taças para
// Espumante Base Esfera 300 ml por R$ 59,90 (em vez de R$ 89,90), uma unidade para cada kit Sphere do pedido pago. O navegador manda o código do
// pedido pago (bumpRef); aqui o servidor confere que o pedido existe, foi pago, tinha o kit Sphere e que o desconto não foi usado em outro pedido pago.
const BUMP = { whenProduct: '10368000000013', product: '10368000000063', price: 5990 };
async function bumpUnits(env, ref, variants) {
  try {
    const rec = await kvGet(env, 'order:' + ref);
    if (!rec || !Array.isArray(rec.items)) return 0;
    const units = rec.items.reduce((n, i) => n + (String((variants[String(i.id)] || {}).productId || '') === BUMP.whenProduct ? Math.max(0, Number(i.quantity) || 0) : 0), 0);
    if (!units) return 0;
    const used = await kvGet(env, 'bumpused:' + ref);
    if (used) { const u = await syncOrder(env, String(used)).catch(() => null); if (u && u.tx && u.tx.status === 'paid') return 0; }
    const s = await syncOrder(env, ref).catch(() => null);
    return s && s.tx && s.tx.status === 'paid' ? units : 0;
  } catch (e) { return 0; }
}
export function applyBump(items, variants, units) {
  let left = units || 0, applied = 0;
  for (let k = 0; k < items.length && left > 0; k++) {
    const it = items[k];
    if (String((variants[it.id] || {}).productId || '') !== BUMP.product || it.price <= BUMP.price) continue;
    const n = Math.min(left, it.quantity); left -= n; applied += n;
    if (n < it.quantity) { items.splice(k + 1, 0, { ...it, quantity: it.quantity - n }); it.quantity = n; }
    it.price = BUMP.price;
  }
  return applied;
}

// GET /api/bump/<pedido pago> — quantas unidades de espumante a R$ 59,90 este pedido pago ainda dá direito (a página de obrigado e o checkout usam)
export async function bumpConfig(env) {
  return new Response(JSON.stringify({ ok: true, ...(await getBumpCfg(env)) }), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
}
export async function bumpInfo(env, ref, getVariants) {
  const units = (await getBumpCfg(env)).post && /^[A-Za-z0-9_-]{4,64}$/.test(String(ref || '')) ? await bumpUnits(env, String(ref), await getVariants()) : 0;
  return new Response(JSON.stringify({ ok: true, units }), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
}

// ------------------------------------------------------------ rotas
export async function createPix(request, env, getVariants, ctx, opts = {}) {
  env = await withSettings(env); // liga/desliga e pesos definidos no /velocidade
  if (!activeGateways(env).length) {
    return json({ ok: false, error: 'Pagamento indisponível no momento (configuração ausente).' }, 503);
  }
  const b = await request.json().catch(() => null);
  if (!b) return json({ ok: false, error: 'Requisição inválida.' }, 400);
  const c = b.customer || {}, a = b.address || {};
  const errors = validate(c, a);
  if (Object.keys(errors).length) return json({ ok: false, errors, error: 'Confira os campos destacados.' }, 422);

  // Preços SEMPRE do catálogo do servidor (só a parte dos produtos deste carrinho; link de pedido: um item virtual com o nome e o valor do link)
  let variants = await getVariants((Array.isArray(b.items) ? b.items : []).map(i => i && i.id));
  let link = null;
  if (b.link) {
    link = await getLink(env, String(b.link));
    if (!link) return json({ ok: false, error: 'Este link não existe ou expirou. Peça um novo link ao atendimento.' }, 404);
    if (link.paidAt) return json({ ok: false, error: 'Este link já foi pago. Obrigado!' }, 410);
    variants = { ...variants, ['link:' + link.id]: linkVariant(link) };
    b.items = [{ id: 'link:' + link.id, quantity: 1 }];
  }
  const origin = (env.PUBLIC_BASE_URL || new URL(request.url).origin).replace(/\/$/, '');
  const items = [];
  for (const it of (Array.isArray(b.items) ? b.items : []).slice(0, 60)) {
    const v = variants[String(it.id)];
    if (!v || !v.available) continue;
    items.push({ id: String(v.id), name: v.productTitle + (v.variantTitle ? ' - ' + v.variantTitle : ''), quantity: Math.min(99, Math.max(1, parseInt(it.quantity, 10) || 1)), price: v.price, image: origin + (v.image || '') });
  }
  if (!items.length) return json({ ok: false, error: 'Seu carrinho está vazio.' }, 400);
  const bumpRef = !link && /^[A-Za-z0-9_-]{4,64}$/.test(String(b.bumpRef || '')) ? String(b.bumpRef) : '';
  // 1) order bump no checkout: 1 espumante a R$ 59,90 para cada kit Sphere que está neste mesmo carrinho
  const bcfg = await getBumpCfg(env); // painel → Order bump: liga/desliga cada oferta
  if (bcfg.checkout) applyBump(items, variants, items.reduce((n, i) => n + (String((variants[i.id] || {}).productId || '') === BUMP.whenProduct ? i.quantity : 0), 0));
  // 2) oferta pós-compra: quem já PAGOU o kit Sphere (bumpRef = pedido pago) volta e leva o espumante a R$ 59,90 (só vale uma vez por kit pago)
  const bumped = bumpRef && bcfg.post ? applyBump(items, variants, await bumpUnits(env, bumpRef, variants)) : 0;
  // cupom da ROTA PREMIADA (ex.: 90%OFF): desconto no preço de cada unidade (mesmo cálculo do navegador). Pix refeito (pixSwitch) reaproveita o cupom do pedido.
  const cp = link ? null : (opts.coupon && opts.coupon.percent ? opts.coupon : (b.coupon ? await couponInfo(env, b.coupon) : null));
  if (cp) for (const i of items) i.price = couponPrice(i.price, cp.percent);
  const subtotal = items.reduce((s, i) => s + i.price * i.quantity, 0);
  const ship = link ? linkShip : await shippingFor(env, b.shipping);
  const amount = subtotal + ship.price; // total cobrado = produtos + frete escolhido
  if (amount < 100) return json({ ok: false, error: 'Valor mínimo não atingido.' }, 400);

  const tracking = trackingFrom(b.tracking || {});
  const customer = { name: clip(c.name, 120), email: clip(c.email, 120).toLowerCase(), phone: digits(c.phone).replace(/^55(?=\d{10,11}$)/, ''), document: digits(c.document) };
  const ip = request.headers.get('cf-connecting-ip') || null;
  const sid = validSid(b.sid) ? (await resolveSid(env, b.sid, { pixAgain: true })).sid : null; // voltou depois de 1 h (ou já pagou)? é um cliente novo

  // Escolha do gateway (divisão de tráfego por peso; o cliente mantém o mesmo nas próximas tentativas)
  const prev = sid ? await getLead(env, sid) : null;
  let order;
  if (link && link.gateway !== 'auto') { // o gateway escolhido no link; sem reserva
    const g = GATEWAYS[link.gateway];
    if (!g || !g.configured(env)) return json({ ok: false, error: 'O gateway deste link não está configurado.' }, 503);
    if (amount < g.minAmount) return json({ ok: false, error: 'Valor abaixo do mínimo deste gateway.' }, 400);
    if (g.maxAmount && amount > g.maxAmount) return json({ ok: false, error: 'Valor acima do máximo deste gateway.' }, 400);
    order = [g];
  } else order = pickOrder(env, amount, prev && prev.gateway);
  if (!order.length) return json({ ok: false, error: 'Nenhum meio de pagamento disponível para este valor.' }, 503);
  // gateways em que o cliente não conseguiu pagar (copiou o Pix várias vezes e não pagou): pula na próxima geração
  const fixedGw = !!(link && link.gateway !== 'auto');
  const skip = opts.skip || (prev && Array.isArray(prev.gwSkip) ? prev.gwSkip : []);
  if (skip.length && !fixedGw) {
    const rest = order.filter(g => !skip.includes(g.key));
    if (rest.length) order = rest;
    else if (opts.skip) return json({ ok: false, keep: true, error: 'Nenhum outro gateway disponível.' }, 409);
  }

  const ref = crypto.randomUUID().replace(/-/g, '');
  const gw_id = gatewayIdentity(env, origin, ref, customer);
  const input = { amount, items, ship: { name: '', price: 0 }, customer: gw_id.customer, address: gw_id.address, tracking: {}, origin, ip: '', payerIp: ip, ref, sid }; // ip: vazio para os gateways; payerIp: só a Vaultic usa
  let gw = null, tx = null, lastErr = null; const failed = [];
  for (const g of order) {
    try {
      // limite de requisições do gateway (429, ex.: "Too Many Attempts"): tenta de novo no MESMO gateway (até 3 tentativas, com pausa curta)
      // antes de passar para o próximo da fila
      for (let n = 0; ; n++) {
        try { tx = await g.create(env, input); break; }
        catch (e1) {
          if (!(e1 && e1.status === 429) || n >= 2) throw e1;
          await new Promise(res => setTimeout(res, n === 0 ? 600 : 1500));
        }
      }
      gw = g; break;
    }
    catch (err) {
      lastErr = err;
      console.error('Gateway ' + g.key + ' falhou' + (order.length > 1 ? ' (tentando o próximo)' : '') + ':', err.message);
      failed.push(g.key);
      if (sid) await touchLead(env, sid, { gatewayFail: g.key }, { k: 'gateway_error', x: g.label + ' não gerou o Pix' + (order.length > 1 && g !== order[order.length - 1] ? ' → tentando o próximo' : '') + ': ' + String(err.message).slice(0, 120), always: true });
    }
  }
  if (!tx) return json({ ok: false, error: (lastErr instanceof GatewayError && lastErr.userMessage) || 'Não foi possível gerar o Pix agora. Tente novamente em instantes.' }, lastErr && lastErr.status === 401 ? 502 : 400);
  if (!tx.pixCode && !tx.pixImage) return json({ ok: false, error: 'O gateway não retornou o código Pix. Tente novamente.' }, 502);

  const orderId = gw.prefix + tx.hash;
  tx.hash = orderId;
  const rec = { orderId, gateway: gw.key, linkId: link ? link.id : null, sid, amount, createdAt: toUtcString(''), approvedDate: null, ip, customer, items: items.map(({ image, ...i }) => i), shipping: { name: ship.name, price: ship.price }, tracking, address: { ...a, zip: digits(a.zip) }, pixCode: tx.pixCode };
  if (cp) rec.coupon = { code: cp.code, percent: cp.percent };
  if (opts.test) rec.test = true; // pedido de teste do painel (botão "Testar" do gateway): sem e-mail e sem Utmify
  await kvPut(env, 'order:' + orderId, rec); // sem validade: é o registro da compra
  if (bumped) await kvPut(env, 'bumpused:' + bumpRef, orderId, 60 * 60 * 24 * 120); // o desconto fica ligado a este pedido; só deixa de valer se ele for pago
  await kvPut(env, 'ref:' + ref, orderId, 60 * 60 * 24 * 14); // liga o postback da Pixzy (que não traz o nosso id) ao pedido
  const expiresAt = new Date(Date.now() + gw.expiresInMs).toISOString();
  if (sid) {
    await touchLead(env, sid, {
      step: 3, status: 'pix', orderHash: orderId, gateway: gw.key, pixCode: tx.pixCode, pixExpiresAt: expiresAt, pixAt: new Date().toISOString(), // pixAt: hora do ÚLTIMO Pix (o painel conta o pedido a partir dela)
      customer, address: { ...a, zip: digits(a.zip), state: String(a.state).toUpperCase() }, shipping: ship,
      items: items.map(i => ({ id: i.id, name: i.name, variant: '', handle: (variants[i.id] || {}).handle || '', quantity: i.quantity, price: i.price, image: (variants[i.id] || {}).image || '' })),
      subtotal, total: amount, tracking, ...(opts.skip ? { gwSkip: opts.skip } : {})
    }, { k: 'pix_generated', x: 'Gerou o Pix de R$ ' + (amount / 100).toFixed(2).replace('.', ',') + ' (' + gw.label + ')' + (cp ? ' · cupom ' + cp.code : '') + (opts.skip ? ' · trocou de gateway: copiou o código 3x sem pagar' : ''), always: true }, ctxFrom(request));
  }
  if (!opts.test) await sendUtmify(env, rec, tx, 'waiting_payment');
  if (sid && !opts.test) await mailLater(env, sid, 'pix', ctx);

  return json({ ok: true, order: { hash: orderId, amount, status: tx.status, pixCode: tx.pixCode, pixImage: tx.pixImage, expiresAt, name: customer.name.split(' ')[0] } });
}

// GET /api/pixstate/<hash> — o checkout pergunta, ao abrir/atualizar com um Pix já gerado, se o gateway foi trocado no /velocidade DEPOIS de o Pix ser criado
// (e o Pix está em outro gateway que não é mais o primeiro da fila). Se sim, o checkout gera um Pix novo no gateway atual.
// Não refaz Pix já pago, nem de link de pedido com gateway fixo, nem se o gateway da fila não mudou.
export async function pixState(env, hash) {
  const j = o => new Response(JSON.stringify(o), { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(hash || '')) return j({ stale: false });
  try {
    const rec = await kvGet(env, 'order:' + hash); if (!rec) return j({ stale: false });
    if (rec.linkId) { const l = await getLink(env, rec.linkId); if (l && l.gateway !== 'auto') return j({ stale: false }); }
    const cfg = await readGatewayConfig(env); const changedAt = cfg && cfg.updatedAt ? Date.parse(cfg.updatedAt) : 0;
    if (!changedAt) return j({ stale: false });
    const lead = rec.sid && validSid(rec.sid) ? await getLead(env, rec.sid) : null;
    if (lead && lead.status === 'paid') return j({ stale: false });
    const ev = lead && Array.isArray(lead.events) ? lead.events.filter(e => e && e.k === 'pix_generated').pop() : null; // quando este Pix foi gerado
    const madeAt = Date.parse((ev && ev.t) || '') || 0;
    if (!madeAt || madeAt >= changedAt) return j({ stale: false });
    const s = await syncOrder(env, hash); // confirma no gateway se não foi pago nesse meio-tempo
    if (s && s.tx && s.tx.status !== 'waiting') return j({ stale: false });
    const eff = await withSettings(env);
    const primary = (pickOrder(eff, rec.amount)[0] || {}).key;
    const stale = !!primary && primary !== rec.gateway;
    // se for refazer o Pix, devolve os dados do cliente para o checkout preencher sozinho (quem fechou a aba e voltou não tem mais o formulário)
    return j(stale ? { stale: true, customer: rec.customer ? { name: rec.customer.name, email: rec.customer.email, phone: rec.customer.phone, document: rec.customer.document } : null, address: rec.address || null } : { stale: false });
  } catch (e) { console.error('pixState:', e.message); return j({ stale: false }); }
}

// POST /api/pixswitch { order } — o cliente copiou o código Pix 3x e não pagou: gera um Pix novo no PRÓXIMO gateway da esteira
// (pula o gateway deste Pix e os que já foram pulados antes). Usa os dados do próprio pedido, não do navegador.
// Não troca se o Pix já foi pago, se é link com gateway fixo ou se não há outro gateway disponível (o cliente segue com o Pix atual).
export async function pixSwitch(request, env, getVariants, ctx) {
  const j = (o, st) => new Response(JSON.stringify(o), { status: st || 200, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
  const b = await request.json().catch(() => null);
  const hash = b && String(b.order || '');
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(hash)) return j({ ok: false, keep: true }, 400);
  const rec = await kvGet(env, 'order:' + hash);
  if (!rec || !rec.customer || !Array.isArray(rec.items)) return j({ ok: false, keep: true }, 404);
  if (rec.linkId) { const l = await getLink(env, rec.linkId); if (!l || l.paidAt || l.gateway !== 'auto') return j({ ok: false, keep: true }); }
  const s = await syncOrder(env, hash).catch(() => null);
  if (s && s.tx && s.tx.status === 'paid') return j({ ok: false, paid: true });
  const lead = rec.sid && validSid(rec.sid) ? await getLead(env, rec.sid) : null;
  if (lead && lead.status === 'paid') return j({ ok: false, paid: true });
  const skip = [...new Set([...((lead && Array.isArray(lead.gwSkip)) ? lead.gwSkip : []), rec.gateway])].filter(Boolean);
  const opts = await shippingOptions(env);
  const sh = rec.shipping || {};
  const shipKey = (opts.find(o => o.name === sh.name) || opts.find(o => o.price === sh.price) || {}).key;
  const body = {
    customer: rec.customer, address: rec.address || {}, sid: rec.sid || undefined, shipping: shipKey,
    link: rec.linkId || undefined, items: rec.items.map(i => ({ id: i.id, quantity: i.quantity })), tracking: rec.tracking || {}
  };
  const req2 = new Request(request.url, { method: 'POST', headers: request.headers, body: JSON.stringify(body) });
  return createPix(req2, env, getVariants, ctx, { skip, coupon: rec.coupon });
}

// POST /api/pixcopy { order } — o cliente tocou em "Copiar código Pix" (o /velocidade mostra se copiou ou não)
export async function pixCopyBeacon(request, env) {
  const b = await request.json().catch(() => null);
  const hash = b && String(b.order || '');
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(hash)) return new Response(null, { status: 400 });
  const rec = await kvGet(env, 'order:' + hash);
  if (rec && rec.sid) await touchLead(env, rec.sid, { pixCopy: true }, { k: 'pix_copy', x: 'Copiou o código Pix' });
  return new Response(null, { status: 204 });
}

export async function orderStatus(env, hash) {
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(hash || '') || !gatewayOf(hash).gw.canFetch(env)) return json({ ok: false }, 404);
  const s = await syncOrder(env, hash);
  if (s.error) return json({ ok: false, error: s.error }, s.error === 'not_found' ? 404 : 502);
  const rec = await kvGet(env, 'order:' + hash);
  const t = s.tx;
  const order = { hash, status: t.status, amount: t.amount, pixCode: t.pixCode || (rec && rec.pixCode) || '', pixImage: t.pixImage, name: rec ? rec.customer.name.split(' ')[0] : (t.customer && t.customer.name ? String(t.customer.name).split(' ')[0] : '') };
  // Só pedidos pagos expõem os detalhes (página /obrigado e mensagem de rastreio no WhatsApp)
  if (t.status === 'paid') {
    const c = rec ? rec.customer : { name: (t.customer || {}).name, email: (t.customer || {}).email, phone: (t.customer || {}).phone_number, document: (t.customer || {}).document };
    const subtotal = rec ? rec.items.reduce((a, i) => a + i.price * i.quantity, 0) : t.amount;
    order.details = {
      name: c.name || '', email: c.email || '', phone: digits(c.phone), document: digits(c.document),
      address: rec && rec.address ? rec.address : null,
      items: rec ? rec.items.map(i => ({ name: i.name, quantity: i.quantity, price: i.price })) : (t.cart || []).filter(i => !/^Frete\b/i.test(i.title || '')).map(i => ({ name: i.title, quantity: Number(i.quantity) || 1, price: Number(i.price) || 0 })),
      shipping: rec && rec.shipping ? rec.shipping : null, subtotal, total: t.amount, paidAt: t.paidAt || ''
    };
  }
  return json({ ok: true, order });
}

// Postbacks dos gateways. Nunca confiamos no corpo: só descobrimos qual pedido é e reconsultamos o gateway.
// Registro dos últimos avisos (webhooks) recebidos: mostra se o gateway está avisando e como o pedido ficou (consulta em /velocidade/api/webhooks)
const WH_LOG = 'log:webhooks';
async function logWebhook(env, row) {
  try { const l = (await kvGet(env, WH_LOG)) || []; l.push(row); await kvPut(env, WH_LOG, l.slice(-80)); } catch (e) { /* log é só diagnóstico */ }
}
export const webhookLog = async env => ((await kvGet(env, WH_LOG)) || []).slice().reverse();
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Aviso do gateway: responde NA HORA (200) e confere o pagamento em segundo plano. Antes o gateway esperava a consulta, a UTMify e a postagem terminarem;
// se demorasse ele desistia e o pedido ficava "pendente" até alguém clicar em verificar. Quando o aviso diz "pago" mas a consulta ainda mostra "aguardando"
// (o gateway ainda está gravando), repete a consulta algumas vezes em seguida; o que sobrar é pego pela rotina automática (syncPendingPix).
export async function gatewayWebhook(request, env, key, ctx) {
  const gw = GATEWAYS[key];
  const rawBody = await request.text().catch(() => '');
  let body = {}; try { body = JSON.parse(rawBody); } catch (e) { body = {}; }
  if (!gw || !gw.canFetch(env)) return json({ received: true });
  // gateways que assinam o aviso (Unipay v2): aviso com assinatura inválida é ignorado
  if (gw.verify && !(await gw.verify(env, request, rawBody).catch(() => false))) return json({ received: false, error: 'assinatura inválida' }, 401);
  // gateways sem rota de consulta (InfiniGate): o aviso assinado é a fonte do status
  if (gw.onWebhook) await gw.onWebhook(env, body).catch(e => console.error(gw.label + ' aviso:', e.message));
  const t0 = Date.now();
  let id = '';
  if (key === 'pixzy' || key === 'buckpay') {
    const ref = String(gw.webhookRef(body) || '');
    if (/^[a-f0-9]{16,64}$/.test(ref)) id = (await kvGet(env, 'ref:' + ref)) || '';
  } else {
    const raw = String(gw.webhookId(body) || '');
    id = /^[A-Za-z0-9_-]{4,64}$/.test(raw) ? gw.prefix + raw : '';
  }
  const said = JSON.stringify(body || {}).toLowerCase();
  const sayPaid = /"(paid|approved|pago|pagamento_confirmado)"|transaction\.paid|order\.paid|payment\.(paid|approved)|charge\.captured|"captured"/.test(said);
  const work = async () => {
    let st = '-', tries = 0;
    if (/^[A-Za-z0-9_-]{4,64}$/.test(id)) {
      for (let i = 0; i < 4; i++) {
        tries++;
        const r = await syncOrder(env, id).catch(() => null);
        st = r && r.tx ? r.tx.status : (r && r.error) || 'erro';
        if (!sayPaid || st === 'paid' || st === 'not_found') break;
        if (i < 3) await sleep([2000, 5000, 10000][i]);
      }
    }
    await logWebhook(env, { t: new Date().toISOString(), gw: key, id: id || '(sem id)', ev: String((body && (body.event || body.type)) || ''), said: sayPaid ? 'paid' : '', st, tries, ms: Date.now() - t0 });
  };
  if (ctx && ctx.waitUntil) ctx.waitUntil(work()); else await work();
  return json({ received: true });
}

// Rotina automática (a cada 10 min): confere os Pix pendentes recentes no gateway. Rede de segurança para avisos que não chegam.
export async function syncPendingPix(env, { max = 15, hours = 6 } = {}) {
  const d = await db(env); if (!d) return { checked: 0 };
  let hashes = [];
  try {
    const since = new Date(Date.now() - hours * 3600e3).toISOString();
    hashes = ((await d.prepare("SELECT order_hash AS h FROM ce_leads WHERE status = 'pix' AND order_hash <> '' AND updated_at > ?1 ORDER BY updated_at DESC LIMIT ?2").bind(since, max).all()).results || []).map(r => r.h);
  } catch (e) { console.error('syncPendingPix:', e.message); return { checked: 0 }; }
  let paid = 0, i = 0;
  const lane = async () => { while (i < hashes.length) { const h = hashes[i++]; const r = await syncOrder(env, h).catch(() => ({})); if (r && r.tx && r.tx.status === 'paid') paid++; } };
  await Promise.all([lane(), lane(), lane()]);
  if (paid) await logWebhook(env, { t: new Date().toISOString(), gw: 'rotina', id: hashes.length + ' pendentes', ev: 'syncPendingPix', said: '', st: 'paid x' + paid, tries: 1, ms: 0 });
  return { checked: hashes.length, paid };
}

// Comprovante: o navegador já manda o arquivo em base64 (imagens são reduzidas no próprio navegador). O Worker só confere
// o tipo pelos primeiros bytes e guarda o texto em pedaços no D1: nada de decodificar arquivo grande no servidor (limite de CPU do plano gratuito).
const MAX_B64 = 3400000; // ~2,5 MB de arquivo
const SIGS = [['image/jpeg', b => b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF], ['image/png', b => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47],
  ['image/webp', b => b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45], ['application/pdf', b => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46]];
function sniff(b64) {
  try { const bin = atob(b64.slice(0, 16)); const b = Array.from(bin, c => c.charCodeAt(0)); const m = SIGS.find(x => x[1](b)); return m ? m[0] : ''; } catch (e) { return ''; }
}
const toB64 = buf => { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };

export async function uploadReceipt(request, env) {
  if (!env.DB) return json({ ok: false, error: 'Envio de comprovante indisponível no momento. Fale com a gente pelo WhatsApp.' }, 503);
  let hash = '', note = '', b64 = '', declared = '';
  const ct = request.headers.get('content-type') || '';
  if (/application\/json/i.test(ct)) {
    const b = await request.json().catch(() => null);
    if (!b) return json({ ok: false, error: 'Requisição inválida.' }, 400);
    hash = String(b.order || ''); note = clip(b.note, 300); b64 = String(b.b64 || '').replace(/^data:[^,]*,/, ''); declared = String(b.type || '');
  } else { // formato antigo (página em cache): só arquivos pequenos
    const form = await request.formData().catch(() => null);
    if (!form) return json({ ok: false, error: 'Requisição inválida.' }, 400);
    hash = String(form.get('order') || ''); note = clip(form.get('note'), 300);
    const file = form.get('file');
    if (!file || typeof file === 'string' || !file.size) return json({ ok: false, error: 'Selecione o arquivo do comprovante.' }, 400);
    if (file.size > 600000) return json({ ok: false, error: 'Atualize a página (Ctrl+Shift+R) e envie o comprovante de novo.' }, 413);
    b64 = toB64(await file.arrayBuffer()); declared = file.type;
  }
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(hash)) return json({ ok: false, error: 'Pedido inválido.' }, 400);
  if (!b64) return json({ ok: false, error: 'Selecione o arquivo do comprovante.' }, 400);
  if (b64.length > MAX_B64) return json({ ok: false, error: 'Arquivo muito grande. Envie uma foto/print (ou PDF de até 2 MB).' }, 413);
  const type = sniff(b64);
  if (!type || !RECEIPT_TYPES[type]) return json({ ok: false, error: 'Formato não aceito. Envie JPG, PNG, WEBP ou PDF.' }, 415);
  const size = Math.floor(b64.length * 3 / 4);

  // só aceita comprovante de pedido que existe no gateway (evita lixo/spam)
  const s = await syncOrder(env, hash);
  if (s.error) return json({ ok: false, error: s.error === 'not_found' ? 'Pedido não encontrado.' : 'Não foi possível validar o pedido agora.' }, s.error === 'not_found' ? 404 : 502);
  if (s.tx.status === 'paid') return json({ ok: true, alreadyPaid: true, message: 'Seu pagamento já foi confirmado. Obrigado!' });

  const rec = await kvGet(env, 'order:' + hash);
  const meta = { id: `rcpt:${String(Date.now()).padStart(14, '0')}:${hash}`, hash, type, size, at: new Date().toISOString(), name: rec ? rec.customer.name : '', email: rec ? rec.customer.email : '', phone: rec ? rec.customer.phone : '', amount: s.tx.amount, note };
  if (!(await dbSaveReceipt(env, meta, b64))) {
    console.error('D1: comprovante não gravado, pedido', hash);
    if (env.NOTIFY_WEBHOOK_URL) { const text = `ATENÇÃO: comprovante NÃO gravado (banco recusou) - pedido ${hash} - ${meta.name || 'cliente'}`; try { await fetch(env.NOTIFY_WEBHOOK_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: text, text }) }); } catch (x) { /* opcional */ } }
    return json({ ok: false, error: 'Não conseguimos registrar o comprovante agora. Envie-o pelo WhatsApp da loja informando o código do pedido ' + hash + '.' }, 503);
  }
  if (rec && rec.sid) {
    const l = await getLead(env, rec.sid);
    if (l) { l.receipts = (l.receipts || 0) + 1; addEvent(l, 'receipt', 'Enviou comprovante' + (meta.note ? ': ' + meta.note : '')); await saveLead(env, l); }
  }
  if (env.NOTIFY_WEBHOOK_URL) {
    const text = `Novo comprovante Pix - pedido ${hash} - ${meta.name || 'cliente'} - R$ ${(meta.amount / 100).toFixed(2)}`;
    try { await fetch(env.NOTIFY_WEBHOOK_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: text, text }) }); } catch (e) { /* opcional */ }
  }
  return json({ ok: true, message: 'Comprovante recebido! Vamos conferir e atualizar seu pedido em breve.' });
}
