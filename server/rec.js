import { isSidClosed } from './block.js';
import { kvGet, kvPut } from './db.js';

// Gravação das sessões dos clientes (rrweb) e auditoria do dia do checkout.
//
// Navegador (/assets/rec/rec.js): grava a página com rrweb, com TODOS os campos digitados mascarados
// (nome, CPF, telefone, endereço viram ****), e envia em lotes a cada poucos segundos para POST /api/rec.
// A sessão usa o mesmo id do checkout (mdn_sid), então a gravação aparece junto do cliente no /admin.
//
// Banco D1 (binding DB), tabelas próprias:
//   ce_rec_sessions  uma linha por cliente (sid): início, última atividade, página atual, aparelho
//   ce_rec_chunks    lotes de eventos rrweb, comprimidos (gzip)
//   ce_rec_marks     erros e marcações (erro de JS, campo inválido, erro ao gerar o Pix) para a auditoria
// As gravações são apagadas depois de REC_DAYS dias (padrão 7) e as marcações depois de 60 dias (cron).
//
// Variáveis (opcionais): REC_DISABLED=1 (para de gravar)  REC_DAYS=7

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS ce_rec_sessions (
     sid TEXT PRIMARY KEY, started INTEGER NOT NULL, updated INTEGER NOT NULL, url TEXT, title TEXT, pv TEXT,
     pages INTEGER NOT NULL DEFAULT 1, chunks INTEGER NOT NULL DEFAULT 0, bytes INTEGER NOT NULL DEFAULT 0,
     checkout INTEGER NOT NULL DEFAULT 0, device TEXT, city TEXT, src TEXT
   )`,
  'CREATE INDEX IF NOT EXISTS ce_ce_rec_sessions_updated ON ce_rec_sessions (updated)',
  `CREATE TABLE IF NOT EXISTS ce_rec_chunks (
     id INTEGER PRIMARY KEY AUTOINCREMENT, sid TEXT NOT NULL, t INTEGER NOT NULL, n INTEGER NOT NULL, data BLOB NOT NULL
   )`,
  'CREATE INDEX IF NOT EXISTS ce_rec_chunks_sid ON ce_rec_chunks (sid, id)',
  'CREATE INDEX IF NOT EXISTS ce_rec_chunks_t ON ce_rec_chunks (t)',
  `CREATE TABLE IF NOT EXISTS ce_rec_marks (
     id INTEGER PRIMARY KEY AUTOINCREMENT, sid TEXT NOT NULL, t INTEGER NOT NULL, k TEXT NOT NULL, x TEXT, url TEXT
   )`,
  'CREATE INDEX IF NOT EXISTS ce_rec_marks_t ON ce_rec_marks (t)'
];

const MAX_BODY = 1500000;          // por envio (comprimido)
const MAX_SESSION_BYTES = 40e6;    // teto por cliente, contra abuso
const MAX_SESSION_CHUNKS = 3000;
const LIVE_MS = 90 * 1000;         // "ao vivo" = enviou algo nos últimos 90 s (aba em segundo plano manda sinal só a cada ~60 s)
const MARK_KINDS = { js_error: 1, field_error: 1, pay_error: 1, receipt_error: 1, cep_error: 1, slow: 1, rage_click: 1, mark: 1 };

// ------------------------------------------------------------ configuração (painel: Entrega, gravação e uso)
const CFG_KEY = 'cfg:rec';
export const REC_MODES = ['all', 'checkout', 'off'];
let cfgCache = null;
export async function recConfig(env) {
  if (cfgCache && Date.now() - cfgCache.at < 60000) return cfgCache.cfg;
  let saved = null;
  try { saved = await kvGet(env, CFG_KEY); } catch (e) {}
  const envOff = env.REC_DISABLED === '1' || env.REC_DISABLED === 'true';
  const days = Number(saved && saved.days) || (Number(env.REC_DAYS) > 0 ? Number(env.REC_DAYS) : 7);
  const migrate = !envOff && saved && saved.v !== 3 && saved.mode === 'checkout';
  const mode = envOff ? 'off' : migrate ? 'all' : REC_MODES.includes(saved && saved.mode) ? saved.mode : 'all'; // padrão: o site inteiro (pessoas ao vivo e gravações de todas as páginas)
  const cfg = { mode, days: Math.min(30, Math.max(1, days)), envOff };
  cfgCache = { at: Date.now(), cfg };
  if (migrate) { try { await persistCfg(env, { mode: 'all', days: cfg.days, v: 3 }); } catch (e) {} }
  return cfg;
}
async function persistCfg(env, v) { await kvPut(env, CFG_KEY, v); }
export async function recSaveConfig(env, body) {
  const cur = await recConfig(env);
  const mode = REC_MODES.includes(body.recMode) ? body.recMode : cur.mode;
  const days = Math.min(30, Math.max(1, Number(body.recDays) || cur.days));
  await persistCfg(env, { mode, days, v: 3 });
  cfgCache = null;
}
export async function recUsage(env) {
  if (!env.DB) return { sessions: 0, bytes: 0 };
  await ensureRecSchema(env.DB);
  const r = await env.DB.prepare('SELECT COUNT(*) AS sessions, COALESCE(SUM(bytes), 0) AS bytes FROM ce_rec_sessions').first();
  return { sessions: r.sessions, bytes: r.bytes };
}
// Limpa SÓ as gravações (nunca pedidos). Em lotes pequenos: apagar GBs de uma vez sobrecarrega o D1 e derruba o checkout.
// Cada chamada apaga até ~6.000 lotes e devolve quantos faltam; o painel/quem chamou repete até zerar.
export async function recPurge(env) {
  if (!env.DB) return { left: 0 };
  await ensureRecSchema(env.DB);
  for (let i = 0; i < 20; i++) {
    const r = await env.DB.prepare('DELETE FROM ce_rec_chunks WHERE id IN (SELECT id FROM ce_rec_chunks ORDER BY id LIMIT 300)').run();
    if (!r.meta || !r.meta.changes) break;
  }
  const left = (await env.DB.prepare('SELECT COUNT(*) AS n FROM ce_rec_chunks').first()).n;
  if (!left) await env.DB.prepare('DELETE FROM ce_rec_sessions').run();
  return { left };
}
// erros de hoje (JS, campo, Pix, comprovante) para o painel; dia no horário de Brasília
export async function recErrorsToday(env) {
  if (!env.DB) return 0;
  try {
    await ensureRecSchema(env.DB);
    const b = new Date(Date.now() - 3 * 36e5); const from = Date.UTC(b.getUTCFullYear(), b.getUTCMonth(), b.getUTCDate(), 3);
    const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM ce_rec_marks WHERE t >= ?1 AND k IN ('js_error', 'pay_error', 'receipt_error')").bind(from).first();
    return r.n || 0;
  } catch (e) { return 0; }
}

const validSid = s => /^[a-f0-9]{16,64}$/.test(String(s || ''));
const clip = (s, n) => String(s == null ? '' : s).slice(0, n);
const H = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' };
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: H });

let schemaReady = null;
export function ensureRecSchema(db) {
  if (!schemaReady) schemaReady = db.batch(SCHEMA.map(s => db.prepare(s))).then(async () => { try { await db.prepare('ALTER TABLE ce_rec_sessions ADD COLUMN watch_until INTEGER DEFAULT 0').run(); } catch (e) { /* coluna já existe */ } }).catch(err => { schemaReady = null; throw err; });
  return schemaReady;
}

async function gunzip(buf) {
  return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
}
async function gzip(text) {
  return new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
}

// ------------------------------------------------------------ POST /api/rec (navegador)
export async function recIngest(request, env) {
  const off = () => new Response(null, { status: 204, headers: { 'x-rec': 'off' } });
  if (!env.DB) return off();
  const cfg = await recConfig(env);
  if (cfg.mode === 'off') return off();
  const len = Number(request.headers.get('content-length') || 0);
  if (len > MAX_BODY) return new Response(null, { status: 413 });
  const raw = await request.arrayBuffer();
  if (raw.byteLength > MAX_BODY) return new Response(null, { status: 413 });

  let b;
  try {
    const enc = new URL(request.url).searchParams.get('enc');
    b = JSON.parse(enc === 'gzip' ? await gunzip(raw) : new TextDecoder().decode(raw));
  } catch (e) { return new Response(null, { status: 400 }); }
  if (!b || !validSid(b.sid)) return new Response(null, { status: 400 });
  if (await isSidClosed(env, b.sid)) return off(); // fechada pelo X do Ao vivo

  const db = env.DB;
  await ensureRecSchema(db);
  if (Math.random() < 0.05) recCleanup(env).catch(() => {}); // sem cron nesta loja: limpa as gravações antigas de vez em quando
  const now = Date.now();
  const url = clip(b.u, 300), pv = clip(b.pv, 40);
  const events = Array.isArray(b.ev) ? b.ev : [];
  const isCheckout = /^\/(checkout|pedido\/|obrigado)/.test(url) ? 1 : 0;
  if (cfg.mode === 'checkout' && !/^\/(cart|checkout|pedido\/|obrigado)/.test(url)) return new Response(null, { status: 204 }); // só carrinho e checkout
  const cf = request.cf || {};
  const ua = request.headers.get('user-agent') || '';
  const device = /mobile|android|iphone|ipad/i.test(ua) ? 'celular' : 'computador';
  const src = clip(b.src, 60);
  const data = events.length ? await gzip(JSON.stringify(events)) : null;

  const s = await db.prepare(
    `INSERT INTO ce_rec_sessions (sid, started, updated, url, title, pv, pages, chunks, bytes, checkout, device, city, src)
     VALUES (?1, ?2, ?2, ?3, ?4, ?5, 1, 0, 0, ?6, ?7, ?8, ?9)
     ON CONFLICT(sid) DO UPDATE SET updated = excluded.updated, url = excluded.url, title = excluded.title,
       pages = ce_rec_sessions.pages + (CASE WHEN ce_rec_sessions.pv = excluded.pv THEN 0 ELSE 1 END), pv = excluded.pv,
       checkout = MAX(ce_rec_sessions.checkout, excluded.checkout), device = excluded.device, city = COALESCE(excluded.city, ce_rec_sessions.city),
       src = COALESCE(NULLIF(ce_rec_sessions.src, ''), excluded.src)
     RETURNING chunks, bytes, watch_until`
  ).bind(b.sid, now, url, clip(b.ti, 160), pv, isCheckout, device, cf.city || null, src).first();

  const stmts = [];
  if (data && s && s.chunks < MAX_SESSION_CHUNKS && s.bytes < MAX_SESSION_BYTES) {
    stmts.push(db.prepare('INSERT INTO ce_rec_chunks (sid, t, n, data) VALUES (?1, ?2, ?3, ?4)').bind(b.sid, now, events.length, data));
    stmts.push(db.prepare('UPDATE ce_rec_sessions SET chunks = chunks + 1, bytes = bytes + ?2 WHERE sid = ?1').bind(b.sid, data.byteLength));
  }
  const marks = (Array.isArray(b.mk) ? b.mk : []).filter(m => m && MARK_KINDS[m.k]).slice(0, 20);
  for (const m of marks) {
    const t = Number(m.t) > now - 36e5 && Number(m.t) <= now + 6e4 ? Number(m.t) : now;
    stmts.push(db.prepare('INSERT INTO ce_rec_marks (sid, t, k, x, url) VALUES (?1, ?2, ?3, ?4, ?5)').bind(b.sid, t, m.k, clip(m.x, 300), clip(m.u || url, 300)));
  }
  if (stmts.length) await db.batch(stmts);
  return new Response(null, { status: 204, headers: s && s.watch_until > now ? { 'x-watch': '1' } : {} });
}

// ------------------------------------------------------------ limpeza (cron)
export async function recCleanup(env) {
  if (!env.DB) return;
  await ensureRecSchema(env.DB);
  const days = (await recConfig(env)).days;
  const cut = Date.now() - days * 864e5;
  // gravação que passa de 15 minutos é apagada sozinha
  await env.DB.batch([
    env.DB.prepare("DELETE FROM ce_rec_chunks WHERE sid IN (SELECT sid FROM ce_rec_sessions WHERE updated - started > 900000)"),
    env.DB.prepare("DELETE FROM ce_rec_marks WHERE sid IN (SELECT sid FROM ce_rec_sessions WHERE updated - started > 900000)"),
    env.DB.prepare("DELETE FROM ce_rec_sessions WHERE updated - started > 900000"),
    env.DB.prepare('DELETE FROM ce_rec_chunks WHERE t < ?1').bind(cut),
    env.DB.prepare('DELETE FROM ce_rec_sessions WHERE updated < ?1').bind(cut),
    env.DB.prepare('DELETE FROM ce_rec_marks WHERE t < ?1').bind(Date.now() - 60 * 864e5)
  ]);
}

// ------------------------------------------------------------ /velocidade/api/rec/*
const LEAD_COLS = 'l.name AS name, l.phone AS phone, l.step AS step, l.status AS status, l.total AS total';

export async function recSessions(env, url) {
  if (!env.DB) return json({ ok: false, error: 'Banco D1 não configurado' }, 503);
  await ensureRecSchema(env.DB);
  const now = Date.now();
  const day = url.searchParams.get('day');
  const onlyCk = url.searchParams.get('checkout') === '1';
  const one = url.searchParams.get('sid');
  if (one) {
    if (!validSid(one)) return json({ ok: true, rows: [] });
    const s = await env.DB.prepare('SELECT sid, updated FROM ce_rec_sessions WHERE sid = ?1').bind(one).first();
    return json({ ok: true, now, rows: s ? [s] : [] });
  }
  let from = now - LIVE_MS, to = now + 6e4, dayMode = false;
  if (day && /^\d{4}-\d{2}-\d{2}$/.test(day)) { ({ from, to } = dayBounds(day)); dayMode = true; }
  else if (url.searchParams.get('live') !== '1') { from = now - 864e5; dayMode = true; }
  if (url.searchParams.get('watch') === '1') { try { await env.DB.prepare('UPDATE ce_rec_sessions SET watch_until = ?1 WHERE updated >= ?2').bind(now + 20000, now - LIVE_MS).run(); } catch (e) {} }
  const chunkCond = dayMode ? 'AND s.chunks > 0' : '';
  const r = await env.DB.prepare(
    `SELECT s.sid, s.started, s.updated, s.url, s.title, s.pages, s.chunks, s.bytes, s.checkout, s.device, s.city, s.src, ${LEAD_COLS}
     FROM ce_rec_sessions s LEFT JOIN ce_leads l ON l.sid = s.sid
     WHERE s.updated >= ?1 AND s.updated < ?2 ${onlyCk ? 'AND s.checkout = 1' : ''} ${chunkCond}
     ORDER BY s.updated DESC LIMIT 300`
  ).bind(from, to).all().catch(async err => {
    // tabela de clientes ainda não existe (loja nova): lista sem os dados do cliente
    if (!/no such table: ce_leads/.test(err.message)) throw err;
    return env.DB.prepare(`SELECT * FROM ce_rec_sessions WHERE updated >= ?1 AND updated < ?2 ${dayMode ? 'AND chunks > 0' : ''} ORDER BY updated DESC LIMIT 300`).bind(from, to).all();
  });
  const rows = (r.results || []).map(x => ({ ...x, live: now - x.updated < LIVE_MS }));
  return json({ ok: true, now, rows });
}

// Eventos da gravação a partir de um id (o painel chama em sequência; "ao vivo" repete a cada 2 s)
export async function recEvents(env, sid, after) {
  if (!env.DB || !validSid(sid)) return json({ ok: false }, 404);
  await ensureRecSchema(env.DB);
  const r = await env.DB.prepare('SELECT id, data FROM ce_rec_chunks WHERE sid = ?1 AND id > ?2 ORDER BY id LIMIT 30').bind(sid, Number(after) || 0).all();
  const rows = r.results || [];
  const parts = [];
  for (const x of rows) {
    try {
      const t = await gunzip(x.data instanceof ArrayBuffer ? x.data : new Uint8Array(x.data));
      const inner = t.trim().slice(1, -1).trim(); // tira os [ ] do array, para juntar sem reprocessar
      if (inner) parts.push(inner);
    } catch (e) { console.error('rec chunk', x.id, e.message); }
  }
  const last = rows.length ? rows[rows.length - 1].id : Number(after) || 0;
  const s = await env.DB.prepare('SELECT updated FROM ce_rec_sessions WHERE sid = ?1').bind(sid).first();
  const live = !!(s && Date.now() - s.updated < LIVE_MS);
  return new Response(`{"ok":true,"last":${last},"more":${rows.length === 30},"live":${live},"events":[${parts.join(',')}]}`, { headers: H });
}

export async function recMarksOf(env, sid) {
  if (!env.DB || !validSid(sid)) return [];
  await ensureRecSchema(env.DB);
  const r = await env.DB.prepare('SELECT t, k, x, url FROM ce_rec_marks WHERE sid = ?1 ORDER BY t DESC LIMIT 50').bind(sid).all();
  return r.results || [];
}

export async function recDelete(env, sid) {
  if (!env.DB || !validSid(sid)) return json({ ok: false }, 404);
  await ensureRecSchema(env.DB);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM ce_rec_chunks WHERE sid = ?1').bind(sid),
    env.DB.prepare('DELETE FROM ce_rec_sessions WHERE sid = ?1').bind(sid)
  ]);
  return json({ ok: true });
}

// ------------------------------------------------------------ auditoria do dia
// Dia no horário de Brasília (UTC-3, sem horário de verão desde 2019)
export function dayBounds(day) {
  const [y, m, d] = day.split('-').map(Number);
  const from = Date.UTC(y, m - 1, d, 3);
  return { from, to: from + 864e5 };
}
export function todaySP() {
  return new Date(Date.now() - 3 * 36e5).toISOString().slice(0, 10);
}

// Etapas do funil (eventos do lead em leads.js / pay.js)
const STAGES = [
  { k: 'view', label: 'Abriu o checkout', ev: ['checkout_view', 'partial'] },
  { k: 'identified', label: 'Concluiu a identificação', ev: ['identified'] },
  { k: 'address', label: 'Concluiu a entrega', ev: ['address'] },
  { k: 'payment', label: 'Chegou no pagamento', ev: ['payment_view'] },
  { k: 'pix', label: 'Gerou o Pix', ev: ['pix_generated'] },
  { k: 'paid', label: 'Pagou', ev: ['paid'] }
];
const STEP_TO_STAGE = [0, 1, 2, 4, 5]; // lead.step -> índice em STAGES (fallback para leads sem eventos)

const median = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const i = Math.floor(s.length / 2); return s.length % 2 ? s[i] : Math.round((s[i - 1] + s[i]) / 2); };

export async function auditDay(env, day) {
  if (!env.DB) return json({ ok: false, error: 'Banco D1 não configurado' }, 503);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day || '')) day = todaySP();
  await ensureRecSchema(env.DB);
  const { from, to } = dayBounds(day);
  const fromIso = new Date(from).toISOString(), toIso = new Date(to).toISOString();
  const db = env.DB;

  // clientes com alguma atividade no dia (1 consulta)
  const leadsQ = await db.prepare(
    `SELECT data AS value FROM ce_leads WHERE json_extract(data, '$.updatedAt') >= ?1 AND json_extract(data, '$.createdAt') < ?2`
  ).bind(fromIso, toIso).all().catch(() => ({ results: [] }));
  const leads = (leadsQ.results || []).map(r => { try { return JSON.parse(r.value); } catch (e) { return null; } }).filter(Boolean);

  const reached = STAGES.map(() => 0);
  const exitAt = STAGES.map(() => 0);
  const exitList = STAGES.map(() => []);
  const times = STAGES.map(() => []);           // ms entre a etapa anterior e esta
  const gwErrors = {}, gwFails = {};
  const paidOrders = [];
  let paidValue = 0, pixValue = 0, pixExpired = 0, pixWaiting = 0, failed = 0, recoveries = 0, recovered = 0;
  const hours = Array.from({ length: 24 }, () => ({ open: 0, pix: 0, paid: 0 }));
  const hourOf = iso => new Date(new Date(iso).getTime() - 3 * 36e5).getUTCHours();
  const inDay = e => e.t >= fromIso && e.t < toIso;

  for (const l of leads) {
    const evs = (l.events || []).filter(inDay);
    if (!evs.length) continue;
    const first = {};
    for (const e of evs) if (!first[e.k]) first[e.k] = e.t;
    let top = -1;
    const at = STAGES.map(st => { const ts = st.ev.map(k => first[k]).filter(Boolean).sort()[0]; return ts || null; });
    at.forEach((t, i) => { if (t) top = Math.max(top, i); });
    // eventos antigos podem ter sido cortados (máx. 80): completa com a etapa salva no lead
    if (l.status === 'paid' && first.paid) top = 5;
    else if (top < 0 && l.step != null) top = STEP_TO_STAGE[l.step] || 0;
    if (top < 0) continue;
    for (let i = 0; i <= top; i++) reached[i]++;
    for (let i = 1; i <= top; i++) if (at[i] && at[i - 1]) { const d = new Date(at[i]) - new Date(at[i - 1]); if (d >= 0 && d < 6 * 36e5) times[i].push(d); }
    if (at[0]) hours[hourOf(at[0])].open++;
    if (at[4]) { hours[hourOf(at[4])].pix++; pixValue += l.total || 0; }
    if (top === 5) {
      paidValue += l.total || 0;
      if (at[5]) hours[hourOf(at[5])].paid++;
      if (l.orderHash) paidOrders.push({ hash: l.orderHash, sid: l.sid, name: (l.customer || {}).name || '', total: l.total || 0 });
    } else {
      exitAt[top]++;
      exitList[top].push({ sid: l.sid, name: (l.customer || {}).name || '', phone: (l.customer || {}).phone || '', total: l.total || 0, at: l.updatedAt, gateway: l.gateway || '' });
      if (l.status === 'pix') { if (l.pixExpiresAt && Date.now() > new Date(l.pixExpiresAt).getTime()) pixExpired++; else pixWaiting++; }
      if (l.status === 'failed') failed++;
    }
    for (const e of evs) {
      if (e.k === 'gateway_error') {
        const g = (String(e.x).match(/^(.+?) não gerou/) || [])[1] || 'Gateway';
        gwFails[g] = (gwFails[g] || 0) + 1;
        const msg = String(e.x).replace(/^.+?: /, '').slice(0, 120);
        const key = g + ' · ' + msg; gwErrors[key] = (gwErrors[key] || 0) + 1;
      }
      if (e.k === 'recovery_sent') recoveries++;
      if (e.k === 'recovery_click' && top === 5) recovered++;
    }
  }

  const missingUtm = [];

  // erros e marcações do navegador + visitas gravadas
  const [marksQ, sessQ] = await db.batch([
    db.prepare('SELECT k, x, url, COUNT(*) AS n, COUNT(DISTINCT sid) AS people, MAX(sid) AS sid FROM ce_rec_marks WHERE t >= ?1 AND t < ?2 GROUP BY k, x ORDER BY n DESC LIMIT 40').bind(from, to),
    db.prepare('SELECT COUNT(*) AS visits, SUM(checkout) AS checkout, SUM(CASE WHEN device = \'celular\' THEN 1 ELSE 0 END) AS mobile, SUM(pages) AS pages FROM ce_rec_sessions WHERE updated >= ?1 AND started < ?2').bind(from, to)
  ]);
  const marks = marksQ.results || [];
  const sess = (sessQ.results || [])[0] || {};

  // funil com perda por etapa
  const funnel = STAGES.map((st, i) => ({
    k: st.k, label: st.label, n: reached[i],
    pctOfStart: reached[0] ? Math.round(reached[i] / reached[0] * 1000) / 10 : 0,
    pctOfPrev: i && reached[i - 1] ? Math.round(reached[i] / reached[i - 1] * 1000) / 10 : null,
    exits: exitAt[i], medianMs: median(times[i]),
    people: exitList[i].sort((a, b) => (b.total || 0) - (a.total || 0)).slice(0, 30)
  }));

  // conclusões automáticas
  const alerts = [];
  const add = (level, text) => alerts.push({ level, text });
  const worst = funnel.slice(0, 5).map((f, i) => ({ ...f, i, rate: reached[i] ? exitAt[i] / reached[i] : 0 })).filter(f => f.n >= 3).sort((a, b) => b.exits - a.exits)[0];
  if (worst && worst.exits) add('warn', `Maior saída: "${worst.label}" — ${worst.exits} cliente(s) pararam aí (${Math.round(worst.rate * 100)}% de quem chegou nessa etapa).`);
  for (const [g, n] of Object.entries(gwFails)) add(n >= 3 ? 'error' : 'warn', `${g} falhou ao gerar o Pix ${n} vez(es).`);
  if (reached[4] >= 5 && reached[5] / reached[4] < 0.3) add('warn', `Só ${Math.round(reached[5] / reached[4] * 100)}% dos Pix gerados foram pagos.`);
  const js = marks.filter(m => m.k === 'js_error').reduce((a, m) => a + m.n, 0);
  if (js) add(js >= 5 ? 'error' : 'warn', `${js} erro(s) de JavaScript no navegador dos clientes.`);
  const payErr = marks.filter(m => m.k === 'pay_error').reduce((a, m) => a + m.n, 0);
  if (payErr) add('warn', `${payErr} erro(s) mostrados ao cliente ao gerar o Pix.`);
  const topField = marks.filter(m => m.k === 'field_error')[0];
  if (topField && topField.people >= 3) add('info', `Campo que mais trava: "${topField.x}" (${topField.people} clientes).`);
  if (!alerts.some(a => a.level === 'error') && reached[0]) add('ok', 'Nenhuma falha grave encontrada no checkout.');
  if (!reached[0]) add('info', 'Nenhum cliente abriu o checkout neste dia.');

  return json({
    ok: true, day, from, to,
    totals: {
      checkouts: reached[0], pix: reached[4], paid: reached[5], paidValue, pixValue,
      conversion: reached[0] ? Math.round(reached[5] / reached[0] * 1000) / 10 : 0,
      pixConversion: reached[4] ? Math.round(reached[5] / reached[4] * 1000) / 10 : 0,
      pixExpired, pixWaiting, failed, recoveries, recovered,
      visits: sess.visits || 0, visitsCheckout: sess.checkout || 0, visitsMobile: sess.mobile || 0, pageviews: sess.pages || 0
    },
    funnel, alerts, hours,
    gateways: Object.entries(gwErrors).map(([k, n]) => ({ k, n })).sort((a, b) => b.n - a.n),
    marks, missingUtm
  });
}
