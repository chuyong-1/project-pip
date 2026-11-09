@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Pip - My Assistant
:loop
node src\index.js
if %errorlevel%==0 goto end
echo.
echo Assistant stopped unexpectedly. Restarting in 10 seconds... (close this window to stop it)
timeout /t 10 /nobreak >nul
goto loop
:end
