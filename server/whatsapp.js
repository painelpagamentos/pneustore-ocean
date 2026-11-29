// Rodízio de WhatsApp em esteira: cada cliente NOVO vai para o próximo número ligado da lista (1º, 2º, 3º… e volta ao 1º).
// A ordem é a do /velocidade (arrastar para mudar). O cliente mantém o mesmo número nas próximas visitas (cookie wa_id).
import { kvGet, kvPut } from './db.js';

const CFG_KEY = 'cfg:whatsapp';
const digits = s => String(s == null ? '' : s).replace(/\D+/g, '');
const normPhone = s => { const d = digits(s); return d.length === 10 || d.length === 11 ? '55' + d : d; };
const day = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);

export async function waConfig(env) {
  let s = null;
  try { s = await kvGet(env, CFG_KEY); } catch (e) {}
  s = s && typeof s === 'object' ? s : {};
  let numbers = (Array.isArray(s.numbers) ? s.numbers : []).filter(n => n && /^\d{12,13}$/.test(String(n.phone)));
  return { numbers };
}

const live = cfg => cfg.numbers.filter(n => n.enabled);

export async function waView(env) {
  const cfg = await waConfig(env), d = day();
  const numbers = [];
  for (const n of cfg.numbers) {
    const [total, today] = await Promise.all([kvGet(env, 'wa:n:' + n.id), kvGet(env, `wa:d:${n.id}:${d}`)]);
    numbers.push({ ...n, total: Number(total) || 0, today: Number(today) || 0 });
  }
  return { ok: true, numbers };
}

export async function waSave(env, b) {
  const list = Array.isArray(b && b.numbers) ? b.numbers.slice(0, 20) : [];
  const out = [], seen = new Set();
  for (const n of list) {
    const phone = normPhone(n && n.phone);
    if (!/^\d{12,13}$/.test(phone)) return { error: 'Número inválido: ' + String((n && n.phone) || '') + '. Use DDD + número (ex.: 31 99999-9999).' };
    let id = /^[a-z0-9]{2,12}$/i.test(String(n.id || '')) ? String(n.id) : 'w' + Math.random().toString(36).slice(2, 8);
    while (seen.has(id)) id = 'w' + Math.random().toString(36).slice(2, 8);
    seen.add(id);
    out.push({ id, label: String(n.label || '').trim().slice(0, 40), phone, enabled: !!n.enabled, weight: 1 });
  }
  if (!out.length) return { error: 'Cadastre pelo menos um número.' };
  if (!out.some(n => n.enabled)) return { error: 'Deixe pelo menos um número ligado.' };
  await kvPut(env, CFG_KEY, { mode: 'order', numbers: out, updatedAt: new Date().toISOString() });
  return { ok: true };
}

// próximo número da esteira (contador compartilhado; uma corrida rara entre dois clientes não causa problema)
async function nextOf(env, on) {
  let n = 0;
  try { n = Number(await kvGet(env, 'wa:rr')) || 0; } catch (e) {}
  const chosen = on[n % on.length];
  try { await kvPut(env, 'wa:rr', (n + 1) % 1000000); } catch (e) {}
  return chosen;
}

const cookieOf = (request, name) => { const m = (request.headers.get('cookie') || '').match(new RegExp('(?:^|;\\s*)' + name + '=([^;]+)')); return m ? decodeURIComponent(m[1]) : ''; };

// GET /api/wa → { phone } do número deste cliente (e grava o cookie para ele continuar no mesmo)
// GET /api/wa → { phone } do número deste cliente (e grava o cookie para ele continuar no mesmo)
export async function waPick(request, env) {
  const cfg = await waConfig(env), on = live(cfg);
  const prev = cookieOf(request, 'wa_id');
  let chosen = on.find(n => n.id === prev), fresh = false;
  if (!chosen) { chosen = on.length ? await nextOf(env, on) : null; fresh = true; }
  // nenhum número ligado no painel: não há WhatsApp para mostrar (os links ficam sem número)
  if (!chosen) return new Response(JSON.stringify({ ok: true, phone: '' }), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
  if (fresh) {
    try {
      const d = day();
      const [t, td] = await Promise.all([kvGet(env, 'wa:n:' + chosen.id), kvGet(env, `wa:d:${chosen.id}:${d}`)]);
      await Promise.all([kvPut(env, 'wa:n:' + chosen.id, (Number(t) || 0) + 1), kvPut(env, `wa:d:${chosen.id}:${d}`, (Number(td) || 0) + 1, 60 * 60 * 24 * 40)]);
    } catch (e) {}
  }
  return new Response(JSON.stringify({ ok: true, phone: chosen.phone }), { headers: {
    'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store',
    'set-cookie': `wa_id=${chosen.id}; Path=/; Max-Age=${60 * 60 * 24 * 30}; SameSite=Lax; Secure`
  } });
}
