# Pneustore na Render (render.com)

O mesmo site e checkout, rodando num servidor Node (`ocean/server.mjs`) em vez do Cloudflare Worker.
`server/` e `worker.js` não mudaram. Trocamos só o que era da Cloudflare: D1 → SQLite (arquivo), ASSETS → pasta `dist/`, limite de acessos → memória, cron → a cada 10 min dentro do servidor.

## Publicar (Blueprint)
1. Na Render: **New > Blueprint** e escolha `painelpagamentos/pneustore-ocean` (branch `main`). Ele lê o `render.yaml`.
2. Informe `PUBLIC_BASE_URL` (endereço final da loja). `ADMIN_TOKEN` a Render gera sozinha: copie em **Environment**.
3. Em **Environment**, cadastre a chave do gateway (`GATEWAY`, `INFINIGATE_*`, `VAULTIC_API_KEY`...), `RESEND_API_KEY` e `UTMIFY_API_TOKEN`. Veja `.env.example`.
4. O 1º deploy leva alguns minutos (gera as 5 mil páginas). Teste em `https://pneustore.onrender.com`.
5. Domínio: **Settings > Custom Domains**. HTTPS é automático.

## Importante
- **Disco persistente = plano pago (starter).** No plano grátis o disco apaga a cada deploy e o banco (pedidos, clientes) se perde. Não use o grátis em produção.
- Disco só funciona com **1 instância**. Não aumente o número de instâncias.
- Cada deploy reinicia o servidor por alguns segundos.
- Webhooks dos gateways: `https://SEU-DOMINIO/webhooks/<gateway>`.
- Backup: baixe `/data/pneustore.db` pelo **Shell** da Render (ou ative os snapshots do disco).
- Atualizar: `git push` na `main` (deploy automático).

## Outras opções
`docker compose up -d --build` num servidor próprio (DigitalOcean etc.): usa o mesmo Dockerfile, com o banco no volume `pneustore-data`.

## Testar local
`npm run build && npm run ocean` (porta 8080, banco em `./storage`).
