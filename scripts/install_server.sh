#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
command -v docker >/dev/null 2>&1 || { echo "Install Docker Engine and Compose v2 first."; exit 1; }
docker compose version >/dev/null 2>&1 || { echo "Docker Compose v2 plugin is required."; exit 1; }
if [[ ! -f .env ]]; then cp .env.example .env; fi
set -a; source .env; set +a
if [[ -z "${SYNTRIX_PASSWORD_HASH:-}" ]]; then
  password="$(python3 -c 'import secrets; print(secrets.token_urlsafe(18))')"
  hash="$(docker run --rm caddy:2 caddy hash-password --plaintext "$password")"
  printf '\nSYNTRIX_PASSWORD_HASH=%s\n' "$hash" >> .env
  echo "Username: ${SYNTRIX_USERNAME:-admin}"; echo "Password (save this now): $password"
fi
docker compose build api
docker compose up -d ollama
docker compose --profile model-setup run --rm model-init
docker compose up -d api caddy
docker compose ps
echo "SYNTRIX gateway configured for ${SYNTRIX_DOMAIN:-localhost}. Use HTTPS when a public DNS name and ports 80/443 are configured; localhost uses HTTP."
