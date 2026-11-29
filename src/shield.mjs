// Anti-clone no navegador: se a página for aberta fora dos domínios da loja (cópia do site, proxy de golpe, HTTrack salvo),
// manda o cliente para o site verdadeiro; também impede abrir a loja dentro de iframe de outro site.
// Domínios permitidos: variável de build ALLOWED_HOSTS (separados por vírgula) + www.pneustore.com.br e pneustore.com.br;
// no endereço de teste (NOINDEX=1) libera também *.workers.dev. Os nomes vão em base64 para não serem trocados por "localizar e substituir".
import { SITE } from './lib.mjs';
const home = new URL(SITE.url);
const hosts = [...new Set([home.host, home.host.replace(/^www\./, ''), ...String(process.env.ALLOWED_HOSTS || '').split(',').map(s => s.trim()).filter(Boolean), 'localhost', '127.0.0.1'])];
const suffix = process.env.NOINDEX === '1' ? ['.workers.dev'] : [];
const b64 = s => Buffer.from(s).toString('base64');
export const SHIELD = `<script>(function(){try{var h=location.hostname,a=atob("${b64(hosts.join('|'))}").split("|"),s=atob("${b64(suffix.join('|'))}").split("|").filter(Boolean),ok=a.indexOf(h)>-1||s.some(function(x){return h.slice(-x.length)===x});if(!ok){location.replace(atob("${b64(home.origin)}")+location.pathname+location.search);return}if(window.top!==window.self){window.top.location=window.self.location}}catch(e){}})();</script>`;
