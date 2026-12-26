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
  printf '\nSYNTRIX_USERNAME=admin\nSYNTRIX_PASSWORD_HASH=%s\nSYNTRIX_OLLAMA_MODEL=qwen2.5:3b\nSYNTRIX_MAX_FILE_BYTES=1073741824\nSYNTRIX_MAX_WORKSPACE_BYTES=1073741824\n' "$hash" >> .env
  echo "Username: admin"; echo "Password (save this now): $password"
fi
docker compose build api
docker compose up -d ollama
docker compose --profile model-setup run --rm model-init
docker compose up -d api caddy
docker compose ps
echo "SYNTRIX is available at http://${SYNTRIX_DOMAIN:-localhost}; configure DNS for automatic HTTPS."
