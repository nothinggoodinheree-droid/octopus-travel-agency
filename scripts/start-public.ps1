# Menjalankan Octopus Travel Agency + Cloudflare Tunnel (gratis, tanpa kartu/akun).
# Pakai: powershell -ExecutionPolicy Bypass -File scripts\start-public.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$dataDir = Join-Path $root 'data'
New-Item -ItemType Directory -Force -Path $dataDir | Out-Null
$cfExe = Join-Path $root 'tools\cloudflared.exe'

function Get-ListeningPid([int]$port) {
  $c = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($c) { return $c.OwningProcess }
  return $null
}

# 1) Server aplikasi
$serverPid = Get-ListeningPid 3000
if (-not $serverPid) {
  $node = (Get-Command node).Source
  $p = Start-Process -FilePath $node -ArgumentList 'server.js' -WorkingDirectory $root -PassThru -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $dataDir 'server.out') `
    -RedirectStandardError (Join-Path $dataDir 'server.err')
  Set-Content (Join-Path $dataDir 'server.pid') $p.Id
  Start-Sleep -Seconds 2
  $serverPid = Get-ListeningPid 3000
  if (-not $serverPid) { throw 'Server gagal start. Cek data\server.err' }
  Write-Host "Server berjalan (PID $serverPid) di http://localhost:3000"
} else {
  Write-Host "Server sudah berjalan (PID $serverPid) di http://localhost:3000"
}

# 2) cloudflared (unduh sekali saja)
if (-not (Test-Path $cfExe)) {
  New-Item -ItemType Directory -Force -Path (Split-Path $cfExe) | Out-Null
  Write-Host 'Mengunduh cloudflared...'
  & curl.exe -L --fail -o $cfExe 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe'
}

# Deteksi tunnel yang sudah jalan lewat file PID (lebih andal daripada CommandLine).
$cfPidPath = Join-Path $dataDir 'cf.pid'
$existing = $null
if (Test-Path $cfPidPath) {
  $savedPid = 0
  [void][int]::TryParse((Get-Content $cfPidPath -Raw).Trim(), [ref]$savedPid)
  if ($savedPid -and (Get-Process -Id $savedPid -ErrorAction SilentlyContinue)) {
    $existing = Get-Process -Id $savedPid
  }
}
if (-not $existing) {
  $cfOut = Join-Path $dataDir 'cf.out'
  $cfErr = Join-Path $dataDir 'cf.err'
  Remove-Item $cfOut, $cfErr -ErrorAction SilentlyContinue
  $p = Start-Process -FilePath $cfExe -ArgumentList 'tunnel --url http://localhost:3000 --no-autoupdate' -PassThru -WindowStyle Hidden `
    -RedirectStandardOutput $cfOut -RedirectStandardError $cfErr
  Set-Content (Join-Path $dataDir 'cf.pid') $p.Id
}

# 3) Ambil URL publik
$url = $null
for ($i = 0; $i -lt 30; $i++) {
  Start-Sleep -Milliseconds 700
  $text = ''
  foreach ($f in @((Join-Path $dataDir 'cf.err'), (Join-Path $dataDir 'cf.out'))) {
    if (Test-Path $f) { $text += (Get-Content $f -Raw) }
  }
  $m = [regex]::Matches($text, 'https://[a-z0-9-]+\.trycloudflare\.com')
  if ($m.Count -gt 0) { $url = $m[$m.Count - 1].Value; break }
}
if (-not $url) { throw 'URL tunnel belum muncul. Cek data\cf.err' }
$url | Set-Content (Join-Path $dataDir 'public-url.txt')

Write-Host ''
Write-Host '====================================================='
Write-Host ' Octopus Travel Agency ONLINE:'
Write-Host " $url"
Write-Host '====================================================='
Write-Host ' Biarkan komputer menyala agar bisa diakses.'
Write-Host ' Hentikan dengan: powershell -ExecutionPolicy Bypass -File scripts\stop-public.ps1'
