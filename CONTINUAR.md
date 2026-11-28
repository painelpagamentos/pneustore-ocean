# CONTINUAR: estado do projeto Pneustore (leia isto primeiro)

Se o usuário disser "continue", comece lendo este arquivo, o `CLAUDE.md` e o `README.md`. Responda em português do Brasil.

## Objetivo
Tirar a Pneustore (https://www.pneustore.com.br/, hoje em SAP Commerce Cloud) da plataforma atual e rodar em Cloudflare Worker + D1, com checkout próprio (Pix, igual ao da Casa Estrelada), para não pagar taxas a terceiros.

## Decisão do usuário (importante)
- **O visual tem de ser IGUAL ao site atual.** A marca é conhecida no Brasil inteiro. O esqueleto que existe hoje em `src/` e `public/css/site.css` é **genérico e foi reprovado**: não pode ir ao ar. Se não for possível ficar igual, o usuário prefere manter o site atual.
- Nada foi publicado: sem Worker, sem domínio, sem deploy. Só o código no GitHub (`painelpagamentos/pneustore`, branch `main`).

## O que existe e funciona (testado local, gateway Pix simulado)
- `server/`, `public/assets/`, `src/checkout-page.html`, `src/obrigado-page.html`, `worker.js`, `wrangler.jsonc`: checkout, painel /admin, rastreio, gateways, e-mails (vindos da Country Home, renomeados para Pneustore). Reaproveitar.
- Contrato com o checkout: `localStorage.mdn_cart=[{id,q}]` e `dist/_data/variants.json` (preço sempre recalculado no servidor). Não mudar.
- Vitrine genérica (descartável, só a lógica serve): buscador por medida, filtros, carrinho (`public/js/site.js`, `src/pages.mjs`, `src/layout.mjs`).
- `scripts/import-catalog.mjs`: importa catálogo de CSV para `data/products.json`. `data/products.json` tem 12 pneus de EXEMPLO.
- Teste ponta a ponta: produto → carrinho → checkout → Pix → pago → painel (passou). Script de referência: `CLAUDE.md`, Fase 4.

## Bloqueio atual
A Akamai bloqueia acesso automatizado ao site (403 "Access Denied"). Só dá para ler o site pelo Chrome do usuário (`claude --chrome`) ou por arquivos que ele mande.

## Próximos passos
1. Obter a referência do site atual em `pneustore-ref/` (HTML renderizado, screenshots desktop 1440 e celular 390 de home, listagem, produto, carrinho e rodapé; CSS; fontes; computed styles; logo, ícones, banners; ~20 imagens de produto; menu/categorias; mapa de URLs). O pedido pronto para colar no `claude --chrome` está no fim deste arquivo.
2. Refazer a vitrine copiando a marca (cores, fontes, logo, cabeçalho, cards, filtros, rodapé, textos), mantendo só o que é técnico (carrinho/checkout). Comparar lado a lado com screenshots do original e mostrar ao usuário ANTES de qualquer deploy.
3. Importar o catálogo real (CSV do SAP, feed do Google Merchant ou extração) e as imagens. Montar `data/redirects.txt` com as URLs antigas do SAP.
4. Perguntas ainda em aberto: Pix ou cartão; regra de frete (CEP/transportadora); instalação/agendamento; preço e estoque ao vivo (D1) ou só no build; gateways e chaves; Utmify; Resend; domínio, MX/SPF/DKIM; exportação de pedidos antigos.
5. Deploy só com o usuário aprovando: Worker na Cloudflare ligado ao repositório, build `npx wrangler deploy`, `NOINDEX=1` no endereço de teste, variáveis (`ADMIN_TOKEN`, chave do gateway, `UTMIFY_API_TOKEN`, `RESEND_API_KEY`, `PUBLIC_BASE_URL`). Nunca virar o domínio sem checkout testado e aprovação.

## Pedido para colar no `claude --chrome` (computador do usuário)
> Abra https://www.pneustore.com.br/ no meu Chrome. Para a home, uma página de categoria/listagem de pneus, uma página de produto, o carrinho e o rodapé, em desktop (1440px) e celular (390px): (1) salve o HTML renderizado de cada página; (2) salve um screenshot de página inteira de cada uma; (3) salve os arquivos CSS carregados e a lista de fontes usadas; (4) extraia com getComputedStyle as cores, fontes, tamanhos e espaçamentos de cabeçalho, botões, cards de produto, preço, filtros e rodapé; (5) baixe logo, favicon, ícones, banners e as imagens de 20 produtos; (6) liste as URLs de menu e categorias e o mapa de URLs de produto. Se aparecer CAPTCHA, eu resolvo na aba. Guarde tudo numa pasta `pneustore-ref/`, compacte em zip e coloque a pasta no repositório pneustore.
