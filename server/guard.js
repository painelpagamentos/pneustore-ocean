// Proteções contra robôs, raspagem (scraping) e cópia do site. Roda no Worker ANTES de qualquer página, dado ou API.
// O que faz (cada item responde 403 ou 429, sem gastar banco à toa):
//  1. IP bloqueado (painel "Bloquear IP" ou pego na armadilha) -> 403 em tudo (menos avisos dos gateways e o painel).
//  2. Armadilha: link escondido (TRAP) que só robô segue; quem abre fica bloqueado por 24 h. O robots.txt proíbe esse caminho, então o Google não cai.
//  3. Programas de cópia/raspagem e robôs de IA/SEO pelo "user-agent" (curl, python, HTTrack, Scrapy, navegador sem tela, GPTBot, AhrefsBot...).
//     Buscadores e prévias de link (Google, Bing, WhatsApp, Facebook...) passam.
//  4. Catálogo (/products-index.json) só sai para páginas do próprio site (não abre direto nem por script de fora).
//  5. O CHECKOUT E O PIX FICAM FORA DE TUDO ISSO (/api/*, /checkout, /pedido/*, /obrigado, /_data/*): nenhuma proteção ali, a pedido do dono.
//  6. Limite de pedidos por IP (bindings de Rate Limiting do wrangler.jsonc): páginas, API e login do painel.
// Desligar só para teste local: variável GUARD_OFF=1.
import { isIpBlocked, blockIp } from './block.js';

export const TRAP = '/vitrine-completa';
const GOOD = /googlebot|google-inspectiontool|storebot-google|adsbot-google|mediapartners-google|googleother|bingbot|bingpreview|msnbot|duckduckbot|yandex(bot|images)|applebot|baiduspider|facebookexternalhit|facebookcatalog|meta-externalagent|whatsapp|telegrambot|twitterbot|linkedinbot|pinterest|slackbot|discordbot|skypeuripreview|vkshare|redditbot/i;
const BAD = /curl|wget|python|httpx|aiohttp|scrapy|requests|go-http-client|okhttp|java\/|jakarta|apache-httpclient|libwww|lwp::|winhttp|powershell|axios|node-fetch|undici|node\.js|got \(|\bphp\b|guzzle|ruby|perl|httrack|sitesucker|webcopier|webzip|teleport|offline explorer|webreaper|getright|website extractor|grabber|headlesschrome|phantomjs|puppeteer|playwright|selenium|webdriver|scrapingbee|scraperapi|zenrows|apify|crawler4j|nutch|heritrix|ahrefsbot|semrushbot|mj12bot|dotbot|petalbot|bytespider|gptbot|chatgpt-user|oai-searchbot|ccbot|claudebot|claude-web|anthropic-ai|perplexitybot|amazonbot|youbot|cohere-ai|diffbot|omgili|imagesift|timpibot|dataforseo|serpstat|blexbot|zoominfobot|seekport|megaindex|screaming frog|sitebulb|netpeak|archive\.org_bot|ia_archiver|scrapy|mechanize|colly|httpie|insomnia|postman|libcurl/i;
const DATA = /^\/(products-index\.json|_data\/)/;
const json = (o, status, extra) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...(extra || {}) } });
const deny = (status = 403, why = '') => new Response(status === 429 ? 'Muitos acessos em pouco tempo. Aguarde um minuto e tente de novo.' : 'Acesso negado.', { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex', 'x-guard': why || String(status), ...(status === 429 ? { 'retry-after': '60' } : {}) } }); // x-guard: motivo do bloqueio (ip, ua, trap, rate), para achar a causa de um "Acesso negado"

async function limited(binding, key) {
  if (!binding || typeof binding.limit !== 'function') return false;
  try { const r = await binding.limit({ key }); return !r.success; } catch (e) { return false; }
}

// devolve uma Response (bloqueio) ou null (pode seguir)
export async function guard(request, env, ctx) {
  if (env.GUARD_OFF === '1') return null;
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;
  // avisos dos gateways (servidor a servidor, com assinatura própria) não passam pelos filtros
  if (path.startsWith('/webhooks/')) return null;
  // checkout e Pix SEM nenhuma proteção (pedido do dono, 29/11/2026): nada aqui pode barrar ou atrasar a geração do Pix.
  // Inclui as APIs do checkout, a página do checkout/pedido/obrigado, a recuperação de carrinho e os dados que o checkout lê.
  if (path.startsWith('/api/') || path === '/checkout' || path.startsWith('/checkout/') || path === '/obrigado' || path.startsWith('/pedido/') || path.startsWith('/recuperar/') || path.startsWith('/email/') || path.startsWith('/_data/') || path === '/carrinho' || path.startsWith('/carrinho/')) return null;
  const ip = request.headers.get('cf-connecting-ip') || '';
  const ua = request.headers.get('user-agent') || '';
  const admin = path === '/velocidade' || path.startsWith('/velocidade/');
  // Acesso por um Worker/proxy de redirecionamento do dono (cabeçalho cf-worker, ou GUARD_PROXY=1): todos os visitantes chegam com o IP do Worker e sem os
  // cabeçalhos do navegador, então bloqueio por IP, armadilha, limite por IP e checagem de origem NÃO valem (barrariam todo mundo). Só o filtro de programas de cópia (user-agent) fica.
  const viaProxy = env.GUARD_PROXY === '1' || !!request.headers.get('cf-worker');

  // 6a. login do painel: no máximo 5 tentativas por minuto por IP
  if (admin && path === '/velocidade/login' && method === 'POST' && await limited(env.RL_LOGIN, 'login:' + ip)) return deny(429);
  if (admin) return null; // o painel tem senha própria (e o caminho não aparece em nenhum lugar público)

  // 1. IP bloqueado
  if (!viaProxy && ip && await isIpBlocked(env, ip)) return deny(403, 'ip');

  // 2. armadilha para robôs
  if (path === TRAP || path === TRAP + '/') {
    if (!viaProxy && ip && !GOOD.test(ua)) {
      const p = blockIp(env, ip, 'Robô: abriu a armadilha ' + TRAP + ' · ' + ua.slice(0, 60), Date.now() + 24 * 3600e3).catch(() => {});
      if (ctx && ctx.waitUntil) ctx.waitUntil(p); else await p;
    }
    return deny(403, 'trap');
  }

  // 3. programas de cópia/raspagem (buscadores e prévias de link passam)
  const good = GOOD.test(ua);
  if (!good && ((!viaProxy && (!ua || ua.length < 12)) || BAD.test(ua))) return deny(403, 'ua');

  // 4. dados da loja só para páginas do próprio site
  if (DATA.test(path) && !viaProxy) {
    const site = request.headers.get('sec-fetch-site') || '';
    const mode = request.headers.get('sec-fetch-mode') || '';
    let refOk = false; try { refOk = new URL(request.headers.get('referer') || '').host === url.host; } catch (e) { }
    if (mode === 'navigate' || (site ? site !== 'same-origin' : !refOk)) return json({ ok: false, error: 'Acesso negado.' }, 403);
  }

  // 5. API: POST só com Origin do próprio site
  if (method === 'POST' && path.startsWith('/api/')) {
    const origin = request.headers.get('origin') || '';
    if (origin !== url.origin) return json({ ok: false, error: 'Origem não permitida.' }, 403);
    if (await limited(env.RL_API, 'api:' + ip)) return json({ ok: false, error: 'Muitas tentativas. Aguarde um minuto.' }, 429, { 'retry-after': '60' });
    return null;
  }

  // 6b. páginas e dados: limite por IP (buscadores têm limite próprio, maior)
  if (method === 'GET' || method === 'HEAD') {
    if (!viaProxy && await limited(good ? env.RL_BOT : env.RL_PAGE, (good ? 'bot:' : 'pg:') + ip)) return deny(429, 'rate');
  }
  return null;
}
