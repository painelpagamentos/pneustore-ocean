// Rastreio do pedido: CPF -> status + timeline com cidade de cada etapa.
import { db, kvGet, kvPut } from './db.js';
import { getLead, saveLead, addEvent, validSid } from './leads.js';
import { effectiveStage, shipIndex, shipLabel, stagesForLead, stageLabelWithPlace, stagePlace } from './ship.js';

const digits = s => String(s || '').replace(/\D/g, '');
const cpfOk = c => {
  if (c.length !== 11 || /^(\d)\1+$/.test(c)) return false;
  for (let t = 9; t < 11; t++) { let s = 0; for (let i = 0; i < t; i++) s += Number(c[i]) * (t + 1 - i); if (((s * 10) % 11) % 10 !== Number(c[t])) return false; }
  return true;
};
const J = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const brt = iso => { const t = Date.parse(iso); if (!t) return ''; const d = new Date(t - 3 * 3600e3).toISOString(); return d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4); };
const brtTime = iso => { const t = Date.parse(iso); if (!t) return ''; const d = new Date(t - 3 * 3600e3).toISOString(); return d.slice(8, 10) + '/' + d.slice(5, 7) + ' ' + d.slice(11, 16); };
export const safeUrl = u => { u = String(u || '').trim(); return /^https?:\/\/[^\s<>"']{4,500}$/i.test(u) ? u : ''; };

export async function rastreioLookup(request, env) {
  if (request.method !== 'POST') return J({ ok: false }, 405);
  const body = await request.json().catch(() => null);
  const cpf = digits(body && body.cpf);
  if (!cpfOk(cpf)) return J({ ok: false, error: 'CPF inválido. Confira os números e tente de novo.' }, 400);
  const d = await db(env);
  if (!d) return J({ ok: false, error: 'Consulta indisponível no momento. Tente de novo em instantes.' }, 503);
  const ip = request.headers.get('cf-connecting-ip') || 'x';
  const key = 'rl:rast:' + ip + ':' + Math.floor(Date.now() / 600000);
  const used = Number(await kvGet(env, key)) || 0;
  if (used >= 15) return J({ ok: false, error: 'Muitas consultas. Aguarde alguns minutos e tente de novo.' }, 429);
  await kvPut(env, key, used + 1, 700);
  let rows = [];
  try {
    rows = (await d.prepare(`SELECT sid, order_hash AS h, created_at AS c, total AS t, data FROM ce_leads
      WHERE status = 'paid' AND json_extract(data, '$.customer.document') = ?1 ORDER BY updated_at DESC LIMIT 20`).bind(cpf).all()).results || [];
  } catch (e) { return J({ ok: false, error: 'Não foi possível consultar agora.' }, 500); }
  const orders = rows.map(r => {
    let l = {}; try { l = JSON.parse(r.data); } catch (e) { /* ignora */ }
    const stage = effectiveStage(l);
    const idx = shipIndex(stage);
    const sl = stagesForLead(l);
    const cur = sl.find(x => x.current) || {};
    const hist = Array.isArray(l.shipHistory) ? l.shipHistory : [];
    // etapas já cumpridas (a atual e as anteriores), da mais recente para a mais antiga, cada uma com data e hora (Brasília)
    const events = sl.filter(x => x.done).map(x => {
      const hs = hist.filter(h => h.stage === x.id);
      const at = hs.length ? hs[hs.length - 1].at : (x.id === 'confirmed' ? (l.paidAt || r.c) : '');
      return { id: x.id, label: x.label, place: x.place, desc: x.desc, date: at ? brt(at) : '', time: at ? brtTime(at).slice(6) : '', current: x.current, known: !!at };
    }).filter(e => e.known || e.current).map(({ known, ...e }) => e).reverse();
    return {
      ref: String(r.h || l.sid || '').replace(/^[a-z]{2}_/, '').slice(-8).toUpperCase(),
      date: brt(l.paidAt || r.c), total: Number(r.t) || 0,
      items: (l.items || []).slice(0, 12).map(i => ({ title: [i.name, i.variant].filter(Boolean).join(' - '), qty: i.quantity || 1, image: i.image || '' })),
      status: idx >= shipIndex('shipped') ? 'tracking' : (idx > 0 ? 'progress' : 'received'),
      stage,
      stageLabel: stageLabelWithPlace(stage, l),
      stagePlace: stagePlace(stage, l),
      stageDesc: cur.desc || '',
      events
    };
  });
  // painel → Envios: "já rastreou / nunca rastreou". Grava sem mudar a ordem dos pedidos (keepTime); falha aqui não atrapalha a consulta.
  try {
    const now = new Date().toISOString();
    for (const r of rows.slice(0, 20)) {
      if (!validSid(r.sid)) continue;
      const l = await getLead(env, r.sid); if (!l) continue;
      const recent = l.trackLast && Date.now() - Date.parse(l.trackLast) < 30 * 60 * 1000;
      l.trackFirst = l.trackFirst || now; l.trackLast = now; l.trackCount = (l.trackCount || 0) + 1;
      if (!recent) addEvent(l, 'tracked', 'Cliente consultou o rastreio');
      await saveLead(env, l, { keepTime: true });
    }
  } catch (e) { console.error('rastreio (registro):', e.message); }
  return J({ ok: true, orders });
}

export async function rastreioComprovante(request, env, uploadReceipt) {
  if (request.method !== 'POST') return J({ ok: false }, 405);
  const body = await request.json().catch(() => null);
  const cpf = digits(body && body.cpf);
  if (!cpfOk(cpf)) return J({ ok: false, error: 'CPF inválido. Confira os números e tente de novo.' }, 400);
  const d = await db(env);
  if (!d) return J({ ok: false, error: 'Envio indisponível no momento. Tente de novo em instantes.' }, 503);
  const ip = request.headers.get('cf-connecting-ip') || 'x';
  const key = 'rl:rcpt:' + ip + ':' + Math.floor(Date.now() / 600000);
  const used = Number(await kvGet(env, key)) || 0;
  if (used >= 8) return J({ ok: false, error: 'Muitos envios. Aguarde alguns minutos e tente de novo.' }, 429);
  await kvPut(env, key, used + 1, 700);
  let row = null;
  try {
    row = await d.prepare(`SELECT order_hash AS h FROM ce_leads WHERE status <> 'paid' AND order_hash <> '' AND json_extract(data, '$.customer.document') = ?1 ORDER BY updated_at DESC LIMIT 1`).bind(cpf).first();
  } catch (e) { return J({ ok: false, error: 'Não foi possível consultar agora.' }, 500); }
  if (!row || !row.h) return J({ ok: false, error: 'Não encontramos um pedido com Pix gerado para este CPF. Confira se digitou o CPF usado na compra.' }, 404);
  const req = new Request(request.url, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ order: row.h, note: 'Enviado pela pagina de rastreio', type: body.type, b64: body.b64 }) });
  return uploadReceipt(req, env);
}
