# CLAUDE.md: Tirar uma loja de outra plataforma (WordPress/WooCommerce, Shopify, Nuvemshop…) e colocar no Cloudflare com o checkout pronto

Use este arquivo quando o pedido for: "tirar meu site da plataforma X e deixar o checkout pronto, igual ao da Casa Estrelada".
Foi exatamente isso que se fez na **Country Home** (WordPress/WooCommerce → Cloudflare Worker + D1, com o checkout da Casa Estrelada). O resultado serve de molde.

## Regras de trabalho com este usuário
- Fale **português do Brasil**, simples, direto. Em respostas longas, comece pelo que ficou pronto e termine com "o que falta você fazer".
- Seja honesto sobre o que foi **testado** e o que **não** foi (ex.: "testei local com gateway simulado").
- Código vai direto para a branch **`main`** do repositório da loja (o Cloudflare publica pelo Git). Não abra pull request a menos que peçam.
- Commits terminam com as linhas de atribuição pedidas pela sessão (Co-Authored-By e Claude-Session).
- Nunca peça nem cole **senhas/tokens no chat**. Chaves vão em Variáveis e segredos do Cloudflare (ou na caixa segura de credenciais, se existir).
- Repositório novo no GitHub: a integração geralmente **não consegue criar** (erro 403). Peça ao usuário para criar o repositório vazio e depois conecte com `add_repo`.
- Não decida sozinho por ele: visual, hospedagem, virada do domínio, cartão/parcelamento, frete. Pergunte (veja "Perguntas iniciais").

## Repositórios de referência (copiar daqui)
- **`painelpagamentos/countryhome`**: molde completo já migrado (site estático + checkout da Casa). Comece copiando `scripts/`, `src/`, `server/`, `public/assets/`, `public/js/`, `public/css/`, `worker.js`, `wrangler.jsonc`, `package.json`.
- **`painelpagamentos/natal`** (Casa Estrelada): origem do checkout (`src/worker/*.js`, `src/checkout/*.html`, `public/assets/checkout.*`, `admin*.js`).
- Se esses repositórios não estiverem na sessão: `list_repos` e `add_repo` (precisa de acesso de leitura).

## Arquitetura final (o que se entrega)
```
loja/
  package.json            scripts: build (node scripts/build.mjs); devDeps: wrangler@4, sharp, cheerio
  wrangler.jsonc          main worker.js; build.command; assets dist; run_worker_first; D1 DB; cron */10
  worker.js               entrada: rotas dinâmicas (server/app.js) ou arquivos estáticos
  server/                 backend do checkout (cópia da Casa Estrelada): app, pay, gateways, leads, db, mail, admin, rec, rastreio, links, whatsapp, alerts, bump
  scripts/                export-woo.mjs / normalize / fetch-images / build.mjs
  src/                    layout.mjs, pages.mjs (templates do site), checkout-page.html, obrigado-page.html
  public/                 css/ js/ img/ assets/ (checkout.css/js, admin*.js/css, rec/, wa.js…)
  data/                   products.json, categories_n.json, pages.json, testimonials.json (versionados)
  dist/                   gerado no deploy (não versionar)
```
- Site = **estático** (rápido, sem servidor). Só `/api/*`, `/webhooks/*`, `/velocidade*`, `/pedido/*`, `/recuperar/*`, `/email/*` passam pelo Worker (`run_worker_first`).
- Banco: **D1** (binding `DB`). O próprio Worker cria as tabelas. O deploy cria o D1 sozinho se `database_id` for omitido.
- Pagamento: **Pix** via gateways (Aura, BuckPay, IronPay, Pixzy, Invictus, Legacy, AssetPay, Unipay). O painel liga/desliga e ordena.

## Perguntas iniciais (faça antes de construir)
1. **Visual:** igual ao atual (padrão), ou base de outra loja, ou novo?
2. **Hospedagem:** GitHub + Cloudflare Workers (padrão). Quem cria o repositório vazio?
3. **Virada do domínio:** construir tudo e virar junto (padrão). Nunca virar sem checkout pronto.
4. **Cartão/parcelamento:** o checkout é **só Pix**. Se a loja hoje parcela no cartão, decidir: só Pix (e trocar os textos "em até Nx sem juros") ou adicionar cartão depois.
5. **Frete:** regras reais (os 3 fretes padrão da Casa são exemplo: grátis Correios, JadLog, Loggi). Editável no painel.
6. **Gateways e chaves** que vai usar; **pixel/token da Utmify**; **e-mail transacional** (Resend) e domínio de envio.
7. **Pedidos e clientes antigos** ficam na plataforma antiga: pedir exportação antes de desligar o servidor.
8. **E-mail do domínio/DNS:** preservar os registros de e-mail (MX/SPF/DKIM) ao trocar o apontamento.

## Fase 0: Diagnóstico da loja atual
- Plataforma: `curl -sL URL | grep -oiE 'woocommerce|shopify|nuvemshop|elementor|wp-content'`.
- WooCommerce: a **Store API pública** costuma estar aberta, sem senha: `/wp-json/wc/store/v1/products?per_page=100&page=N` (total no header `X-WP-Total`), `/products/categories`, `/wp-json/wp/v2/pages`.
- Anotar: nº de produtos/variações/imagens, categorias, páginas, tags (GTM, Google Ads, pixel do Meta), formas de pagamento atuais, URLs (`/produto/…`, `/categoria/…`).
- Tirar fotos da home/produto/categoria (Playwright em `/opt/node-tools/node_modules/playwright`; `NODE_PATH=/opt/node-tools/node_modules`; use `.cjs` se o projeto for `"type":"module"`) e extrair cores/fontes reais com `getComputedStyle`.

## Fase 1: Exportar dados e montar o site estático
1. **Produtos:** baixar tudo da Store API (3 páginas de 100). Variações: `GET /products/{id}` para cada id de `variations[]` (lento, ~7 s cada; rode em background com 8 threads). Salvar em `data/*_raw.json`.
2. **Imagens:** `scripts/fetch-images.mjs` baixa e gera webp com `sharp` (grande 1100px, miniatura 480px) em `public/img/<md5>.webp` e `-s.webp`. Mapa `data/image-map.json`. ~560 imagens ≈ 100 MB (ok para GitHub).
3. **Normalizar:** `scripts/normalize.mjs` → `data/products.json` (preço em centavos, variações com `attrs`, imagens mapeadas) e `data/categories_n.json`.
4. **Conteúdo:** páginas institucionais (frete, trocas, privacidade, sobre, contato) em `data/pages.json`; depoimentos em `data/testimonials.json` (extraídos do HTML da home).
5. **Build:** `scripts/build.mjs` gera `dist/`: home, `/categoria/<caminho>/`, `/produto/<slug>/` (JSON-LD, galeria, escolha de variação, CEP, favoritos), carrinho, busca (`products-index.json`), favoritos, páginas, `sitemap.xml`, `robots.txt`, `_redirects` (URLs antigas) e `_headers`.
6. **Parcelas:** replicar a regra do site antigo (na Country Home: até 6x, parcela mínima ≈ R$ 30).
7. Preview: `npx wrangler dev --port 88xx` e conferir lado a lado com screenshots do site antigo. **Reinicie o `wrangler dev` depois de rebuildar** (ele guarda o manifesto de assets).

## Fase 2: Checkout igual ao da Casa Estrelada
1. Copiar `server/*.js` (de `natal/src/worker`), `public/assets/` (`checkout.css/js`, `obrigado.js`, `admin*.js/css`, `qrcode.js`, `rastreio.*`, `wa.js`, `rec/`, ícones de frete) e as páginas `src/checkout-page.html`, `src/obrigado-page.html`.
2. `server/app.js`: roteador só das rotas dinâmicas (retorna `null` para o resto). `worker.js`: usa `handle()` e cai em `env.ASSETS.fetch`. Cron `*/10`: `mailCron`, `recCleanup`, `syncPendingPix`, `lowConversionAlert`.
3. **Contrato de dados (essencial):**
   - Carrinho do site: `localStorage.mdn_cart = [{ id: <id da variação (ou do produto simples)>, q }]`.
   - Servidor e checkout leem `dist/_data/variants.json`: `{ id: { id, productId, handle, productTitle, variantTitle, price(centavos), compare, image, available, sku } }` (gerado no build) e `/_data/reviews.json` (`{}`).
   - `public/js/tracking.js`: guarda UTMs em `mdn_utms` (formato da Casa, com `at`), expõe `window.mdnUtmQuery()` e `window.mdnNotifyCart()` (avisa o painel do carrinho abandonado por `POST /api/lead`, `stage:'cart'`).
   - Link "Finalizar compra" → `/checkout` + `mdnUtmQuery()`. Em cada página do site: `tracking.js`, `wa.js`, `rec/loader.js` (ajustar o regex `critical` para o caminho do carrinho) e o script de UTM da Utmify.
   - `/pedido/<hash>` serve a mesma página `/checkout` (acompanhamento). `/obrigado` e `/checkout` são `dist/obrigado.html` e `dist/checkout.html` (geradas de `src/*-page.html` + injeção no `<head>`).
4. **Rebrand obrigatório** (script de substituição; conferir com grep):
   - Nome, domínio, logo, favicon, telefone/WhatsApp, razão social e CNPJ, endereço no rodapé do e-mail, cor da marca (`--ck-brand`, `ADM_CFG.brand`), chave do cookie de admin (`...-admin-v1`), plataforma enviada à Utmify (`env.UTMIFY_PLATFORM`).
   - Trocar a fonte (Ysabeau da Casa) pela da loja nova e remover o `@font-face`.
   - Textos de Natal/emojis do admin (`hiNamed`, `hiAnon`, `bye`), assuntos de e-mail e exemplo de e-mail de teste.
   - **Remover/neutralizar o que é da Casa:** URL do **Pushcut** (`alerts.js`: só liga com `env.PUSHCUT_URL`), order bump de espumante (`bump.js` fica inerte porque os IDs não coincidem), números de WhatsApp, pixel da Utmify.
5. Checkout só Pix: manter a frase de Pix e retirar logos de cartão se a loja não aceitar cartão.

## Fase 3: Deploy (Cloudflare Workers Builds)
- `wrangler.jsonc` precisa de `"build": {"command": "node scripts/build.mjs"}` para o `npx wrangler deploy` gerar o `dist/` sozinho (senão: "assets.directory does not exist").
- **Tudo que o build lê tem de estar no Git.** Erro real: `data/pages_raw.json` estava no `.gitignore` e o build falhou na nuvem. Valide com **clone limpo**: `git clone --depth 1 … /tmp/x && cd /tmp/x && npm ci && npx wrangler deploy --dry-run`.
- Wrangler 4 (`^4.0.0`). O D1 é criado no 1º deploy (`database_name` sem `database_id`); se falhar, criar no painel e informar o ID.
- Endereço de teste (`*.workers.dev`): variável de build `NOINDEX=1` marca noindex e bloqueia o robots. Remover na virada.
- **O usuário faz** (a integração não alcança): criar o Worker conectado ao repositório no Cloudflare, comando de build `npm run build` (ou vazio, pois o `wrangler.jsonc` já roda), deploy `npx wrangler deploy`, e cadastrar as variáveis.
- Variáveis: `ADMIN_TOKEN`; chave do gateway (`AURA_API_KEY`, `BUCKPAY_API_TOKEN`+`BUCKPAY_USER_AGENT`, `PIXZY_API_TOKEN`, `IRONPAY_*`, `INVICTUS_API_KEY`, `LEGACY_*`, `ASSETPAY_*`, `FASTSOFT_SECRET_KEY`, `UNIPAY_PUBLIC_KEY`+`UNIPAY_SECRET_KEY` (+ `UNIPAY_WEBHOOK_SECRET`)); `UTMIFY_API_TOKEN`; `RESEND_API_KEY`; `PUBLIC_BASE_URL=https://<dominio>`; opcional `PUSHCUT_URL`.

## Fase 4: Teste ponta a ponta (obrigatório antes de dizer "pronto")
- Gateway simulado local: servidor Node em `127.0.0.1:9101` com `POST /transactions` (devolve `{data:{transaction_id, br_code}}`), `GET /transactions/:id` (status) e `GET /pay/:id` (marca pago). Subir o Worker com:
  `npx wrangler dev --port 88xx --persist-to /tmp/st --var ADMIN_TOKEN:tk --var PIXZY_API_TOKEN:t --var PIXZY_API_BASE:http://127.0.0.1:9101 --var GATEWAY:pixzy`
  (o override é **`PIXZY_API_BASE`**, não `PIXZY_BASE`).
- Playwright: produto → escolher variação → adicionar → `/carrinho/` → "Finalizar compra" → preencher (`f_nome`, `f_mail`, `f_cel`, `document`; depois `zip`, `street`, `number`, `neighborhood`, `city`, `state`) → `#ck-gen` (Gerar Pix) → conferir Pix na tela.
- Pagar: `POST /webhooks/pixzy` com `{"transaction":{"id":"<tx>","status":"paid","metadata":{"pedido_id":"<hash do pedido, ex.: pz_tx-...>"}}}` (ver o hash na tela do Pix) → `/api/order/<hash>` deve dar `paid`.
- Conferir: painel (`GET /velocidade/api/leads` com `Authorization: Bearer <token>`), `/api/rastreio` com o CPF (válido), `/obrigado`, UTMs em `mdn_utms`, console sem erro de JS e sem 404 em `/api`, `/_data`, `/assets`.
- Admin: POSTs exigem também o cabeçalho `x-admin: 1`.

## Armadilhas já encontradas
- Wrangler dev não vê arquivos novos após rebuild: reinicie.
- `sleep` longo no shell é bloqueado: use `run_in_background` + laço `until`, ou espere a notificação.
- Heredocs com `rm`/aspas complicadas podem ser barrados pela segurança: escreva o script em arquivo com a ferramenta de escrita e rode.
- Ao tirar atributos HTML em limpeza (cheerio), não remova o `id` do contêiner que você usa para ler o resultado.
- Preço da Store API vem em centavos (`currency_minor_unit: 2`).
- Valores monetários no JS do checkout: usar separador de milhar (`R$ 1.099,90`), importante para enxoval/itens caros.
- O servidor **sempre** recalcula o preço pelo `variants.json`; nunca confie no preço do navegador.
- Mailing: o domínio de envio precisa estar verificado no Resend; sem `RESEND_API_KEY` os e-mails não saem.

## Virada do domínio (só com tudo pronto)
1. Checkout testado com compra real de baixo valor no endereço de teste; gateways e chaves ok; cartão/parcelamento e frete decididos; textos do site coerentes com "só Pix".
2. Pedidos/clientes antigos exportados da plataforma antiga.
3. Tirar `NOINDEX=1`; apontar o domínio ao Worker (Cloudflare → Custom Domains); manter MX/SPF/DKIM.
4. Conferir `sitemap.xml`, redirecionamentos (`_redirects`), GTM/Google Ads e fazer um pedido final. Só então desligar o servidor antigo.

## Resposta final ao usuário (modelo)
Resumo do que ficou pronto → o que foi testado (e como) → o que falta **você** fazer (Cloudflare, variáveis, decisões) → próximos passos.
