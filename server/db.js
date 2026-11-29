// Armazenamento em Cloudflare D1 (SQLite): clientes (leads), pedidos, comprovantes e configuracoes.
// Substitui o KV: o plano gratuito do D1 aceita 100.000 linhas gravadas por dia (o KV, so 1.000 gravacoes).
// O esquema e criado sozinho na primeira chamada (CREATE TABLE IF NOT EXISTS), sem precisar rodar migracoes a mao.
//
// Tabelas (todas com prefixo ce_, para nunca esbarrar em tabelas de outro site que use o mesmo banco D1)
//   ce_leads          1 linha por cliente do checkout: JSON completo em `data` + colunas de resumo para listar/filtrar
//   ce_kv          pequenos registros chave/valor: order:<id> (pedido), ref:<ref>, utm:<id>:<status>, cfg:gateways, meta:*
//   ce_receipts       dados de cada comprovante enviado; o arquivo fica em ce_receipt_chunks
//   ce_receipt_chunks arquivo em base64, em pedacos de 800 mil caracteres (o D1 limita cada linha a 2 MB)

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS ce_leads (
    sid TEXT PRIMARY KEY, data TEXT NOT NULL,
    name TEXT, phone TEXT, email TEXT, step INTEGER, status TEXT, total INTEGER,
    created_at TEXT, updated_at TEXT, order_hash TEXT, utm_source TEXT, utm_campaign TEXT,
    receipts INTEGER, gateway TEXT, gw_fails TEXT, pix_expires TEXT, device TEXT, items INTEGER)`,
  'CREATE INDEX IF NOT EXISTS ce_leads_updated ON ce_leads(updated_at)',
  'CREATE INDEX IF NOT EXISTS ce_leads_order ON ce_leads(order_hash)',
  'CREATE TABLE IF NOT EXISTS ce_kv (k TEXT PRIMARY KEY, v TEXT NOT NULL, exp INTEGER)',
  `CREATE TABLE IF NOT EXISTS ce_receipts (
    id TEXT PRIMARY KEY, hash TEXT, type TEXT, size INTEGER, at TEXT, name TEXT, email TEXT, phone TEXT, amount INTEGER, note TEXT, chunks INTEGER)`,
  'CREATE INDEX IF NOT EXISTS ce_receipts_hash ON ce_receipts(hash)',
  'CREATE TABLE IF NOT EXISTS ce_receipt_chunks (rid TEXT NOT NULL, seq INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (rid, seq))'
];

export const CHUNK = 800000; // caracteres de base64 por linha

let ready = null;
export async function db(env) {
  if (!env.DB) return null;
  try {
    if (!ready) ready = env.DB.batch(SCHEMA.map(s => env.DB.prepare(s))).catch(e => { ready = null; throw e; });
    await ready;
    return env.DB;
  } catch (e) { console.error('D1 indisponivel:', e.message); return null; }
}

const now = () => Math.floor(Date.now() / 1000);

const legacyGet = async (env, key) => { try { return env.STORE ? await env.STORE.get(key, 'json') : null; } catch (e) { return null; } };

export async function kvGet(env, key) {
  const d = await db(env); if (!d) return null;
  try {
    const r = await d.prepare('SELECT v FROM ce_kv WHERE k = ?1 AND (exp IS NULL OR exp > ?2)').bind(key, now()).first();
    return r ? JSON.parse(r.v) : await legacyGet(env, key);
  } catch (e) { console.error('D1 kvGet:', e.message); return null; }
}
export async function kvPut(env, key, val, ttlSeconds) {
  const d = await db(env); if (!d) return false;
  try {
    await d.prepare('INSERT INTO ce_kv (k, v, exp) VALUES (?1, ?2, ?3) ON CONFLICT(k) DO UPDATE SET v = ?2, exp = ?3')
      .bind(key, JSON.stringify(val), ttlSeconds ? now() + ttlSeconds : null).run();
    return true;
  } catch (e) { console.error('D1 kvPut:', e.message); return false; }
}

const metaOf = l => {
  const c = l.customer || {};
  const clip = (s, n) => String(s == null ? '' : s).trim().slice(0, n);
  return [
    clip(c.name, 120), clip(c.phone, 16), clip(c.email, 120), l.step || 0, l.status || 'open', l.total || 0,
    l.createdAt || '', l.updatedAt || '', l.orderHash || '', clip(l.tracking && l.tracking.utm_source, 60), clip(l.tracking && l.tracking.utm_campaign, 80),
    l.receipts || 0, l.gateway || '', (l.gatewayFails || []).join(','), l.pixExpiresAt || '', l.device || '', (l.items || []).reduce((a, i) => a + (i.quantity || 0), 0)
  ];
};
const UPSERT_LEAD = `INSERT INTO ce_leads (sid, data, name, phone, email, step, status, total, created_at, updated_at, order_hash, utm_source, utm_campaign, receipts, gateway, gw_fails, pix_expires, device, items)
  VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19)
  ON CONFLICT(sid) DO UPDATE SET data = ?2, name = ?3, phone = ?4, email = ?5, step = ?6, status = ?7, total = ?8, created_at = ?9, updated_at = ?10, order_hash = ?11,
    utm_source = ?12, utm_campaign = ?13, receipts = ?14, gateway = ?15, gw_fails = ?16, pix_expires = ?17, device = ?18, items = ?19`;

export const leadBindings = lead => [lead.sid, JSON.stringify(lead), ...metaOf(lead)];
export const leadStatement = (d, lead) => d.prepare(UPSERT_LEAD).bind(...leadBindings(lead));

export async function dbGetLead(env, sid) {
  const d = await db(env); if (!d) return null;
  try { const r = await d.prepare('SELECT data FROM ce_leads WHERE sid = ?1').bind(sid).first(); return r ? JSON.parse(r.data) : await legacyGet(env, 'lead:' + sid); }
  catch (e) { console.error('D1 getLead:', e.message); return null; }
}
export async function dbSaveLead(env, lead) {
  const d = await db(env); if (!d) return false;
  try { await leadStatement(d, lead).run(); return true; }
  catch (e) { console.error('D1 saveLead:', e.message); return false; }
}
export async function dbDeleteLead(env, sid) {
  const d = await db(env); if (!d) return false;
  try { await d.prepare('DELETE FROM ce_leads WHERE sid = ?1').bind(sid).run(); return true; } catch (e) { return false; }
}
// Resumo de todos os leads (mesmo formato de antes + ss = shipStage, tc = trackCode legado)
export async function dbListLeadMeta(env) {
  const d = await db(env); if (!d) return null;
  try {
    const r = await d.prepare(`SELECT sid, name AS n, phone AS p, email AS e, step AS st, status AS s, total AS tt, updated_at AS u, created_at AS c, order_hash AS h,
      utm_source AS us, utm_campaign AS uc, receipts AS r, gateway AS g, gw_fails AS gf, pix_expires AS x, device AS d, items AS k,
      COALESCE(json_extract(data, '$.pixAt'), (SELECT json_extract(e.value, '$.t') FROM json_each(data, '$.events') e WHERE json_extract(e.value, '$.k') = 'pix_generated' LIMIT 1)) AS pg,
      json_extract(data, '$.pixCopiedAt') AS pc, json_extract(data, '$.pixCopies') AS pcn,
      CASE WHEN status = 'paid' THEN COALESCE(json_extract(data, '$.paidAt'), (SELECT json_extract(e.value, '$.t') FROM json_each(data, '$.events') e WHERE json_extract(e.value, '$.k') = 'paid' LIMIT 1)) END AS pd,
      json_extract(data, '$.shipStage') AS ss,
      json_extract(data, '$.trackCode') AS tc,
      json_extract(data, '$.trackLast') AS tk, json_extract(data, '$.trackCount') AS tn,
      json_extract(data, '$.address.city') AS ct, json_extract(data, '$.address.state') AS uf, json_extract(data, '$.shipping.name') AS sn,
      json_extract(data, '$.shipHistory[#-1].at') AS sa
      FROM ce_leads ORDER BY updated_at DESC LIMIT 200000`).all();
    return r.results || [];
  } catch (e) { console.error('D1 listLeads:', e.message); return null; }
}

// Mudanças de etapa de envio dos pedidos pagos (lead.shipHistory), mais recentes primeiro. Alimenta "Histórico de atualizações" do painel.
export async function dbShipLog(env, limit = 300) {
  const d = await db(env); if (!d) return null;
  try {
    const r = await d.prepare(`SELECT sid, name, order_hash AS h, data FROM ce_leads
      WHERE status = 'paid' AND json_extract(data, '$.shipHistory') IS NOT NULL ORDER BY updated_at DESC LIMIT 400`).all();
    const out = [];
    for (const row of (r.results || [])) {
      let l = {}; try { l = JSON.parse(row.data); } catch (e) { continue; }
      for (const x of (Array.isArray(l.shipHistory) ? l.shipHistory : [])) {
        out.push({ at: x.at || '', sid: row.sid, ref: String(row.h || row.sid || '').replace(/^[a-z]{2}_/, '').slice(-8).toUpperCase(), name: row.name || (l.customer && l.customer.name) || '',
          stage: x.stage, label: x.label || x.stage, place: x.place || '', note: x.note || '', auto: x.note === 'Atualização automática' });
      }
    }
    out.sort((a, b) => String(b.at).localeCompare(String(a.at)));
    return out.slice(0, limit);
  } catch (e) { console.error('D1 shipLog:', e.message); return null; }
}
export async function dbCounts(env) {
  const d = await db(env); if (!d) return null;
  try {
    const q = async t => (await d.prepare(`SELECT COUNT(*) AS n FROM ce_${t}`).first()).n;
    return { leads: await q('leads'), kv: await q('kv'), receipts: await q('receipts') };
  } catch (e) { return null; }
}

export async function dbSaveReceipt(env, meta, b64) {
  const d = await db(env); if (!d) return false;
  const parts = []; for (let i = 0; i < b64.length; i += CHUNK) parts.push(b64.slice(i, i + CHUNK));
  try {
    await d.batch([
      d.prepare('DELETE FROM ce_receipt_chunks WHERE rid = ?1').bind(meta.id),
      d.prepare('INSERT OR REPLACE INTO ce_receipts (id, hash, type, size, at, name, email, phone, amount, note, chunks) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)')
        .bind(meta.id, meta.hash, meta.type, meta.size || 0, meta.at, meta.name || '', meta.email || '', meta.phone || '', meta.amount || 0, meta.note || '', parts.length),
      ...parts.map((p, i) => d.prepare('INSERT INTO ce_receipt_chunks (rid, seq, data) VALUES (?1, ?2, ?3)').bind(meta.id, i, p))
    ]);
    return true;
  } catch (e) { console.error('D1 saveReceipt:', e.message); return false; }
}
export async function dbReceiptsFor(env, hash) {
  const d = await db(env); if (!d || !hash) return [];
  try {
    const r = await d.prepare('SELECT id AS key, hash, type, size, at, name, email, phone, amount, note FROM ce_receipts WHERE hash = ?1 ORDER BY at DESC').bind(hash).all();
    return r.results || [];
  } catch (e) { return []; }
}
export async function dbHasReceipt(env, id) {
  const d = await db(env); if (!d) return false;
  try { return !!(await d.prepare('SELECT 1 AS x FROM ce_receipts WHERE id = ?1').bind(id).first()); } catch (e) { return false; }
}
export async function dbReceiptFile(env, id) {
  const d = await db(env); if (!d) return null;
  try {
    const m = await d.prepare('SELECT type, size, at, note FROM ce_receipts WHERE id = ?1').bind(id).first();
    if (!m) return null;
    const r = await d.prepare('SELECT data FROM ce_receipt_chunks WHERE rid = ?1 ORDER BY seq').bind(id).all();
    return { ...m, b64: (r.results || []).map(x => x.data).join('') };
  } catch (e) { console.error('D1 receiptFile:', e.message); return null; }
}
