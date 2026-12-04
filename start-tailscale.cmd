@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-tailscale.ps1"
echo.
pause
