# Pneustore na StayCloud (VPS)

O mesmo site e checkout, rodando num servidor Node (`ocean/server.mjs`), sem Cloudflare Worker.
`server/` e `worker.js` não mudaram. Trocamos: D1 → SQLite (arquivo), ASSETS → pasta `dist/`, limite de acessos → memória, cron → a cada 10 min dentro do servidor.

## Por que VPS e não o Stay Deploy
O banco (pedidos, clientes, painel) é um arquivo SQLite que precisa de disco que não apague. Numa VPS com acesso root o volume do Docker guarda isso com segurança. O Stay Deploy é pensado para sites/front-end; não confirmei se ele mantém disco persistente para um servidor Node, então não é o caminho padrão aqui.

## Passo a passo
1. Na StayCloud, contrate uma **VPS** (Ubuntu 22.04/24.04, 2 vCPU e 4 GB servem; 2 GB já roda).
2. Aponte o domínio: registro **A** para o IP da VPS (DNS do domínio).
3. Entre por SSH como root e rode:
   ```
   git clone https://github.com/painelpagamentos/pneustore-ocean.git && cd pneustore-ocean
   bash install-vps.sh        # 1ª vez: cria o .env e para
   nano .env                  # ADMIN_TOKEN, DOMAIN, PUBLIC_BASE_URL, chave do gateway...
   bash install-vps.sh        # instala o Docker, gera o site e sobe tudo
   ```
4. No **firewall do painel** da StayCloud, deixe abertas as portas 22, 80 e 443.
5. Cadastre nos gateways o webhook `https://SEU-DOMINIO/webhooks/<gateway>`.

## Dia a dia
- Atualizar: `git pull && docker compose up -d --build`
- Logs: `docker compose logs -f pneustore`
- Backup do banco (copia consistente):
  ```
  docker compose exec pneustore node --no-warnings -e "const{DatabaseSync}=require('node:sqlite');new DatabaseSync('/data/pneustore.db').exec(\"VACUUM INTO '/data/backup.db'\")" && docker cp $(docker compose ps -q pneustore):/data/backup.db ./backup-$(date +%F).db
  ```
  Ative também o **backup diário** da VPS (opcional no painel, +R$ 24,90/mês).
- Rode **uma cópia só** (o banco é um arquivo local).

## Testar local
`npm run build && npm run ocean` (porta 8080, banco em `./storage`).
