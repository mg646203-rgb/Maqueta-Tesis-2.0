@echo off
title CanCha Smart - Puente USB ESP32 (COM3)
cd /d "%~dp0"
echo ==================================================
echo   Puente USB <-> MQTT para la maqueta fisica ESP32
echo   Puerto: COM3  ^|  Dispositivo: ESP32-PILOTO-01
echo ==================================================
echo IMPORTANTE: cierra el Monitor Serie de Arduino IDE antes de usar esto.
echo.
node PUENTE_USB_ESP32.mjs
pause
