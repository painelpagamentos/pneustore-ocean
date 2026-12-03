// Rastreio do checkout: guarda cada cliente (lead) no D1 (tabela leads) desde que abre o /checkout,
// para o painel /velocidade mostrar pedidos, carrinhos abandonados (e em que etapa) e permitir recuperação.
// Chave: sid (id aleatório do navegador). Os dados completos ficam em JSON; colunas de resumo servem para listar/filtrar.
import { dbGetLead, dbSaveLead, dbListLeadMeta, kvGet, kvPut } from './db.js';
import { getLink, linkVariant, linkShip } from './links.js';
import { couponInfo, couponPrice } from './roleta.js';

const digits = s => String(s == null ? '' : s).replace(/\D+/g, '');
const clip = (s, n) => String(s == null ? '' : s).trim().slice(0, n);
export const validSid = s => /^[a-f0-9]{16,64}$/.test(String(s || ''));

// step: 0 abriu o checkout (etapa 1 aberta) | 1 identificação feita | 2 entrega feita | 3 Pix gerado | 4 pago
export const STEP_LABEL = ['Etapa 1 · Identificação', 'Etapa 2 · Entrega', 'Etapa 3 · Pagamento (não gerou o Pix)', 'Pix gerado (não pago)', 'Pago'];

export const getLead = (env, sid) => dbGetLead(env, sid);

export async function saveLead(env, lead, opts) {
  if (!env.DB) return false;
  if (!(opts && opts.keepTime && lead.updatedAt)) lead.updatedAt = new Date().toISOString();
  if (lead.events && lead.events.length > 80) lead.events = lead.events.slice(-80);
  return dbSaveLead(env, lead);
}

const merge = (a, b) => { const o = { ...(a || {}) }; for (const k of Object.keys(b || {})) if (b[k] != null && b[k] !== '') o[k] = b[k]; return o; };

export function addEvent(lead, k, x) {
  lead.events = lead.events || [];
  lead.events.push({ t: new Date().toISOString(), k, x: x || '' });
}

const newSid = () => { const a = new Uint8Array(16); crypto.getRandomValues(a); return Array.from(a, x => x.toString(16).padStart(2, '0')).join(''); };
const sessionMs = env => (env.LEAD_SESSION_MINUTES != null && env.LEAD_SESSION_MINUTES !== '' && Number(env.LEAD_SESSION_MINUTES) > 0 ? Number(env.LEAD_SESSION_MINUTES) : 60) * 60 * 1000;

// Descobre em qual lead este navegador deve gravar. Se o lead dele ficou parado por mais de 1 hora (ou já foi
// pago/recusado), o cliente voltou como cliente novo: cria outro id (data de hoje) e deixa o antigo intacto, só com
// um ponteiro "next" (o navegador continua mandando o id velho e cai sempre no lead novo). O carrinho antigo em aberto
// vira "recuperado". Chamar só em ações do próprio cliente (checkout, gerar Pix), nunca em consultas do sistema.
export async function resolveSid(env, sid, opts) {
  if (!env.DB || !validSid(sid)) return { sid, rotated: false };
  let cur = sid, rotated = false;
  for (let i = 0; i < 6; i++) {
    const l = await getLead(env, cur);
    if (!l) return { sid: cur, rotated };
    if (l.next && validSid(l.next)) { cur = l.next; rotated = true; continue; }
    const idle = Date.now() - new Date(l.updatedAt || l.createdAt).getTime();
    // gerar o Pix de novo depois que o anterior venceu também é um cliente novo (a venda conta no dia em que pagar)
    const pixAgain = opts && opts.pixAgain && l.status === 'pix' && l.pixExpiresAt && Date.now() > new Date(l.pixExpiresAt).getTime();
    if (idle > sessionMs(env) || pixAgain || ['paid', 'refunded', 'failed'].includes(l.status)) {
      const fresh = newSid();
      l.next = fresh;
      if (l.status === 'open') l.status = 'recovered';
      await saveLead(env, l, { keepTime: true }); // o horário do pedido antigo não muda
      return { sid: fresh, rotated: true };
    }
    return { sid: cur, rotated };
  }
  return { sid: cur, rotated };
}

// Atualiza (ou cria) o lead. patch: { step, status, customer, address, shipping, items, subtotal, total, tracking, orderHash, pixCode, pixExpiresAt }
export async function touchLead(env, sid, patch, event, ctx) {
  if (!env.DB || !validSid(sid)) return null;
  let l = await getLead(env, sid);
  const isNew = !l;
  const before = l ? JSON.stringify(l) : '';
  if (!l) l = { sid, createdAt: new Date().toISOString(), step: 0, status: 'open', customer: {}, address: {}, items: [], tracking: {}, events: [], receipts: 0, note: '' };
  if (patch.customer) l.customer = merge(l.customer, patch.customer);
  if (patch.address) l.address = merge(l.address, patch.address);
  if (patch.shipping) l.shipping = patch.shipping;
  if (patch.gatewayFail) { l.gatewayFails = l.gatewayFails || []; if (!l.gatewayFails.includes(patch.gatewayFail)) l.gatewayFails.push(patch.gatewayFail); }
  if (Array.isArray(patch.gwSkip)) l.gwSkip = patch.gwSkip.slice(0, 10); // gateways pulados (cliente copiou o Pix 3x e não pagou)
  if (patch.items && patch.items.length) { l.items = patch.items; l.subtotal = patch.subtotal; }
  if (patch.total != null) l.total = patch.total;
  if (patch.tracking) l.tracking = merge(l.tracking, patch.tracking);
  for (const k of ['orderHash', 'pixCode', 'pixExpiresAt', 'gateway', 'pixAt']) if (patch[k]) l[k] = patch[k]; // pixAt = hora do último Pix gerado
  if (patch.pixCopy) { l.pixCopies = (l.pixCopies || 0) + 1; if (!l.pixCopiedAt) l.pixCopiedAt = new Date().toISOString(); }
  if (patch.step != null && patch.step > l.step) l.step = patch.step;
  if (patch.status && !(l.status === 'paid' && patch.status === 'open')) l.status = patch.status;
  if (ctx) { l.ip = ctx.ip || l.ip; l.country = ctx.country || l.country; l.city = ctx.city || l.city; l.device = ctx.device || l.device; l.ua = ctx.ua || l.ua; }
  if (event && (isNew || event.k !== (l.events[l.events.length - 1] || {}).k || event.always)) addEvent(l, event.k, event.x);
  // Nada mudou (ex.: página recarregada, polling): não grava. O KV do plano gratuito aceita só 1.000 gravações por dia.
  if (!isNew && JSON.stringify(l) === before) return l;
  await saveLead(env, l);
  return l;
}

function deviceOf(ua) { return /mobile|android|iphone|ipad/i.test(ua || '') ? 'celular' : 'computador'; }
export function ctxFrom(request) {
  const ua = request.headers.get('user-agent') || '';
  const cf = request.cf || {};
  return { ip: request.headers.get('cf-connecting-ip') || '', country: cf.country || '', city: cf.city || '', device: deviceOf(ua), ua: ua.slice(0, 160) };
}

// Formas de entrega (iguais às do checkout e da política de frete). Preço em centavos.
// Formas de entrega: padrão fixo no código; nome, preço (centavos) e prazo podem ser editados no /velocidade
// (Entrega, gravação e uso) e ficam guardados no banco da loja (cfg:shipping). As três chaves (logos do checkout) não mudam.
export const SHIPPING = {
  correios: { name: 'Frete Grátis - Pneu Store', price: 0, days: '7 a 10 dias' },
  jadlog: { name: 'Transportadora - JadLog', price: 1198, days: '3 a 4 dias (dias úteis)' },
  loggi: { name: 'Transportadora - Loggi', price: 991, days: '4 a 5 dias (dias úteis)' }
};
const SHIP_KEY = 'cfg:shipping';
const SHIP_MAX = 6;
let shipCache = null;
const defaultShipping = () => Object.entries(SHIPPING).map(([key, d]) => ({ key, name: d.name, price: d.price, days: d.days }));
export async function shippingOptions(env) {
  if (shipCache && Date.now() - shipCache.at < 30000) return shipCache.list;
  let saved = null;
  try { saved = await kvGet(env, SHIP_KEY); } catch (e) {}
  let list;
  if (Array.isArray(saved)) {
    list = saved.filter(x => x && /^[a-z0-9_-]{1,20}$/.test(String(x.key)) && clip(x.name, 60) && Number.isInteger(x.price) && x.price >= 0 && x.price < 1e6)
      .slice(0, SHIP_MAX).map(x => ({ key: String(x.key), name: clip(x.name, 60), price: x.price, days: clip(x.days, 60) }));
  } else if (saved && typeof saved === 'object') { // formato antigo: só ajustes nas três formas padrão
    list = defaultShipping().map(d => { const s = saved[d.key] || {}; return { key: d.key, name: clip(s.name, 60) || d.name, price: Number.isInteger(s.price) && s.price >= 0 && s.price < 1e6 ? s.price : d.price, days: s.days != null ? clip(s.days, 60) : d.days }; });
  }
  if (!list || !list.length) list = defaultShipping();
  // nome antigo salvo no painel -> nome novo (pedido do dono, 29/11/2026)
  list = list.map(x => (/^frete gr[aá]tis\s*-\s*correios$/i.test(x.name) ? { ...x, name: 'Frete Grátis - Pneu Store' } : x));
  shipCache = { at: Date.now(), list };
  return list;
}
// salva a lista inteira (adicionar, remover e editar); forma nova (sem key) ganha um código
export async function saveShipping(env, rows) {
  const out = [], used = new Set();
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!r) continue;
    const name = clip(r.name, 60);
    if (!name) continue; // linha sem nome é ignorada (equivale a remover)
    const price = Math.round(Number(String(r.price).replace(',', '.')) * 100);
    if (!(price >= 0 && price < 1e6)) return { error: 'Confira o preço de cada forma de entrega.' };
    let key = /^[a-z0-9_-]{1,20}$/.test(String(r.key || '')) ? String(r.key) : '';
    while (!key || used.has(key)) key = 'f' + Math.random().toString(36).slice(2, 8);
    used.add(key);
    out.push({ key, name, price, days: clip(r.days, 60) });
  }
  if (!out.length) return { error: 'Deixe pelo menos uma forma de entrega.' };
  if (out.length > SHIP_MAX) return { error: 'No máximo ' + SHIP_MAX + ' formas de entrega.' };
  await kvPut(env, SHIP_KEY, out);
  shipCache = null;
  return {};
}
export async function shippingFor(env, key) {
  const list = await shippingOptions(env);
  const o = list.find(x => x.key === key) || list[0];
  return { key: o.key, name: o.name, price: o.price };
}
// GET /api/shipping — o checkout lê as formas de entrega (nome, preço e prazo) daqui
export async function shippingBeacon(env) {
  return new Response(JSON.stringify({ shipping: await shippingOptions(env) }), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
}

// itens resolvidos pelo catálogo do servidor (nome/preço/imagem), nunca pelo navegador
export function resolveItems(rawItems, variants) {
  const items = [];
  for (const it of (Array.isArray(rawItems) ? rawItems : []).slice(0, 60)) {
    const v = variants[String(it.id)];
    if (!v) continue;
    items.push({ id: String(v.id), name: v.productTitle, variant: v.variantTitle || '', handle: v.handle, quantity: Math.min(99, Math.max(1, parseInt(it.quantity, 10) || 1)), price: v.price, image: v.image || '' });
  }
  return items;
}

// POST /api/lead — chamado pela página de checkout a cada avanço (e ao preencher telefone/e-mail)
export async function leadBeacon(request, env, getVariants) {
  if (!env.DB) return new Response(null, { status: 204 });
  const b = await request.json().catch(() => null);
  if (!b || !validSid(b.sid)) return new Response(null, { status: 400 });
  let variants = await getVariants((Array.isArray(b.items) ? b.items : []).map(i => i && i.id));
  let link = null;
  if (b.link) { link = await getLink(env, String(b.link)); if (link && !link.paidAt) { variants = { ...variants, ['link:' + link.id]: linkVariant(link) }; b.items = [{ id: 'link:' + link.id, quantity: 1 }]; } else link = null; }
  const items = resolveItems(b.items, variants);
  const c = b.customer || {}, a = b.address || {};
  const customer = {
    name: clip(c.name, 120), email: clip(c.email, 120).toLowerCase(), phone: digits(c.phone).replace(/^55(?=\d{10,11}$)/, '').slice(0, 11), document: digits(c.document).slice(0, 14)
  };
  const address = { zip: digits(a.zip).slice(0, 8), street: clip(a.street, 120), number: clip(a.number, 12), complement: clip(a.complement, 60), neighborhood: clip(a.neighborhood, 80), city: clip(a.city, 80), state: clip(a.state, 2).toUpperCase() };
  const ship = link ? linkShip : await shippingFor(env, b.shipping);
  const cp = link || !b.coupon ? null : await couponInfo(env, b.coupon); // cupom da ROTA PREMIADA: o painel já vê o valor com desconto
  if (cp) for (const i of items) i.price = couponPrice(i.price, cp.percent);
  const subtotal = items.reduce((s, i) => s + i.price * i.quantity, 0);
  const stage = String(b.stage || 'view');
  const step = stage === 'identified' ? 1 : stage === 'address' ? 2 : 0;
  const evText = { cart: ['cart_add', 'Colocou produtos no carrinho'], view: ['checkout_view', 'Abriu o checkout'], partial: ['partial', 'Preencheu dados (sem concluir a etapa)'], identified: ['identified', 'Concluiu a identificação'], address: ['address', 'Concluiu a entrega'], payment: ['payment_view', 'Chegou na tela de pagamento'] }[stage] || ['checkout_view', 'Abriu o checkout'];
  const tr = b.tracking || {};
  const tracking = {};
  for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'src', 'sck']) if (tr[k]) tracking[k] = clip(tr[k], 300);
  const { sid } = await resolveSid(env, b.sid); // voltou depois de 1 h (ou já pagou)? é um cliente novo
  await touchLead(env, sid, { step, customer, address, shipping: ship, items, subtotal, total: items.length ? subtotal + ship.price : null, tracking }, { k: evText[0], x: evText[1] }, ctxFrom(request));
  return new Response(null, { status: 204 });
}

// GET /api/recover/<sid> — dados para refazer o carrinho do cliente a partir do link de recuperação
export async function recoverData(env, sid) {
  const l = validSid(sid) ? await getLead(env, sid) : null;
  const j = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
  if (!l || l.status === 'paid') return j({ ok: false }, 404);
  addEvent(l, 'recovery_click', 'Clicou no link de recuperação');
  await saveLead(env, l);
  return j({ ok: true, items: l.items.map(i => ({ id: i.id, quantity: i.quantity })), customer: l.customer, address: l.address, shipping: l.shipping ? l.shipping.key : 'correios', tracking: l.tracking || {}, orderHash: l.status === 'pix' ? l.orderHash : '' });
}

// Lista resumida de todos os leads (colunas de resumo do D1)
const notTest = x => !(x.e === 'teste-gateway@exemplo.com' || (!x.e && x.n === 'Teste Gateway')); // pedidos do botão "Testar" do gateway não aparecem no painel
export const listLeadMeta = async env => { const m = await dbListLeadMeta(env); return m ? m.filter(notTest) : m; };
