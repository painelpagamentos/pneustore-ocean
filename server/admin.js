// Painel /velocidade: pedidos, carrinhos abandonados, comprovantes e recuperação por WhatsApp.
// Senha = variável ADMIN_TOKEN. Sessão por cookie HttpOnly (HMAC da senha, nunca a senha em si).
import { blockedList, blockIp, unblockIp, closeSid } from './block.js';
import { getLead, saveLead, addEvent, listLeadMeta, validSid, STEP_LABEL, shippingOptions, saveShipping } from './leads.js';
import { db, dbDeleteLead, dbReceiptsFor, dbReceiptFile, dbHasReceipt, dbCounts, kvGet, kvPut, leadBindings, leadStatement, CHUNK } from './db.js';
import { syncOrder, webhookLog, createPix } from './pay.js';
import { waView, waSave } from './whatsapp.js';
import { roletaView, setRoletaCfg } from './roleta.js';
import { createLink, listLinks, removeLink } from './links.js';
import { mailSettingsView, mailSaveSettings, sendTestMail, saveTracking, bulkTrackingNotice } from './mail.js';
import { gatewaySettings, saveGatewayConfig, GATEWAYS, gatewayOf } from './gateways.js';
import { recSessions, recEvents, recDelete, recMarksOf, auditDay, recConfig, recSaveConfig, recUsage, recPurge, recErrorsToday } from './rec.js';
import { bumpView, bumpSetSince, setBumpCfg } from './bump.js';
import { handleShipRoutes, shipLogApi } from './admin-ship-api.js';

const H = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' };
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: H });
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const enc = new TextEncoder();

function safeEq(a, b) {
  if (a.length !== b.length) return false;
  let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
async function hmac(secret, msg) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(msg)))].map(b => b.toString(16).padStart(2, '0')).join('');
}
const cookieOf = (request, name) => (request.headers.get('cookie') || '').split(/;\s*/).map(x => x.split('=')).find(x => x[0] === name)?.[1] || '';

export async function authed(request, env) {
  if (!env.ADMIN_TOKEN) return false;
  const c = cookieOf(request, 'adm');
  if (c && safeEq(c, await hmac(env.ADMIN_TOKEN, 'pneustore-admin-v1'))) return true;
  // acesso por script: Authorization: Bearer <ADMIN_TOKEN>
  const b = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  return !!b && safeEq(b, env.ADMIN_TOKEN);
}

const PAGE_HEAD = '<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><link rel="icon" href="/favicon.ico">';

function loginPage(msg, status = 200) {
  return new Response(`<!doctype html><html lang="pt-BR"><head>${PAGE_HEAD}<title>Pneustore</title><link rel="stylesheet" href="/velocidade/_a/admin.css?v=16"></head><body class="adm-login">
<form class="adm-login__box" method="post" action="/velocidade/login"><img src="/img/site/logo.png" alt="Pneustore" width="180">${msg ? `<p class="adm-err">${esc(msg)}</p>` : ''}<label>Senha<input type="password" name="password" autocomplete="current-password" autofocus required></label><button type="submit">Entrar</button></form></body></html>`,
  { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
}

// Identidade e recursos do painel (a estrutura é a mesma nas lojas; muda só isto)
const ADM_CFG = '<script>window.ADM=' + JSON.stringify({"name": "Pneustore", "slug": "pn", "logo": "/img/site/logo.png", "brand": "#4e008e", "brandDark": "#3e0075", "emojis": ["🚗", "🛞", "✅", "😊"], "hiNamed": ["Olá, {n}! Tudo bem? 🚗", "Oi, {n}! Aqui é da Pneustore ✨", "Oi, {n}! Tudo bem por aí? 😊"], "hiAnon": ["Olá! Tudo bem? 🚗", "Oi! Aqui é da Pneustore ✨"], "bye": ["Qualquer dúvida é só me chamar por aqui 😊", "Se precisar de ajuda para achar a medida certa do seu pneu, é só falar ✨", "Fico à disposição! 🚗"], "gateways": ["aura", "buckpay", "ironpay", "pixzy", "invictus", "legacy", "assetpay", "fastsoft", "unipay", "vaultic", "deflow", "infinigate"], "gwHelp": "Vale na hora, sem novo deploy. As chaves de API ficam nas variáveis do Cloudflare (IRONPAY_*, PIXZY_API_TOKEN, INVICTUS_API_KEY, LEGACY_PUBLIC_KEY e LEGACY_SECRET_KEY, ASSETPAY_SECRET_KEY e ASSETPAY_PUBLIC_KEY, BUCKPAY_API_TOKEN e BUCKPAY_USER_AGENT, UNIPAY_PUBLIC_KEY e UNIPAY_SECRET_KEY, VAULTIC_API_KEY e VAULTIC_WEBHOOK_SECRET, DEFLOW_KEY_ID e DEFLOW_SECRET, INFINIGATE_DEPOSIT_KEY e INFINIGATE_WEBHOOK_KEY), nunca aqui; gateways sem chave não podem ser ligados. Valores abaixo do mínimo de um gateway (Pixzy: R$ 5,00) pulam para o próximo.", "flags": {"receiptsB64": true, "rec": true}}).replace(/</g, '\\u003c') + '</script>';
const SHELL_JS = '<script src="/velocidade/_a/admin-shell.js?v=11"></script>';

// páginas extras do painel: ao vivo/gravações e auditoria do dia
function subPage(title, script) {
  return new Response(`<!doctype html><html lang="pt-BR"><head>${PAGE_HEAD}<title>${title} · Pneustore</title><link rel="stylesheet" href="/velocidade/_a/admin.css?v=16"><link rel="stylesheet" href="/assets/rec/player.css"></head><body>
<div id="app"><p class="adm-loading">Carregando…</p></div>${ADM_CFG}${SHELL_JS}<script src="/assets/rec/player.min.js"></script><script src="/velocidade/_a/${script}?v=10"></script></body></html>`,
  { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
}

function appPage() {
  return new Response(`<!doctype html><html lang="pt-BR"><head>${PAGE_HEAD}<title>Pneustore</title><link rel="stylesheet" href="/velocidade/_a/admin.css?v=16"></head><body>
<div id="app"><p class="adm-loading">Carregando…</p></div>${ADM_CFG}${SHELL_JS}<script src="/velocidade/_a/admin.js?v=50"></script></body></html>`,
  { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
}

// ------------------------------------------------------------ classificação
const MIN = 60 * 1000;
export function categorize(m, now = Date.now(), abandonMin = 30) {
  const hasContact = !!(m.p || m.e || m.n);
  const age = now - new Date(m.u).getTime();
  if (m.s === 'paid') return 'paid';
  if (m.s === 'recovered') return 'recovered'; // voltou (link ou novo acesso): o carrinho novo é outro cliente
  if (m.s === 'refunded') return 'refunded';
  if (m.s === 'failed') return 'failed';
  if (m.s === 'pix') return m.x && now > new Date(m.x).getTime() ? 'pix_expired' : 'pix_waiting';
  // sem telefone/e-mail/nome mas com produtos no carrinho (k = nº de itens): também é carrinho abandonado (aparece sem contato)
  if (!hasContact) return m.k > 0 && age > abandonMin * MIN ? 'abandoned' : 'anonymous';
  return age > abandonMin * MIN ? 'abandoned' : 'active';
}

const receiptsFor = (env, hash) => dbReceiptsFor(env, hash);

const abandonMin = env => (env.ABANDON_MINUTES != null && env.ABANDON_MINUTES !== '' && !isNaN(Number(env.ABANDON_MINUTES)) ? Number(env.ABANDON_MINUTES) : 30);

// Pedidos antigos: carrinho aberto (nunca gerou Pix) de quem depois voltou e tem um carrinho/pedido mais novo (mesmo WhatsApp
// ou e-mail) passa a "recuperado", como acontece hoje com quem volta. Poucos por chamada para respeitar o limite de leituras.
async function backfillReturns(env, metas, max = 25) {
  const norm = x => String(x || '').trim().toLowerCase();
  const newest = new Map(); // contato -> data de entrada do lead mais novo
  for (const m of metas) for (const k of [m.p && 'p:' + m.p, m.e && 'e:' + norm(m.e)]) if (k && String(m.c || m.u) > (newest.get(k) || '')) newest.set(k, String(m.c || m.u));
  let n = 0;
  for (const m of metas) {
    if (n >= max) break;
    if (m.s !== 'open') continue;
    const later = [m.p && 'p:' + m.p, m.e && 'e:' + norm(m.e)].some(k => k && (newest.get(k) || '') > String(m.u));
    if (!later) continue;
    const l = await getLead(env, m.sid);
    if (!l || l.status !== 'open') continue;
    n++;
    l.status = 'recovered';
    await saveLead(env, l, { keepTime: true });
    m.s = 'recovered';
  }
}

// Uma vez só: apaga os pedidos que a antiga importação do gateway trouxe (o gateway é compartilhado com outras lojas,
// então vieram pedidos que não são da Pneustore). A importação foi removida do painel.
async function cleanImported(env) {
  if (await kvGet(env, 'cleanup_imported_v1')) return;
  const d = await db(env); if (!d) return;
  try {
    await d.prepare(`DELETE FROM ce_leads WHERE EXISTS (SELECT 1 FROM json_each(ce_leads.data, '$.events') e WHERE json_extract(e.value, '$.k') = 'imported')`).run();
    await kvPut(env, 'cleanup_imported_v1', 1);
  } catch (e) { console.error('limpeza de pedidos importados:', e.message); }
}

// Exporta os pedidos pagos em CSV (UTF-8 com BOM, separador ";": abre direto no Excel/Google Planilhas em português)
async function exportPaid(env) {
  const d = await db(env);
  if (!d) return json({ ok: false, error: 'Banco indisponível.' }, 503);
  let rows;
  try {
    rows = (await d.prepare(`SELECT order_hash AS h, name, phone, email, total, created_at AS c, updated_at AS u, gateway AS g, utm_source AS us, utm_campaign AS uc,
      json_extract(data, '$.customer.document') AS doc, json_extract(data, '$.address') AS addr, json_extract(data, '$.items') AS items, json_extract(data, '$.shipping') AS ship,
      json_extract(data, '$.subtotal') AS sub, json_extract(data, '$.tracking') AS tr,
      COALESCE(json_extract(data, '$.paidAt'), (SELECT json_extract(e.value, '$.t') FROM json_each(data, '$.events') e WHERE json_extract(e.value, '$.k') = 'paid' LIMIT 1), updated_at) AS pd
      FROM ce_leads WHERE status = 'paid' ORDER BY pd DESC`).all()).results || [];
  } catch (e) { return json({ ok: false, error: 'Não foi possível ler os pedidos: ' + e.message }, 500); }
  const parse = v => { try { return typeof v === 'string' ? JSON.parse(v) : (v || null); } catch (e) { return null; } };
  const brl = c => (Number(c || 0) / 100).toFixed(2).replace('.', ',');
  const when = iso => { const t = Date.parse(iso); if (!t) return ''; const x = new Date(t - 3 * 3600e3).toISOString(); return x.slice(8, 10) + '/' + x.slice(5, 7) + '/' + x.slice(0, 4) + ' ' + x.slice(11, 16); };
  const cell = v => { let t = String(v == null ? '' : v).replace(/\r?\n/g, ' '); if (/^[=+\-@\t]/.test(t)) t = "'" + t; return /[;"]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
  const head = ['Data do pagamento', 'Pedido', 'Nome', 'CPF', 'E-mail', 'Telefone', 'CEP', 'Rua', 'Número', 'Complemento', 'Bairro', 'Cidade', 'UF', 'Produtos', 'Qtd. itens', 'Subtotal (R$)', 'Frete', 'Frete (R$)', 'Total (R$)', 'Gateway', 'Origem (utm_source)', 'Campanha (utm_campaign)', 'Mídia (utm_medium)', 'Criado em'];
  const lines = [head.map(cell).join(';')];
  for (const r of rows) {
    const a = parse(r.addr) || {}, it = parse(r.items) || [], sh = parse(r.ship) || {}, tr = parse(r.tr) || {};
    const qty = it.reduce((n, i) => n + (i.quantity || 0), 0);
    const prods = it.map(i => (i.name || '') + (i.variant ? ' (' + i.variant + ')' : '') + ' x' + (i.quantity || 1)).join(' | ');
    lines.push([when(r.pd), r.h || '', r.name || '', r.doc || '', r.email || '', r.phone || '', a.zip || '', a.street || '', a.number || '', a.complement || '', a.neighborhood || '', a.city || '', a.state || '',
      prods, qty, brl(r.sub), sh.name || '', brl(sh.price), brl(r.total), r.g || '', r.us || '', r.uc || '', tr.utm_medium || '', when(r.c)].map(cell).join(';'));
  }
  const day = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
  return new Response('\ufeff' + lines.join('\r\n') + '\r\n', { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="pedidos-pagos-${day}.csv"`, 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
}

async function listApi(env) {
  const now = Date.now();
  await cleanImported(env);
  const metas = await listLeadMeta(env);
  if (!metas) return json({ ok: false, error: 'Não foi possível ler o banco D1 agora. Tente de novo.' }, 503);
  await backfillReturns(env, metas);
  const rows = metas.map(m => ({ ...m, cat: categorize(m, now, abandonMin(env)) })).sort((a, b) => String(b.u).localeCompare(String(a.u)));
  const sum = pred => rows.filter(pred).reduce((a, r) => a + (r.tt || 0), 0);
  const cnt = pred => rows.filter(pred).length;
  const real = rows.filter(r => r.cat !== 'anonymous');
  const paid = cnt(r => r.cat === 'paid');
  return json({
    ok: true, now: new Date(now).toISOString(), abandonMin: abandonMin(env), steps: STEP_LABEL, rows, legacy: !!env.STORE && !(await kvGet(env, 'meta:migrated')),
    stats: {
      total: rows.length, paid, paidValue: sum(r => r.cat === 'paid'),
      pixWaiting: cnt(r => r.cat === 'pix_waiting'), pixWaitingValue: sum(r => r.cat === 'pix_waiting'),
      pixExpired: cnt(r => r.cat === 'pix_expired'), pixExpiredValue: sum(r => r.cat === 'pix_expired'),
      abandoned: cnt(r => r.cat === 'abandoned'), abandonedValue: sum(r => r.cat === 'abandoned'),
      active: cnt(r => r.cat === 'active'), anonymous: cnt(r => r.cat === 'anonymous'),
      receipts: cnt(r => (r.r || 0) > 0 && r.cat !== 'paid'),
      conversion: real.length ? Math.round(paid / real.length * 1000) / 10 : 0
    }
  });
}

async function detailApi(request, env, sid) {
  const l = validSid(sid) ? await getLead(env, sid) : null;
  if (!l) return json({ ok: false }, 404);
  const base = (env.PUBLIC_BASE_URL || new URL(request.url).origin).replace(/\/$/, '');
  const m = { s: l.status, x: l.pixExpiresAt, u: l.updatedAt, p: l.customer && l.customer.phone, e: l.customer && l.customer.email, n: l.customer && l.customer.name };
  const cat = categorize(m, Date.now(), abandonMin(env));
  const recoverUrl = cat === 'pix_waiting' && l.orderHash ? `${base}/pedido/${l.orderHash}` : `${base}/recuperar/${l.sid}`;
  return json({ ok: true, lead: l, cat, step: STEP_LABEL[l.step] || '', recoverUrl, receipts: await receiptsFor(env, l.orderHash), base });
}

// ------------------------------------------------------------ migração do KV antigo para o D1 (idempotente, sem apagar nada do KV)
// O painel (ou um script) chama em loop: leads -> kv (pedidos/flags/config) -> receipts (lista) + receipt (arquivos) -> done.
const MIGRATE_LEADS = `INSERT INTO ce_leads (sid, data, name, phone, email, step, status, total, created_at, updated_at, order_hash, utm_source, utm_campaign, receipts, gateway, gw_fails, pix_expires, device, items)
  VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19)
  ON CONFLICT(sid) DO UPDATE SET data = excluded.data, name = excluded.name, phone = excluded.phone, email = excluded.email, step = excluded.step, status = excluded.status,
    total = excluded.total, created_at = excluded.created_at, updated_at = excluded.updated_at, order_hash = excluded.order_hash, utm_source = excluded.utm_source,
    utm_campaign = excluded.utm_campaign, receipts = excluded.receipts, gateway = excluded.gateway, gw_fails = excluded.gw_fails, pix_expires = excluded.pix_expires,
    device = excluded.device, items = excluded.items
  WHERE excluded.updated_at > ce_leads.updated_at`; // se o D1 já tem versão mais nova (cliente voltou depois do deploy), não sobrescreve
const KV_PREFIXES = ['order:', 'ref:', 'utm:', 'cfg:'];

async function migrateStep(env, body) {
  if (!env.STORE) return { ok: false, error: 'O KV antigo não está ligado a este site (nada a migrar).' };
  const d = await db(env);
  if (!d) return { ok: false, error: 'D1 indisponível.' };
  const phase = body.phase;

  if (phase === 'leads') {
    const r = await env.STORE.list({ prefix: 'lead:', limit: 25, cursor: body.cursor || undefined });
    const stmts = [];
    for (const k of r.keys) {
      const lead = await env.STORE.get(k.name, 'json');
      if (lead && lead.sid) stmts.push(d.prepare(MIGRATE_LEADS).bind(...leadBindings(lead)));
    }
    if (stmts.length) await d.batch(stmts);
    return { ok: true, phase, n: stmts.length, cursor: r.list_complete ? null : r.cursor, done: r.list_complete };
  }

  if (phase === 'kv') { // pedidos (order:), vínculos (ref:), flags da UTMify (utm:) e configuração (cfg:)
    const i = Math.max(0, parseInt(body.i, 10) || 0);
    if (i >= KV_PREFIXES.length) return { ok: true, phase, n: 0, done: true };
    const r = await env.STORE.list({ prefix: KV_PREFIXES[i], limit: 40, cursor: body.cursor || undefined });
    const stmts = [];
    for (const k of r.keys) {
      const v = await env.STORE.get(k.name, 'text');
      if (v == null) continue;
      // DO NOTHING: se o D1 já tem a chave (mais nova), ela prevalece
      stmts.push(d.prepare('INSERT INTO ce_kv (k, v, exp) VALUES (?1, ?2, ?3) ON CONFLICT(k) DO NOTHING').bind(k.name, v, k.name.startsWith('order:') ? null : (k.expiration || null)));
    }
    if (stmts.length) await d.batch(stmts);
    const next = r.list_complete ? { i: i + 1, cursor: null } : { i, cursor: r.cursor };
    return { ok: true, phase, n: stmts.length, i: next.i, cursor: next.cursor, done: next.i >= KV_PREFIXES.length };
  }

  if (phase === 'receipts') { // só a lista (chave + dados); os arquivos vêm pelo /velocidade/file/<chave> e voltam por /velocidade/api/migrate/receipt
    const r = await env.STORE.list({ prefix: 'rcpt:', limit: 25, cursor: body.cursor || undefined });
    return { ok: true, phase, items: r.keys.map(k => ({ key: k.name, meta: k.metadata || {} })), cursor: r.list_complete ? null : r.cursor, done: r.list_complete };
  }

  if (phase === 'done') {
    await kvPut(env, 'meta:migrated', new Date().toISOString());
    return { ok: true, phase, done: true };
  }
  return { ok: false, error: 'fase desconhecida' };
}

// Recebe um comprovante do KV antigo em pedaços (base64) e grava no D1. body: { key, meta, seq, total, b64 }  (check:true só pergunta se já existe)
async function migrateReceipt(env, body) {
  const d = await db(env);
  if (!d) return { ok: false, error: 'D1 indisponível.' };
  const key = String(body.key || '');
  if (!/^rcpt:\d+:[A-Za-z0-9_-]+$/.test(key)) return { ok: false, error: 'chave inválida' };
  if (body.check) {
    const r = await d.prepare('SELECT chunks FROM ce_receipts WHERE id = ?1').bind(key).first();
    if (!r) return { ok: true, have: false };
    const c = await d.prepare('SELECT COUNT(*) AS n FROM ce_receipt_chunks WHERE rid = ?1').bind(key).first();
    return { ok: true, have: c.n === r.chunks };
  }
  const seq = parseInt(body.seq, 10), total = parseInt(body.total, 10), b64 = String(body.b64 || '');
  if (!(seq >= 0) || !(total >= 1) || seq >= total || !b64 || b64.length > CHUNK) return { ok: false, error: 'pedaço inválido' };
  const m = body.meta || {};
  const stmts = [];
  if (seq === 0) stmts.push(d.prepare('INSERT OR REPLACE INTO ce_receipts (id, hash, type, size, at, name, email, phone, amount, note, chunks) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)')
    .bind(key, String(m.hash || key.split(':')[2] || ''), String(m.type || 'application/octet-stream'), Number(m.size) || 0, String(m.at || ''), String(m.name || ''), String(m.email || ''), String(m.phone || ''), Number(m.amount) || 0, String(m.note || ''), total));
  stmts.push(d.prepare('INSERT OR REPLACE INTO ce_receipt_chunks (rid, seq, data) VALUES (?1, ?2, ?3)').bind(key, seq, b64));
  await d.batch(stmts);
  return { ok: true, seq };
}

// Entrega, gravação e uso: mesmo formato nas lojas (aqui as formas de entrega ficam fixas no checkout, então vêm só para consulta)
async function dbSize(env) {
  try { const r = await env.DB.prepare('SELECT 1').run(); return (r.meta && (r.meta.size_after || r.meta.sizeAfter)) || null; } catch (e) { return null; }
}
async function configApi(env) {
  const metas = (await listLeadMeta(env)) || [];
  const last = metas.reduce((m, x) => (String(x.u) > m ? String(x.u) : m), '');
  return {
    shippingEditable: true,
    shipping: (await shippingOptions(env)).map(x => ({ key: x.key, name: x.name, price: x.price / 100, days: x.days })),
    rec: await recConfig(env), recStats: await recUsage(env),
    usage: { dbBytes: await dbSize(env), dbLimit: (Number(env.D1_LIMIT_MB) || 500) * 1048576, recLimit: null, errorsToday: await recErrorsToday(env) },
    db: { total: metas.length, last_order: '', last_activity: last }
  };
}

// ------------------------------------------------------------ roteador
export async function adminRoute(request, env, path) {
  const method = request.method;
  if (!env.ADMIN_TOKEN) return new Response('Painel desativado: defina a variável ADMIN_TOKEN.', { status: 503, headers: { 'x-robots-tag': 'noindex' } });

  if (path === '/velocidade/login' && method === 'POST') {
    const f = await request.formData().catch(() => null);
    const pw = String((f && f.get('password')) || '');
    if (pw && safeEq(pw, env.ADMIN_TOKEN)) {
      const c = await hmac(env.ADMIN_TOKEN, 'pneustore-admin-v1');
      return new Response(null, { status: 303, headers: { location: '/velocidade', 'set-cookie': `adm=${c}; Path=/; Max-Age=604800; HttpOnly; Secure; SameSite=Strict`, 'cache-control': 'no-store' } });
    }
    await new Promise(r => setTimeout(r, 800)); // freia tentativas de força bruta
    return loginPage('Senha incorreta.', 401);
  }
  if (path === '/velocidade/logout') return new Response(null, { status: 303, headers: { location: '/velocidade', 'set-cookie': 'adm=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict' } });

  if (!(await authed(request, env))) {
    if (path.startsWith('/velocidade/api/')) return json({ ok: false, error: 'unauthorized' }, 401);
    return loginPage('');
  }

  if (path === '/velocidade' && method === 'GET') return appPage();
  if (path === '/velocidade/gravacoes' && method === 'GET') return subPage('Ao vivo e gravações', 'admin-rec.js');
  if (path === '/velocidade/auditoria' && method === 'GET') return subPage('Auditoria do checkout', 'admin-audit.js');
  if (path === '/velocidade/roleta' && method === 'GET') return subPage('Roleta', 'admin-roleta.js');
  if (path === '/velocidade/order-bump' && method === 'GET') return subPage('Order bump', 'admin-bump.js');
  if (path === '/velocidade/historico-etapas' && method === 'GET') return subPage('Rotina automática', 'admin-ship.js');
  if (!env.DB) return json({ ok: false, error: 'Banco D1 (binding DB) não configurado' }, 503);

  // arquivo antigo de comprovante direto do KV (só para a migração para o D1)
  let m = path.match(/^\/velocidade\/file\/(.+)$/);
  if (m && method === 'GET') {
    const key = decodeURIComponent(m[1]);
    if (!env.STORE || !key.startsWith('rcpt:')) return new Response('Não encontrado', { status: 404 });
    const r = await env.STORE.getWithMetadata(key, 'arrayBuffer');
    if (!r.value) return new Response('Não encontrado', { status: 404 });
    return new Response(r.value, { headers: { 'content-type': (r.metadata && r.metadata.type) || 'application/octet-stream', 'content-disposition': 'inline', 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex' } });
  }
  // comprovante do D1: devolve base64 em JSON (o navegador monta o arquivo; o Worker não decodifica, por causa do limite de CPU)
  if ((m = path.match(/^\/velocidade\/api\/receipt\/(.+)$/)) && method === 'GET') {
    const f = await dbReceiptFile(env, decodeURIComponent(m[1]));
    return f ? json({ ok: true, type: f.type, size: f.size, at: f.at, note: f.note, b64: f.b64 }) : json({ ok: false }, 404);
  }
  if (path === '/velocidade/comprovantes') return new Response(null, { status: 303, headers: { location: '/velocidade' } });

  if (path === '/velocidade/api/rec/sessions' && method === 'GET') return recSessions(env, new URL(request.url));
  if ((m = path.match(/^\/velocidade\/api\/rec\/([a-f0-9]{16,64})\/events$/)) && method === 'GET') return recEvents(env, m[1], new URL(request.url).searchParams.get('after'));
  if ((m = path.match(/^\/velocidade\/api\/rec\/([a-f0-9]{16,64})\/marks$/)) && method === 'GET') return json({ ok: true, marks: await recMarksOf(env, m[1]) });
  if (path === '/velocidade/api/audit' && method === 'GET') return auditDay(env, new URL(request.url).searchParams.get('day'));
  if (path === '/velocidade/api/block-ip' && method === 'GET') return json({ ok: true, list: await blockedList(env, true) });
  if (path === '/velocidade/api/config' && method === 'GET') return json({ ok: true, ...(await configApi(env)) });
  if (path === '/velocidade/api/leads' && method === 'GET') return listApi(env);
  if (path === '/velocidade/api/webhooks' && method === 'GET') return json({ ok: true, log: await webhookLog(env) });
  if (path === '/velocidade/api/roleta' && method === 'GET') return json(await roletaView(env));
  if (path === '/velocidade/api/bump' && method === 'GET') return json(await bumpView(env));
  if (path === '/velocidade/api/ship/log' && method === 'GET') return shipLogApi(env);
  if (path === '/velocidade/api/export/pedidos.csv' && method === 'GET') return exportPaid(env);
  if (path === '/velocidade/api/whatsapp' && method === 'GET') return json(await waView(env));
  if (path === '/velocidade/api/links' && method === 'GET') return json({ ok: true, links: await listLinks(env) });
  if (path === '/velocidade/api/mail' && method === 'GET') return json(await mailSettingsView(env));
  if (path === '/velocidade/api/settings' && method === 'GET') return json({ ok: true, ...(await gatewaySettings(env)) });
  if (path === '/velocidade/api/migrate/status' && method === 'GET') return json({ ok: true, legacy: !!env.STORE, migrated: await kvGet(env, 'meta:migrated'), d1: await dbCounts(env) });
  if ((m = path.match(/^\/velocidade\/api\/lead\/([a-f0-9]+)$/)) && method === 'GET') return detailApi(request, env, m[1]);

  // ações (POST): exigem cabeçalho x-admin (proteção extra contra CSRF)
  if (method === 'POST') {
    if (request.headers.get('x-admin') !== '1') return json({ ok: false }, 403);
    const body = await request.json().catch(() => ({}));

    // etapas de envio (rastreio próprio): avançar etapa de um pedido ou em lote
    const shipRes = await handleShipRoutes(path, body, env);
    if (shipRes) return shipRes;

    if (path === '/velocidade/api/block-ip') {
      if (body.action === 'remove') return json(await unblockIp(env, body.ip));
      return json(await blockIp(env, body.ip, body.note));
    }
    if (path === '/velocidade/api/config') {
      if (body.purgeRecordings) { const pr = await recPurge(env); return json({ ok: true, purgeLeft: pr && pr.left ? pr.left : 0, ...(await configApi(env)) }); }
      else {
        if (Array.isArray(body.shipping)) { const r = await saveShipping(env, body.shipping); if (r.error) return json({ ok: false, error: r.error }, 400); }
        if (body.recMode || body.recDays) await recSaveConfig(env, body);
      }
      return json({ ok: true, ...(await configApi(env)) });
    }
    if ((m = path.match(/^\/velocidade\/api\/rec\/([a-f0-9]{16,64})\/delete$/))) { await closeSid(env, m[1]); return recDelete(env, m[1]); }
    if (path === '/velocidade/api/migrate') return json(await migrateStep(env, body));
    if (path === '/velocidade/api/migrate/receipt') return json(await migrateReceipt(env, body));

    if (path === '/velocidade/api/mail') {
      const r = await mailSaveSettings(env, body);
      return r.error ? json({ ok: false, error: r.error }, 400) : json(await mailSettingsView(env));
    }
    if (path === '/velocidade/api/mail/test') {
      const r = await sendTestMail(env, String(body.to || '').trim(), String(body.type || 'pix'));
      return r.error ? json({ ok: false, error: r.error }, 400) : json({ ok: true });
    }
    // Botão "Testar" de cada gateway: faz o fluxo do checkout (link de pedido com o gateway fixo) e devolve o Pix de R$ 89,90 para copiar e pagar
    if (path === '/velocidade/api/gateway-test') {
      const key = String(body.gateway || '');
      const g = GATEWAYS[key];
      if (!g) return json({ ok: false, error: 'Gateway inválido.' }, 400);
      if (!g.configured(env)) return json({ ok: false, error: g.label + ' ainda não está configurado (falta a chave).' }, 400);
      const tdoc = String(body.document || '').replace(/\D/g, '');
      const tcents = Math.round(Number(String(body.amount || '89,90').replace(',', '.')) * 100);
      if (!(tcents >= 100 && tcents <= 600000)) return json({ ok: false, error: 'Valor do teste inválido (de R$ 1,00 a R$ 6.000,00).' }, 400);
      if (key === 'deflow' && !tdoc) return json({ ok: false, error: 'Informe o seu CPF: na DeFlow o Pix precisa sair de uma conta desse CPF.' }, 400);
      if (tdoc && !cpfOk(tdoc)) return json({ ok: false, error: 'CPF inválido.' }, 400);
      const lk = await createLink(env, { name: 'TESTE ' + g.label, amount: (tcents / 100).toFixed(2).replace('.', ','), gateway: key });
      if (lk.error) return json({ ok: false, error: lk.error }, 400);
      const sid = Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('');
      const req = new Request(new URL('/api/pix', request.url), { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': request.headers.get('cf-connecting-ip') || '' },
        body: JSON.stringify({ sid, link: lk.link.id, shipping: 'correios',
          customer: { name: 'Teste Gateway', email: 'teste-gateway@exemplo.com', phone: '11999999999', document: tdoc || '52998224725' },
          address: { zip: '01310100', street: 'Avenida Paulista', number: '1000', neighborhood: 'Bela Vista', city: 'São Paulo', state: 'SP' } }) });
      const res = await createPix(req, env, async () => ({}), null, { test: true });
      const d = await res.json().catch(() => ({}));
      if (!d.ok) return json({ ok: false, error: d.error || 'Não foi possível gerar o Pix neste gateway.' }, res.status >= 400 ? res.status : 502);
      return json({ ok: true, gateway: key, label: g.label, order: d.order });
    }
    if (path === '/velocidade/api/links') {
      if (body.remove) { await removeLink(env, String(body.remove)); return json({ ok: true, links: await listLinks(env) }); }
      const r = await createLink(env, body);
      return r.error ? json({ ok: false, error: r.error }, 400) : json({ ok: true, link: r.link, links: await listLinks(env) });
    }
    if (path === '/velocidade/api/whatsapp') {
      const r = await waSave(env, body);
      return r.error ? json({ ok: false, error: r.error }, 400) : json(await waView(env));
    }
    if (path === '/velocidade/api/mail/bulk-tracking') {
      const r = await bulkTrackingNotice(env, { dryRun: !!body.dryRun, limit: Number(body.limit) || 20 });
      return r.error ? json({ ok: false, error: r.error }, 400) : json(r);
    }
    if ((m = path.match(/^\/velocidade\/api\/lead\/([a-f0-9]+)\/tracking$/))) {
      const r = await saveTracking(env, m[1], body);
      return r.error ? json({ ok: false, error: r.error }, 400) : json({ ok: true, mail: r.mail });
    }
    if (path === '/velocidade/api/settings') {
      const r = await saveGatewayConfig(env, body);
      if (r.error) return json({ ok: false, error: r.error }, 400);
      return json({ ok: true, ...(await gatewaySettings(env)) });
    }

    if (path === '/velocidade/api/roleta') { const r = await setRoletaCfg(env, body); return r.error ? json({ ok: false, error: r.error }, 400) : json(await roletaView(env)); }
    if (path === '/velocidade/api/bump') return json(body.cfg && typeof body.cfg === 'object' ? await setBumpCfg(env, body.cfg) : await bumpSetSince(env, body.since));

    if (path === '/velocidade/api/refresh') {
      // O painel manda os Pix pendentes do PERÍODO escolhido (hoje, 7 dias, mês, máximo...) em lotes de até 25; sem lista, confere os 25 mais recentes
      let hashes = Array.isArray(body.hashes) ? body.hashes.map(String).filter(h => /^[a-z]{2}_[A-Za-z0-9_-]{3,80}$/.test(h)).slice(0, 25) : null;
      if (!hashes) hashes = ((await listLeadMeta(env)) || []).filter(x => x.s === 'pix' && x.h).sort((a, b) => String(b.u).localeCompare(String(a.u))).slice(0, 25).map(x => x.h);
      let paid = 0, i = 0;
      const work = async () => {
        while (i < hashes.length) { const h = hashes[i++]; const r = await syncOrder(env, h).catch(() => ({})); if (r.tx && r.tx.status === 'paid') paid++; }
      };
      await Promise.all([work(), work(), work(), work(), work()]);
      return json({ ok: true, checked: hashes.length, paid });
    }

    if ((m = path.match(/^\/velocidade\/api\/lead\/([a-f0-9]+)\/(check|note|event|delete)$/))) {
      const sid = m[1], act = m[2];
      const l = await getLead(env, sid);
      if (!l) return json({ ok: false }, 404);
      if (act === 'check') {
        if (!l.orderHash) return json({ ok: false, error: 'Este cliente ainda não gerou o Pix.' }, 400);
        const r = await syncOrder(env, l.orderHash);
        if (r.error) return json({ ok: false, error: 'Não foi possível consultar o gateway.' }, 502);
        return json({ ok: true, status: r.tx.status });
      }
      if (act === 'note') { l.note = String(body.note || '').slice(0, 1000); return json({ ok: await saveLead(env, l) }); }
      if (act === 'event') {
        const allowed = { recovery_sent: 'Recuperação enviada pelo WhatsApp', contacted: 'Cliente contatado', recovered: 'Marcado como recuperado', receipt_ok: 'Comprovante conferido', note: 'Observação' };
        if (!allowed[body.k]) return json({ ok: false }, 400);
        addEvent(l, body.k, String(body.x || allowed[body.k]).slice(0, 200));
        if (body.k === 'recovered' && l.status === 'open') l.status = 'recovered'; // carrinho abandonado recuperado: passa para a aba Recuperados
        if (body.k === 'receipt_ok') l.receiptOk = true;
        if (body.k === 'recovery_sent') l.recoverySent = (l.recoverySent || 0) + 1;
        return json({ ok: await saveLead(env, l) });
      }
      if (act === 'delete') { if (env.STORE) { try { await env.STORE.delete('lead:' + sid); } catch (e) { /* KV antigo: melhor esforço */ } } return json({ ok: await dbDeleteLead(env, sid) }); }
    }
  }
  return json({ ok: false, error: 'not_found' }, 404);
}

// CPF válido (11 dígitos, com dígitos verificadores) ou CNPJ (14 dígitos): usado no botão "Testar" do gateway
function cpfOk(d) {
  if (d.length === 14) return true;
  if (!/^\d{11}$/.test(d) || /^(\d)\1{10}$/.test(d)) return false;
  for (let n = 9; n < 11; n++) { let s = 0; for (let i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i); if (((s * 10) % 11) % 10 !== Number(d[n])) return false; }
  return true;
}
