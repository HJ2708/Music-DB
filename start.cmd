@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 20 or later is required. Install Node.js and try again.
  pause
  exit /b 1
)
start "아침 방송 서버" /min node serve.cjs
for /L %%I in (1,1,20) do (
  powershell -NoProfile -Command "try { $r=Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:8765/index.html' -TimeoutSec 1; if ($r.StatusCode -eq 200) { exit 0 } } catch {} ; exit 1" >nul 2>nul
  if not errorlevel 1 goto :server_ready
  timeout /t 1 /nobreak >nul
)
echo The local server did not start. Check whether port 8765 is already in use.
pause
exit /b 1
:server_ready
start "" "http://127.0.0.1:8765/index.html"
