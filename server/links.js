// Link de pedido criado no /velocidade (nome, valor e gateway): o cliente abre /checkout?link=<id>, preenche os dados e paga o Pix.
// O item mostra o nome informado e a logo da loja; frete grátis. Vale por 30 dias ou até ser pago.
import { kvGet, kvPut, db } from './db.js';

const TTL = 60 * 60 * 24 * 30;
const KEYS = ['ironpay', 'pixzy', 'invictus', 'legacy', 'assetpay', 'buckpay', 'fastsoft', 'aura', 'unipay', 'vaultic', 'deflow', 'infinigate'];
const ok = id => /^[a-z0-9]{6,20}$/.test(String(id || ''));
const rid = () => { const a = new Uint8Array(8); crypto.getRandomValues(a); return Array.from(a, x => 'abcdefghjkmnpqrstuvwxyz23456789'[x % 31]).join(''); };

export const linkVariant = l => ({ id: 'link:' + l.id, productId: 'link', handle: '', productTitle: l.name, variantTitle: '', price: l.amount, compare: 0, image: '/img/site/logo.png', available: true });
export const linkShip = { key: 'correios', name: 'Frete grátis', price: 0 };

export async function getLink(env, id) { return ok(id) ? kvGet(env, 'link:' + id) : null; }

export async function createLink(env, b) {
  const name = String((b && b.name) || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (name.length < 3) return { error: 'Informe o nome do produto ou pedido (mínimo 3 letras).' };
  const reais = Number(String((b && b.amount) || '').replace(/\./g, '').replace(',', '.'));
  if (!(reais >= 5) || reais > 50000) return { error: 'Informe o valor em reais (mínimo R$ 5,00).' };
  const gateway = b && KEYS.includes(b.gateway) ? b.gateway : 'auto';
  const l = { id: rid(), name, amount: Math.round(reais * 100), gateway, createdAt: new Date().toISOString(), paidAt: null };
  if (!(await kvPut(env, 'link:' + l.id, l, TTL))) return { error: 'Não foi possível gravar o link agora. Tente de novo.' };
  return { ok: true, link: l };
}

export async function listLinks(env) {
  const d = await db(env); if (!d) return [];
  try {
    const r = await d.prepare("SELECT v FROM ce_kv WHERE k LIKE 'link:%' AND (exp IS NULL OR exp > ?1)").bind(Math.floor(Date.now() / 1000)).all();
    return (r.results || []).map(x => { try { return JSON.parse(x.v); } catch (e) { return null; } }).filter(Boolean)
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 25);
  } catch (e) { return []; }
}

export async function removeLink(env, id) {
  const d = await db(env); if (!d || !ok(id)) return false;
  try { await d.prepare('DELETE FROM ce_kv WHERE k = ?1').bind('link:' + id).run(); return true; } catch (e) { return false; }
}

export async function markLinkPaid(env, id) {
  const l = await getLink(env, id);
  if (l && !l.paidAt) { l.paidAt = new Date().toISOString(); await kvPut(env, 'link:' + l.id, l, TTL); }
}

// GET /api/link/<id> — o checkout lê o item do link
export async function linkApi(env, id) {
  const j = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
  const l = await getLink(env, id);
  if (!l) return j({ ok: false, error: 'Este link não existe ou expirou. Peça um novo link ao atendimento.' }, 404);
  if (l.paidAt) return j({ ok: false, error: 'Este link já foi pago. Obrigado!' }, 410);
  return j({ ok: true, id: l.id, name: l.name, price: l.amount, image: '/img/site/logo.png' });
}
