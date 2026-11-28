# Pneustore: continuar de onde paramos

Este arquivo é o ponto de partida. Quando o usuário digitar **"continue"** (ou qualquer primeira mensagem), execute o plano abaixo sem pedir confirmação a cada passo.

## Regras
- Fale **português do Brasil**, simples e direto. Respostas longas: comece pelo que ficou pronto e termine com "o que falta você fazer".
- Seja honesto sobre o que foi **testado** e o que **não** foi.
- Nunca peça nem cole **senhas/tokens** no chat. Chaves ficam nas variáveis da Cloudflare.
- **Não publique nada** (deploy, Worker, domínio) sem o usuário aprovar. Nunca vire o domínio sem checkout testado e aprovação.
- Código vai para a branch `main` de `https://github.com/painelpagamentos/pneustore`. Não abra pull request a menos que peçam.
- Commits terminam com as linhas de atribuição pedidas pela sessão (Co-Authored-By e, se existir, Claude-Session).

## Contexto resumido
A Pneustore (https://www.pneustore.com.br/, hoje em SAP Commerce Cloud) vai sair da plataforma atual para Cloudflare Worker + D1, com checkout próprio por Pix (o mesmo da Casa Estrelada), para não pagar taxas a terceiros.
**Decisão do usuário: o visual tem de ficar IGUAL ao site atual.** A marca é conhecida no Brasil inteiro; um visual genérico foi reprovado e não pode ir ao ar. Se não der para ficar igual, o usuário prefere manter o site atual.
O repositório já tem o checkout/painel/rastreio funcionando e uma vitrine **genérica e descartável** (só a lógica de carrinho/medida serve). O estado detalhado está em `CONTINUAR.md` no repositório.

## Plano ao digitar "continue"
1. **Baixar o projeto.** Se não existir a subpasta `pneustore/` aqui: `git clone https://github.com/painelpagamentos/pneustore pneustore`. Se existir: `git -C pneustore pull`. Leia `pneustore/CONTINUAR.md`, `pneustore/CLAUDE.md` e `pneustore/README.md`. Depois rode `npm ci` dentro de `pneustore/`.
2. **Ler o site atual pelo Chrome do usuário** (a Akamai bloqueia requisições automáticas, então use as ferramentas do Chrome: `read_page`/`get_page_text` e execução de JavaScript na aba, nunca `curl`/Playwright). Se as ferramentas do Chrome não estiverem disponíveis, avise o usuário para reabrir com `claude --chrome` e pare. Se aparecer CAPTCHA/"human check", avise na hora para o usuário resolver na aba e continue depois.
   Páginas: home, uma listagem/categoria de pneus, uma página de produto, o carrinho e o rodapé, em desktop (1440px) e celular (390px).
   Salve tudo em `pneustore/pneustore-ref/`:
   - HTML renderizado e screenshot de página inteira de cada página;
   - CSS carregados e lista de fontes (baixe os arquivos de fonte);
   - cores, fontes, tamanhos e espaçamentos via `getComputedStyle` (cabeçalho, menu, botões, cards, preço, filtros, rodapé);
   - logo, favicon, ícones, banners e imagens de ~20 produtos (baixe de dentro da página, com `fetch` no contexto da aba, que já tem os cookies válidos);
   - menu, categorias e mapa de URLs de produto (para `data/redirects.txt`).
   **Plano B** se baixar arquivos pela aba não funcionar: peça ao usuário para abrir cada página no Chrome e usar Ctrl+S → "Página da Web, completa" dentro de `pneustore-ref/`, e trabalhe a partir disso.
3. **Refazer a vitrine igual à atual** em `src/pages.mjs`, `src/layout.mjs` e `public/css/site.css`, copiando cores, fontes, logo, cabeçalho, menu, cards, filtros, textos e rodapé. Mantenha o que é técnico: contrato do carrinho (`localStorage.mdn_cart=[{id,q}]`), `dist/_data/variants.json`, `tracking.js`, botão "Finalizar compra" → `/checkout` + `mdnUtmQuery()`. Se o site atual tem buscador por medida, categorias ou filtros, replique o comportamento e a ordem deles.
4. **Comparar lado a lado**: tire screenshots da nova vitrine (`npx wrangler dev --port 8871` depois de `npm run build`; reinicie o dev após cada rebuild) nas mesmas páginas e tamanhos do original e mostre ao usuário **antes** de qualquer deploy. Ajuste até ele aprovar.
5. **Catálogo**: se o usuário tiver o CSV do SAP/feed do Google Merchant, rode `node scripts/import-catalog.mjs arquivo.csv`. Sem ele, extraia os produtos pelo Chrome (listagens e páginas de produto) e gere `data/products.json` (preço em centavos). Baixe as imagens para `public/img/` em webp (use `sharp`).
6. **Testar ponta a ponta** (gateway simulado, ver `CLAUDE.md` do repositório, Fase 4): produto → carrinho → checkout → Pix → pago → painel. Teste também em celular (390px) e confira que não há erro de JavaScript nem 404 em `/api`, `/_data`, `/assets`.
7. **Salvar**: commit na `main` e `git push`. Atualize o `CONTINUAR.md` com o novo estado.
8. **Responder ao usuário** no formato: o que ficou pronto → o que foi testado (e como) → o que falta **você** fazer → próximos passos.

## Perguntas em aberto (pergunte só quando for preciso decidir)
Pix ou cartão; regra de frete (CEP/transportadora); instalação/agendamento; preço e estoque ao vivo (D1) ou só no build; gateways e chaves; Utmify; Resend e domínio de envio; DNS/MX/SPF/DKIM; exportação de pedidos antigos antes de desligar o servidor atual.
