// Rotas de etapa de envio usadas pelo /velocidade
import { getLead, saveLead, addEvent, listLeadMeta, validSid } from './leads.js';
import { setShipStage, bulkAdvanceStages, SHIP_STAGES, effectiveStage, shipLabel, AUTO_SHIP } from './ship.js';
import { dbShipLog, kvGet } from './db.js';

const H = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' };
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: H });

export { SHIP_STAGES, effectiveStage, shipLabel };

export async function handleShipRoutes(path, body, env) {
  let m;
  if ((m = path.match(/^\/velocidade\/api\/lead\/([a-f0-9]+)\/ship$/))) {
    const deps = { getLead, saveLead, addEvent, validSid };
    const r = await setShipStage(env, m[1], body || {}, deps);
    return r.error ? json({ ok: false, error: r.error }, 400) : json(r);
  }
  if (path === '/velocidade/api/ship/advance') {
    const deps = {
      listLeadMeta,
      getLead,
      saveLead,
      addEvent,
      validSid
    };
    const r = await bulkAdvanceStages(env, body || {}, deps);
    return r.error ? json({ ok: false, error: r.error }, 400) : json(r);
  }
  return null;
}

// GET /velocidade/api/ship/log: histórico de atualizações de etapa (manuais e automáticas), horários do cron e última execução
export async function shipLogApi(env) {
  const log = await dbShipLog(env, 300);
  if (!log) return json({ ok: false, error: 'Não foi possível ler o banco agora. Tente de novo.' }, 503);
  const lastRun = await kvGet(env, 'meta:shipAutoRun');
  const rules = AUTO_SHIP.map(r => ({ from: r.from, fromLabel: shipLabel(r.from), to: r.to, toLabel: shipLabel(r.to), at: r.at ? 'dia ' + r.day + ' · ' + r.at : r.delay + ' min depois' }));
  return json({ ok: true, now: new Date().toISOString(), rules, lastRun: lastRun || null, log });
}
