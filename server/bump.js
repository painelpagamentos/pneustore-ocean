// /velocidade → Order bump: vendas do kit para espumante a R$ 59,90 (oferta para quem leva o Kit Sphere 450 ml) e a conversão do checkout antes e
// depois do order bump. Tudo vem dos pedidos (tabela de leads): funil por dia, kits Sphere pagos, quantos levaram o bump e quanto ele rendeu.
import { db, kvGet, kvPut } from './db.js';

const SPHERE = 'kit-com-6-tacas-base-esfera-sphere-450ml';
const ESP = 'kit-com-6-tacas-para-espumante-base-esfera-300ml';
const BUMP_CENTS = 5990;
const KEY = 'bump:since';
const DAY = 86400000;
const BRT = 3 * 3600000;
const dayOf = ms => new Date(ms - BRT).toISOString().slice(0, 10);
const addDays = (d, n) => dayOf(Date.parse(d + 'T12:00:00Z') + BRT + n * DAY);
const pct = (a, b) => (b ? Math.round(a / b * 1000) / 10 : null);

// por dia (horário de Brasília): quem passou por cada etapa, pagos, kits Sphere pagos, pagos com o bump e o que o bump rendeu
async function byDay(env, fromDay) {
  const d = await db(env); if (!d) return null;
  const since = new Date(Date.parse(fromDay + 'T03:00:00Z')).toISOString();
  const sql = `SELECT day, COUNT(*) AS leads, SUM(step >= 1) AS ident, SUM(step >= 2) AS pay_step, SUM(step >= 3) AS pix,
      SUM(status = 'paid') AS paid, SUM(CASE WHEN status = 'paid' THEN total ELSE 0 END) AS revenue,
      SUM(CASE WHEN status = 'paid' AND sphere THEN 1 ELSE 0 END) AS sphere_paid,
      SUM(CASE WHEN step >= 3 AND sphere THEN 1 ELSE 0 END) AS sphere_pix,
      SUM(CASE WHEN status = 'paid' AND bump_units > 0 THEN 1 ELSE 0 END) AS bump_orders,
      SUM(CASE WHEN status = 'paid' THEN bump_units ELSE 0 END) AS bump_units,
      SUM(CASE WHEN status = 'paid' THEN bump_cents ELSE 0 END) AS bump_cents,
      SUM(CASE WHEN status = 'paid' AND bump_units > 0 THEN total ELSE 0 END) AS bump_order_total
    FROM (SELECT substr(datetime(created_at, '-3 hours'), 1, 10) AS day, step, status, total,
        EXISTS (SELECT 1 FROM json_each(data, '$.items') i WHERE json_extract(i.value, '$.handle') = ?1) AS sphere,
        (SELECT COALESCE(SUM(json_extract(i.value, '$.quantity')), 0) FROM json_each(data, '$.items') i
           WHERE json_extract(i.value, '$.handle') = ?2 AND json_extract(i.value, '$.price') <= ?3) AS bump_units,
        (SELECT COALESCE(SUM(json_extract(i.value, '$.quantity') * json_extract(i.value, '$.price')), 0) FROM json_each(data, '$.items') i
           WHERE json_extract(i.value, '$.handle') = ?2 AND json_extract(i.value, '$.price') <= ?3) AS bump_cents
      FROM ce_leads WHERE created_at >= ?4) GROUP BY day ORDER BY day`;
  try { return (await d.prepare(sql).bind(SPHERE, ESP, BUMP_CENTS, since).all()).results || []; }
  catch (e) { console.error('bump byDay:', e.message); return null; }
}

function sum(rows, keys) { const o = {}; keys.forEach(k => { o[k] = rows.reduce((n, r) => n + (Number(r[k]) || 0), 0); }); return o; }
function summarize(rows) {
  const s = sum(rows, ['leads', 'ident', 'pay_step', 'pix', 'paid', 'revenue', 'sphere_paid', 'sphere_pix', 'bump_orders', 'bump_units', 'bump_cents', 'bump_order_total']);
  return { ...s, days: rows.length, convCheckout: pct(s.paid, s.ident), convPay: pct(s.paid, s.pay_step), convPix: pct(s.paid, s.pix), adesao: pct(s.bump_orders, s.sphere_paid),
    ticket: s.paid ? Math.round(s.revenue / s.paid) : null, ticketBump: s.bump_orders ? Math.round(s.bump_order_total / s.bump_orders) : null };
}

// Pix gerados x pagos por dia e por gateway (a conversão do checkout cai quando muda o gateway que gera o Pix)
async function byGateway(env, fromDay) {
  const d = await db(env); if (!d) return [];
  const since = new Date(Date.parse(fromDay + 'T03:00:00Z')).toISOString();
  try {
    return (await d.prepare(`SELECT substr(datetime(created_at, '-3 hours'), 1, 10) AS day, COALESCE(NULLIF(gateway, ''), substr(order_hash, 1, 2)) AS gw,
        COUNT(*) AS pix, SUM(status = 'paid') AS paid FROM ce_leads WHERE created_at >= ?1 AND step >= 3 GROUP BY day, gw ORDER BY day, gw`).bind(since).all()).results || [];
  } catch (e) { console.error('bump byGateway:', e.message); return []; }
}

export async function bumpView(env, now = Date.now()) {
  const today = dayOf(now);
  const rows = await byDay(env, addDays(today, -44));
  if (!rows) return { ok: false, error: 'Banco indisponível.' };
  let since = await kvGet(env, KEY); since = typeof since === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(since) ? since : null;
  let auto = false;
  if (!since) { const first = rows.find(r => Number(r.bump_orders) > 0); if (first) { since = first.day; auto = true; } }
  const out = { ok: true, cfg: await getBumpCfg(env), today, since, auto, days: rows.slice(-14).map(r => ({ ...r, convCheckout: pct(r.paid, r.ident), convPix: pct(r.paid, r.pix), adesao: pct(r.bump_orders, r.sphere_paid) })) };
  out.gateways = (await byGateway(env, addDays(today, -6))).map(r => ({ ...r, conv: pct(r.paid, r.pix) }));
  out.total = summarize(rows.filter(r => !since || r.day >= since));
  if (since) {
    const before = rows.filter(r => r.day >= addDays(since, -7) && r.day < since), after = rows.filter(r => r.day >= since);
    out.before = summarize(before); out.after = summarize(after);
  }
  return out;
}

export async function bumpSetSince(env, day) {
  if (day === '' || day == null) { await kvPut(env, KEY, '', 60); return { ok: true }; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day))) return { ok: false, error: 'Data inválida.' };
  await kvPut(env, KEY, String(day), 60 * 60 * 24 * 365 * 3);
  return { ok: true };
}

// Liga/desliga do order bump (padrão: os dois ligados). "checkout" = card no checkout (1 espumante a R$ 59,90 por kit Sphere do carrinho);
// "post" = oferta pós-compra na página de obrigado (pedido novo para quem já pagou o kit Sphere). Desligado = sem card e sem desconto no servidor.
const CFG_KEY = 'cfg:bump';
export async function getBumpCfg(env) {
  let c = null;
  try { c = await kvGet(env, CFG_KEY); } catch (e) {}
  c = c && typeof c === 'object' ? c : {};
  return { checkout: c.checkout !== false, post: c.post !== false };
}
export async function setBumpCfg(env, b) {
  const cur = await getBumpCfg(env);
  const next = { checkout: 'checkout' in b ? !!b.checkout : cur.checkout, post: 'post' in b ? !!b.post : cur.post };
  await kvPut(env, CFG_KEY, next);
  return { ok: true, cfg: next };
}
