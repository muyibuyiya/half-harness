@echo off
setlocal
title Half Harness - Remote Beta
echo Generate one desktop invitation for the restricted HH Beta.
echo The invitation is valid for 15 minutes. Keep it private.
choice /c YN /n /m "Generate now? [Y/N] "
if errorlevel 2 exit /b
if not errorlevel 1 exit /b
ssh.exe -T -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=8 hh-beta "cd hh-remote-beta/hh-v2-service && sudo docker compose exec -T relay node /app/relay.mjs issue 15"
if errorlevel 1 echo Could not issue an invitation. Check operator SSH access and service status.
echo Press any key to close this window.
pause >nul
cls
