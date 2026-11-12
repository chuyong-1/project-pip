@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Pip - My Assistant
:loop
rem Clicking or selecting text in this window must not pause Pip (classic console "QuickEdit"): switch it off here.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\no-quickedit.ps1" >nul 2>&1
node src\index.js
if %errorlevel%==0 goto end
rem 3: Pip restarting itself on purpose (an update, or the WhatsApp watchdog): no alarm, no 10-second wait.
if %errorlevel%==3 goto again
echo.
echo Pip stopped unexpectedly. Restarting in 10 seconds... (type /quit in Pip to stop it for good)
timeout /t 10 /nobreak >nul
:again
rem After "ship N" (a self-fix): undo it if the new version keeps failing to start (tools\ship-check.mjs).
rem It runs here, before each restart, and not above "node src\index.js": cmd reads a running .bat by position,
rem so lines added above the running line would make the open Pip window misread this file.
node tools\ship-check.mjs
goto loop
:end
