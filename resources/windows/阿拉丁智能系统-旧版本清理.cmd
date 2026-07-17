@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dpn0.ps1" %*
set "EXIT_CODE=%ERRORLEVEL%"
if not "%YUMA_AGENT_NO_PAUSE%"=="1" pause
exit /b %EXIT_CODE%
