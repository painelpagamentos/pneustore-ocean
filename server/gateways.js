// Gateways de Pix: Iron Pay, Pixzy, InvictusPay, Legacy, AssetPay, BuckPay, Unipay (FastSoft) e Aura. Cada um expõe o mesmo contrato para o checkout:
//   create(env, o)  -> tx normalizado   (lança GatewayError se o gateway recusar / ficar fora do ar)
//   fetch(env, id)  -> { ok, status, tx } (consulta a transação; é a fonte da verdade, nunca o postback)
// tx normalizado: { hash, status, amount, liquid, pixCode, pixImage, createdAt, paidAt, expiresAt, customer, cart, tracking }
//   status: 'waiting' | 'paid' | 'refunded' | 'chargedback' | 'failed'
//
// O id do pedido no site é  <prefixo><id do gateway>  (Iron Pay sem prefixo, Pixzy "pz_", Invictus "iv_", Legacy "lg_", AssetPay "ap_", BuckPay "bk_", Unipay/FastSoft "fs_", Aura "au_"),
// então qualquer rota (/pedido/<id>, /api/order/<id>, webhooks) sabe qual gateway consultar sem guardar nada.
//
// PRIVACIDADE: os gateways não recebem o domínio/origem da loja. Não cadastramos webhook_url/postbackUrl/sourceUrl no create;
// a confirmação do pagamento vem da reconsulta ao gateway (página do pedido + cron syncPendingPix). As rotas /webhooks/* ainda
// existem e, se algum gateway chamar, só servem para descobrir o id e reconsultar — nunca confiamos no corpo do aviso.
// EXCEÇÃO: a InfiniGate não tem rota de consulta, então o único jeito de confirmar é pelo aviso dela; por isso o webhookUrl é
// obrigatório no create da InfiniGate (o domínio vai nele). O aviso da InfiniGate é assinado (HMAC), então é seguro.
//
// Variáveis:
//   Iron Pay : IRONPAY_API_TOKEN  IRONPAY_OFFER_HASH  IRONPAY_PRODUCT_HASH  [IRONPAY_API_BASE]
//   Pixzy    : PIXZY_API_TOKEN    [PIXZY_API_BASE]
//   Invictus : INVICTUS_API_KEY   [INVICTUS_API_BASE]
//   BuckPay  : BUCKPAY_API_TOKEN  BUCKPAY_USER_AGENT (informado pelo gerente)  [BUCKPAY_OFFER_SLUG]  [BUCKPAY_API_BASE]
//   AssetPay : ASSETPAY_SECRET_KEY  ASSETPAY_PUBLIC_KEY  [ASSETPAY_API_BASE]
//   DeFlow   : DEFLOW_KEY_ID + DEFLOW_SECRET  [DEFLOW_PASSPHRASE]  [DEFLOW_WEBHOOK_SECRET]  [DEFLOW_WALLET_ID]  [DEFLOW_API_URL]
//   Vaultic  : VAULTIC_API_KEY (vk_live_.../vk_test_...)  [VAULTIC_WEBHOOK_SECRET]  [VAULTIC_API_URL]  [GATEWAY_PAYER_IP]
//   Unipay v2: UNIPAY_PUBLIC_KEY  UNIPAY_SECRET_KEY  [UNIPAY_WEBHOOK_SECRET]  [UNIPAY_API_BASE]   (https://docs.unipaybr.com/docs/guia/introducao)
//   Unipay v1: FASTSOFT_SECRET_KEY (sk_...)  [FASTSOFT_API_BASE]   (Unipay = FastSoft: https://developers.fastsoftbrasil.com/)
//   Aura     : AURA_API_KEY (ak_live_..., painel Aura → API & Webhooks)  [AURA_API_BASE]   (doc: https://app.aurapayment.net/docs)
//   InfiniGate: INFINIGATE_DEPOSIT_KEY  INFINIGATE_WEBHOOK_KEY (obrigatória: confirma o pagamento)  [INFINIGATE_API_BASE]   (https://api.infini-gate.com)
//   Legacy   : LEGACY_PUBLIC_KEY (pk_live_...)  LEGACY_SECRET_KEY (sk_live_...)  [LEGACY_API_BASE]
//   PAYMENT_GATEWAYS  lista (ex.: "ironpay,pixzy,invictus") dos gateways em uso; vazio = todos os configurados
//   GATEWAY_WEIGHTS   divisão do tráfego (ex.: "ironpay:50,pixzy:25,invictus:25"); vazio = partes iguais
//   GATEWAY_MODE      "split" (divide por peso, padrão) ou "order" (cascata: tenta na ordem, se um falhar passa para o próximo)
//   GATEWAY_ORDER     ordem da cascata (ex.: "pixzy,ironpay,invictus")

import { kvGet, kvPut } from './db.js';

const IRONPAY_BASE = 'https://api.ironpayapp.com.br/api/public/v1';
const PIXZY_BASE = 'https://app.pixzypay.com/api';
const INVICTUS_BASE = 'https://api.invictuspayv2.com.br/api/v1';
const LEGACY_BASE = 'https://api.legacyecom.com.br';
const ASSET_BASE = 'https://api.assetpay.com.br/api/v1';
const BUCK_BASE = 'https://api.realtechdev.com.br';
const FASTSOFT_BASE = 'https://api.fastsoftbrasil.com';
const AURA_BASE = 'https://flhazmznqlqdlqgrpqdz.supabase.co/functions/v1';
const UNIPAY_BASE = 'https://api-dash.unipaybr.com/v1';
const TIMEOUT = 20000;

const digits = s => String(s == null ? '' : s).replace(/\D+/g, '');
const clip = (s, n) => String(s == null ? '' : s).trim().slice(0, n);

export class GatewayError extends Error {
  constructor(message, status, userMessage) { super(message); this.status = status || 0; this.userMessage = userMessage || ''; }
}

// Normaliza o status (os nomes variam entre gateways, respostas e postbacks)
export function normStatus(raw) {
  const s = String(raw || '').toLowerCase();
  if (/(paid|approved|confirmed|completed|success|pago|aprovad)/.test(s)) return 'paid';
  if (/(refund|reembols|estorn)/.test(s)) return 'refunded';
  if (/(charge_?back)/.test(s)) return 'chargedback';
  if (/(refused|failed|denied|recus|cancel|expired|expirad)/.test(s)) return 'failed';
  return 'waiting';
}

function deepFind(o, test, depth = 0) {
  if (o == null || depth > 6) return undefined;
  if (typeof o === 'string') return test(o) ? o : undefined;
  if (typeof o === 'object') for (const v of Object.values(o)) { const r = deepFind(v, test, depth + 1); if (r !== undefined) return r; }
  return undefined;
}
// lista de transações em formatos diferentes: [..] | {data:[..]} | {data:{data:[..]}} | {transactions:[..]}
function arrayOf(d, depth = 0) {
  if (Array.isArray(d)) return d;
  if (!d || typeof d !== 'object' || depth > 3) return [];
  for (const k of ['data', 'transactions', 'items', 'results']) {
    if (Array.isArray(d[k])) return d[k];
    const r = arrayOf(d[k], depth + 1); if (r.length) return r;
  }
  return [];
}
const brCode = o => deepFind(o, s => /^000201/.test(s) && s.length > 50) || '';
const maskedCpf = d => (digits(d).length === 11 ? digits(d).replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4') : digits(d));
const maskedPhone = p => { const d = digits(p); return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : d.length === 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}` : d; };
const isHttps = u => /^https:\/\//i.test(u);

async function http(url, init) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT) });
  const data = await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, data };
}
const errMsg = d => {
  if (!d) return '';
  const e = d.errors || d.error || d.message;
  if (typeof e === 'string') return e;
  if (e && typeof e === 'object' && typeof e.message === 'string') return e.message + (Array.isArray(e.fields) && e.fields.length ? ': ' + e.fields.map(f => f && f.message).filter(Boolean).join('; ') : '');
  if (e && typeof e === 'object') return Object.values(e).flat().join('; ');
  return '';
};
function fail(name, r) {
  const msg = errMsg(r.data) || 'HTTP ' + r.status;
  console.error(`${name} recusou:`, r.status, JSON.stringify(r.data).slice(0, 300));
  const user = r.status === 422 || r.status === 400 ? 'O gateway recusou os dados informados: ' + String(msg).slice(0, 140) : 'Não foi possível gerar o Pix agora. Tente novamente em instantes.';
  return new GatewayError(`${name} HTTP ${r.status}: ${msg}`, r.status, user);
}

// ------------------------------------------------------------ Iron Pay
const ironBase = env => (env.IRONPAY_API_BASE || IRONPAY_BASE).replace(/\/$/, '');
async function ironFetch(env, path, init) {
  const sep = path.includes('?') ? '&' : '?';
  return http(`${ironBase(env)}${path}${sep}api_token=${encodeURIComponent(env.IRONPAY_API_TOKEN)}`, init);
}
// A resposta de criação e a de consulta têm formatos diferentes: aceita os dois
function ironTx(d) {
  const t = d && d.data && typeof d.data === 'object' && !Array.isArray(d.data) ? d.data : d || {};
  const pix = t.pix || {};
  const code = [pix.pix_qr_code, pix.pix_url, pix.qr_code, pix.copy_paste, t.pix_qr_code].find(x => typeof x === 'string' && /^0002/.test(x)) || '';
  const img = [pix.pix_url, pix.qr_code_url, pix.qr_code_image].find(x => typeof x === 'string' && /^https?:/.test(x)) || '';
  return {
    hash: t.hash || t.transaction_hash || '', status: normStatus(t.payment_status || t.status),
    amount: Number(t.amount_total || t.amount) || 0, liquid: t.amount_liquid != null ? Number(t.amount_liquid) : null,
    pixCode: code, pixImage: img, createdAt: t.created_at || '', paidAt: t.paid_at || t.approved_at || '', expiresAt: t.expires_at || '',
    customer: t.customer || null, cart: t.cart || t.items || [], tracking: t.tracking || null
  };
}

// O gateway recebe só o valor e uma linha genérica ("Pedido XXXX"): sem nome de produto, foto nem frete detalhado.
// Os itens reais ficam no nosso banco e seguem corretos no painel e na UTMify.
const neutralName = o => 'Pedido ' + String(o.ref || '').slice(0, 8).toUpperCase();

const ironpay = {
  key: 'ironpay', label: 'Iron Pay', prefix: '', minAmount: 500, expiresInMs: 24 * 3600 * 1000,
  configured: env => !!(env.IRONPAY_API_TOKEN && env.IRONPAY_OFFER_HASH && env.IRONPAY_PRODUCT_HASH),
  canFetch: env => !!env.IRONPAY_API_TOKEN,
  async create(env, o) {
    const { customer: c, address: a } = o;
    const payload = {
      amount: o.amount, offer_hash: env.IRONPAY_OFFER_HASH, payment_method: 'pix', installments: 1, expire_in_days: 1, transaction_origin: 'api',
      customer: {
        name: c.name, email: c.email, phone_number: c.phone, document: c.document,
        street_name: clip(a.street, 120), number: clip(a.number, 12), complement: clip(a.complement, 60), neighborhood: clip(a.neighborhood, 80),
        city: clip(a.city, 80), state: String(a.state).toUpperCase(), zip_code: digits(a.zip)
      },
      cart: [{ product_hash: env.IRONPAY_PRODUCT_HASH, title: neutralName(o), cover: null, price: o.amount, quantity: 1, operation_type: 1, tangible: true }],
      tracking: { src: '', utm_source: '', utm_medium: '', utm_campaign: '', utm_term: '', utm_content: '' }, // UTMs ficam só na UTMify e no painel, nunca no gateway
    };
    let r;
    try { r = await ironFetch(env, '/transactions', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(payload) }); }
    catch (err) { throw new GatewayError('Iron Pay: ' + err.message, 0, 'Não foi possível falar com o gateway de pagamento. Tente novamente.'); }
    const tx = ironTx(r.data);
    if (!r.ok || !tx.hash) throw fail('Iron Pay', r);
    return tx;
  },
  async fetch(env, id) {
    const r = await ironFetch(env, `/transactions/${encodeURIComponent(id)}`);
    return { ok: r.ok, status: r.status, tx: r.ok ? ironTx(r.data) : null };
  },
  // listagem (para importar pedidos que não ficaram gravados): [{id, createdAt}]
  async list(env, { page, perPage }) {
    const r = await ironFetch(env, `/transactions?page=${page}&per_page=${perPage}`);
    if (!r.ok) return { ok: false, status: r.status, items: [], count: 0 };
    const arr = arrayOf(r.data);
    return { ok: true, count: arr.length, items: arr.map(t => ({ id: t.hash || t.transaction_hash || '', createdAt: t.created_at || '' })).filter(x => x.id) };
  },
  // corpo do postback -> id do pedido (sempre reconsultado depois)
  webhookId(body) { const t = body && body.data && typeof body.data === 'object' ? body.data : body || {}; return t.transaction_hash || t.hash || ''; }
};

// ------------------------------------------------------------ Pixzy  (https://docs.pixzypay.com/)
const pixzyBase = env => (env.PIXZY_API_BASE || PIXZY_BASE).replace(/\/$/, '');
const pixzyHeaders = env => ({ authorization: 'Bearer ' + env.PIXZY_API_TOKEN, 'content-type': 'application/json', accept: 'application/json' });

const pixzy = {
  key: 'pixzy', label: 'Pixzy', prefix: 'pz_', minAmount: 500, expiresInMs: 60 * 60 * 1000,
  configured: env => !!env.PIXZY_API_TOKEN,
  canFetch: env => !!env.PIXZY_API_TOKEN,
  async create(env, o) {
    const { customer: c } = o;
    const body = {
      amount: o.amount, client_name: c.name, client_email: c.email, client_doc: maskedCpf(c.document), client_phone: maskedPhone(c.phone),
      metadata: { ref: o.ref },
      items: [{ name: neutralName(o), price: o.amount, quantity: 1 }]
    };
    if (o.ip) body.ip = o.ip;
    let r;
    try { r = await http(pixzyBase(env) + '/transactions', { method: 'POST', headers: pixzyHeaders(env), body: JSON.stringify(body) }); }
    catch (err) { throw new GatewayError('Pixzy: ' + err.message, 0, 'Não foi possível falar com o gateway de pagamento. Tente novamente.'); }
    const d = r.data && r.data.data ? r.data.data : {};
    if (!r.ok || !d.transaction_id) throw fail('Pixzy', r);
    const code = d.br_code || brCode(d);
    return { hash: d.transaction_id, status: normStatus(d.status), amount: Number(d.amount) || o.amount, liquid: null, pixCode: code, pixImage: '', createdAt: '', paidAt: '', expiresAt: '', customer: null, cart: [], tracking: null };
  },
  async fetch(env, id) {
    const r = await http(`${pixzyBase(env)}/transactions/${encodeURIComponent(id)}`, { headers: pixzyHeaders(env) });
    if (!r.ok) return { ok: false, status: r.status, tx: null };
    const t = r.data && r.data.data ? r.data.data : r.data || {};
    const st = normStatus(t.status);
    return {
      ok: true, status: r.status,
      tx: {
        hash: t.id || id, status: st, amount: Number(t.amount) || 0, liquid: null, pixCode: brCode(t) || '', pixImage: '',
        createdAt: t.created_at || '', paidAt: st === 'paid' ? (t.paid_at || t.updated_at || '') : '', expiresAt: '',
        customer: { name: t.client_name, email: t.client_email, phone_number: t.client_phone, document: t.client_doc },
        cart: (t.items || []).map(i => ({ title: i.name, quantity: i.quantity, price: i.price })), tracking: null
      }
    };
  },
  // O postback traz o id numérico interno; ligamos ao pedido pelo "ref" que enviamos em metadata
  webhookRef(body) { const t = body && body.transaction ? body.transaction : {}; return (t.metadata && t.metadata.ref) || ''; }
};

// ------------------------------------------------------------ InvictusPay  (https://app.invictuspayv2.com.br/docs)
const invictusBase = env => (env.INVICTUS_API_BASE || INVICTUS_BASE).replace(/\/$/, '');
const invictusHeaders = env => ({ 'x-api-key': env.INVICTUS_API_KEY, 'content-type': 'application/json', accept: 'application/json' });
const invictusTx = (d, fallbackId) => {
  const t = (d && (d.transaction || d.data)) && typeof (d.transaction || d.data) === 'object' && !Array.isArray(d.transaction || d.data) ? (d.transaction || d.data) : d || {};
  const c = t.customer || {};
  const st = normStatus(t.status);
  return {
    hash: t.id || t.transaction_id || fallbackId || '', status: st, amount: Number(t.amount) || 0, liquid: null,
    pixCode: brCode(t) || '', pixImage: '', createdAt: t.created_at || t.createdAt || '', paidAt: t.paid_at || t.paidAt || '',
    expiresAt: t.expires_at || t.expiresAt || (t.pix && (t.pix.expires_at || t.pix.expiresAt)) || '',
    customer: { name: c.name, email: c.email, phone_number: c.phone, document: c.document, address: c.address },
    cart: (t.items || []).map(i => ({ title: i.description || i.name, quantity: i.quantity, price: i.quantity ? Math.round((Number(i.amount) || 0) / i.quantity) : Number(i.amount) || 0 })), tracking: null
  };
};

const invictus = {
  key: 'invictus', label: 'InvictusPay', prefix: 'iv_', minAmount: 500, expiresInMs: 24 * 3600 * 1000,
  configured: env => !!env.INVICTUS_API_KEY,
  canFetch: env => !!env.INVICTUS_API_KEY,
  async create(env, o) {
    const { customer: c, address: a, ship } = o;
    const addr = {
      zip: digits(a.zip), street: clip(a.street, 120), number: clip(a.number, 12), complement: clip(a.complement, 60),
      neighborhood: clip(a.neighborhood, 80), city: clip(a.city, 80), state: String(a.state).toUpperCase()
    };
    for (const k of Object.keys(addr)) if (!addr[k]) delete addr[k];
    const body = {
      amount: o.amount, paymentMethod: 'pix',
      customer: { name: c.name, email: c.email, document: maskedCpf(c.document), phone: maskedPhone(c.phone), address: addr },
      items: [{ description: neutralName(o), quantity: 1, amount: o.amount, externalRef: String(o.ref || '').slice(0, 60) }],
      pix: { expirationInSeconds: Math.round(invictus.expiresInMs / 1000) }
    };
    let r;
    try { r = await http(invictusBase(env) + '/transactions', { method: 'POST', headers: invictusHeaders(env), body: JSON.stringify(body) }); }
    catch (err) { throw new GatewayError('InvictusPay: ' + err.message, 0, 'Não foi possível falar com o gateway de pagamento. Tente novamente.'); }
    const tx = invictusTx(r.data);
    if (!r.ok || !tx.hash) throw fail('InvictusPay', r);
    if (!tx.amount) tx.amount = o.amount;
    return tx;
  },
  async fetch(env, id) {
    const r = await http(`${invictusBase(env)}/transactions/${encodeURIComponent(id)}`, { headers: invictusHeaders(env) });
    return { ok: r.ok, status: r.status, tx: r.ok ? invictusTx(r.data, id) : null };
  },
  async list(env, { page, perPage }) {
    const r = await http(`${invictusBase(env)}/transactions?page=${page}&per_page=${perPage}`, { headers: invictusHeaders(env) });
    if (!r.ok) return { ok: false, status: r.status, items: [], count: 0 };
    const arr = arrayOf(r.data);
    return { ok: true, count: arr.length, items: arr.map(t => ({ id: t.id || t.transaction_id || '', createdAt: t.created_at || t.createdAt || '' })).filter(x => x.id) };
  },
  webhookId(body) { const t = body && body.transaction ? body.transaction : {}; return t.id || ''; }
};

// ------------------------------------------------------------ Legacy  (https://developers.legacyecombrasil.com/docs/inicio-rapido)
// Basic Auth com pk_live_...:sk_live_...; valores em centavos; o webhook traz só {id,status,...} (sempre reconsultado).
const legacyBase = env => (env.LEGACY_API_BASE || LEGACY_BASE).replace(/\/$/, '');
const legacyHeaders = env => ({ authorization: 'Basic ' + btoa(env.LEGACY_PUBLIC_KEY + ':' + env.LEGACY_SECRET_KEY), 'content-type': 'application/json', accept: 'application/json' });
// MED (devolução especial) tira o dinheiro do lojista como um estorno
const legacyStatus = raw => (/^MED$/i.test(String(raw || '')) ? 'refunded' : normStatus(raw));
const isIPv4 = ip => /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.test(String(ip || '')) && String(ip).split('.').every(n => Number(n) <= 255);
const legacyTx = (d, fallbackId) => {
  const t = d || {};
  const st = legacyStatus(t.status);
  const c = t.customer || {};
  return {
    hash: t.id || fallbackId || '', status: st, amount: Number(t.amount) || 0, liquid: t.netAmount != null ? Number(t.netAmount) : null,
    pixCode: (t.pix && t.pix.qrcode) || t.pixCopyAndPaste || brCode(t) || '', pixImage: '',
    createdAt: t.createdAt || '', paidAt: st === 'paid' ? (t.updatedAt || t.createdAt || '') : '', expiresAt: '',
    customer: { name: c.name, email: c.email, phone_number: c.phone, document: c.document },
    cart: (t.items || []).map(i => ({ title: i.title, quantity: i.quantity, price: Number(i.unitPrice) || 0 })), tracking: null
  };
};

const legacy = {
  key: 'legacy', label: 'Legacy', prefix: 'lg_', minAmount: 100, expiresInMs: 24 * 3600 * 1000,
  configured: env => !!(env.LEGACY_PUBLIC_KEY && env.LEGACY_SECRET_KEY),
  canFetch: env => !!(env.LEGACY_PUBLIC_KEY && env.LEGACY_SECRET_KEY),
  async create(env, o) {
    const { customer: c, address: a, ship } = o;
    const address = {
      street: clip(a.street, 120), number: clip(a.number, 12), zipCode: digits(a.zip), city: clip(a.city, 80), state: String(a.state).toUpperCase(),
      ...(clip(a.complement, 60) ? { complement: clip(a.complement, 60) } : {}), ...(clip(a.neighborhood, 80) ? { neighborhood: clip(a.neighborhood, 80) } : {})
    };
    const body = {
      paymentMethod: 'PIX', amount: o.amount, referenceId: o.ref, isPhysicalProduct: true,
      payerIp: isIPv4(o.ip) ? o.ip : '0.0.0.0', // a Legacy exige IPv4 (a Cloudflare pode entregar IPv6)
      customer: { name: c.name, document: digits(c.document), email: c.email, phone: '55' + digits(c.phone), address },
      items: [{ title: neutralName(o), quantity: 1, unitPrice: o.amount }]
    };
    let r;
    try { r = await http(legacyBase(env) + '/payin', { method: 'POST', headers: legacyHeaders(env), body: JSON.stringify(body) }); }
    catch (err) { throw new GatewayError('Legacy: ' + err.message, 0, 'Não foi possível falar com o gateway de pagamento. Tente novamente.'); }
    const tx = legacyTx(r.data);
    if (!r.ok || !tx.hash) throw fail('Legacy', r);
    if (!tx.amount) tx.amount = o.amount;
    return tx;
  },
  async fetch(env, id) {
    const r = await http(`${legacyBase(env)}/payin/${encodeURIComponent(id)}`, { headers: legacyHeaders(env) });
    return { ok: r.ok, status: r.status, tx: r.ok ? legacyTx(r.data, id) : null };
  },
  webhookId(body) { return (body && body.id) || ''; }
};

// ------------------------------------------------------------ AssetPay  (https://assetpayv1.readme.io/reference/introducao-1)
// Basic Auth com secret_key:public_key (base64); valores em centavos; o webhook traz {event, transaction:{id,...}} (sempre reconsultado).
const assetBase = env => (env.ASSETPAY_API_BASE || ASSET_BASE).replace(/\/$/, '');
const assetHeaders = env => ({ authorization: 'Basic ' + btoa(env.ASSETPAY_SECRET_KEY + ':' + env.ASSETPAY_PUBLIC_KEY), 'content-type': 'application/json', accept: 'application/json' });
const assetTx = (d, fallbackId) => {
  const t = (d && d.transaction && typeof d.transaction === 'object' ? { ...d, ...d.transaction } : d) || {};
  const st = normStatus(t.status);
  const c = t.customer || {};
  const px = t.pix || {};
  return {
    hash: t.id || fallbackId || '', status: st, amount: Number(t.amount) || 0, liquid: (t.netAmount != null ? Number(t.netAmount) : t.net_amount != null ? Number(t.net_amount) : null),
    pixCode: px.qrcode || brCode(t) || '', pixImage: '', createdAt: t.createdAt || t.created_at || '', paidAt: st === 'paid' ? (t.paid_at || t.paidAt || t.updated_at || t.updatedAt || '') : '',
    expiresAt: px.expirationDate || px.expiration_date || '',
    customer: { name: c.name, email: c.email, phone_number: c.phone, document: c.document },
    cart: (t.items || []).map(i => ({ title: i.title, quantity: i.quantity, price: Number(i.unitPrice) || 0 })), tracking: null
  };
};

const assetpay = {
  key: 'assetpay', label: 'AssetPay', prefix: 'ap_', minAmount: 100, expiresInMs: 24 * 3600 * 1000,
  configured: env => !!(env.ASSETPAY_SECRET_KEY && env.ASSETPAY_PUBLIC_KEY),
  canFetch: env => !!(env.ASSETPAY_SECRET_KEY && env.ASSETPAY_PUBLIC_KEY),
  async create(env, o) {
    const { customer: c, address: a } = o;
    const body = {
      amount: o.amount, paymentMethod: 'PIX', externalRef: o.ref,
      customer: { ip: o.ip || undefined, name: c.name, email: c.email, phone: digits(c.phone), document: { type: digits(c.document).length === 14 ? 'CNPJ' : 'CPF', number: digits(c.document) } },
      address: { zipCode: digits(a.zip), street: clip(a.street, 120), number: clip(a.number, 12), complement: clip(a.complement, 60), neighborhood: clip(a.neighborhood, 80), city: clip(a.city, 80), state: String(a.state).toUpperCase(), country: 'Brasil' },
      items: [{ title: neutralName(o), unitPrice: o.amount, quantity: 1 }], // só o valor e "Pedido XXXX": nada do produto, UTMs ou campanha
      pix: { expiresInDays: 1 }
    };
    let r;
    try { r = await http(assetBase(env) + '/transactions', { method: 'POST', headers: assetHeaders(env), body: JSON.stringify(body) }); }
    catch (err) { throw new GatewayError('AssetPay: ' + err.message, 0, 'Não foi possível falar com o gateway de pagamento. Tente novamente.'); }
    const tx = assetTx(r.data);
    if (!r.ok || !tx.hash) throw fail('AssetPay', r);
    if (!tx.amount) tx.amount = o.amount;
    return tx;
  },
  async fetch(env, id) {
    const r = await http(`${assetBase(env)}/transactions/${encodeURIComponent(id)}`, { headers: assetHeaders(env) });
    return { ok: r.ok, status: r.status, tx: r.ok ? assetTx(r.data, id) : null };
  },
  webhookId(body) { const t = body && body.transaction ? body.transaction : body || {}; return t.id || ''; }
};

// ------------------------------------------------------------ FastSoft  (https://developers.fastsoftbrasil.com/docs/api/user-transaction-controller-create-transaction)
// Basic Auth com base64("x:" + chave secreta); valores em centavos; o postback traz {type, objectId, data} (sempre reconsultado).
const fastsoftBase = env => (env.FASTSOFT_API_BASE || FASTSOFT_BASE).replace(/\/$/, '');
const fastsoftHeaders = env => ({ authorization: 'Basic ' + btoa('x:' + env.FASTSOFT_SECRET_KEY), 'content-type': 'application/json', accept: 'application/json' });
const fastsoftTx = (d, fallbackId) => {
  const t = d && d.data && typeof d.data === 'object' ? d.data : d || {};
  const pix = t.pix || {};
  const st = normStatus(t.status);
  const c = t.customer || {};
  // "qrcode" pode vir como código Copia e Cola (000201...) ou como imagem PNG em base64
  const q = typeof pix.qrcode === 'string' ? pix.qrcode : '';
  const code = /^000201/.test(q) ? q : brCode(t);
  const img = !code && /^iVBOR/.test(q) ? 'data:image/png;base64,' + q : (typeof pix.url === 'string' && /^https?:/.test(pix.url) ? pix.url : '');
  return {
    hash: t.id || fallbackId || '', status: st, amount: Number(t.amount) || 0, liquid: t.fee && t.fee.netAmount != null ? Number(t.fee.netAmount) : null,
    pixCode: code || '', pixImage: img, createdAt: t.createdAt || '', paidAt: st === 'paid' ? (t.paidAt || t.updatedAt || '') : '', expiresAt: pix.expirationDate || '',
    customer: { name: c.name, email: c.email, phone_number: c.phone, document: c.document && c.document.number },
    cart: (t.items || []).map(i => ({ title: i.title, quantity: i.quantity, price: Number(i.unitPrice) || 0 })), tracking: null
  };
};

const fastsoft = {
  key: 'fastsoft', label: 'Unipay v1', prefix: 'fs_', minAmount: 100, expiresInMs: 24 * 3600 * 1000,
  configured: env => !!env.FASTSOFT_SECRET_KEY,
  canFetch: env => !!env.FASTSOFT_SECRET_KEY,
  async create(env, o) {
    const { customer: c, address: a, ship } = o;
    const address = {
      street: clip(a.street, 120), streetNumber: clip(a.number, 12), zipCode: digits(a.zip), neighborhood: clip(a.neighborhood, 80),
      city: clip(a.city, 80), state: String(a.state).toUpperCase(), country: 'BR',
      ...(clip(a.complement, 60) ? { complement: clip(a.complement, 60) } : {})
    };
    const body = {
      amount: o.amount, currency: 'BRL', paymentMethod: 'PIX', pix: { expiresInDays: 1 },
      customer: { name: c.name, email: c.email, document: { number: digits(c.document), type: 'CPF' }, phone: digits(c.phone), externalRef: o.ref, address },
      shipping: { fee: 0, address },
      // item único neutro com o valor total (frete incluso): o gateway não recebe produto nem frete detalhado
      items: [{ title: neutralName(o), unitPrice: o.amount, quantity: 1, tangible: true, externalRef: String(o.ref || '').slice(0, 60) }],
      traceable: true
    };
    if (o.ip) body.ip = o.ip;
    let r;
    try { r = await http(fastsoftBase(env) + '/api/user/transactions', { method: 'POST', headers: fastsoftHeaders(env), body: JSON.stringify(body) }); }
    catch (err) { throw new GatewayError('FastSoft: ' + err.message, 0, 'Não foi possível falar com o gateway de pagamento. Tente novamente.'); }
    const tx = fastsoftTx(r.data);
    if (!r.ok || !tx.hash) throw fail('FastSoft', r);
    if (!tx.amount) tx.amount = o.amount;
    return tx;
  },
  async fetch(env, id) {
    const r = await http(`${fastsoftBase(env)}/api/user/transactions/${encodeURIComponent(id)}`, { headers: fastsoftHeaders(env) });
    return { ok: r.ok, status: r.status, tx: r.ok ? fastsoftTx(r.data, id) : null };
  },
  webhookId(body) { return (body && (body.objectId || (body.data && body.data.id))) || ''; }
};

// ------------------------------------------------------------ Aura Pagamentos  (https://app.aurapayment.net/docs  ·  texto completo em /llms.txt)
// Header x-api-key (ak_live_...); valores em REAIS no pedido e na resposta; status: waiting_payment | paid | expired | refunded | failed | chargedback.
// O webhook por transação não é assinado: nunca confiamos no corpo, só descobrimos o id e reconsultamos o gateway.
const auraBase = env => (env.AURA_API_BASE || AURA_BASE).replace(/\/$/, '');
const auraHeaders = env => ({ 'x-api-key': String(env.AURA_API_KEY || ''), 'content-type': 'application/json', accept: 'application/json' });
const auraTx = (d, fallbackId) => {
  const t = d && d.transaction && typeof d.transaction === 'object' ? d.transaction : d || {};
  const pix = t.pix || {};
  const st = normStatus(t.status);
  const c = t.customer || {};
  return {
    hash: t.id || fallbackId || '', status: st, amount: Math.round((Number(t.amount) || 0) * 100), liquid: t.net_amount != null ? Math.round(Number(t.net_amount) * 100) : null,
    pixCode: pix.copy_paste_code || brCode(t) || '', pixImage: typeof pix.qr_code_url === 'string' && /^(https?:|data:image)/.test(pix.qr_code_url) ? pix.qr_code_url : '',
    createdAt: t.created_at || '', paidAt: st === 'paid' ? (t.paid_at || t.updated_at || '') : '', expiresAt: pix.expires_at || '',
    customer: { name: c.name, email: c.email, phone_number: c.phone, document: c.document }, cart: [], tracking: null
  };
};

const aura = {
  key: 'aura', label: 'Aura', prefix: 'au_', minAmount: 500, expiresInMs: 24 * 3600 * 1000,
  configured: env => !!env.AURA_API_KEY,
  canFetch: env => !!env.AURA_API_KEY,
  async create(env, o) {
    const { customer: c, address: a } = o;
    const doc = digits(c.document);
    const body = {
      amount: Math.round(o.amount) / 100, payment_method: 'pix', description: neutralName(o), expires_in_hours: 24, external_ref: o.ref, // só o valor e "Pedido XXXX": nada do produto
      customer: {
        name: c.name, email: c.email, document: doc, document_type: doc.length === 14 ? 'CNPJ' : 'CPF', phone: digits(c.phone),
        ...(o.ip ? { ip: o.ip } : {}),
        address: { street: clip(a.street, 120), number: clip(a.number, 12), complement: clip(a.complement, 60), neighborhood: clip(a.neighborhood, 80), city: clip(a.city, 80), state: String(a.state || '').toUpperCase(), zip_code: digits(a.zip) }
      }
      // sem "tracking": as UTMs ficam só na UTMify e no painel
    };
    // Sem webhook_url: o webhook por transação da Aura não é assinado (não é seguro), e a confirmação já vem da reconsulta ao gateway (página do pedido + cron syncPendingPix).
    let r;
    try { r = await http(auraBase(env) + '/public-api-create-transaction', { method: 'POST', headers: auraHeaders(env), body: JSON.stringify(body) }); }
    catch (err) { throw new GatewayError('Aura: ' + err.message, 0, 'Não foi possível falar com o gateway de pagamento. Tente novamente.'); }
    const tx = auraTx(r.data);
    if (!r.ok || !tx.hash || !tx.pixCode) throw fail('Aura', r);
    if (!tx.amount) tx.amount = o.amount;
    return tx;
  },
  async fetch(env, id) {
    const r = await http(`${auraBase(env)}/public-api-get-transaction?id=${encodeURIComponent(id)}`, { headers: auraHeaders(env) });
    return { ok: r.ok, status: r.status, tx: r.ok ? auraTx(r.data, id) : null };
  },
  webhookId(body) { const t = body && body.transaction ? body.transaction : body || {}; return t.id || ''; }
};

// ------------------------------------------------------------ BuckPay  (https://docs.buckpay.com.br/docs)
// Bearer token (40 caracteres) + header User-Agent informado pelo gerente de contas; valores em centavos (R$ 6,00 a R$ 3.000,00).
// A consulta é pelo external_id (o "ref" do nosso pedido); o webhook traz só o id da BuckPay, ligado ao pedido por um registro "ref:<id sem traços>".
const buckBase = env => (env.BUCKPAY_API_BASE || BUCK_BASE).replace(/\/$/, '');
const buckHeaders = env => ({ authorization: 'Bearer ' + env.BUCKPAY_API_TOKEN, 'user-agent': env.BUCKPAY_USER_AGENT, 'content-type': 'application/json', accept: 'application/json' });
const buckTx = (d, ref) => {
  const t = (d && d.data && typeof d.data === 'object' ? d.data : d) || {};
  const st = normStatus(t.status);
  return {
    hash: ref || '', status: st, amount: Number(t.total_amount) || 0, liquid: t.net_amount != null ? Math.round(Number(t.net_amount)) : null,
    pixCode: (t.pix && t.pix.code) || t.pix_code || brCode(t) || '', pixImage: '', createdAt: t.created_at || '',
    paidAt: st === 'paid' ? (t.paid_at || new Date().toISOString()) : '', expiresAt: '', customer: null, cart: [], tracking: null, _id: t.id || ''
  };
};

const buckpay = {
  key: 'buckpay', label: 'BuckPay', prefix: 'bk_', minAmount: 600, maxAmount: 300000, expiresInMs: 24 * 3600 * 1000,
  configured: env => !!(env.BUCKPAY_API_TOKEN && env.BUCKPAY_USER_AGENT),
  canFetch: env => !!(env.BUCKPAY_API_TOKEN && env.BUCKPAY_USER_AGENT),
  async create(env, o) {
    const { customer: c } = o;
    const body = {
      external_id: o.ref, payment_method: 'pix', amount: o.amount,
      buyer: { name: c.name, email: c.email, document: digits(c.document), phone: '55' + digits(c.phone) },
      product: { name: neutralName(o) }, // só o valor e "Pedido XXXX": nada do produto
      tracking: { ref: null, src: null, sck: null, utm_source: null, utm_medium: null, utm_campaign: null, utm_id: null, utm_term: null, utm_content: null } // UTMs ficam só na UTMify e no painel
    };
    if (env.BUCKPAY_OFFER_SLUG) body.offer = { slug: String(env.BUCKPAY_OFFER_SLUG) };
    let r;
    try { r = await http(buckBase(env) + '/v1/transactions', { method: 'POST', headers: buckHeaders(env), body: JSON.stringify(body) }); }
    catch (err) { throw new GatewayError('BuckPay: ' + err.message, 0, 'Não foi possível falar com o gateway de pagamento. Tente novamente.'); }
    const tx = buckTx(r.data, o.ref);
    if (!r.ok || !tx.pixCode) throw fail('BuckPay', r);
    if (!tx.amount) tx.amount = o.amount;
    const bid = String(tx._id || '').replace(/-/g, '').toLowerCase();
    if (/^[a-f0-9]{16,64}$/.test(bid)) await kvPut(env, 'ref:' + bid, 'bk_' + o.ref, 60 * 60 * 24 * 14); // liga o webhook (só traz o id da BuckPay) ao pedido
    return tx;
  },
  async fetch(env, id) {
    const r = await http(`${buckBase(env)}/v1/transactions/external_id/${encodeURIComponent(id)}`, { headers: buckHeaders(env) });
    return { ok: r.ok, status: r.status, tx: r.ok ? buckTx(r.data, id) : null };
  },
  webhookRef(body) { const t = body && body.data ? body.data : {}; return String(t.id || '').replace(/-/g, '').toLowerCase(); }
};

// ------------------------------------------------------------ Unipay v2  (https://docs.unipaybr.com/docs/guia/introducao)
// Basic Auth com base64("<chave pública>:<chave secreta>"); valores em centavos; cobrança Pix = POST /v1/charges (payment_method "pix").
// O id da cobrança é um UUID. Status: pending | authorized | captured (= Pix pago) | partially_refunded | refunded | voided | failed | expired.
// O aviso (webhook) vem como {id, event: "charge.captured", charge: {...}} com o header X-SoarLabz-Signature (HMAC-SHA256 do corpo);
// o aviso nunca decide sozinho: o pedido sempre é reconsultado em GET /v1/charges/{id}.
const unipayBase = env => (env.UNIPAY_API_BASE || UNIPAY_BASE).replace(/\/$/, '');
const unipayHeaders = env => ({ authorization: 'Basic ' + btoa(String(env.UNIPAY_PUBLIC_KEY || '') + ':' + String(env.UNIPAY_SECRET_KEY || '')), 'content-type': 'application/json', accept: 'application/json' });
const unipayStatus = raw => {
  const s = String(raw || '').toLowerCase();
  if (s === 'captured' || s === 'partially_refunded') return 'paid'; // estorno parcial: a venda continua paga
  if (s === 'refunded') return 'refunded';
  if (s === 'chargeback' || s === 'chargedback') return 'chargedback';
  if (s === 'failed' || s === 'voided' || s === 'expired') return 'failed';
  return 'waiting'; // pending, authorized
};
// Os campos do QR Code do Pix não estão detalhados na documentação: procura o Copia e Cola pelo conteúdo (começa com 000201)
// e a imagem do QR por data:image / PNG em base64 / endereço de chave "qr..."; o checkout desenha o QR sozinho a partir do código.
function unipayImage(o, depth = 0) {
  if (!o || typeof o !== 'object' || depth > 5) return '';
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === 'string') {
      if (/^data:image\//.test(v)) return v;
      if (/^iVBOR/.test(v)) return 'data:image/png;base64,' + v;
      if (/qr/i.test(k) && /^https?:\/\//i.test(v)) return v;
    } else if (v && typeof v === 'object') { const r = unipayImage(v, depth + 1); if (r) return r; }
  }
  return '';
}
function unipayExpiry(o, depth = 0) {
  if (!o || typeof o !== 'object' || depth > 5) return '';
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === 'string' && /expir/i.test(k) && Date.parse(v)) return v;
    if (v && typeof v === 'object') { const r = unipayExpiry(v, depth + 1); if (r) return r; }
  }
  return '';
}
const unipayTx = (d, fallbackId) => {
  const t = d && d.data && typeof d.data === 'object' ? d.data : d && d.charge && typeof d.charge === 'object' ? d.charge : d || {};
  const pf = t.payment_fields && typeof t.payment_fields === 'object' ? t.payment_fields : {};
  const st = unipayStatus(t.status);
  const c = t.customer || {};
  return {
    hash: t.id || fallbackId || '', status: st, amount: Number(t.total_amount || t.amount) || 0, liquid: null,
    pixCode: brCode(pf) || brCode(t) || '', pixImage: unipayImage(pf), createdAt: t.created_at || '',
    paidAt: st === 'paid' ? (t.captured_at || t.updated_at || '') : '', expiresAt: unipayExpiry(pf) || '',
    customer: { name: c.name, email: c.email, phone_number: c.phone, document: c.tax_id },
    cart: (t.items || []).map(i => ({ title: i.name, quantity: i.quantity, price: Number(i.unit_price) || 0 })), tracking: null
  };
};
// confere o aviso do Unipay (X-SoarLabz-Signature: sha256=<hex>) com o segredo do endpoint (UNIPAY_WEBHOOK_SECRET). Sem segredo cadastrado não bloqueia
// (o pedido é sempre reconsultado na API, então um aviso falso não consegue marcar nada como pago).
async function unipayVerify(env, request, rawBody) {
  const secret = String(env.UNIPAY_WEBHOOK_SECRET || '');
  if (!secret) return true;
  const got = String(request.headers.get('x-soarlabz-signature') || '').replace(/^sha256=/i, '').toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(got)) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawBody)));
  const exp = Array.from(mac, b => b.toString(16).padStart(2, '0')).join('');
  let diff = exp.length ^ got.length; // comparação em tempo constante
  for (let i = 0; i < exp.length; i++) diff |= exp.charCodeAt(i) ^ (got.charCodeAt(i) || 0);
  return diff === 0;
}

const unipay = {
  key: 'unipay', label: 'Unipay v2', prefix: 'up_', minAmount: 100, expiresInMs: 24 * 3600 * 1000,
  configured: env => !!(env.UNIPAY_PUBLIC_KEY && env.UNIPAY_SECRET_KEY),
  canFetch: env => !!(env.UNIPAY_PUBLIC_KEY && env.UNIPAY_SECRET_KEY),
  async create(env, o) {
    const { customer: c, address: a } = o;
    const addr = {
      street: clip(a.street, 120), number: clip(a.number, 12), neighborhood: clip(a.neighborhood, 80), city: clip(a.city, 80),
      state: String(a.state).toUpperCase(), zip_code: digits(a.zip), country: 'BR',
      ...(clip(a.complement, 60) ? { complement: clip(a.complement, 60) } : {})
    };
    const body = {
      amount: o.amount, currency: 'BRL', product_type: 'physical',
      customer: { name: clip(c.name, 120), email: c.email, tax_id: digits(c.document), phone: digits(c.phone), type: 'individual' },
      billing_address: addr, shipping_address: addr,
      // item único neutro com o valor total (frete incluso): o gateway não recebe produto nem frete detalhado
      items: [{ name: neutralName(o), quantity: 1, unit_price: o.amount, tangible: true, code: String(o.ref || '').slice(0, 60) }],
      metadata: { ref: String(o.ref || '').slice(0, 60) },
      payment_method: 'pix', payment_details: { expires_in_seconds: 24 * 3600 }
    };
    let r;
    try { r = await http(unipayBase(env) + '/charges', { method: 'POST', headers: unipayHeaders(env), body: JSON.stringify(body) }); }
    catch (err) { throw new GatewayError('Unipay v2: ' + err.message, 0, 'Não foi possível falar com o gateway de pagamento. Tente novamente.'); }
    let tx = unipayTx(r.data);
    if (!r.ok || !tx.hash) throw fail('Unipay v2', r);
    // se a resposta de criação ainda não trouxe o código do Pix, consulta a cobrança (até 3 vezes)
    for (let i = 0; i < 3 && !tx.pixCode; i++) {
      await new Promise(res => setTimeout(res, 700));
      const g = await http(`${unipayBase(env)}/charges/${encodeURIComponent(tx.hash)}`, { headers: unipayHeaders(env) }).catch(() => null);
      if (g && g.ok) { const t2 = unipayTx(g.data, tx.hash); if (t2.pixCode) tx = { ...tx, ...t2, amount: tx.amount || t2.amount }; }
    }
    if (!tx.pixCode) { console.error('Unipay v2 sem código Pix na resposta:', JSON.stringify(r.data).slice(0, 400)); throw new GatewayError('Unipay v2: resposta sem código Pix', r.status, 'Não foi possível gerar o Pix agora. Tente novamente em instantes.'); }
    if (!tx.amount) tx.amount = o.amount;
    return tx;
  },
  async fetch(env, id) {
    const r = await http(`${unipayBase(env)}/charges/${encodeURIComponent(id)}`, { headers: unipayHeaders(env) });
    return { ok: r.ok, status: r.status, tx: r.ok ? unipayTx(r.data, id) : null };
  },
  webhookId(body) { return (body && ((body.charge && body.charge.id) || (body.data && body.data.id))) || ''; },
  verify: unipayVerify
};

// ------------------------------------------------------------ Vaultic (Pix)
// https://api.vaulticpay.com  ·  Authorization: Bearer <VAULTIC_API_KEY> (vk_live_... produção, vk_test_... teste)  ·  valores em CENTAVOS
// Pix: POST /v1/payments (Idempotency-Key obrigatório) -> pix.copyPaste · consulta: GET /v1/payments/{id}
// Aviso (webhook): Vaultic-Signature "t=<unix>,v1=<hex>" = HMAC-SHA256(VAULTIC_WEBHOOK_SECRET, t + "." + corpoBruto); o pedido é sempre reconsultado na API.
const vaulticBase = env => (env.VAULTIC_API_URL || 'https://api.vaulticpay.com').replace(/\/$/, '');
const vaulticHeaders = (env, extra) => ({ authorization: 'Bearer ' + String(env.VAULTIC_API_KEY || ''), 'content-type': 'application/json', accept: 'application/json', ...(extra || {}) });
const vaulticStatus = raw => {
  const s = String(raw || '').toLowerCase();
  if (s === 'paid' || s === 'partially_refunded') return 'paid'; // devolução parcial: a venda continua paga
  if (s === 'refunded') return 'refunded';
  if (s === 'med' || s === 'chargeback') return 'chargedback'; // suspender entrega e revisar à mão
  if (s === 'expired' || s === 'failed' || s === 'canceled' || s === 'cancelled') return 'failed';
  return 'waiting'; // pending, under_review (pago, em análise: NÃO libera)
};
const vaulticTx = (d, fallbackId) => {
  const t = d && d.data && d.data.object ? d.data.object : d && d.object === 'payment' ? d : d && d.data && typeof d.data === 'object' && d.data.id ? d.data : d || {};
  const st = vaulticStatus(t.status);
  const pix = t.pix && typeof t.pix === 'object' ? t.pix : {};
  return {
    hash: t.id || fallbackId || '', status: st, amount: Number(t.amount) || 0, liquid: null,
    pixCode: pix.copyPaste || pix.copy_paste || brCode(pix) || '', pixImage: '', createdAt: t.createdAt || '',
    paidAt: st === 'paid' ? (t.paidAt || t.updatedAt || '') : '', expiresAt: '', customer: null, cart: [], tracking: null
  };
};
// confere a assinatura do aviso com o corpo BRUTO (tolerância de 5 min). Sem VAULTIC_WEBHOOK_SECRET não bloqueia: o pedido é sempre reconsultado na API.
async function vaulticVerify(env, request, rawBody) {
  const secret = String(env.VAULTIC_WEBHOOK_SECRET || '');
  if (!secret) return true;
  const h = String(request.headers.get('vaultic-signature') || '');
  const t = (h.match(/(?:^|,)\s*t=(\d+)/) || [])[1], v1 = ((h.match(/(?:^|,)\s*v1=([a-f0-9]+)/i) || [])[1] || '').toLowerCase();
  if (!t || !v1 || Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(t + '.' + rawBody)));
  const exp = Array.from(mac, b => b.toString(16).padStart(2, '0')).join('');
  let diff = exp.length ^ v1.length; // comparação em tempo constante
  for (let i = 0; i < exp.length; i++) diff |= exp.charCodeAt(i) ^ (v1.charCodeAt(i) || 0);
  return diff === 0;
}
const vaultic = {
  key: 'vaultic', label: 'Vaultic', prefix: 'vp_', minAmount: 1500, maxAmount: 10000000, expiresInMs: 60 * 60 * 1000,
  configured: env => !!env.VAULTIC_API_KEY,
  canFetch: env => !!env.VAULTIC_API_KEY,
  async create(env, o) {
    const { customer: c, address: a } = o;
    const phone = digits(c.phone);
    const body = {
      method: 'pix', amount: o.amount, description: neutralName(o), isPhysicalProduct: true,
      // a Vaultic exige o IPv4 do comprador: só ela recebe o IP real (IPv6 ou ausente: usa GATEWAY_PAYER_IP ou 0.0.0.0)
      payerIp: isIPv4(o.payerIp) ? o.payerIp : (env.GATEWAY_PAYER_IP || '0.0.0.0'),
      customer: {
        name: clip(c.name, 120), document: digits(c.document), email: c.email, phone: phone.startsWith('55') ? phone : '55' + phone,
        address: { street: clip(a.street, 120), number: clip(a.number, 12), neighborhood: clip(a.neighborhood, 80), zipCode: digits(a.zip), city: clip(a.city, 80), state: String(a.state).toUpperCase().slice(0, 2) }
      },
      // item único neutro com o valor total (frete incluso): a soma fecha com o amount e nada do produto vai ao gateway
      items: [{ title: neutralName(o), quantity: 1, unitPrice: o.amount }],
      metadata: { orderId: String(o.ref || '').slice(0, 60) },
    };
    let r;
    try { r = await http(vaulticBase(env) + '/v1/payments', { method: 'POST', headers: vaulticHeaders(env, { 'idempotency-key': 'pedido-' + String(o.ref || '').slice(0, 60) }), body: JSON.stringify(body) }); }
    catch (err) { throw new GatewayError('Vaultic: ' + err.message, 0, 'Não foi possível falar com o gateway de pagamento. Tente novamente.'); }
    const tx = vaulticTx(r.data);
    if (!r.ok || !tx.hash) throw fail('Vaultic', r);
    if (!tx.pixCode) { console.error('Vaultic sem código Pix na resposta:', JSON.stringify(r.data).slice(0, 300)); throw new GatewayError('Vaultic: resposta sem código Pix', r.status, 'Não foi possível gerar o Pix agora. Tente novamente em instantes.'); }
    if (!tx.amount) tx.amount = o.amount;
    return tx;
  },
  async fetch(env, id) {
    const r = await http(`${vaulticBase(env)}/v1/payments/${encodeURIComponent(id)}`, { headers: vaulticHeaders(env) });
    return { ok: r.ok, status: r.status, tx: r.ok ? vaulticTx(r.data, id) : null };
  },
  // "ping" (teste) e eventos de saque não trazem cobrança: id vazio = só responde 200
  webhookId(body) { const t = body && body.data && body.data.object; return (t && t.object === 'payment' && t.id) || (t && /^payment\./.test(String(body.type || '')) && t.id) || ''; },
  verify: vaulticVerify
};

// ------------------------------------------------------------ DeFlow (Pix → DePix/cripto)
// https://api.deflow.exchange/v1  ·  Authorization: Bearer <DEFLOW_KEY_ID> + X-DF-Secret: <DEFLOW_SECRET> [+ X-DF-Passphrase]  ·  valores em CENTAVOS
// Pix: POST /v1/deposit/create { amountInCents, payerTaxNumber } (X-DF-Idempotency-Key = UUID v4) -> qrCopyPaste · consulta: GET /v1/deposit-status/{id}
// ATENÇÃO: o Pix precisa sair de uma conta do MESMO CPF informado em payerTaxNumber (senão o gateway devolve o valor).
// Aviso (webhook, cadastrado no painel de Desenvolvedores): DF-Signature "t=<unix>, v1=<hex>" = HMAC-SHA256(DEFLOW_WEBHOOK_SECRET, t + "." + corpoBruto); o pedido é sempre reconsultado na API.
const deflowErr = (d, status) => {
  const m = d && d.message, e = d && d.error;
  const inner = m && typeof m === 'object' && !Array.isArray(m) ? (m.error || m) : (e && typeof e === 'object' ? e : null);
  if (inner && (inner.message || inner.code)) return [inner.code, inner.message].filter(Boolean).join(': ');
  if (typeof m === 'string') return m;
  if (Array.isArray(m)) return m.join('; ');
  return (typeof e === 'string' ? e : '') || 'HTTP ' + status;
};
const deflowBase = env => (env.DEFLOW_API_URL || 'https://api.deflow.exchange').replace(/\/$/, '');
const deflowHeaders = (env, extra) => ({
  authorization: 'Bearer ' + String(env.DEFLOW_KEY_ID || ''), 'x-df-secret': String(env.DEFLOW_SECRET || ''),
  ...(env.DEFLOW_PASSPHRASE ? { 'x-df-passphrase': String(env.DEFLOW_PASSPHRASE) } : {}),
  'content-type': 'application/json', accept: 'application/json', ...(extra || {})
});
// UUID v4 estável por pedido (a idempotência vale por 24 h: o mesmo pedido nunca gera duas cobranças)
async function deflowIdem(ref) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('deflow:' + String(ref))));
  h[6] = (h[6] & 0x0f) | 0x40; h[8] = (h[8] & 0x3f) | 0x80;
  const x = Array.from(h.slice(0, 16), b => b.toString(16).padStart(2, '0')).join('');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`;
}
const deflowStatus = raw => {
  const s = String(raw || '').toLowerCase();
  if (s === 'approved' || s === 'delayed' || s === 'depix_sent' || s === 'completed' || s === 'paid') return 'paid'; // delayed: o cliente já pagou; só o repasse do DePix à carteira fica em espera (24 h nos primeiros 15 dias da conta)
  if (s === 'refunded' || s === 'will_refund') return 'refunded';
  if (s === 'expired' || s === 'canceled' || s === 'cancelled' || s === 'error') return 'failed';
  return 'waiting'; // pending, pending_pix2fa, under_review, under_bank_review, provider_unmapped, redirected… (status desconhecido: não terminal)
};
const deflowTx = (d, fallbackId) => {
  const t = d && d.data && typeof d.data === 'object' && (d.data.id || d.data.status) ? d.data : d || {};
  const st = deflowStatus(t.status);
  return {
    hash: String(t.id || t._id || fallbackId || ''), status: st, amount: Number(t.amountCents) || 0, liquid: Number(t.netAmountCents) || null,
    pixCode: t.qrCopyPaste || brCode(t) || '', pixImage: '', createdAt: t.createdAt || '',
    paidAt: st === 'paid' ? (t.paidAt || t.updatedAt || '') : '', expiresAt: t.expiresAt || '', customer: null, cart: [], tracking: null
  };
};
// confere a assinatura do aviso com o corpo BRUTO (tolerância de 5 min). Sem DEFLOW_WEBHOOK_SECRET não bloqueia: o pedido é sempre reconsultado na API.
async function deflowVerify(env, request, rawBody) {
  const secret = String(env.DEFLOW_WEBHOOK_SECRET || '');
  if (!secret) return true;
  const h = String(request.headers.get('df-signature') || '');
  const t = (h.match(/(?:^|,)\s*t=(\d+)/) || [])[1], v1 = ((h.match(/(?:^|,)\s*v1=([a-f0-9]+)/i) || [])[1] || '').toLowerCase();
  if (!t || !v1 || Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(t + '.' + rawBody)));
  const exp = Array.from(mac, b => b.toString(16).padStart(2, '0')).join('');
  let diff = exp.length ^ v1.length; // comparação em tempo constante
  for (let i = 0; i < exp.length; i++) diff |= exp.charCodeAt(i) ^ (v1.charCodeAt(i) || 0);
  return diff === 0;
}
const deflow = {
  key: 'deflow', label: 'DeFlow', prefix: 'df_', minAmount: 100, maxAmount: 600000, expiresInMs: 20 * 60 * 1000,
  configured: env => !!(env.DEFLOW_KEY_ID && env.DEFLOW_SECRET),
  canFetch: env => !!(env.DEFLOW_KEY_ID && env.DEFLOW_SECRET),
  async create(env, o) {
    // só o CPF do pagador vai ao gateway (e-mail, telefone, endereço, IP e produtos nunca)
    const body = { amountInCents: o.amount, payerTaxNumber: digits(o.customer.document), ...(env.DEFLOW_WALLET_ID ? { walletId: String(env.DEFLOW_WALLET_ID) } : {}) };
    let r;
    try { r = await http(deflowBase(env) + '/v1/deposit/create', { method: 'POST', headers: deflowHeaders(env, { 'x-df-idempotency-key': await deflowIdem(o.ref) }), body: JSON.stringify(body) }); }
    catch (err) { throw new GatewayError('DeFlow: ' + err.message, 0, 'Não foi possível falar com o gateway de pagamento. Tente novamente.'); }
    const tx = deflowTx(r.data);
    if (!r.ok || !tx.hash) {
      const msg = deflowErr(r.data, r.status);
      console.error('DeFlow recusou:', r.status, JSON.stringify(r.data).slice(0, 300));
      throw new GatewayError('DeFlow HTTP ' + r.status + ': ' + msg, r.status, [400, 403, 409, 422, 423].includes(r.status) ? 'DeFlow recusou: ' + String(msg).slice(0, 180) : 'Não foi possível gerar o Pix agora. Tente novamente em instantes.');
    }
    if (!tx.pixCode) { console.error('DeFlow sem código Pix na resposta:', JSON.stringify(r.data).slice(0, 300)); throw new GatewayError('DeFlow: resposta sem código Pix', r.status, 'Não foi possível gerar o Pix agora. Tente novamente em instantes.'); }
    if (!tx.amount) tx.amount = o.amount;
    return tx;
  },
  async fetch(env, id) {
    const r = await http(`${deflowBase(env)}/v1/deposit-status/${encodeURIComponent(id)}`, { headers: deflowHeaders(env) });
    return { ok: r.ok, status: r.status, tx: r.ok ? deflowTx(r.data, id) : null };
  },
  // só eventos de depósito (deposit.*) trazem a cobrança; saques, links e outros: id vazio = só responde 200
  webhookId(body) {
    if (!body || !/^deposit\./.test(String(body.event || body.type || ''))) return '';
    const d = body.data || {};
    const x = d.id || d.depositId || d.deposit_id || (d.deposit && (d.deposit.id || d.deposit._id)) || d._id || '';
    return typeof x === 'string' ? x : '';
  },
  verify: deflowVerify
};
// ------------------------------------------------------------ InfiniGate (Pix)
// https://api.infini-gate.com  ·  POST /deposit { key: INFINIGATE_DEPOSIT_KEY, amount (REAIS, 2 casas), gateway:'pix', document, name, email, externalId, metadata, webhookUrl }
//   -> { id, status:'pending', amount, qrCode (copia e cola), qrCodeImage (data:image/png) }
// A InfiniGate NÃO tem rota de consulta: a confirmação vem só pelo aviso deposit_update, assinado em X-InfiniGate-Signature
//   "t=<unix>,v1=<hex>" = HMAC-SHA256(INFINIGATE_WEBHOOK_KEY, t + "." + corpoBruto), tolerância de 300 s.
// Por isso o Pix criado fica guardado no D1 (ig:<id>) e só um aviso com assinatura válida, do mesmo id e com o valor certo, marca como pago.
// Sem INFINIGATE_WEBHOOK_KEY o gateway não liga (não haveria como confirmar o pagamento com segurança).
const igBase = env => (env.INFINIGATE_API_BASE || 'https://api.infini-gate.com').replace(/\/$/, '');
const IG_TTL = 60 * 60 * 24 * 60; // 60 dias
const igTx = (id, s) => ({
  hash: id, status: s.status || 'waiting', amount: s.amount || 0, liquid: s.fee != null && s.amount ? s.amount - s.fee : null,
  pixCode: s.pixCode || '', pixImage: s.pixImage || '', createdAt: s.createdAt || '', paidAt: s.paidAt || '', expiresAt: '',
  customer: null, cart: [], tracking: null
});
async function infinigateVerify(env, request, rawBody) {
  const secret = String(env.INFINIGATE_WEBHOOK_KEY || '');
  if (!secret) return false;
  const h = String(request.headers.get('x-infinigate-signature') || '');
  const t = (h.match(/(?:^|,)\s*t=(\d+)/) || [])[1], v1 = ((h.match(/(?:^|,)\s*v1=([a-f0-9]+)/i) || [])[1] || '').toLowerCase();
  if (!t || !v1 || Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(t + '.' + rawBody)));
  const exp = Array.from(mac, b => b.toString(16).padStart(2, '0')).join('');
  let diff = exp.length ^ v1.length; // comparação em tempo constante
  for (let i = 0; i < exp.length; i++) diff |= exp.charCodeAt(i) ^ (v1.charCodeAt(i) || 0);
  return diff === 0;
}
const infinigate = {
  key: 'infinigate', label: 'InfiniGate', prefix: 'ig_', minAmount: 100, expiresInMs: 60 * 60 * 1000,
  configured: env => !!(env.INFINIGATE_DEPOSIT_KEY && env.INFINIGATE_WEBHOOK_KEY),
  canFetch: env => !!(env.INFINIGATE_DEPOSIT_KEY && env.INFINIGATE_WEBHOOK_KEY),
  async create(env, o) {
    const { customer: c } = o;
    const body = {
      key: env.INFINIGATE_DEPOSIT_KEY, amount: Math.floor(o.amount) / 100, gateway: 'pix',
      document: digits(c.document), name: clip(c.name, 120), email: clip(c.email, 160),
      externalId: String(o.ref || '').slice(0, 255), metadata: { ref: String(o.ref || '').slice(0, 64) }
    };
    // Exceção à privacidade: a InfiniGate NÃO tem rota de consulta, então o pagamento só pode ser confirmado pelo aviso (webhook). Por isso o webhookUrl é
    // obrigatório aqui — sem ele a InfiniGate recusa/não gera o Pix e nunca confirmaria. O aviso dela é assinado (HMAC com INFINIGATE_WEBHOOK_KEY), então é seguro.
    // GUARDADO (desligado): INFINIGATE_WEBHOOK_BASE = domínio neutro (https://aviso.exemplo.com, sem barra final) que aponta para este mesmo Worker.
    // Se definido, a InfiniGate recebe ele em vez do domínio da loja. Sem a variável, nada muda (usa o domínio da loja).
    const wb = String(env.INFINIGATE_WEBHOOK_BASE || '').trim().replace(/\/+$/, '');
    if (isHttps(wb)) body.webhookUrl = wb + '/webhooks/infinigate';
    else if (isHttps(o.origin)) body.webhookUrl = o.origin + '/webhooks/infinigate';
    let r;
    try { r = await http(igBase(env) + '/deposit', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(body) }); }
    catch (err) { throw new GatewayError('InfiniGate: ' + err.message, 0, 'Não foi possível falar com o gateway de pagamento. Tente novamente.'); }
    const d = r.data || {};
    if (!r.ok || !d.id || d.success === false) throw fail('InfiniGate', r);
    const pixCode = (typeof d.qrCode === 'string' && d.qrCode) || brCode(d);
    if (!pixCode) { console.error('InfiniGate sem código Pix na resposta:', JSON.stringify(d).slice(0, 300)); throw new GatewayError('InfiniGate: resposta sem código Pix', r.status, 'Não foi possível gerar o Pix agora. Tente novamente em instantes.'); }
    const s = { status: 'waiting', amount: Math.round(Number(d.amount) * 100) || o.amount, pixCode, pixImage: /^data:image\//.test(d.qrCodeImage || '') ? d.qrCodeImage : '', createdAt: new Date().toISOString(), ref: o.ref || '' };
    await kvPut(env, 'ig:' + d.id, s, IG_TTL);
    return igTx(String(d.id), s);
  },
  // "consulta" = o que ficou guardado no D1 (atualizado só por aviso assinado)
  async fetch(env, id) {
    const s = await kvGet(env, 'ig:' + id);
    if (!s) return { ok: false, status: 404, tx: null };
    return { ok: true, status: 200, tx: igTx(id, s) };
  },
  webhookId(body) { return body && body.event === 'deposit_update' && body.id ? String(body.id) : ''; },
  verify: infinigateVerify,
  // chamado depois da assinatura conferida: grava o novo status (idempotente). Só aceita "pago" se o valor bater com o Pix criado.
  async onWebhook(env, body) {
    if (!body || body.event !== 'deposit_update' || !body.id) return;
    const k = 'ig:' + body.id, s = await kvGet(env, k);
    if (!s) { console.error('InfiniGate: aviso de transação desconhecida', String(body.id).slice(0, 64)); return; }
    const st = normStatus(body.status), cents = Math.round(Number(body.amount) * 100);
    if (st === 'paid' && s.amount && cents && cents < s.amount) { console.error('InfiniGate: valor pago menor que o do pedido', body.id, cents, s.amount); return; }
    if (s.status === st) return;
    if (s.status === 'paid' && st !== 'refunded') return; // pago só volta atrás por reembolso
    s.status = st;
    if (st === 'paid') s.paidAt = new Date().toISOString();
    if (body.fee != null) s.fee = Math.round(Number(body.fee) * 100) || 0;
    await kvPut(env, k, s, IG_TTL);
  }
};

// ------------------------------------------------------------ registro e escolha
export const GATEWAYS = { ironpay, pixzy, invictus, legacy, assetpay, buckpay, fastsoft, aura, unipay, vaultic, deflow, infinigate };
export const gatewayLabel = key => (GATEWAYS[key] ? GATEWAYS[key].label : key || 'Iron Pay');

// id do pedido no site -> { gw, id (id no gateway) }
export function gatewayOf(orderId) {
  const s = String(orderId || '');
  for (const g of [pixzy, invictus, legacy, assetpay, buckpay, fastsoft, aura, unipay, vaultic, deflow, infinigate]) if (s.startsWith(g.prefix)) return { gw: g, id: s.slice(g.prefix.length) };
  return { gw: ironpay, id: s };
}

const enabledKeys = env => {
  const list = String(env.PAYMENT_GATEWAYS || '').toLowerCase().split(/[\s,;]+/).filter(k => GATEWAYS[k]);
  return list.length ? list : Object.keys(GATEWAYS);
};
export const activeGateways = env => enabledKeys(env).map(k => GATEWAYS[k]).filter(g => g.configured(env));

function weightsOf(env) {
  const w = {};
  for (const part of String(env.GATEWAY_WEIGHTS || '').split(/[\s,;]+/)) {
    const m = part.match(/^([a-z]+)[:=](\d+(?:\.\d+)?)$/i);
    if (m && GATEWAYS[m[1].toLowerCase()]) w[m[1].toLowerCase()] = Number(m[2]);
  }
  return w;
}

// Ordem de tentativa para este cliente: 1º o gateway "dono" do cliente (sorteado por peso na primeira vez e mantido
// nas próximas tentativas, para a comparação de conversão ficar limpa); os demais viram reserva se o 1º falhar.
export const orderOf = env => {
  const list = String(env.GATEWAY_ORDER || '').toLowerCase().split(/[\s,;]+/).filter((k, i, a) => GATEWAYS[k] && a.indexOf(k) === i);
  return [...list, ...Object.keys(GATEWAYS).filter(k => !list.includes(k))];
};

export function pickOrder(env, amount, previousKey, rnd = Math.random()) {
  const usable = activeGateways(env).filter(g => amount >= g.minAmount && (!g.maxAmount || amount <= g.maxAmount));
  if (!usable.length) return [];
  // Cascata: tenta sempre na ordem definida; se um gateway falhar, o próximo assume
  if (String(env.GATEWAY_MODE || '').toLowerCase() === 'order') {
    const pos = orderOf(env);
    return [...usable].sort((a, b) => pos.indexOf(a.key) - pos.indexOf(b.key));
  }
  const w = weightsOf(env);
  const weight = g => (w[g.key] != null ? w[g.key] : 1);
  let first = usable.find(g => g.key === previousKey);
  if (!first) {
    const total = usable.reduce((s, g) => s + weight(g), 0);
    if (total > 0) { let x = rnd * total; first = usable.find(g => (x -= weight(g)) < 0) || usable[0]; } else first = usable[0];
  }
  return [first, ...usable.filter(g => g !== first).sort((a, b) => weight(b) - weight(a))];
}

// ------------------------------------------------------------ configuração pelo /velocidade
// O /velocidade guarda no KV ("cfg:gateways") quais gateways ficam ligados e o peso de cada um. Vale na hora e tem
// prioridade sobre PAYMENT_GATEWAYS / GATEWAY_WEIGHTS (que continuam como valor inicial). As chaves de API
// continuam só nas variáveis do Cloudflare (nunca no KV).
const CFG_KEY = 'cfg:gateways';

export async function readGatewayConfig(env) {
  return kvGet(env, CFG_KEY);
}

// devolve um env com PAYMENT_GATEWAYS/GATEWAY_WEIGHTS/GATEWAY_MODE/GATEWAY_ORDER já resolvidos pela configuração do painel
export async function withSettings(env) {
  const cfg = await readGatewayConfig(env);
  if (!cfg || !cfg.enabled) return env;
  const on = Object.keys(GATEWAYS).filter(k => cfg.enabled[k]);
  if (!on.length) return env;
  return {
    ...env, PAYMENT_GATEWAYS: on.join(','), GATEWAY_MODE: cfg.mode === 'order' ? 'order' : 'split',
    GATEWAY_ORDER: (Array.isArray(cfg.order) ? cfg.order : []).join(','),
    GATEWAY_WEIGHTS: Object.keys(GATEWAYS).map(k => `${k}:${Number(cfg.weights && cfg.weights[k]) >= 0 ? Number(cfg.weights[k]) : 1}`).join(',')
  };
}

// estado atual para a tela de configurações (gateways já na ordem da cascata)
export async function gatewaySettings(env) {
  const eff = await withSettings(env);
  const on = new Set(enabledKeys(eff));
  const w = weightsOf(eff);
  const list = orderOf(eff).map(k => GATEWAYS[k]).map(g => ({
    key: g.key, label: g.label, configured: g.configured(env), minAmount: g.minAmount,
    enabled: on.has(g.key), weight: w[g.key] != null ? w[g.key] : 1
  }));
  return { mode: String(eff.GATEWAY_MODE || '').toLowerCase() === 'order' ? 'order' : 'split', gateways: list };
}

export async function saveGatewayConfig(env, body) {
  const enabled = {}, weights = {};
  for (const k of Object.keys(GATEWAYS)) {
    const g = body && body.gateways && body.gateways[k] ? body.gateways[k] : {};
    enabled[k] = !!g.enabled;
    const n = Math.round(Number(g.weight));
    weights[k] = Number.isFinite(n) ? Math.min(1000, Math.max(0, n)) : 1;
  }
  const mode = body && body.mode === 'order' ? 'order' : 'split';
  const given = Array.isArray(body && body.order) ? body.order.map(k => String(k).toLowerCase()).filter((k, i, a) => GATEWAYS[k] && a.indexOf(k) === i) : [];
  const order = [...given, ...Object.keys(GATEWAYS).filter(k => !given.includes(k))];
  const live = Object.keys(GATEWAYS).filter(k => enabled[k] && GATEWAYS[k].configured(env));
  if (!live.length) return { error: 'Ligue pelo menos um gateway que tenha as chaves configuradas.' };
  if (mode === 'split' && !live.some(k => weights[k] > 0)) return { error: 'Pelo menos um gateway ligado precisa ter peso maior que 0.' };
  if (!(await kvPut(env, CFG_KEY, { mode, order, enabled, weights, updatedAt: new Date().toISOString() }))) return { error: 'O banco de dados (D1) recusou gravar. Tente de novo em instantes.' };
  return { ok: true };
}
