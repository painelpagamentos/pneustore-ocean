// ROTA PREMIADA: roleta da home. 2 giros por visitante: o 1º SEMPRE cai em "Não ganhou nada"; o 2º sorteia pelas chances do painel (/velocidade/roleta).
// O servidor decide o resultado (o navegador só anima). Prêmio em % vira um cupom (ex.: 90%OFF) guardado no KV e aplicado em todo o site, no carrinho e no Pix.
import { kvGet, kvPut } from './db.js';

const CFG_KEY = 'cfg:roleta';
// ordem fixa das fatias (no sentido horário, a partir do topo)
export const SLICES = [
  { id: 'd35', label: '35% de desconto', type: 'discount', percent: 35 },
  { id: 'tera', label: 'Volkswagen Tera zero KM', type: 'item' },
  { id: 'none', label: 'Não ganhou nada', type: 'none' },
  { id: 'cg', label: 'Honda CG 160 zero KM', type: 'item' },
  { id: 'd70', label: '70% de desconto', type: 'discount', percent: 70 },
  { id: 'fuel', label: 'Vale combustível de R$ 250', type: 'item' },
  { id: 'd90', label: '90% de desconto', type: 'discount', percent: 90 }
];
const NONE_INDEX = SLICES.findIndex(s => s.type === 'none');
const DEFAULTS = {
  enabled: true,
  validHours: 24, // validade do cupom
  chances: { d35: 100, tera: 0, none: 0, cg: 0, d70: 0, fuel: 0, d90: 0 }, // pesos do 2º giro (qualquer soma: viram porcentagem)
  itemMsg: 'Parabéns! Para resgatar o seu prêmio, fale com a gente pelo WhatsApp.'
};
const J = (o, st, h) => new Response(JSON.stringify(o), { status: st || 200, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...(h || {}) } });
const hex = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => b.toString(16).padStart(2, '0')).join('');
const day = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
const cookieOf = (request, name) => { const m = (request.headers.get('cookie') || '').match(new RegExp('(?:^|;\\s*)' + name + '=([^;]+)')); return m ? decodeURIComponent(m[1]) : ''; };

export async function getRoletaCfg(env) {
  let s = null;
  try { s = await kvGet(env, CFG_KEY); } catch (e) { /* usa o padrão */ }
  s = s && typeof s === 'object' ? s : {};
  const chances = {};
  for (const sl of SLICES) { const v = Number(s.chances && s.chances[sl.id]); chances[sl.id] = Number.isFinite(v) && v >= 0 ? Math.min(100000, v) : DEFAULTS.chances[sl.id]; }
  const vh = Number(s.validHours);
  return {
    enabled: s.enabled === undefined ? DEFAULTS.enabled : !!s.enabled,
    validHours: Number.isFinite(vh) && vh >= 1 && vh <= 720 ? Math.round(vh) : DEFAULTS.validHours,
    chances, itemMsg: String(s.itemMsg || DEFAULTS.itemMsg).slice(0, 300)
  };
}

export async function setRoletaCfg(env, b) {
  const cur = await getRoletaCfg(env), chances = {};
  for (const sl of SLICES) {
    const raw = b && b.chances ? b.chances[sl.id] : cur.chances[sl.id];
    const v = Number(String(raw == null ? '' : raw).replace(',', '.'));
    if (!Number.isFinite(v) || v < 0 || v > 100000) return { error: 'Confira as chances: use números de 0 em diante.' };
    chances[sl.id] = v;
  }
  const vh = Number(b && b.validHours);
  const next = {
    enabled: b && b.enabled !== undefined ? !!b.enabled : cur.enabled,
    validHours: Number.isFinite(vh) && vh >= 1 && vh <= 720 ? Math.round(vh) : cur.validHours,
    chances, itemMsg: b && typeof b.itemMsg === 'string' && b.itemMsg.trim() ? b.itemMsg.trim().slice(0, 300) : cur.itemMsg
  };
  await kvPut(env, CFG_KEY, next);
  return { ok: true, cfg: next };
}

// cupom válido? -> { code, percent, exp } ou null
export async function couponInfo(env, token) {
  const t = String(token || '');
  if (!/^[a-f0-9]{24}$/.test(t)) return null;
  let c = null;
  try { c = await kvGet(env, 'rp:c:' + t); } catch (e) { return null; }
  if (!c || !(c.percent > 0 && c.percent < 100) || !(c.exp > Date.now())) return null;
  return { code: c.code, percent: c.percent, exp: c.exp };
}
// aplica o cupom no preço de 1 unidade (centavos); mesmo cálculo no navegador (checkout.js e site.js)
export const couponPrice = (price, percent) => Math.max(1, Math.round(price * (100 - percent) / 100));

function pickWeighted(cfg) {
  const w = SLICES.map(s => Math.max(0, cfg.chances[s.id] || 0));
  const sum = w.reduce((a, b) => a + b, 0);
  if (!(sum > 0)) return NONE_INDEX;
  let r = Math.random() * sum;
  for (let i = 0; i < w.length; i++) { r -= w[i]; if (r < 0) return i; }
  return NONE_INDEX;
}

const pub = (sl, i) => ({ index: i, id: sl.id, label: sl.label, type: sl.type, percent: sl.percent || 0 });

// GET /api/roleta -> o que a home precisa para decidir se mostra a roleta
export async function roletaState(request, env) {
  const cfg = await getRoletaCfg(env);
  const rid = cookieOf(request, 'rp_id');
  const st = /^[a-f0-9]{20}$/.test(rid) ? await kvGet(env, 'rp:s:' + rid) : null;
  const coupon = st && st.token ? await couponInfo(env, st.token) : null;
  return J({ ok: true, enabled: cfg.enabled, slices: SLICES.map(pub), spins: st ? st.n || 0 : 0, maxSpins: 2, coupon: coupon ? { token: st.token, ...coupon } : null, itemMsg: cfg.itemMsg });
}

// POST /api/roleta/spin
export async function roletaSpin(request, env) {
  const cfg = await getRoletaCfg(env);
  if (!cfg.enabled) return J({ ok: false, error: 'A roleta não está ativa.' }, 403);
  let rid = cookieOf(request, 'rp_id'), fresh = false;
  if (!/^[a-f0-9]{20}$/.test(rid)) { rid = hex(10); fresh = true; }
  const ip = request.headers.get('cf-connecting-ip') || '';
  if (ip) { // trava de segurança: quem apaga o cookie para girar de novo (limite por IP no dia)
    const ik = 'rp:ip:' + ip + ':' + day(), used = Number(await kvGet(env, ik)) || 0;
    if (used >= 8) return J({ ok: false, error: 'Limite de giros atingido por hoje.' }, 429);
    await kvPut(env, ik, used + 1, 90000);
  }
  const st = (!fresh && (await kvGet(env, 'rp:s:' + rid))) || { n: 0 };
  if ((st.n || 0) >= 2) return J({ ok: false, done: true, error: 'Você já usou os seus 2 giros.' }, 409);
  const i = st.n === 0 ? NONE_INDEX : pickWeighted(cfg); // 1º giro: sempre "Não ganhou nada"
  const sl = SLICES[i];
  let coupon = null;
  if (sl.type === 'discount') {
    const token = hex(12), exp = Date.now() + cfg.validHours * 3600e3;
    await kvPut(env, 'rp:c:' + token, { code: sl.percent + '%OFF', percent: sl.percent, exp, rid }, cfg.validHours * 3600 + 3600);
    coupon = { token, code: sl.percent + '%OFF', percent: sl.percent, exp };
    st.token = token;
  }
  st.n = (st.n || 0) + 1; st.last = sl.id; st.at = new Date().toISOString();
  await kvPut(env, 'rp:s:' + rid, st, 60 * 60 * 24 * 60);
  // contadores para o painel
  try {
    const k = 'rp:n:' + (st.n === 1 ? 'spin1' : 'spin2:' + sl.id);
    await kvPut(env, k, (Number(await kvGet(env, k)) || 0) + 1);
    if (st.n === 1) { const p = Number(await kvGet(env, 'rp:n:players')) || 0; await kvPut(env, 'rp:n:players', p + 1); }
  } catch (e) { /* contador é só estatística */ }
  return J({ ok: true, spin: st.n, prize: pub(sl, i), coupon, itemMsg: sl.type === 'item' ? cfg.itemMsg : '' },
    200, fresh ? { 'set-cookie': `rp_id=${rid}; Path=/; Max-Age=${60 * 60 * 24 * 365}; SameSite=Lax; Secure; HttpOnly` } : {});
}

// GET /api/coupon?t=<token> -> confere o cupom guardado no navegador
export async function couponCheck(env, token) {
  const c = await couponInfo(env, token);
  return J(c ? { ok: true, ...c } : { ok: false });
}

// painel
export async function roletaView(env) {
  const cfg = await getRoletaCfg(env);
  const g = async k => Number(await kvGet(env, 'rp:n:' + k)) || 0;
  const stats = { players: await g('players'), spin1: await g('spin1'), prizes: {} };
  for (const s of SLICES) stats.prizes[s.id] = await g('spin2:' + s.id);
  return { ok: true, cfg, slices: SLICES.map(pub), stats };
}
