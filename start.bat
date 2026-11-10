@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Pip - My Assistant
:loop
rem Clicking or selecting text in this window must not pause Pip (classic console "QuickEdit"): switch it off here.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\no-quickedit.ps1" >nul 2>&1
node src\index.js
if %errorlevel%==0 goto end
echo.
echo Pip stopped unexpectedly. Restarting in 10 seconds... (type /quit in Pip to stop it for good)
timeout /t 10 /nobreak >nul
goto loop
:end
