@echo off
rem Double-click to start the stand. Arguments go to start.ps1, e.g.: start.cmd -Ai no
chcp 65001 >nul
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1" %*
echo.
pause
