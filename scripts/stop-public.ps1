# Menghentikan server Octopus Travel Agency dan Cloudflare Tunnel.
$root = Split-Path -Parent $PSScriptRoot
$dataDir = Join-Path $root 'data'

$conn = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if ($conn) {
  Stop-Process -Id $conn.OwningProcess -Force -ErrorAction SilentlyContinue
  Write-Host "Server dihentikan (PID $($conn.OwningProcess))"
}

$tunnels = Get-CimInstance Win32_Process -Filter "Name='cloudflared.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -like '*localhost:3000*' }
foreach ($t in $tunnels) {
  Stop-Process -Id $t.ProcessId -Force -ErrorAction SilentlyContinue
  Write-Host "Tunnel dihentikan (PID $($t.ProcessId))"
}

Remove-Item (Join-Path $dataDir 'public-url.txt'), (Join-Path $dataDir 'server.pid'), (Join-Path $dataDir 'cf.pid') -ErrorAction SilentlyContinue
Write-Host 'Selesai.'
