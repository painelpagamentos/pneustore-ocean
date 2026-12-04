// Pneustore na DigitalOcean: roda o MESMO código do Worker (worker.js + server/*) num servidor Node.
// Troca só o que era da Cloudflare: D1 -> SQLite (node:sqlite), ASSETS -> pasta dist/, Rate Limiting -> memória, cron -> setInterval.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import worker from '../worker.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'storage'); // no App Platform/Droplet: aponte para um volume
const PORT = Number(process.env.PORT || 8080);
fs.mkdirSync(DATA_DIR, { recursive: true });

// ---------- D1 -> SQLite ----------
const sqlite = new DatabaseSync(path.join(DATA_DIR, 'pneustore.db'));
sqlite.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;');
const norm = v => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v);
class Stmt {
  constructor(sql, args = []) { this.sql = sql; this.args = args; }
  bind(...a) { return new Stmt(this.sql, a.map(norm)); }
  _s() { return sqlite.prepare(this.sql); }
  async first(col) { const r = this._s().get(...this.args); if (!r) return null; return col ? r[col] : { ...r }; }
  async all() { const rows = this._s().all(...this.args).map(r => ({ ...r })); return { results: rows, success: true, meta: {} }; }
  async raw() { return this._s().all(...this.args).map(r => Object.values(r)); }
  async run() { const r = this._s().run(...this.args); return { success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; }
}
const DB = {
  prepare: sql => new Stmt(sql),
  async exec(sql) { sqlite.exec(sql); return { count: 1 }; },
  async batch(stmts) {
    const out = [];
    sqlite.exec('BEGIN');
    try {
      for (const s of stmts) {
        const q = s._s();
        if (/^\s*(select|with|pragma)/i.test(s.sql)) out.push({ results: q.all(...s.args).map(r => ({ ...r })), success: true, meta: {} });
        else { const r = q.run(...s.args); out.push({ results: [], success: true, meta: { changes: Number(r.changes) } }); }
      }
      sqlite.exec('COMMIT');
    } catch (e) { try { sqlite.exec('ROLLBACK'); } catch (_) { /* já desfeito */ } throw e; }
    return out;
  }
};

// ---------- Rate Limiting (memória, janela de 60 s) ----------
const limiter = (limit, period = 60) => {
  const hits = new Map();
  setInterval(() => { const t = Date.now(); for (const [k, v] of hits) if (t - v.t > period * 1000) hits.delete(k); }, 60000).unref();
  return { async limit({ key }) { const t = Date.now(); let v = hits.get(key); if (!v || t - v.t > period * 1000) { v = { t, n: 0 }; hits.set(key, v); } v.n++; return { success: v.n <= limit }; } };
};

// ---------- ASSETS -> dist/ ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.xml': 'application/xml; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.webmanifest': 'application/manifest+json', '.mp4': 'video/mp4' };
const rules = (file, parse) => { try { return parse(fs.readFileSync(path.join(DIST, file), 'utf8')); } catch (e) { return []; } };
const globRe = g => new RegExp('^' + g.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '(.*)') + '$');
const redirects = rules('_redirects', t => t.split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#')).map(l => { const [from, to, st] = l.split(/\s+/); return { re: globRe(from), to, status: Number(st) || 302 }; }));
const headerRules = rules('_headers', t => { const out = []; let cur = null; for (const raw of t.split(/\r?\n/)) { if (!raw.trim() || raw.trim().startsWith('#')) continue; if (/^\S/.test(raw)) { cur = { re: globRe(raw.trim()), h: [] }; out.push(cur); } else if (cur) { const i = raw.indexOf(':'); if (i > 0) cur.h.push([raw.slice(0, i).trim(), raw.slice(i + 1).trim()]); } } return out; });
const isFile = p => { try { return fs.statSync(p).isFile(); } catch (e) { return false; } };
const safe = rel => { const p = path.join(DIST, decodeURIComponent(rel)); return p.startsWith(DIST + path.sep) || p === DIST ? p : null; };

function withHeaders(res, pathname) {
  for (const r of headerRules) if (r.re.test(pathname)) for (const [k, v] of r.h) { if (k.toLowerCase() === 'cache-control' || !res.headers.has(k)) res.headers.set(k, v); }
  return res;
}
function sendFile(file, pathname, status = 200) {
  const ext = path.extname(file).toLowerCase();
  const res = new Response(fs.readFileSync(file), { status, headers: { 'content-type': MIME[ext] || 'application/octet-stream' } });
  return withHeaders(res, pathname);
}
async function assetFetch(input) {
  const url = new URL(typeof input === 'string' ? input : input.url);
  let pn = url.pathname;
  for (const r of redirects) { const m = r.re.exec(pn); if (m) { let to = r.to.replace(/:splat/g, m[1] || ''); return new Response(null, { status: r.status, headers: { location: to + url.search } }); } }
  let p;
  try { p = safe(pn); } catch (e) { p = null; }
  if (p) {
    if (isFile(p)) return sendFile(p, pn);
    if (isFile(p + '.html')) return sendFile(p + '.html', pn);                       // /carrinho -> carrinho.html
    if (isFile(path.join(p, 'index.html'))) {                                         // pasta: força a barra no fim
      if (!pn.endsWith('/')) return new Response(null, { status: 308, headers: { location: pn + '/' + url.search } });
      return sendFile(path.join(p, 'index.html'), pn);
    }
    if (pn.endsWith('/') && pn.length > 1) { const q = safe(pn.slice(0, -1) + '.html'); if (q && isFile(q)) return new Response(null, { status: 308, headers: { location: pn.slice(0, -1) + url.search } }); }
  }
  const nf = path.join(DIST, '404.html');
  return isFile(nf) ? sendFile(nf, pn, 404) : new Response('Não encontrado', { status: 404 });
}

// ---------- ambiente ----------
const env = { ...process.env, DB, ASSETS: { fetch: assetFetch }, RL_PAGE: limiter(120), RL_BOT: limiter(600), RL_API: limiter(30), RL_LOGIN: limiter(5) };
const ctx = () => { const jobs = []; return { jobs, waitUntil: p => { jobs.push(Promise.resolve(p).catch(e => console.error('waitUntil:', e && e.message))); }, passThroughOnException() {} }; };

// ---------- HTTP ----------
const TRUST = process.env.TRUST_PROXY !== '0'; // atrás do App Platform / Nginx / Cloudflare
function clientIp(req) {
  if (!TRUST) return req.socket.remoteAddress || '';
  const h = req.headers;
  return String(h['cf-connecting-ip'] || h['do-connecting-ip'] || (h['x-forwarded-for'] || '').split(',')[0] || req.socket.remoteAddress || '').trim().replace(/^::ffff:/, '');
}
const server = http.createServer(async (req, res) => {
  try {
    const proto = TRUST && req.headers['x-forwarded-proto'] ? String(req.headers['x-forwarded-proto']).split(',')[0] : 'http';
    const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost';
    const url = `${proto}://${host}${req.url}`;
    if (req.url === '/healthz') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('ok'); }
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
    headers.set('cf-connecting-ip', clientIp(req));
    if (!headers.has('cf-ipcountry') && headers.get('x-country')) headers.set('cf-ipcountry', headers.get('x-country'));
    const hasBody = !['GET', 'HEAD'].includes(req.method);
    const request = new Request(url, { method: req.method, headers, body: hasBody ? req : undefined, duplex: hasBody ? 'half' : undefined });
    const c = ctx();
    const response = await worker.fetch(request, env, c);
    const out = {}; const cookies = response.headers.getSetCookie ? response.headers.getSetCookie() : [];
    response.headers.forEach((v, k) => { if (k !== 'set-cookie') out[k] = v; });
    if (cookies.length) out['set-cookie'] = cookies;
    delete out['content-encoding'];
    res.writeHead(response.status, out);
    if (req.method === 'HEAD' || !response.body) return res.end();
    const buf = Buffer.from(await response.arrayBuffer());
    res.end(buf);
  } catch (e) {
    console.error('erro:', e && e.stack || e);
    if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Erro interno.');
  }
});
server.keepAliveTimeout = 65000;
server.listen(PORT, '0.0.0.0', () => console.log(`Pneustore no ar na porta ${PORT} · banco: ${path.join(DATA_DIR, 'pneustore.db')}`));

// ---------- cron (era "*/10 * * * *" do Cloudflare) ----------
let running = false;
const tick = async () => {
  if (running) return; running = true;
  try { const c = ctx(); await worker.scheduled({ cron: '*/10 * * * *' }, env, c); await Promise.all(c.jobs); } catch (e) { console.error('cron:', e && e.message); }
  running = false;
};
if (process.env.CRON_OFF !== '1') { setTimeout(tick, 30000).unref(); setInterval(tick, 10 * 60 * 1000).unref(); }

for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { server.close(() => { try { sqlite.close(); } catch (e) { /* fecha */ } process.exit(0); }); setTimeout(() => process.exit(0), 5000).unref(); });
