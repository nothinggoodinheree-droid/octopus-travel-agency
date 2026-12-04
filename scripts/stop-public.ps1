# Menghentikan server Octopus Travel Agency dan Cloudflare Tunnel.
$root = Split-Path -Parent $PSScriptRoot
$dataDir = Join-Path $root 'data'

function Stop-PidFile([string]$file) {
  $path = Join-Path $dataDir $file
  if (-not (Test-Path $path)) { return $false }
  $savedPid = 0
  [void][int]::TryParse((Get-Content $path -Raw).Trim(), [ref]$savedPid)
  if ($savedPid -and (Get-Process -Id $savedPid -ErrorAction SilentlyContinue)) {
    Stop-Process -Id $savedPid -Force -ErrorAction SilentlyContinue
    Write-Host "Dihentikan: PID $savedPid"
    return $true
  }
  return $false
}

$stoppedServer = Stop-PidFile 'server.pid'
$conn = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if ($conn) {
  Stop-Process -Id $conn.OwningProcess -Force -ErrorAction SilentlyContinue
  Write-Host "Server dihentikan (PID $($conn.OwningProcess))"
} elseif (-not $stoppedServer) {
  Write-Host 'Server tidak sedang berjalan.'
}

$stoppedTunnel = Stop-PidFile 'cf.pid'
if (-not $stoppedTunnel) {
  $tunnels = Get-CimInstance Win32_Process -Filter "Name='cloudflared.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -like '*localhost:3000*' }
  foreach ($t in $tunnels) {
    Stop-Process -Id $t.ProcessId -Force -ErrorAction SilentlyContinue
    Write-Host "Tunnel dihentikan (PID $($t.ProcessId))"
    $stoppedTunnel = $true
  }
}
if (-not $stoppedTunnel) { Write-Host 'Tunnel tidak sedang berjalan.' }

Remove-Item (Join-Path $dataDir 'public-url.txt'), (Join-Path $dataDir 'server.pid'), (Join-Path $dataDir 'cf.pid') -ErrorAction SilentlyContinue
Write-Host 'Selesai.'
