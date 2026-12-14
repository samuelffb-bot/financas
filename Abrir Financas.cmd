@echo off
rem Dois cliques aqui abrem o app no navegador. A logica mora em scripts\abrir.ps1.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\abrir.ps1"
