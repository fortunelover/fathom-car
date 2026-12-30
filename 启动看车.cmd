@echo off
setlocal
cd /d "%~dp0"
if exist "E:\Dev\Node\node.exe" (
  "E:\Dev\Node\node.exe" tools\preview.js --open
) else (
  node tools\preview.js --open
)
if errorlevel 1 pause
