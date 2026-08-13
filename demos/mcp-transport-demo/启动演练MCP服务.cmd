@echo off
chcp 65001 >nul
set PORT=18881
node "%~dp0emergency-mcp-server.mjs"
pause
