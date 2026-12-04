# CONTINUAR: estado do projeto Pneustore (leia isto primeiro)

Se o usuário disser "continue", comece lendo este arquivo, o `CLAUDE.md` e o `README.md`. Responda em português do Brasil.

## Objetivo
Tirar a Pneustore (https://www.pneustore.com.br/) da plataforma atual e rodar em Cloudflare Worker + D1, com checkout próprio (Pix, igual ao da Casa Estrelada), para não pagar taxas a terceiros.
Observação: o site atual **não é SAP Commerce**; é a plataforma **Verum Commerce** (Next.js), com imagens em `static.verumcommerce.com.br`.

## Decisão do usuário (importante)
- **O visual tem de ser IGUAL ao site atual.** Se não for possível, o usuário prefere manter o site atual.
- Nada foi publicado: sem Worker, sem domínio, sem deploy. Só o código no GitHub (`painelpagamentos/pneustore`, branch `main`).

## Estado em 28/11/2026
### Pronto (vitrine nova, igual à atual) — VISUAL APROVADO PELO USUÁRIO em 28/11/2026
- Referência do site atual capturada pelo Chrome do usuário em `pneustore-ref/`: HTML renderizado, CSS, fontes, estilos computados (`styles/*.json`), links, prints (`screens/`, desktop 1440 e celular 390) de home, listagem, produto, tela de serviços, checkout e carrinho (gaveta), menus abertos.
- Vitrine refeita copiando cores (`#4e008e`, `#68dcfa`, `#320061`), fonte (Arial), logo, topo (faixa, testeira, busca, menu com submenus, CEP), banners, buscador (medida/veículo/placa + tipos), vitrines, marcas, categorias, serviços, newsletter, rodapé, listagem com filtros/ordenação/paginação, página de produto (galeria, Inmetro, preço Pix + parcelas, abas) e carrinho em gaveta lateral. Arquivos: `src/layout.mjs`, `src/pages.mjs`, `src/icons.mjs`, `public/css/site.css`, `public/js/site.js`.
- Comparativos lado a lado (atual × nova): `pneustore-ref/compare/*.jpg` (gerados por `scripts/compare-shots.mjs`).
- **URLs iguais às do site atual** (produto `/pneu-...-ID`, categoria `/pneus/pneus-de-carro/passeio`, marca `/marca/x`, `/promocoes`, `/todos`). Produtos sem estoque: o 404 redireciona para a categoria (`data/oos.json`).
- Catálogo real extraído pelo Chrome: 11.670 produtos; **5.191 com estoque viraram páginas** (`data/products.json`, preço em centavos = preço no Pix do site atual; ficha técnica de 5.016). Fotos em `public/img/p/` (webp 500px, até 3 por produto, só uma versão de cada para caber no limite de arquivos; produtos sem foto no servidor de origem usam `sem-foto.svg`). Banners/marcas/selos em `public/img/s/`. Nenhuma imagem é carregada do servidor da plataforma antiga.
- Páginas institucionais com o texto do site atual (`data/pages.json`, via `scripts/import-pages.mjs`): garantia, privacidade, informações técnicas, trocas, montagem, Protect, nossas lojas, serviços e FAQ com as 7 áreas (perguntas e respostas). Atenção: o texto do FAQ de pagamento fala de cartão/boleto como no site atual.
- Checkout com a marca certa (roxo, logo, CPX Distribuidora S/A, CNPJ 10.158.356/0001-01).

### Gateway InfiniGate (29/11/2026)
- Integrado em `server/gateways.js` (prefixo de pedido `ig_`, aviso em `/webhooks/infinigate`). Variáveis na Cloudflare: `INFINIGATE_DEPOSIT_KEY` (chave deposit) e `INFINIGATE_WEBHOOK_KEY` (chave webhook, obrigatória); opcional `PAYMENT_GATEWAYS=infinigate` para usar só ela. A chave de saque não é usada (a loja só recebe).
- A InfiniGate não tem rota de consulta: o Pix criado fica no D1 (`ig:<id>`) e só um aviso com assinatura HMAC válida (até 5 min), do mesmo id e com o valor certo marca o pedido como pago. O `webhookUrl` vai automático quando o site está em https.
- Testado local com InfiniGate simulada: Pix gerado (R$ 236,79 enviado como 236.79, CPF e externalId certos); aviso com assinatura falsa e aviso antigo recusados (401); valor pago a menor não marca pago; aviso certo marca pago; aviso repetido não duplica; painel mostra pago. Não testado com a InfiniGate de verdade.

### Segurança (29/11/2026)
- **Painel mudou de /velocidade para /velocidade** (o /velocidade dá 404). Os arquivos do painel saíram de /assets e só são entregues para quem entrou (/velocidade/_a/). O caminho do painel não aparece no robots.txt nem no JS público.
- Proteções no Worker (`server/guard.js`), que agora roda antes de páginas, dados e API (`run_worker_first`; imagens, CSS e JS continuam saindo direto):
  - bloqueia programas de cópia e raspagem e robôs de IA/SEO pelo user-agent (curl, python, HTTrack, Scrapy, navegador sem tela, GPTBot, AhrefsBot...); Google, Bing e prévias de link (WhatsApp, Facebook...) passam;
  - armadilha `/vitrine-completa` (link escondido, proibido no robots.txt): quem abre fica com o IP bloqueado por 24 h (aparece no painel, em Bloquear IP);
  - catálogo e preços (`/products-index.json`, `/_data/*`) só saem para páginas do próprio site;
  - POST em /api só com Origin do próprio site;
  - limite por IP (Rate Limiting do Workers): páginas 120/min, buscadores 600/min, API 30/min, login do painel 5/min.
- No navegador: (o redirecionamento anti-clone para www.pneustore.com.br foi retirado em 29/11 a pedido do dono) bloqueio de iframe (CSP frame-ancestors + X-Frame-Options), navegador controlado por robô (navigator.webdriver) não recebe o catálogo completo, fotos sem arrastar nem botão direito.
- robots.txt proíbe robôs de IA e de SEO.
- Testado local: 30 verificações (bloqueios, armadilha, limites, painel com e sem senha) + compra normal no Chrome (listagem, carrinho, Pix) + painel.
- Custo: cada página vista agora conta como 1 requisição do Worker (grátis até 100 mil por dia; plano pago US$ 5/mês = 10 milhões por mês). Recomendado no painel da Cloudflare quando o domínio estiver lá: Bot Fight Mode, Hotlink Protection e Email Obfuscation (Security/Scrape Shield).
- Para teste local com curl ou Playwright: variável GUARD_OFF=1 desliga os filtros.

### Checkout, WhatsApp e pixels (29/11/2026)
- Checkout e página de obrigado com o visual do site: Arial, roxo #4e008e, campos de 40px com raio 6, botões de raio 8, faixa roxa no topo, valores em roxo (sem a fonte Lato e sem o verde antigo).
- Botão flutuante de WhatsApp retirado do site; botões de WhatsApp retirados do checkout (tela do Pix) e da página de obrigado. Continuam como texto: o link "Whatsapp (16) 99764-8401" na faixa do topo e as frases "Rastreio/Suporte pelo WhatsApp" no checkout.
- Pixels: tudo que havia foi retirado (pixel antigo da UTMify por variável e a correspondência avançada do pixel da Meta no checkout). Entraram os dois scripts novos enviados pelo dono (`src/tags.mjs`, colados como vieram): pixel da UTMify (pixelId 6b0bad1e6bf3cae5c52fad7b) e script de UTMs da UTMify, em todas as páginas, no checkout e no obrigado. A venda continua indo para a UTMify pelo servidor (UTMIFY_API_TOKEN).
- Obs.: `wrangler dev` roda o build sozinho ao iniciar (build.command); não rode `node scripts/build.mjs` ao mesmo tempo (a pasta dist fica travada).

### Pix sem proteções e frete (29/11/2026)
- A pedido do dono, o checkout e o Pix ficam FORA de todas as proteções (`server/guard.js` não mexe em /api/*, /checkout, /pedido/*, /obrigado, /carrinho, /recuperar/*, /email/*, /_data/*): sem filtro de robô, sem checagem de origem, sem limite por IP. A armadilha de robô não bloqueia mais o checkout; só vale o IP bloqueado à mão no painel.
- Erro no servidor em /api agora volta em JSON, e o checkout mostra a mensagem de verdade (antes aparecia "Falha de conexão" para qualquer resposta que não fosse JSON).
- Testado local: Pix gerado com navegador normal, sem Origin, com user-agent de script, de IP pego na armadilha e 35 vezes seguidas no mesmo IP (35 de 35).
- Frete: "Frete Grátis - Correios" virou "Frete Grátis - Pneu Store" (com o logo da Pneustore no checkout). Se o nome antigo estiver salvo no painel, aparece o novo automaticamente.

### Promoção Queima de Estoque Black Friday (29/11/2026)
- `data/promos.json`: 6 pneus vendidos só em jogo de 4 por preço fechado, com a etiqueta "Promoção Queima de Estoque Black Friday!": Formula Evo 13 (10070390), Cinturato P1 14 (16002501) e Itaro IT203 15 (16000051) por R$ 539,99; Cinturato P7 16 (10070369) por R$ 899,90; Primacy 4+ 17 (16003626) por R$ 1.099,90; Pilot Sport 5 18 (16004056) por R$ 2.249,90.
- Cada unidade no carrinho = 1 jogo de 4 ("Jogo com 4 pneus - ..."); o checkout e o Pix cobram o preço do jogo (variants.json). Preço "de" = 4 x o preço cheio de 1 pneu. Aparecem primeiro nas listagens e em /promocoes.
- Para mudar/encerrar: editar ou apagar itens em `data/promos.json` e publicar.
- Testado local: preços no catálogo do checkout, Pix de 1 jogo Michelin 18 + 2 jogos Formula 13 = R$ 3.329,88 (certo), telas de produto, promoções e carrinho.

### Falha ao gerar o Pix no site publicado (29/11/2026)
- Provável causa: a cada Pix o Worker lia o catálogo inteiro de preços (variants.json, 1,7 MB, ~7 ms de CPU só para ler); com o resto do pedido passa do limite de 10 ms de CPU do plano grátis e a Cloudflare devolve página de erro (o checkout antigo mostrava "Falha de conexão").
- Correção: o catálogo também sai em 64 partes (`dist/_data/vb/<n>.json`, `server/vbucket.js`) e o Worker lê só a parte dos produtos do carrinho (~0,13 ms) no /api/pix e no /api/lead.
- A versão dos arquivos do checkout (?v=) agora muda a cada build, para o navegador não usar o JS antigo guardado (antes ficava ?v=28 com cache de 7 dias).
- Não confirmado no site publicado (sem acesso aos logs da Cloudflare). Se ainda falhar, o checkout novo mostra o código do erro.

### Celular rolando para cima sozinho (29/11/2026)
- Não reproduzido no emulador (home, listagem, produto, checkout e tela do Pix ficaram parados, inclusive simulando a barra de endereço). Ajustes preventivos para celular de verdade: banner só troca sozinho quando está na tela e ninguém está tocando; carrosséis só trocam com gesto de lado (rolar para cima/baixo não mexe neles); "resize" só de altura (barra de endereço) é ignorado; o checkout só sobe a tela quando a etapa muda de verdade; `overflow-anchor:none` nos blocos que se redesenham.
- Se continuar: perguntar em qual página, qual celular/navegador e se acontece parado ou rolando.

### iPhone pulando para cima + card clicável (29/11/2026)
- Dono: iPhone/Safari, em todas as páginas, rolando. Suspeito principal: gravador de sessões (rrweb, "Ao vivo e gravações"), ligado por padrão no site inteiro e que acompanha cada rolagem/mudança (a UTMify mexe em ~300 links). Agora o gravador NÃO roda em iPhone/iPad (`public/assets/rec/loader.js`): sessões de iPhone deixam de aparecer no painel.
- Também: menu lateral e carrinho fechados ficam `visibility:hidden` (fixos fora da tela atrapalham a rolagem no Safari); sem scroll-snap no carrossel de serviços; loader.js e wa.js com ?v= novo a cada build (cache de 7 dias segurava a versão antiga).
- Card de produto inteiro clicável (home, vitrines e listagem), menos os botões (Comprar continua só colocando no carrinho).
- Não testado em iPhone de verdade. Se continuar, próximo suspeito: scripts da UTMify (testar desligando temporariamente, com o OK do dono).

### Checkout: − / + e sem "Forma de pagamento" (29/11/2026)
- Retirado do resumo do checkout o bloco "Forma de pagamento: pix".
- Cada item do resumo tem − e + (no −, com 1 unidade, vira lixeira e tira o item); salva no carrinho do site (mdn_cart) e atualiza o painel. Não aparece em link de pedido nem em brinde; some depois que o Pix é gerado (o valor do Pix não muda).
- Testado local: totais certos ao aumentar e remover, Pix gerado com o total ajustado.

### Rastreio no painel, botão no obrigado e rodapé (29/11/2026)
- Toda consulta em /rastreio (por CPF) grava no pedido: primeira, última e quantas vezes (`trackFirst/trackLast/trackCount`, evento "Cliente consultou o rastreio"), sem mudar a ordem dos pedidos.
- Painel → Envios: coluna "Cliente rastreou?" (Já rastreou + quando e quantas vezes / Nunca rastreou) e filtro com o mesmo nome. Pedidos pagos antes desta versão aparecem como "Nunca rastreou" até o cliente consultar.
- Página de obrigado: "Rastrear pedido" também em "Aguardando confirmação" e em "Pedido não encontrado"; vai para /rastreio/ já com o CPF da compra (abre direto nos pedidos).
- Rodapé: retirado o bloco "Formas de pagamento / pix / Pagamento à vista no Pix..." (fica só a linha da empresa).
- Testado local: consulta por CPF marcou os pedidos; painel mostrou os dois estados; botão do obrigado abriu o rastreio com os pedidos.

### Avaliações dos produtos da promoção (29/11/2026)
- `data/avaliacoes.json`: 26 avaliações por produto nos 6 pneus da Queima de Estoque, enviadas pelo dono (planilha; ele confirmou que são de clientes reais).
- Página do produto: seção "Opiniões do produto" logo abaixo da descrição (estilo Mercado Livre/Shopee): média, estrelas, barras por nota e lista com 5 por vez e botão "Ver mais avaliações". Nome aparece abreviado (ex.: "Wesley S.").
- As estrelas e o número ao lado do título continuam sendo os do site antigo.
- Para adicionar avaliações a outros produtos: incluir o id do produto em `data/avaliacoes.json`.

### Testado (local, `wrangler dev` + gateway Pix simulado em 127.0.0.1:9101)
- (2º teste, depois das páginas e fotos novas: 2 pneus = R$ 473,58, pago no painel.)
- Produto → carrinho (4 pneus = R$ 947,16, mesmo total do site atual) → checkout com UTMs → Pix gerado → webhook pago → `/api/order` = paid → painel mostra pago com total e UTMs → rastreio por CPF ok. Valor enviado ao gateway: 94716 centavos.
- Rotas 200: home, categorias, marca, promoções, todos, busca, produto, carrinho, checkout, obrigado, rastreio, `/_data/*`, `/assets/*`. Sem 404 em `/api`, `/_data`, `/assets` (só o favicon antigo, já corrigido).
- Desktop 1440 e celular 390 comparados por print.

### Não feito / diferenças conhecidas
- **Avaliações (DriverReviews) e Perguntas e Respostas (GoBots)** da página de produto são widgets de terceiros: não estão na nova vitrine.
- **Busca por veículo e por placa**: o site atual usa base externa; na nova aparece o aviso "ainda não disponível" (a busca por medida funciona).
- "Entrar"/minha conta não existe (o link vai para o rastreio). Comparador de produtos é só o ícone.
- Galeria com no máximo 3 fotos por produto (o site atual chega a 6-10 em alguns). Mais fotos exigem o plano pago do Workers (100.000 arquivos) ou guardar imagens no R2.
- `/nossas-lojas` e `/vitrine-servicos`: o texto foi copiado, mas o buscador de lojas e a contratação de serviço por CEP não existem; a página manda para o WhatsApp.
- Newsletter manda para `/api/lead` com `stage:'newsletter'` (não conferido se o painel guarda esse tipo).
- **Decisão (28/11/2026): só Pix.** Preços, carrinho, rodapé, títulos e checkout já falam só de Pix (sem "10x sem juros"). Por pedido do usuário, o **FAQ e a política de troca ficaram com o texto original** (citam cartão e boleto). As **imagens dos banners** (testeira do topo e alguns banners da home) ainda dizem "12X NO CARTÃO": precisam de arte nova feita pela equipe da Pneustore.

## Como refazer os dados
- Captura: ver o plano no `CLAUDE.md` da pasta de partida (Chrome do usuário + receptor local em 127.0.0.1:8899). A referência bruta (`pneustore-ref/cdn`, `pneustore-ref/catalog`) fica só no computador (está no `.gitignore`).
- `node scripts/extract-ref.mjs` (banners, menus, marcas → `data/site.json`), `node scripts/normalize.mjs` (catálogo → `data/products.json`, `categories.json`, `oos.json`, `featured.json`), `node scripts/fetch-images.mjs` (imagens → `public/img`), `npm run build`.
- O build só lê `data/` e `public/` (validar com clone limpo antes do deploy).

## Próximos passos
1. **Usuário aprovar o visual** pelos comparativos (ou pedir ajustes).
2. Decisões: regra de frete (CEP/transportadora); instalação/agendamento (o site atual tem a tela "Que tal já sair com os pneus instalados?"); preço e estoque ao vivo (D1) ou só no build; gateways e chaves; Utmify; Resend e domínio de envio; DNS/MX/SPF/DKIM; exportação de pedidos antigos.
3. Trocar as artes dos banners que citam cartão (o usuário/equipe envia as imagens novas).
4. Deploy só com aprovação: Worker ligado ao repositório, `NOINDEX=1` no endereço de teste, variáveis (`ADMIN_TOKEN`, `INFINIGATE_DEPOSIT_KEY` + `INFINIGATE_WEBHOOK_KEY`, `UTMIFY_API_TOKEN`, `RESEND_API_KEY`, `PUBLIC_BASE_URL`). Atenção ao limite de arquivos do Workers: hoje `dist/` tem ~18.900 arquivos (o build já tira as imagens sem uso); plano grátis aceita 20.000, ou seja, cabem só ~1.000 produtos novos. Com o plano pago (US$ 5/mês) o limite é 100.000. Nunca virar o domínio sem checkout testado e aprovação.

## Domínio neutro do webhook da InfiniGate (guardado, DESLIGADO)
- A InfiniGate é o único gateway que recebe o domínio da loja (`webhookUrl`), porque não tem consulta de status.
- Já está pronto no código: se a variável `INFINIGATE_WEBHOOK_BASE` (ex.: `https://aviso.dominioneutro.com`, sem barra no fim) existir, o `webhookUrl` usa ela em vez do domínio da loja. Sem a variável, nada muda.
- Para ligar: (1) registrar um domínio neutro, (2) apontá-lo ao mesmo Worker (Cloudflare → Custom Domains), (3) criar a variável na Cloudflare, (4) testar um Pix e ver se a confirmação chega. As rotas `/webhooks/*` já estão isentas das proteções.
- Painel: o botão "Testar" de cada gateway agora pergunta o valor (padrão R$ 89,90; DeFlow R$ 10).

## WhatsApp no rodapé, número único e aviso de reembolso
- Botão verde "Fale conosco pelo WhatsApp" no rodapé (coluna "Central de relacionamento"). Não existe mais balão flutuante.
- O número vem do painel (/velocidade → WhatsApp). `public/assets/wa.js` troca o link wa.me E o número escrito na tela (topo, rodapé, páginas) pelo número ligado no painel, formatado "(DD) 9XXXX-XXXX". Se mais de um número estiver ligado, o rodízio continua valendo (cada cliente fica com um). Para valer um número só, deixe só um ligado.
- Sem nenhum número ligado no painel, o site mostra o número antigo (16) 99764-8401 que veio do site original.
- Checkout: bloco verde "Reembolso facilitado, na hora e sem burocracia" na etapa do Pix (antes de Gerar Pix e na tela do código). CSS em checkout.css (`.ck-refund`, v=12).

## Obrigado → rastreio automático, "Problemas com o pedido?" e rodapé só com WhatsApp
- Pagou (checkout consulta o pedido a cada 5 s) → `/obrigado`. Lá, após 6 s com contagem na tela, vai sozinho para `/rastreio/` (CPF já preenchido). O botão "Rastrear pedido" continua para ir na hora.
- `/rastreio/`: botão verde "Problemas com o pedido?" só aparece se houver WhatsApp ligado no painel (`/api/wa` devolve número; vazio = sem botão). Abre wa.me com o número do pedido na mensagem.
- Topo: removido "Televendas (47) 3046-2551". Rodapé "Central de relacionamento": removidos (47) 3046-2551 e 4000-2313/0800; ficou "Suporte via WhatsApp" + botão verde, ambos com o número do painel.
- Ainda existem telefones antigos (0800 602 2013, (47) 3046-2551) dentro do TEXTO de algumas páginas institucionais (`data/pages.json`: faq/contato). Não foram mexidos.

## Etapas de rastreio (novos horários, 2026-12-01)
Regras em `server/ship.js` (`AUTO_SHIP`), rodando no cron */10, horário de Brasília. A hora gravada é a EXATA da regra (não a da rotina):
- Em separação: 16 min depois do pagamento confirmado · Embalado: 21 min depois de Em separação.
- Depois, diário: Enviado 08:52 → Em trânsito 11:28 → Unidade de Tratamento (cidade da loja) 16:08 → Em trânsito (cidade do cliente) 14:17 do dia seguinte → Unidade de Tratamento (cidade do cliente) 17:21 → Saiu para entrega 23:06. Entregue continua manual.
- Etapas novas: `treatment_store` e `transit_customer` (entre transit e treatment). Pedidos antigos continuam nas etapas em que estavam e seguem o novo fluxo daí em diante.
- Teste: pedido pago 17:58 → 18:14, 18:35, dia 2: 08:52, 11:28, 16:08; dia 3: 14:17, 17:21, 23:06.

### Atualização (mesmo dia): um passo por dia
`AUTO_SHIP` agora usa `day` (dia 1 = dia do pagamento) + `at`. Dia 1: confirmado, Em separação (+16 min), Embalado (+21 min). Dia 2 Enviado 08:52 · dia 3 Em trânsito 11:28 · dia 4 Unidade de Tratamento (loja) 16:08 · dia 5 Em trânsito (cliente) 14:17 · dia 6 Unidade de Tratamento (cliente) 17:21 · dia 7 Saiu para entrega 23:06. Pedido que entrou na etapa depois do horário previsto (antigos/rotina parada) espera 24 h para a próxima. Pedidos antigos "se atualizam" para o novo calendário a partir do dia do pagamento deles.

## Promoção escondida + versão normal (2026-12-03)
- Menu "Promoções" removido; `/promocoes` não existe mais (redireciona 302 para `/todos`).
- Os 7 produtos de `data/promos.json` continuam abrindo pelo MESMO link de antes, com o preço promocional, mas ficam fora das listas, da busca, da home, do sitemap e das relacionadas, e as páginas têm `noindex` (`D.hidden` em `src/lib.mjs`; páginas escritas em `scripts/build.mjs` com `sitemap=false`).
- Cada um ganhou uma versão normal no catálogo: id `J<id>` e link `...-J<id>` (ex.: `/pneu-itaro-aro-15-it203-185-65r15-88h-J16000051`), vendida como "Jogo com 4 pneus" por 4 x o preço cheio (Itaro: R$ 1.244,00), sem tag e sem preço riscado. A Michelin City Extra (qty 1) volta ao preço original dela. As avaliações são copiadas para a versão normal.
- O carrinho aceita os dois (variants.json tem os ids da promoção e os `J...`).

## ROTA PREMIADA (roleta) e cupom (2026-12-03)
- Home: janela "ROTA PREMIADA" (`public/js/roleta.js`, carregada em todas as páginas mas só roda em `/`). 7 fatias na ordem: 35% de desconto, Volkswagen Tera zero KM, Não ganhou nada, Honda CG 160 zero KM, 70% de desconto, Vale combustível R$ 250, 90% de desconto. 2 giros por visitante (cookie `rp_id`, limite de 8 giros por IP/dia). **1º giro SEMPRE "Não ganhou nada"**; 2º giro sorteia pelas chances do painel. O servidor decide (`server/roleta.js`); o navegador só anima.
- Painel: `/velocidade/roleta` (menu Marketing → "Roleta (Rota Premiada)"): liga/desliga, validade do cupom (horas), peso de cada prêmio (mostra a % real), mensagem dos prêmios sem cupom (carro/moto/vale), resultados. Padrão: 35% = peso 100, resto 0 (ajuste antes de divulgar!). Config no KV `cfg:roleta`.
- Prêmio em % vira cupom (ex.: `90%OFF`): token guardado no KV (`rp:c:<token>`), no navegador em `localStorage.mdn_coupon` (`public/js/cupom.js`). Mostra etiqueta verde "Cupom 90%OFF" no canto das páginas, desconto no carrinho (`site.js`) e linha "Cupom" no resumo do checkout. O servidor aplica o desconto no preço de cada unidade em `/api/pix` e `/api/lead` (`couponPrice`), então Pix, painel, utmify e rastreio já vêm com o valor final. Token inválido/vencido = preço cheio. `pixSwitch` reaproveita o cupom do pedido.
- Prêmios sem cupom (Tera, CG, vale): mostra a mensagem do painel e, se houver WhatsApp ligado, botão para falar. A entrega do prêmio é manual.
- Teste local: Pix de R$ 539,99 com cupom 90%OFF = R$ 54,00 (gateway simulado); cupom falso = R$ 539,99.

## "Acesso negado" com Worker de redirecionamento (2026-12-04)
- O site só devolve o texto "Acesso negado." pelo `server/guard.js`. Atrás de um Worker/proxy do dono, todos os visitantes chegam com o mesmo IP e sem cabeçalhos de navegador: o IP do proxy caía na armadilha/bloqueio e era barrado para todo mundo.
- Agora, se a requisição vier de um Worker (cabeçalho `cf-worker`) ou com `GUARD_PROXY=1`, o guard NÃO usa IP (bloqueio, armadilha, limite por IP), nem checagem de origem/referer; fica só o filtro de programas de cópia (user-agent). `GUARD_OFF=1` desliga tudo.
- Todo bloqueio agora traz o cabeçalho de resposta `x-guard` com o motivo (`ip`, `ua`, `trap`, `rate`). Se aparecer de novo, olhar esse cabeçalho (F12 → Rede → a página → Cabeçalhos de resposta).
- IP já bloqueado antes (KV/D1) continua salvo; atrás do proxy ele deixa de valer.

## Versão VPS / StayCloud (repositório pneustore-ocean, branch `ocean` local)
- `ocean/server.mjs` roda o mesmo Worker num servidor Node (SQLite no lugar do D1, `dist/` no lugar do ASSETS, cron de 10 min interno). Não altera `server/`.
- Deploy: VPS com Docker (`docker-compose.yml` + Caddy para HTTPS, `install-vps.sh`). Guia em `STAYCLOUD.md`. Stay Deploy não foi adotado (disco persistente não confirmado).
- Testado só local (home, carrinho, checkout, painel, roleta, banco). Não testado: `docker build`, compose com Caddy, deploy na StayCloud, Pix com gateway real.
