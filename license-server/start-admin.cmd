@echo off
setlocal
cd /d "%~dp0\.."
set "BUNDLED_NODE=%CD%\resources\node\win32-x64\node.exe"
if exist "%BUNDLED_NODE%" (
  set "NODE_EXE=%BUNDLED_NODE%"
) else (
  set "NODE_EXE=node"
)
where "%NODE_EXE%" >nul 2>nul
if errorlevel 1 if not exist "%NODE_EXE%" (
  echo Node.js was not found. Please install Node.js or run from the packaged admin tool.
  pause
  exit /b 1
)
"%NODE_EXE%" license-server\start-admin.js
pause
