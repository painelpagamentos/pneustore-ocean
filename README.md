# Pneustore

Loja de pneus em Cloudflare Worker + D1, com o checkout Pix da Casa Estrelada. Site estático gerado em `dist/` e rotas dinâmicas em `server/`.
Visual copiado do site atual (pneustore.com.br): veja `pneustore-ref/compare/` para os comparativos lado a lado. Estado detalhado: `CONTINUAR.md`.

## Estrutura
- `src/layout.mjs`, `src/pages.mjs`, `src/icons.mjs`: templates (topo, menu, rodapé, home, listagem, produto, carrinho em gaveta).
- `public/css/site.css`, `public/js/site.js`: estilo e comportamento (carrosséis, buscador por medida, filtros, carrinho `localStorage.mdn_cart=[{id,q}]`).
- `data/products.json` (5.191 produtos com estoque, preço em centavos), `categories.json`, `site.json` (banners, menus, marcas), `oos.json`, `featured.json`, `image-map.json`.
- `scripts/`: `extract-ref.mjs`, `normalize.mjs`, `fetch-images.mjs` (refazer dados a partir de `pneustore-ref/`), `build.mjs`, `compare-shots.mjs`.

## Comandos
`npm ci` · `npm run build` · `npx wrangler dev --port 8871` (reinicie depois de cada build) · `npx wrangler deploy` (o build roda sozinho). Teste local do Pix: ver `CLAUDE.md` (Fase 4).
