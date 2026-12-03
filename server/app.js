// Rotas dinâmicas da Pneustore (mesmo checkout da Pneustore): pedido por Pix, painel /velocidade, gravação das visitas,
// recuperação de carrinho e rastreio. O resto do site é estático (dist/).
import { isIpBlocked } from './block.js';
import { waPick } from './whatsapp.js';
import { roletaState, roletaSpin, couponCheck } from './roleta.js';
import { linkApi } from './links.js';
import { bumpConfig, bumpInfo, createPix, pixSwitch, pixState, pixCopyBeacon, orderStatus, gatewayWebhook, uploadReceipt } from './pay.js';
import { adminRoute, authed } from './admin.js';
import { recIngest, recConfig } from './rec.js';
import { unsubPage } from './mail.js';
import { rastreioLookup, rastreioComprovante } from './rastreio.js';
import { leadBeacon, recoverData, validSid, shippingBeacon } from './leads.js';

// Catálogo para o servidor: preços SEMPRE daqui (gerado por scripts/build.mjs).
// Com ids: lê só as partes (dist/_data/vb/<n>.json) desses produtos (rápido, pouca CPU). Sem ids: o arquivo inteiro (variants.json).
import { bucketOf } from './vbucket.js';
const bucketCache = new Map();
function loadBucket(request, env, n) {
  if (!bucketCache.has(n)) bucketCache.set(n, env.ASSETS.fetch(new URL('/_data/vb/' + n + '.json', request.url))
    .then(r => { if (!r.ok) throw new Error('vb/' + n + '.json: HTTP ' + r.status); return r.json(); })
    .catch(err => { bucketCache.delete(n); throw err; }));
  return bucketCache.get(n);
}
let variantsPromise = null;
function loadVariants(request, env, ids) {
  if (Array.isArray(ids)) {
    const ns = [...new Set(ids.map(String).filter(x => x && !x.startsWith('link:')).slice(0, 60).map(bucketOf))];
    return Promise.all(ns.map(n => loadBucket(request, env, n))).then(parts => Object.assign({}, ...parts));
  }
  if (!variantsPromise) {
    variantsPromise = env.ASSETS.fetch(new URL('/_data/variants.json', request.url))
      .then(r => { if (!r.ok) throw new Error('variants.json: HTTP ' + r.status); return r.json(); })
      .catch(err => { variantsPromise = null; throw err; });
  }
  return variantsPromise;
}

// Link de recuperação: refaz o carrinho e os dados do cliente no navegador e abre o checkout
function recoverPage(sid) {
  const body = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Recuperando seu pedido…</title></head><body style="font-family:sans-serif;text-align:center;padding:40px;color:#4e008e">Recuperando seu pedido…<script>
fetch('/api/recover/${sid}').then(function(r){return r.json()}).then(function(d){
  if(!d.ok){location.replace('/');return}
  try{
    localStorage.setItem('mdn_cart',JSON.stringify(d.items.map(function(i){return{id:i.id,q:i.quantity}})));
    sessionStorage.setItem('mdn_ck_form',JSON.stringify(Object.assign({},d.customer,d.address,{shipping:d.shipping,_r:1})));
    localStorage.setItem('mdn_sid',JSON.stringify('${sid}'));localStorage.removeItem('mdn_order');
    if(d.tracking&&Object.keys(d.tracking).length&&!localStorage.getItem('mdn_utms')){d.tracking.at=Date.now();localStorage.setItem('mdn_utms',JSON.stringify(d.tracking))}
  }catch(e){}
  location.replace(d.orderHash?'/pedido/'+d.orderHash:'/checkout');
}).catch(function(){location.replace('/')});
</script></body></html>`;
  return new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
}

// devolve null quando a rota não é daqui (o Worker entrega o arquivo estático)
export async function handle(request, env, ctx) {
  const url = new URL(request.url);
  const method = request.method;
  let path = url.pathname.replace(/\/+$/, '') || '/';
  try { path = decodeURI(path); } catch (e) {}
  let m;
  try {
    if (/^\/api\//.test(path) && await isIpBlocked(env, request.headers.get('cf-connecting-ip'), true)) return new Response(JSON.stringify({ ok: false, error: 'Acesso bloqueado.' }), { status: 403, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
    if (path === '/api/rec/cfg' && method === 'GET') return new Response(JSON.stringify({ mode: (await recConfig(env)).mode }), { headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=60' } });
    if (method === 'POST') {
      if (path === '/api/pix') return await createPix(request, env, ids => loadVariants(request, env, ids), ctx);
      if (path === '/api/receipt') return await uploadReceipt(request, env);
      if (path === '/api/rastreio') return await rastreioLookup(request, env);
      if (path === '/api/rastreio/comprovante') return await rastreioComprovante(request, env, uploadReceipt);
      if (path === '/api/roleta/spin') return await roletaSpin(request, env);
      if (path === '/api/lead') return await leadBeacon(request, env, ids => loadVariants(request, env, ids));
      if (path === '/api/rec') return await recIngest(request, env);
      if (path === '/api/pixcopy') return await pixCopyBeacon(request, env);
      if (path === '/api/pixswitch') return await pixSwitch(request, env, ids => loadVariants(request, env, ids), ctx);
      if (path === '/email/descadastrar') return await unsubPage(request, env);
      if (path.startsWith('/velocidade/')) return await adminRoute(request, env, path);
      if ((m = path.match(/^\/webhooks\/(ironpay|pixzy|invictus|legacy|assetpay|buckpay|fastsoft|aura|unipay|vaultic|deflow|infinigate)$/))) return await gatewayWebhook(request, env, m[1], ctx);
      return new Response('Método não permitido', { status: 405 });
    }
    if (method !== 'GET' && method !== 'HEAD') return new Response('Método não permitido', { status: 405 });

    if ((m = path.match(/^\/api\/bump\/([A-Za-z0-9_-]{4,64})$/))) return await bumpInfo(env, m[1], ids => loadVariants(request, env, ids));
    if (path === '/api/bumpcfg') return await bumpConfig(env);
    if (path === '/api/shipping') return await shippingBeacon(env);
    if (path === '/api/wa') return await waPick(request, env);
    if (path === '/api/roleta') return await roletaState(request, env);
    if (path === '/api/coupon') return await couponCheck(env, new URL(request.url).searchParams.get('t'));
    { const sm = path.match(/^\/api\/pixstate\/([A-Za-z0-9_-]{4,64})$/); if (sm) return await pixState(env, sm[1]); }
    { const lm = path.match(/^\/api\/link\/([a-z0-9]{6,20})$/); if (lm) return await linkApi(env, lm[1]); }
    if (path === '/email/descadastrar') return await unsubPage(request, env);
    if (/^\/pedido\/[A-Za-z0-9_-]{4,64}$/.test(path)) return await env.ASSETS.fetch(new URL('/checkout', request.url)); // acompanhamento do pedido: a mesma página do checkout
    if ((m = path.match(/^\/api\/order\/([A-Za-z0-9_-]{4,64})$/))) return await orderStatus(env, m[1]);
    // arquivos do painel (JS/CSS): só para quem entrou no painel (o CSS da tela de login é liberado)
    if ((m = path.match(/^\/velocidade\/_a\/(admin[\w-]*\.(?:js|css))$/))) return (m[1] === 'admin.css' || await authed(request, env)) ? await env.ASSETS.fetch(request) : new Response('Não encontrado', { status: 404 });
    if (path === '/velocidade' || path.startsWith('/velocidade/')) return await adminRoute(request, env, path);
    if ((m = path.match(/^\/api\/recover\/([a-f0-9]{16,64})$/))) return await recoverData(env, m[1]);
    if ((m = path.match(/^\/recuperar\/([a-f0-9]{16,64})$/)) && validSid(m[1])) return recoverPage(m[1]);
    return null;
  } catch (err) {
    console.error('Erro:', err && err.stack || err);
    if (path.startsWith('/velocidade/api/')) return new Response(JSON.stringify({ ok: false, error: 'Erro interno: ' + String(err && err.message || err).slice(0, 300) }), { status: 500, headers: { 'content-type': 'application/json; charset=utf-8' } });
    // API do checkout sempre responde em JSON (assim o checkout mostra o erro de verdade, e não "falha de conexão")
    if (path.startsWith('/api/')) return new Response(JSON.stringify({ ok: false, error: 'Não foi possível concluir agora. Tente novamente em instantes.' }), { status: 500, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
    return new Response('Erro interno', { status: 500 });
  }
}
