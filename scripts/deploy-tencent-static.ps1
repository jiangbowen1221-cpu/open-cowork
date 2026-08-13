param(
  [string]$HostName = '82.156.227.3',
  [string]$UserName = 'ubuntu',
  [string]$PublicBase = '/aladdin/',
  [string]$RemoteDirectory = '/var/www/aladdin-agent'
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$projectRoot = Split-Path -Parent $PSScriptRoot
$websiteRoot = Join-Path $projectRoot 'website'
$distDirectory = Join-Path $websiteRoot '.vitepress/dist'
$archivePath = Join-Path $env:TEMP "aladdin-agent-site-$PID.tar"
$remoteArchive = "/tmp/aladdin-agent-site-$PID.tar"
$remoteTarget = "$UserName@$HostName"

try {
  Write-Host 'Building the static website for the public subpath...' -ForegroundColor Cyan
  $env:SITE_BASE = $PublicBase
  $env:SITE_ORIGIN = "http://$HostName`:8080"
  Push-Location $websiteRoot
  try { npm run build } finally { Pop-Location }

  if (-not (Test-Path (Join-Path $distDirectory 'index.html'))) {
    throw "Static build output was not produced: $distDirectory"
  }

  Write-Host 'Checking that port 8080 belongs to the existing Aladdin Nginx site...' -ForegroundColor Cyan
  $preflight = @'
set -eu
if ss -ltn '( sport = :8080 )' | grep -q ':8080'; then
  if ! systemctl is-active --quiet nginx || ! grep -q 'location /aladdin/' /etc/nginx/sites-available/aladdin-agent-8080 2>/dev/null; then
    echo 'Port 8080 is used by another service. Deployment stopped to protect it.' >&2
    exit 42
  fi
  echo 'Existing Aladdin Nginx site detected; continuing with an isolated update.'
fi
'@
  & ssh -o StrictHostKeyChecking=accept-new $remoteTarget $preflight
  if ($LASTEXITCODE -ne 0) { throw "Remote preflight failed with exit code $LASTEXITCODE" }

  Write-Host 'Creating the isolated website directory and installing Nginx if needed...' -ForegroundColor Cyan
  $bootstrap = @'
set -eu
sudo apt-get update
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y nginx
sudo install -d -m 755 /var/www/aladdin-agent
'@
  & ssh $remoteTarget $bootstrap
  if ($LASTEXITCODE -ne 0) { throw "Remote bootstrap failed with exit code $LASTEXITCODE" }

  Write-Host 'Packaging and uploading the static build...' -ForegroundColor Cyan
  & tar -C $distDirectory -cf $archivePath .
  if ($LASTEXITCODE -ne 0) { throw "Failed to package the static build" }
  & scp $archivePath "${remoteTarget}:$remoteArchive"
  if ($LASTEXITCODE -ne 0) { throw "Upload failed with exit code $LASTEXITCODE" }

  Write-Host 'Publishing files and activating the isolated Nginx site...' -ForegroundColor Cyan
  $publish = @'
set -eu
sudo rm -rf /tmp/aladdin-agent-upload
sudo install -d -m 755 /tmp/aladdin-agent-upload
sudo tar -xf REMOTE_ARCHIVE -C /tmp/aladdin-agent-upload
test -f /tmp/aladdin-agent-upload/index.html
release_dir="REMOTE_DIRECTORY-release-$(date +%Y%m%d%H%M%S)"
backup_dir="REMOTE_DIRECTORY-backup"
sudo install -d -m 755 "$release_dir"
sudo cp -a /tmp/aladdin-agent-upload/. "$release_dir/"
sudo chown -R www-data:www-data "$release_dir"
if [ -d REMOTE_DIRECTORY ]; then
  sudo rm -rf "$backup_dir"
  sudo mv REMOTE_DIRECTORY "$backup_dir"
fi
sudo mv "$release_dir" REMOTE_DIRECTORY
sudo tee /etc/nginx/sites-available/aladdin-agent-8080 >/dev/null <<'NGINX'
server {
    listen 8080;
    listen [::]:8080;
    server_name HOST_NAME;

    location = /aladdin {
        return 301 /aladdin/;
    }

    location /aladdin/ {
        alias REMOTE_DIRECTORY/;
        index index.html;
        try_files $uri $uri/ /aladdin/index.html;
    }
}
NGINX
sudo ln -sfn /etc/nginx/sites-available/aladdin-agent-8080 /etc/nginx/sites-enabled/aladdin-agent-8080
if ! sudo nginx -t; then
  sudo rm -rf REMOTE_DIRECTORY
  if [ -d "$backup_dir" ]; then sudo mv "$backup_dir" REMOTE_DIRECTORY; fi
  sudo rm -f /etc/nginx/sites-enabled/aladdin-agent-8080
  exit 1
fi
sudo systemctl enable --now nginx
sudo systemctl reload nginx
if command -v ufw >/dev/null 2>&1 && sudo ufw status | grep -q 'Status: active'; then
  sudo ufw allow 8080/tcp
fi
curl -fsSI -H 'Host: HOST_NAME' 'http://127.0.0.1:8080/aladdin/'
'@
  $publish = $publish.Replace('REMOTE_ARCHIVE', $remoteArchive).Replace('REMOTE_DIRECTORY', $RemoteDirectory).Replace('HOST_NAME', $HostName)
  & ssh $remoteTarget $publish
  if ($LASTEXITCODE -ne 0) { throw "Remote publish failed with exit code $LASTEXITCODE" }

  Write-Host "Deployment complete: http://$HostName`:8080$PublicBase" -ForegroundColor Green
}
finally {
  Remove-Item -LiteralPath $archivePath -Force -ErrorAction SilentlyContinue
}
