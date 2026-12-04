# Pneustore na DigitalOcean

O mesmo site e checkout, rodando num servidor Node (`ocean/server.mjs`) em vez do Cloudflare Worker.
O código de `server/` e `worker.js` não mudou. Só foram trocados: D1 → SQLite (arquivo), ASSETS → pasta `dist/`, limite de acessos → memória, cron → a cada 10 min dentro do próprio servidor.

## Use um Droplet (não o App Platform)
O banco é um arquivo SQLite (pedidos, clientes, painel). O App Platform apaga o disco a cada deploy; no Droplet o banco fica num volume Docker e sobrevive.

1. Crie um Droplet Ubuntu 24.04 (1 GB já serve) com Docker (imagem "Docker on Ubuntu" do Marketplace).
2. `git clone https://github.com/painelpagamentos/pneustore-ocean.git && cd pneustore-ocean`
3. `cp .env.example .env` e preencha (`ADMIN_TOKEN`, `PUBLIC_BASE_URL`, chave do gateway, etc.).
4. `docker compose up -d --build` (o build gera o site, leva alguns minutos). O site abre na porta 80.
5. HTTPS: ponha o domínio atrás da Cloudflare (proxy ligado, SSL "Flexível" ou "Completo") ou use Caddy/Nginx com Let's Encrypt apontando para a porta 8080.
6. Atualizar: `git pull && docker compose up -d --build`.

## Backup do banco
```
docker compose exec pneustore node -e "require('node:sqlite')" && docker cp $(docker compose ps -q pneustore):/data/pneustore.db ./backup-$(date +%F).db
```

## Webhooks dos gateways
Cadastre `https://SEU-DOMINIO/webhooks/<gateway>` no painel de cada gateway (igual era no Cloudflare).

## Testar local
`npm run build && npm run ocean` (porta 8080, banco em `./storage`).
