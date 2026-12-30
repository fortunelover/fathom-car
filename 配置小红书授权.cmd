@echo off
setlocal
cd /d "%~dp0" || exit /b 1
if exist "E:\Dev\Node\node.exe" (
  "E:\Dev\Node\node.exe" tools\setup-xhs.js
) else (
  node tools\setup-xhs.js
)
pause
