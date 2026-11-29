// Catálogo de preços em partes (dist/_data/vb/<n>.json): o servidor lê só a parte dos produtos do carrinho.
// Ler o catálogo inteiro (1,7 MB) a cada Pix pode estourar o limite de processamento do Worker no plano grátis (10 ms de CPU).
// A mesma função é usada no build (scripts/build.mjs) e no Worker (server/app.js).
export const BUCKETS = 64;
export const bucketOf = id => { let h = 0; for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h % BUCKETS; };
