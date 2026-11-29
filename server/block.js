import { kvGet, kvPut } from './db.js';

// IPs bloqueados pelo painel (botão "Bloquear IP"): o cliente não consegue mais usar o checkout nem enviar dados (/api/*). Painel e avisos dos gateways não são afetados.
const KEY = 'meta:blockedIps';
let cache = { t: 0, list: [] };

export async function blockedList(env, fresh) {
  if (!fresh && Date.now() - cache.t < 20000) return cache.list;
  const l = await kvGet(env, KEY);
  cache = { t: Date.now(), list: Array.isArray(l) ? l : [] };
  return cache.list;
}
// manualOnly: só os bloqueios feitos à mão no painel (sem prazo); os automáticos da armadilha de robô (com prazo) são ignorados
export async function isIpBlocked(env, ip, manualOnly) {
  if (!ip) return false;
  const now = Date.now(); // bloqueio com prazo (armadilha de robô: 24 h) vence sozinho
  try { return (await blockedList(env)).some(x => x.ip === ip && (manualOnly ? !x.until : (!x.until || x.until > now))); } catch (e) { return false; }
}
const validIp = ip => /^[0-9a-fA-F:.]{3,45}$/.test(ip) && (ip.includes('.') || ip.includes(':'));
export async function blockIp(env, ip, note, until) {
  ip = String(ip || '').trim();
  if (!validIp(ip)) return { ok: false, error: 'IP inválido.' };
  const now = Date.now();
  const list = (await blockedList(env, true)).filter(x => x.ip !== ip && (!x.until || x.until > now));
  list.unshift({ ip, note: String(note || '').slice(0, 120), at: new Date().toISOString(), ...(until ? { until } : {}) });
  await kvPut(env, KEY, list.slice(0, 500));
  cache = { t: Date.now(), list: list.slice(0, 500) };
  return { ok: true, blocked: true, list: cache.list };
}
export async function unblockIp(env, ip) {
  const list = (await blockedList(env, true)).filter(x => x.ip !== String(ip || '').trim());
  await kvPut(env, KEY, list);
  cache = { t: Date.now(), list };
  return { ok: true, blocked: false, list };
}

// Sessões fechadas pelo X do "Ao vivo": apaga a gravação e ignora o que esse navegador ainda mandar por 12 horas (cliente com a aba travada)
const CKEY = 'meta:closedRec';
let ccache = { t: 0, list: [] };
async function closedList(env, fresh) {
  if (!fresh && Date.now() - ccache.t < 15000) return ccache.list;
  const l = await kvGet(env, CKEY);
  const cut = Date.now() - 12 * 3600e3;
  ccache = { t: Date.now(), list: (Array.isArray(l) ? l : []).filter(x => x && x.at > cut) };
  return ccache.list;
}
export async function isSidClosed(env, sid) {
  try { return (await closedList(env)).some(x => x.sid === sid); } catch (e) { return false; }
}
export async function closeSid(env, sid) {
  const list = (await closedList(env, true)).filter(x => x.sid !== sid);
  list.unshift({ sid, at: Date.now() });
  const keep = list.slice(0, 300);
  await kvPut(env, CKEY, keep);
  ccache = { t: Date.now(), list: keep };
}
