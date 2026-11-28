# Pneustore (esqueleto)

Loja de pneus em Cloudflare Worker + D1, com o checkout Pix da Casa Estrelada. Site estático gerado em `dist/` e rotas dinâmicas em `server/`.

## Estado atual
- Checkout, painel `/admin`, rastreio e gateways: copiados da Country Home e renomeados para Pneustore (testados com gateway simulado).
- Vitrine de pneus: home com **buscador por medida** (largura/perfil/aro), `/pneus/` com filtros, páginas por medida e por marca, produto, carrinho, busca.
- **O catálogo atual (`data/products.json`) tem 12 pneus de EXEMPLO.** Troque pelo catálogo real: `node scripts/import-catalog.mjs catalogo.csv`.

## Pendências (marcadas com `[...]` no texto do site)
- Razão social, CNPJ, endereço, WhatsApp, Instagram: `src/lib.mjs` e `server/mail.js` (rodapé do e-mail).
- Textos das páginas: `data/pages.json`. Logo e cor: `public/img/site/` (`npm run assets` gera uma logo provisória) e a cor `#0b4ea2` (provisória).
- Frete: regras reais (o painel já permite editar; os ícones de frete são da Country Home).
- Mapa de redirecionamentos das URLs do SAP Commerce: `data/redirects.txt` (uma linha por regra: `/antigo /novo 301`).
- Pixel da Utmify: variável de build `UTMIFY_PIXEL_ID`. Desconto no Pix: variável de build `PIX_OFF` (% , padrão 0).
- Preço e estoque ainda vêm do build (`data/products.json`). Para atualizar sem rebuild, o próximo passo é guardar preço/estoque no D1.
- Order bump de espumante (`server/bump.js`): inerte (IDs não existem aqui); pode ser removido.

## Comandos
`npm ci` · `npm run build` · `npx wrangler dev` · `npx wrangler deploy` (o build roda sozinho). Teste local do Pix: ver `CLAUDE.md` (Fase 4).
