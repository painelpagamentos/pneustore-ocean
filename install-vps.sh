#!/usr/bin/env bash
# Instala tudo numa VPS Ubuntu/Debian nova (como root): bash install-vps.sh
set -e
command -v docker >/dev/null || curl -fsSL https://get.docker.com | sh
cd "$(dirname "$0")"
[ -f .env ] || { cp .env.example .env; echo ">> Edite o arquivo .env (nano .env) e rode este script de novo."; exit 0; }
docker compose up -d --build
echo ">> No ar. Veja: docker compose ps"
