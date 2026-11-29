// Worker da Pneustore: arquivos estáticos (dist/) + rotas dinâmicas do checkout (server/app.js).
import { handle } from './server/app.js';
import { guard } from './server/guard.js';
import { mailCron } from './server/mail.js';
import { recCleanup } from './server/rec.js';
import { lowConversionAlert } from './server/alerts.js';
import { syncPendingPix } from './server/pay.js';
import { autoAdvanceShipping } from './server/ship.js';
import { kvPut } from './server/db.js';
import { getLead, saveLead, addEvent, listLeadMeta, validSid } from './server/leads.js';

export default {
  // rotina automática (a cada 10 min): Pix pendentes, e-mails (lembrete do Pix e carrinho abandonado), limpeza das gravações e alerta de baixa conversão
  async scheduled(event, env, ctx) {
    ctx.waitUntil(Promise.all([mailCron(env), recCleanup(env).catch(() => {}), syncPendingPix(env).catch(e => console.error('syncPendingPix:', e.message)), lowConversionAlert(env).catch(() => {}),
      // avança as etapas de envio dos pedidos pagos nos horários definidos (server/ship.js > AUTO_SHIP) e registra a execução para o painel
      autoAdvanceShipping(env, { getLead, saveLead, addEvent, listLeadMeta, validSid }).then(r => kvPut(env, 'meta:shipAutoRun', { at: new Date().toISOString(), ...r })).catch(e => console.error('etapas automáticas:', e.message))]));
  },
  // cabeçalhos de segurança em todas as respostas
  async fetch(request, env, ctx) {
    const res = await this.serve(request, env, ctx);
    if (res.status === 101) return res;
    const out = new Response(res.body, res);
    out.headers.set('x-content-type-options', 'nosniff');
    out.headers.set('referrer-policy', 'strict-origin-when-cross-origin');
    const adm = new URL(request.url).pathname.startsWith('/velocidade');
    out.headers.set('x-frame-options', adm ? 'DENY' : 'SAMEORIGIN');
    // CSP: ninguém coloca a loja dentro de iframe de outro site (clone/golpe); sem <base> trocado e sem plugins
    out.headers.set('content-security-policy', (adm ? "frame-ancestors 'none'" : "frame-ancestors 'self'") + "; base-uri 'self'; object-src 'none'");
    if (adm) { out.headers.set('x-robots-tag', 'noindex, nofollow'); out.headers.set('cache-control', 'no-store'); }
    out.headers.set('strict-transport-security', 'max-age=31536000');
    out.headers.set('permissions-policy', 'camera=(), microphone=(), geolocation=()');
    return out;
  },
  async serve(request, env, ctx) {
    const g = await guard(request, env, ctx); // robôs, raspagem, armadilha e limites (server/guard.js)
    if (g) return g;
    const r = await handle(request, env, ctx);
    return r || env.ASSETS.fetch(request);
  }
};
