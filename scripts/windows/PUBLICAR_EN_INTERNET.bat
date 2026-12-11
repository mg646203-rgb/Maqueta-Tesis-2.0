@echo off
rem Mantener la ventana abierta aunque haya un error
if not "%~1"=="run" (
  cmd /k ""%~f0" run"
  exit /b
)
title CanCha Smart - Publicado en internet
cd /d "%~dp0"
set "CF=%~dp0cloudflared.exe"
set "LOG=%~dp0cancha_tunel.log"
set "URLFILE=%TEMP%\cancha_url.txt"

echo ==================================================
echo   Publicar CanCha Smart en internet (gratis)
echo   Cloudflare Quick Tunnel - sin cuenta ni tarjeta
echo ==================================================
echo.

echo [0/3] Revisando que el sistema este encendido...
curl -s -o "%TEMP%\cancha_health.txt" http://localhost:5173/api/v1/health
findstr /c:"status" "%TEMP%\cancha_health.txt" >nul 2>&1
if errorlevel 1 goto noencendido

if exist "%CF%" goto tunel
echo [1/3] Descargando la herramienta de Cloudflare (una sola vez, ~30 MB)...
curl -L -o "%CF%" "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe"
if not exist "%CF%" goto errordescarga

:tunel
echo [2/3] Abriendo el tunel (espera unos segundos)...
if exist "%LOG%" del "%LOG%"
if exist "%URLFILE%" del "%URLFILE%"
taskkill /im cloudflared.exe /f >nul 2>&1
start "Tunel Cloudflare" /min "%CF%" tunnel --no-autoupdate --protocol http2 --url http://localhost:5173 --logfile "%LOG%"

set /a INTENTOS=0
:esperarurl
set /a INTENTOS+=1
if %INTENTOS% gtr 75 goto errortunel
timeout /t 2 /nobreak >nul
powershell -NoProfile -Command "if (Test-Path $env:LOG) { $m = Select-String -Path $env:LOG -Pattern 'https://[a-z0-9-]+[.]trycloudflare[.]com' | Select-Object -First 1; if ($m) { $m.Matches[0].Value | Out-File -Encoding ascii $env:URLFILE } }"
if not exist "%URLFILE%" goto esperarurl
set /p URL=<"%URLFILE%"

echo [3/3] LISTO. CanCha Smart esta publicado en:
echo.
echo     %URL%
echo.
echo     Gemelo 3D ......... %URL%/gemelo.html
echo     QR para celulares . %URL%/#/celular
echo.
start "" "%URL%/#/celular"
echo IMPORTANTE: no cierres la ventana minimizada "Tunel Cloudflare".
echo Si la cierras, la direccion deja de funcionar. Cada vez que lo abras, la direccion cambia.
goto fin

:noencendido
echo *** El sistema no esta encendido o no responde en http://localhost:5173
echo *** Ejecuta primero INICIAR_CANCHA.bat y espera a que diga LISTO.
goto fin

:errordescarga
echo *** No se pudo descargar cloudflared. Revisa tu conexion a internet.
goto fin

:errortunel
echo *** No se obtuvo la direccion publica despues de 150 segundos.
echo *** Revisa si hay un aviso del Firewall de Windows esperando (permite cloudflared en redes privadas y publicas).
echo *** Ultimas lineas del registro del tunel:
powershell -NoProfile -Command "if (Test-Path $env:LOG) { Get-Content $env:LOG -Tail 15 }"
goto fin

:fin
echo.
echo (Puedes cerrar esta ventana.)
