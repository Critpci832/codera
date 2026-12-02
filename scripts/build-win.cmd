@echo off
rem Double-click friendly wrapper for scripts\build-win.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0build-win.ps1" %*
if errorlevel 1 pause
