# Memastikan server Octopus + Tailscale Funnel aktif, lalu menampilkan URL publik.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$taskName = 'Octopus Travel Agency'
$ts = 'C:\Program Files\Tailscale\tailscale.exe'

# 1) Pastikan autostart ada
$task = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if (-not $task) {
  $action = New-ScheduledTaskAction -Execute 'powershell.exe' `
    -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$root\scripts\run-server.ps1`""
  $trigger = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERNAME"
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -StartWhenAvailable -ExecutionTimeLimit ([TimeSpan]::Zero)
  Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings `
    -Description 'Menjalankan server Octopus Travel Agency saat login' -Force | Out-Null
  Write-Host "Autostart dibuat: $taskName"
  $task = Get-ScheduledTask -TaskName $taskName
}

if ($task.State -ne 'Running') {
  Start-ScheduledTask -TaskName $taskName
  Write-Host 'Server dijalankan...'
}

# 2) Tunggu server siap
$ready = $false
for ($i = 0; $i -lt 20; $i++) {
  Start-Sleep -Milliseconds 500
  try {
    $r = Invoke-WebRequest -Uri 'http://localhost:3000/api/meta' -UseBasicParsing -TimeoutSec 2
    if ($r.StatusCode -eq 200) { $ready = $true; break }
  } catch { }
}
if (-not $ready) { throw 'Server belum siap. Cek data\server.log' }

# 3) Aktifkan Funnel di port 443
if (-not (Test-Path $ts)) { throw 'Tailscale tidak ditemukan di C:\Program Files\Tailscale\tailscale.exe' }
& $ts funnel --bg --https=443 3000 | Out-Null

# 4) Tampilkan URL
$s = & $ts status --json | ConvertFrom-Json
$dns = $s.Self.DNSName.TrimEnd('.')
$url = "https://$dns"
New-Item -ItemType Directory -Force -Path (Join-Path $root 'data') | Out-Null
$url | Set-Content (Join-Path $root 'data\public-url.txt')

Write-Host ''
Write-Host '====================================================='
Write-Host ' Octopus Travel Agency ONLINE:'
Write-Host " $url"
Write-Host '====================================================='
Write-Host ' Login: username bebas + APP_PASSWORD dari .env'
