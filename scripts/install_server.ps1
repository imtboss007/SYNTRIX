$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..")
docker version | Out-Null
docker compose version | Out-Null
if (!(Test-Path ".env")) { Copy-Item ".env.example" ".env" }
$envMap = @{}
foreach ($line in (Get-Content ".env")) { if ($line -match '^\s*([^#=]+)=(.*)$') { $envMap[$matches[1].Trim()] = $matches[2].Trim() } }
if (!$envMap["SYNTRIX_PASSWORD_HASH"]) {
  $bytes = New-Object byte[] 24
  [Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
  $password = [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+','-').Replace('/','_')
  $hash = docker run --rm caddy:2 caddy hash-password --plaintext $password
  Add-Content ".env" "`nSYNTRIX_USERNAME=admin`nSYNTRIX_PASSWORD_HASH=$hash`nSYNTRIX_OLLAMA_MODEL=qwen2.5:3b`nSYNTRIX_MAX_FILE_BYTES=1073741824`nSYNTRIX_MAX_WORKSPACE_BYTES=1073741824"
  Write-Host "Username: admin"
  Write-Host "Password (save this now): $password"
}
docker compose build api
docker compose up -d ollama
docker compose --profile model-setup run --rm model-init
docker compose up -d api caddy
docker compose ps
Write-Host "SYNTRIX is available at http://localhost; configure DNS for automatic HTTPS."
