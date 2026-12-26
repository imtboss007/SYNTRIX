#!/usr/bin/env sh
set -eu
docker compose -f docker-compose.ollama.yml up -d
docker exec syntrix-ollama ollama pull qwen2.5:7b
printf '%s\n' 'Local Ollama model is ready at http://127.0.0.1:11434'
