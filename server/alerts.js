// Alerta de baixa conversão no celular (Pushcut): roda na rotina automática (a cada 10 min).
// Regra: mais de 5 Pix gerados em sequência e NENHUM pago (os Pix dos últimos 10 min não contam: o cliente ainda está pagando).
// Avisa uma vez por sequência; se continuar sem pagamento, repete a cada 2 horas. Um pagamento zera a sequência.
// O endereço do Pushcut pode ser trocado pela variável PUSHCUT_URL (Cloudflare → Variáveis e segredos).
import { db, kvGet, kvPut } from './db.js';

const PUSHCUT_URL = ''; // defina PUSHCUT_URL (Cloudflare) para receber o alerta no celular
const MIN_STREAK = 6;            // "mais de 5"
const SETTLE_MS = 10 * 60000;    // Pix gerado há menos disso ainda não conta
const REPEAT_MS = 2 * 3600000;   // enquanto continuar sem pagar, repete a cada 2 h
const FLAG = 'alert:lowconv';

export async function lowConversionAlert(env, now = Date.now()) {
  const d = await db(env); if (!d) return { skipped: 'sem banco' };
  let rows;
  try {
    rows = (await d.prepare(`SELECT status AS s, COALESCE(json_extract(data, '$.pixAt'), created_at) AS pg, updated_at AS u
      FROM ce_leads WHERE order_hash IS NOT NULL AND order_hash != '' ORDER BY updated_at DESC LIMIT 80`).all()).results || [];
  } catch (e) { console.error('alerta conversão:', e.message); return { skipped: 'erro no banco' }; }

  const pix = rows.map(r => ({ s: r.s, t: Date.parse(r.pg) || 0, u: Date.parse(r.u) || 0 }))
    .filter(r => r.t && r.t <= now - SETTLE_MS).sort((a, b) => b.t - a.t);
  let streak = 0;
  for (const r of pix) { if (r.s === 'paid') break; streak++; }
  if (streak < MIN_STREAK) return { streak, sent: false };

  const prev = await kvGet(env, FLAG);
  const lastPaid = pix.find(r => r.s === 'paid');
  const alreadyWarned = prev && prev.at && now - prev.at < REPEAT_MS && !(lastPaid && lastPaid.u > prev.at);
  if (alreadyWarned) return { streak, sent: false, repeat: false };

  const url = String(env.PUSHCUT_URL || PUSHCUT_URL);
  if (!url) return { streak, sent: false, off: 'sem PUSHCUT_URL' };
  const text = streak + ' Pix gerados em sequência sem nenhum pagamento. Confira os gateways e o checkout.';
  let ok = false;
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: 'Alerta de Baixa Conversão!', text }) });
    ok = r.ok;
    if (!ok) console.error('Pushcut HTTP ' + r.status);
  } catch (e) { console.error('Pushcut:', e.message); }
  if (ok) await kvPut(env, FLAG, { at: now, streak }, 6 * 3600);
  return { streak, sent: ok };
}
