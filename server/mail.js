// E-mails da loja (Resend): Pix gerado, lembrete do Pix, recuperação de carrinho, pagamento confirmado e rastreio.
// Tudo fica DESLIGADO até a chave do Resend ser cadastrada e o envio ser ligado em /velocidade → Entrega, gravação e uso → E-mails.
// Chave: variável RESEND_API_KEY (Cloudflare) ou campo no /admin. Remetente: MAIL_FROM / MAIL_REPLY_TO ou os campos do /admin.
import { safeUrl } from './rastreio.js';
import { kvGet, kvPut } from './db.js';
import { getLead, saveLead, addEvent, listLeadMeta, validSid } from './leads.js';

const CFG_KEY = 'cfg:mail';
const enc = new TextEncoder();
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = c => 'R$ ' + (Number(c || 0) / 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const validEmail = v => /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(String(v || '')) && String(v).length <= 120 && !/@example\.(com|org|net)$/i.test(String(v));
const baseOf = env => (env.PUBLIC_BASE_URL || 'https://pneustore.com.br').replace(/\/$/, '');

// tipos: transacionais (sempre úteis ao cliente) e de marketing (levam link para descadastrar e respeitam quem saiu)
export const TYPES = {
  pix: { label: 'Pix gerado (código copia e cola e link do pedido)', marketing: false },
  pix_reminder: { label: 'Lembrete: o Pix está perto de vencer', marketing: true },
  abandoned: { label: 'Recuperação de carrinho (sequência)', marketing: true },
  paid: { label: 'Pagamento confirmado (resumo e link do pedido)', marketing: false },
  shipped: { label: 'Pedido enviado (código e link de rastreio)', marketing: false },
  tracking_notice: { label: 'Aviso: como acompanhar o pedido no site (envio em massa pelo painel)', marketing: false }
};
const DEFAULTS = { on: false, from: '', replyTo: '', types: { pix: true, pix_reminder: true, abandoned: true, paid: true, shipped: true, tracking_notice: true }, delays: [60, 1440, 4320], reminderMin: 20 };

export async function mailConfig(env) {
  let saved = null;
  try { saved = await kvGet(env, CFG_KEY); } catch (e) {}
  const s = saved && typeof saved === 'object' ? saved : {};
  const delays = Array.isArray(s.delays) && s.delays.length ? s.delays.map(n => Math.max(5, Math.min(60 * 24 * 6, Number(n) || 0))).filter(Boolean).slice(0, 3) : DEFAULTS.delays;
  return {
    on: !!s.on,
    apiKey: String(env.RESEND_API_KEY || s.apiKey || ''),
    keySource: env.RESEND_API_KEY ? 'env' : s.apiKey ? 'admin' : '',
    from: String(env.MAIL_FROM || s.from || '').trim(),
    replyTo: String(env.MAIL_REPLY_TO || s.replyTo || '').trim(),
    types: { ...DEFAULTS.types, ...(s.types || {}) },
    delays, reminderMin: Math.max(5, Math.min(55, Number(s.reminderMin) || DEFAULTS.reminderMin))
  };
}
const ready = c => !!(c.apiKey && c.from);

// visão para o painel (nunca devolve a chave inteira)
export async function mailSettingsView(env) {
  const c = await mailConfig(env);
  return { ok: true, on: c.on, hasKey: !!c.apiKey, keySource: c.keySource, keyHint: c.apiKey ? '…' + c.apiKey.slice(-4) : '', from: c.from, replyTo: c.replyTo, types: c.types, typeLabels: Object.fromEntries(Object.entries(TYPES).map(([k, v]) => [k, v.label])), delays: c.delays, reminderMin: c.reminderMin, ready: ready(c) };
}
export async function mailSaveSettings(env, b) {
  const cur = (await kvGet(env, CFG_KEY)) || {};
  const next = { ...cur };
  if ('on' in b) next.on = !!b.on;
  if (typeof b.apiKey === 'string' && b.apiKey.trim()) next.apiKey = b.apiKey.trim().slice(0, 200);
  if (b.clearKey) delete next.apiKey;
  if (typeof b.from === 'string') {
    const f = b.from.trim().slice(0, 160);
    if (f && !/^([^<>]+<)?[^@\s<>]+@[^@\s<>]+\.[^@\s<>]{2,}>?$/.test(f)) return { error: 'Remetente inválido. Use o formato: Pneustore <pedidos@seudominio.com>' };
    next.from = f;
  }
  if (typeof b.replyTo === 'string') {
    const r = b.replyTo.trim().slice(0, 120);
    if (r && !validEmail(r)) return { error: 'E-mail de resposta inválido.' };
    next.replyTo = r;
  }
  if (b.types && typeof b.types === 'object') next.types = Object.fromEntries(Object.keys(TYPES).map(k => [k, !!b.types[k]]));
  if (Array.isArray(b.delays)) next.delays = b.delays.map(n => Math.round(Number(n) || 0)).filter(n => n >= 5 && n <= 60 * 24 * 6).slice(0, 3);
  if (b.reminderMin != null) next.reminderMin = Math.round(Number(b.reminderMin) || DEFAULTS.reminderMin);
  await kvPut(env, CFG_KEY, next);
  return { ok: true };
}

// ------------------------------------------------------------ descadastro (só e-mails de marketing)
async function hmacHex(secret, msg) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(msg)))].map(b => b.toString(16).padStart(2, '0')).join('');
}
const unsubToken = async (env, email) => (await hmacHex(env.ADMIN_TOKEN || 'sem-token', 'unsub:' + email.toLowerCase())).slice(0, 32);
const unsubKey = email => 'unsub:' + email.toLowerCase();
export async function unsubUrl(env, email) { return `${baseOf(env)}/email/descadastrar?e=${encodeURIComponent(email)}&t=${await unsubToken(env, email)}`; }

export async function unsubPage(request, env) {
  const url = new URL(request.url);
  const e = (url.searchParams.get('e') || '').trim(), t = url.searchParams.get('t') || '';
  const page = (title, body) => new Response(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${esc(title)} · Pneustore</title></head><body style="margin:0;background:#faf8f3;font-family:Georgia,serif;color:#1f2a23"><div style="max-width:460px;margin:12vh auto;padding:28px;background:#fff;border:1px solid #e4ded3;border-radius:8px;text-align:center"><h1 style="font-size:1.3rem;margin:0 0 12px">${esc(title)}</h1>${body}</div></body></html>`, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
  if (!validEmail(e) || t !== await unsubToken(env, e)) return page('Link inválido', '<p>Este link de descadastro não é válido.</p>');
  if (request.method === 'POST') {
    await kvPut(env, unsubKey(e), 1);
    return page('Pronto, você saiu da lista', `<p>Não enviaremos mais lembretes de carrinho para <b>${esc(e)}</b>. Avisos do seu pedido (Pix, pagamento e rastreio) continuam chegando.</p>`);
  }
  return page('Deixar de receber lembretes?', `<p>Vamos parar de enviar lembretes de carrinho para <b>${esc(e)}</b>.</p><form method="post" action="${esc(url.pathname + url.search)}"><button style="padding:12px 22px;border:0;border-radius:4px;background:#315744;color:#fff;font-size:1rem;cursor:pointer">Confirmar</button></form>`);
}

// ------------------------------------------------------------ envio (Resend)
async function resendSend(env, cfg, m) {
  const api = (env.RESEND_API_BASE || 'https://api.resend.com').replace(/\/$/, '');
  const body = { from: cfg.from, to: [m.to], subject: m.subject, html: m.html, text: m.text };
  if (cfg.replyTo) body.reply_to = cfg.replyTo;
  if (m.headers) body.headers = m.headers;
  if (m.tags) body.tags = m.tags;
  const res = await fetch(api + '/emails', { method: 'POST', headers: { authorization: 'Bearer ' + cfg.apiKey, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(String(d.message || d.error || ('HTTP ' + res.status)).slice(0, 200));
  return d.id || '';
}

// ------------------------------------------------------------ modelos
const BRAND = { green: '#315744', wine: '#7b1530', bg: '#faf8f3', line: '#e4ded3' };
function layout(env, { preheader, title, bodyHtml, cta, unsub }) {
  const base = baseOf(env);
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:${BRAND.bg};font-family:Georgia,'Times New Roman',serif;color:#1f2a23">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preheader || '')}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.bg}"><tr><td align="center" style="padding:20px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border:1px solid ${BRAND.line};border-radius:8px;overflow:hidden">
<tr><td align="center" style="padding:22px 24px 8px"><a href="${base}"><img src="${base}/img/site/logo.png" alt="Pneustore" width="170" style="display:block;border:0;height:auto"></a></td></tr>
<tr><td style="padding:8px 28px 4px"><h1 style="font-size:22px;line-height:1.25;margin:10px 0 12px;color:${BRAND.green};font-weight:700">${esc(title)}</h1>${bodyHtml}</td></tr>
${cta ? `<tr><td align="center" style="padding:10px 28px 24px"><a href="${esc(cta.url)}" style="display:inline-block;background:${BRAND.green};color:#fff;text-decoration:none;padding:14px 30px;border-radius:4px;font-size:16px;font-weight:700">${esc(cta.label)}</a></td></tr>` : ''}
<tr><td style="padding:16px 28px 24px;border-top:1px solid ${BRAND.line};font-size:12px;line-height:1.5;color:#6b6a63;text-align:center">Pneustore · [ENDEREÇO DA LOJA]<br>Dúvidas? Responda este e-mail ou fale com a gente pelo site.${unsub ? `<br><a href="${esc(unsub)}" style="color:#6b6a63">Deixar de receber lembretes</a>` : ''}</td></tr>
</table></td></tr></table></body></html>`;
}
const p = t => `<p style="font-size:16px;line-height:1.55;margin:0 0 14px">${t}</p>`;
function itemsHtml(env, l) {
  const base = baseOf(env);
  const rows = (l.items || []).map(i => `<tr><td width="64" style="padding:8px 10px 8px 0;vertical-align:top">${i.image ? `<img src="${esc(i.image.startsWith('http') ? i.image : base + i.image)}" alt="" width="56" style="display:block;border:0;border-radius:4px;height:auto">` : ''}</td><td style="padding:8px 0;font-size:14px;line-height:1.4;vertical-align:top"><b>${esc(i.name)}</b><br><span style="color:#6b6a63">${i.quantity} × ${money(i.price)}</span></td><td align="right" style="padding:8px 0 8px 10px;font-size:14px;vertical-align:top"><b>${money(i.price * i.quantity)}</b></td></tr>`).join('');
  return rows ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 14px;border-top:1px solid ${BRAND.line};border-bottom:1px solid ${BRAND.line}">${rows}</table>` : '';
}
const first = l => String((l.customer && l.customer.name) || '').trim().split(/\s+/)[0] || '';
const hello = l => first(l) ? `Olá, ${esc(first(l))}!` : 'Olá!';
const brt = iso => { const t = Date.parse(iso); if (!t) return ''; const d = new Date(t - 3 * 3600e3).toISOString(); return d.slice(8, 10) + '/' + d.slice(5, 7) + ' às ' + d.slice(11, 16); };
const CARRIERS = {
  correios: { name: 'Correios', url: c => 'https://rastreamento.correios.com.br/app/index.php?objetos=' + encodeURIComponent(c) },
  jadlog: { name: 'JadLog', url: c => 'https://www.jadlog.com.br/siteInstitucional/tracking.jad?cte=' + encodeURIComponent(c) },
  loggi: { name: 'Loggi', url: c => 'https://www.loggi.com/rastreador/' + encodeURIComponent(c) }
};
export const carrierOf = k => CARRIERS[k] || CARRIERS.correios;

async function build(env, type, l, extra = {}) {
  const base = baseOf(env), email = l.customer.email;
  const orderUrl = l.orderHash ? `${base}/pedido/${l.orderHash}` : `${base}/checkout`;
  const recoverUrl = `${base}/recuperar/${l.sid}`;
  const unsub = TYPES[type.startsWith('abandoned') ? 'abandoned' : type].marketing ? await unsubUrl(env, email) : '';
  const total = l.total ? `<p style="font-size:16px;margin:0 0 14px"><b>Total: ${money(l.total)}</b>${l.shipping && !l.shipping.price ? ' · frete grátis' : ''}</p>` : '';
  let subject, title, pre, body, cta, text;
  switch (type) {
    case 'pix': {
      subject = 'Seu Pix da Pneustore: copie e cole para pagar';
      title = 'Seu Pix está pronto';
      pre = 'Copie o código e pague no app do seu banco.';
      body = p(`${hello(l)} Seu pedido foi reservado. Para concluir, é só pagar o Pix de <b>${money(l.total)}</b>${l.pixExpiresAt ? ` até <b>${esc(brt(l.pixExpiresAt))}</b>` : ''}.`) +
        p('No app do seu banco, escolha <b>Pix → Pix Copia e Cola</b> e cole o código abaixo:') +
        `<div style="margin:0 0 14px;padding:12px;background:${BRAND.bg};border:1px dashed ${BRAND.green};border-radius:6px;font-family:Consolas,Menlo,monospace;font-size:12px;line-height:1.4;word-break:break-all;color:#1f2a23">${esc(l.pixCode || '')}</div>` +
        itemsHtml(env, l) + total + p('A confirmação é automática, logo depois do pagamento.');
      cta = { label: 'Abrir meu pedido', url: orderUrl };
      text = `Seu Pix está pronto. Pague ${money(l.total)} com o código Pix Copia e Cola:\n\n${l.pixCode || ''}\n\nSeu pedido: ${orderUrl}`;
      break;
    }
    case 'pix_reminder': {
      subject = 'Seu Pix está perto de vencer';
      title = 'Seu Pix vence em breve';
      pre = 'Falta pouco para garantir o seu pedido.';
      body = p(`${hello(l)} Seu Pix de <b>${money(l.total)}</b> ainda não foi pago${l.pixExpiresAt ? ` e vence <b>${esc(brt(l.pixExpiresAt))}</b>` : ''}. Para garantir o seu pedido, é só pagar agora.`) +
        itemsHtml(env, l) + p('Se o Pix vencer, você pode gerar outro no mesmo link.');
      cta = { label: 'Pagar meu Pix', url: orderUrl };
      text = `Seu Pix de ${money(l.total)} vence em breve. Pague aqui: ${orderUrl}`;
      break;
    }
    case 'abandoned_1': case 'abandoned_2': case 'abandoned_3': {
      const n = Number(type.slice(-1));
      subject = ['Você esqueceu algo no carrinho', 'Seu carrinho ainda está esperando', 'Última lembrança: sua seleção está guardada'][n - 1];
      title = ['Esqueceu algo no carrinho?', 'Sua seleção ainda está guardada', 'Não deixe sua escolha para depois'][n - 1];
      pre = ['Seus produtos continuam reservados para você.', 'Finalize em poucos cliques, pagando com Pix.', 'Peça com antecedência para receber a tempo.'][n - 1];
      const intro = [
        `${hello(l)} Vimos que você deixou estes produtos no carrinho. Guardamos tudo para você finalizar quando quiser.`,
        `${hello(l)} Sua seleção da Pneustore continua no carrinho. Finalizar leva poucos minutos e o pagamento é por Pix, com confirmação na hora.`,
        `${hello(l)} Quanto antes você faz o pedido, mais cedo recebe. Seu carrinho continua aqui.`
      ][n - 1];
      body = p(intro) + itemsHtml(env, l) + total + p('Frete grátis para todo o Brasil e pagamento 100% seguro via Pix.');
      cta = { label: 'Finalizar minha compra', url: recoverUrl };
      text = `${subject}\n\nFinalize seu pedido: ${recoverUrl}\n\nPara deixar de receber lembretes: ${unsub}`;
      break;
    }
    case 'paid': {
      subject = 'Pagamento confirmado! Pedido da Pneustore';
      title = 'Pagamento confirmado';
      pre = 'Recebemos o seu pagamento. Obrigada pela compra!';
      const a = l.address || {};
      body = p(`${hello(l)} Recebemos o pagamento do seu pedido. Obrigado por escolher a Pneustore!`) + itemsHtml(env, l) + total +
        (a.street ? p(`<b>Entrega em:</b><br>${esc(a.street)}, ${esc(a.number)}${a.complement ? ' - ' + esc(a.complement) : ''}<br>${esc(a.neighborhood)} · ${esc(a.city)}/${esc(a.state)}`) : '') +
        p('Você já pode <b>acompanhar o seu pedido</b> no nosso site: clique no botão abaixo e entre com o <b>CPF usado na compra</b>. O <b>código de rastreio</b> será enviado em até 24 horas e aparece lá assim que estiver disponível.');
      cta = { label: 'Rastrear pedido', url: base + '/rastreio' };
      text = `Pagamento confirmado! Total ${money(l.total)}. Acompanhe o seu pedido em ${base}/rastreio (entre com o CPF usado na compra). O código de rastreio será enviado em até 24 horas.`;
      break;
    }
    case 'shipped': {
      const car = carrierOf(extra.carrier), code = extra.code, link = safeUrl(l.trackUrl) || car.url(code);
      subject = 'Seu pedido foi enviado! Código de rastreio';
      title = 'Seu pedido está a caminho';
      pre = `Código de rastreio: ${code}`;
      body = p(`${hello(l)} Boas notícias: seu pedido foi enviado.`) +
        `<div style="margin:0 0 14px;padding:14px;background:${BRAND.bg};border:1px solid ${BRAND.line};border-radius:6px;text-align:center"><div style="font-size:12px;color:#6b6a63">Código de rastreio</div><div style="font-size:20px;font-weight:700;letter-spacing:.04em;margin-top:4px">${esc(code)}</div></div>` +
        itemsHtml(env, l) + p('O rastreamento pode levar algumas horas para mostrar as primeiras atualizações.') +
        (l.orderHash ? p(`Também dá para ver seu pedido <a href="${esc(orderUrl)}" style="color:${BRAND.green}">aqui</a>.`) : '');
      cta = { label: 'Rastrear meu pedido', url: link };
      text = `Seu pedido foi enviado. Código de rastreio: ${code}. Acompanhe: ${link}`;
      break;
    }
    case 'tracking_notice': {
      subject = 'Como rastrear o seu pedido da Pneustore';
      title = 'Acompanhe a entrega do seu pedido';
      pre = 'Veja onde está o seu pedido no site da transportadora.';
      body = p(`${hello(l)} Seu pagamento foi confirmado e o seu pedido está em andamento. Você pode acompanhar o pedido a qualquer momento no nosso site.`) +
        p(`É simples: acesse <b>${esc(base.replace(/^https?:\/\//, ''))}/rastreio</b>, entre com o <b>CPF usado na compra</b> e veja o andamento. O código de rastreio é enviado em até 24 horas.`) +
        itemsHtml(env, l) +
        p('Estamos reforçando este aviso por e-mail para facilitar o acompanhamento. Se você já acompanhou o pedido por lá, é só desconsiderar.');
      cta = { label: 'Rastrear meu pedido', url: base + '/rastreio' };
      text = `Acompanhe o seu pedido da Pneustore em ${base}/rastreio, entrando com o CPF usado na compra.`;
      break;
    }
    default: throw new Error('tipo de e-mail desconhecido');
  }
  const headers = unsub ? { 'List-Unsubscribe': `<${unsub}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } : undefined;
  return { to: email, subject, html: layout(env, { preheader: pre, title, bodyHtml: body, cta, unsub }), text, headers, tags: [{ name: 'tipo', value: type }] };
}

// ------------------------------------------------------------ envio para um lead (com trava de repetição)
// Nunca lança erro: falhas ficam no histórico do pedido ("E-mail não enviado: ...").
export async function sendLeadMail(env, sid, type, extra = {}) {
  try {
    if (!env.DB || !validSid(sid)) return { skipped: 'sem banco' };
    const cfg = await mailConfig(env);
    const group = type.startsWith('abandoned') ? 'abandoned' : type;
    if (!cfg.on || !ready(cfg) || !cfg.types[group]) return { skipped: 'desligado' };
    const l = await getLead(env, sid);
    if (!l) return { skipped: 'sem lead' };
    const email = l.customer && l.customer.email;
    if (!validEmail(email)) return { skipped: 'sem e-mail' };
    l.mail = l.mail || {};
    if (type !== 'shipped' && l.mail[type]) return { skipped: 'já enviado' };
    // o estado do pedido precisa ainda combinar com o e-mail (evita lembrete de quem já pagou/saiu)
    if (type === 'pix_reminder' && (l.status !== 'pix' || (l.pixExpiresAt && Date.parse(l.pixExpiresAt) < Date.now()))) return { skipped: 'Pix não está mais aguardando' };
    if (group === 'abandoned' && (l.status !== 'open' || l.next)) return { skipped: 'carrinho não está mais aberto' };
    if ((type === 'pix' || type === 'paid') && !(l.orderHash || type === 'paid')) return { skipped: 'sem pedido' };
    if ((type === 'paid' || type === 'tracking_notice') && l.status !== 'paid') return { skipped: 'não está pago' };
    if (TYPES[group].marketing && await kvGet(env, unsubKey(email))) return { skipped: 'descadastrado' };
    // trava contra envio duplicado quando duas chamadas chegam juntas (webhook + consulta)
    if (type !== 'shipped') {
      const flag = `mailflag:${type}:${sid}`;
      if (await kvGet(env, flag)) return { skipped: 'já enviado' };
      await kvPut(env, flag, 1, 60 * 60 * 24 * 30);
    }
    const m = await build(env, type, l, extra);
    try {
      const id = await resendSend(env, cfg, m);
      const fresh = (await getLead(env, sid)) || l; fresh.mail = { ...(fresh.mail || {}), [type]: new Date().toISOString() };
      addEvent(fresh, 'email_' + type, 'E-mail enviado: ' + m.subject + (id ? '' : ''));
      await saveLead(env, fresh, { keepTime: true });
      return { ok: true, id };
    } catch (err) {
      console.error('Resend:', err.message);
      if (type !== 'shipped') await kvPut(env, `mailflag:${type}:${sid}`, 1, 60 * 30); // tenta de novo em 30 min
      const fresh = (await getLead(env, sid)) || l;
      addEvent(fresh, 'email_error', 'E-mail não enviado (' + type + '): ' + String(err.message).slice(0, 120));
      await saveLead(env, fresh, { keepTime: true });
      return { error: err.message };
    }
  } catch (e) { console.error('sendLeadMail:', e.message); return { error: e.message }; }
}

// e-mail de teste (ignora a chave "ligado", para validar o domínio antes de ativar)
export async function sendTestMail(env, to, type = 'pix') {
  if (!['pix', 'pix_reminder', 'abandoned_1', 'abandoned_2', 'abandoned_3', 'paid', 'shipped'].includes(type)) return { error: 'Tipo de e-mail inválido.' };
  const cfg = await mailConfig(env);
  if (!ready(cfg)) return { error: 'Cadastre a chave do Resend e o remetente antes de testar.' };
  if (!validEmail(to)) return { error: 'E-mail de destino inválido.' };
  const fake = { sid: 'a'.repeat(32), customer: { name: 'Cliente Teste', email: to }, orderHash: 'TESTE', pixCode: '00020126580014br.gov.bcb.pix0136exemplo-de-codigo-pix-copia-e-cola5204000053039865406109.905802BR5913Pneustore6007SaoPaulo62070503***6304ABCD',
    pixExpiresAt: new Date(Date.now() + 3600e3).toISOString(), total: 10990, shipping: { price: 0 }, address: { street: 'Rua das Flores', number: '10', neighborhood: 'Centro', city: 'São Paulo', state: 'SP' },
    items: [{ name: 'Pneu Itaro Aro 15 IT203 195/55R15 85V', image: '/img/site/logo.png', quantity: 1, price: 10990 }] };
  try {
    const m = await build(env, type, fake, { code: 'AA123456789BR', carrier: 'correios' });
    m.subject = '[TESTE] ' + m.subject; m.tags = [{ name: 'tipo', value: 'teste' }];
    return { ok: true, id: await resendSend(env, cfg, m) };
  } catch (e) { return { error: e.message }; }
}

// ------------------------------------------------------------ rotina automática (a cada 10 min): lembrete do Pix e carrinho abandonado
export async function mailCron(env) {
  try {
    const cfg = await mailConfig(env);
    if (!cfg.on || !ready(cfg) || !env.DB) return { skipped: true };
    const metas = await listLeadMeta(env);
    if (!metas) return { skipped: true };
    const now = Date.now(), DAY = 864e5;
    const norm = x => String(x || '').trim().toLowerCase();
    // quem já comprou (ou gerou Pix depois) não recebe lembrete de carrinho
    const bought = new Map();
    for (const m of metas) if (m.e && (m.s === 'paid' || m.s === 'pix')) { const k = norm(m.e); if (String(m.c || '') > (bought.get(k) || '')) bought.set(k, String(m.c || '')); }
    let sent = 0; const MAX = 20;
    const jobs = [];
    for (const m of metas) {
      if (!validEmail(m.e)) continue;
      const upd = new Date(m.u).getTime(); if (!upd) continue;
      if (m.s === 'pix' && cfg.types.pix_reminder) {
        const pg = new Date(m.pg || m.c).getTime(), exp = m.x ? new Date(m.x).getTime() : 0;
        if (exp > now + 5 * 60e3 && now - pg >= cfg.reminderMin * 60e3) jobs.push([m.sid, 'pix_reminder', exp]);
      } else if (m.s === 'open' && cfg.types.abandoned && m.k > 0) {
        const age = now - upd;
        if (age > 7 * DAY) continue;
        const later = bought.get(norm(m.e)); if (later && later > String(m.c || '')) continue;
        let idx = -1; cfg.delays.forEach((d, i) => { if (age >= d * 60e3) idx = i; });
        if (idx >= 0) jobs.push([m.sid, 'abandoned_' + (idx + 1), upd]);
      }
    }
    jobs.sort((a, b) => b[2] - a[2]); // os mais recentes primeiro
    for (const [sid, type] of jobs) {
      if (sent >= MAX) break;
      if (type.startsWith('abandoned')) { // não manda a próxima da sequência colada na anterior
        const l = await getLead(env, sid);
        if (!l || l.next || l.status !== 'open') continue;
        const last = Math.max(0, ...Object.entries(l.mail || {}).filter(([k]) => k.startsWith('abandoned')).map(([, v]) => Date.parse(v) || 0));
        if (last && now - last < 6 * 3600e3) continue;
      }
      const r = await sendLeadMail(env, sid, type);
      if (r.ok) sent++;
    }
    return { sent, jobs: jobs.length };
  } catch (e) { console.error('mailCron:', e.message); return { error: e.message }; }
}

// ------------------------------------------------------------ envio em massa: aviso de como acompanhar o pedido no site (/rastreio) para quem já pagou
// Um e-mail por cliente (o pedido pago mais recente), nunca repete (trava por pedido). Em lotes, porque o Resend limita ~2 envios por segundo.
export async function bulkTrackingNotice(env, { dryRun = false, limit = 20 } = {}) {
  const cfg = await mailConfig(env);
  if (!ready(cfg)) return { error: 'Cadastre a chave e o remetente do Resend antes.' };
  if (!cfg.on && !dryRun) return { error: 'Ligue o "Envio automático" no painel antes de enviar.' };
  const metas = await listLeadMeta(env);
  if (!metas) return { error: 'Não foi possível ler os pedidos agora.' };
  const byEmail = new Map();
  for (const m of metas) {
    if (m.s !== 'paid' || !validEmail(m.e)) continue;
    const k = String(m.e).trim().toLowerCase();
    const cur = byEmail.get(k);
    if (!cur || String(m.pd || m.u) > String(cur.pd || cur.u)) byEmail.set(k, m);
  }
  const all = [...byEmail.values()];
  const pending = [];
  for (const m of all) { if (!(await kvGet(env, `mailflag:tracking_notice:${m.sid}`))) pending.push(m); }
  if (dryRun) return { ok: true, total: all.length, pending: pending.length };
  let sent = 0, failed = 0, skipped = 0;
  for (const m of pending.slice(0, Math.max(1, Math.min(40, limit)))) {
    let r = await sendLeadMail(env, m.sid, 'tracking_notice');
    if (r.error && /rate|too many|429/i.test(r.error)) { await new Promise(res => setTimeout(res, 1500)); r = await sendLeadMail(env, m.sid, 'tracking_notice'); }
    if (r.ok) sent++; else if (r.error) failed++; else skipped++;
    await new Promise(res => setTimeout(res, 600));
  }
  return { ok: true, total: all.length, sent, failed, skipped, remaining: Math.max(0, pending.length - sent - skipped) };
}

// ------------------------------------------------------------ rastreio (admin): salva o código e avisa o cliente
export async function saveTracking(env, sid, body) {
  const l = validSid(sid) ? await getLead(env, sid) : null;
  if (!l) return { error: 'Pedido não encontrado.' };
  const code = String(body.code || '').trim().replace(/\s+/g, '').toUpperCase().slice(0, 40);
  if (!/^[A-Z0-9-]{4,40}$/.test(code)) return { error: 'Código de rastreio inválido (use letras e números, sem espaços).' };
  const carrier = CARRIERS[body.carrier] ? body.carrier : '';
  let url = safeUrl(body.url);
  if (String(body.url || '').trim() && !url) return { error: 'Site de rastreio inválido: use o endereço completo, começando com http:// ou https://' };
  if (!url && carrier) url = CARRIERS[carrier].url(code);
  if (!url) return { error: 'Informe o site de rastreio (o endereço que o cliente vai abrir).' };
  l.trackCode = code; l.trackUrl = url; if (carrier) l.trackCarrier = carrier; l.shippedAt = l.shippedAt || new Date().toISOString();
  addEvent(l, 'tracking', `Rastreio salvo: ${code} · ${url}`);
  await saveLead(env, l, { keepTime: true });
  let mail = { skipped: 'não solicitado' };
  if (body.send === true) mail = await sendLeadMail(env, sid, 'shipped', { code, carrier });
  return { ok: true, mail };
}
