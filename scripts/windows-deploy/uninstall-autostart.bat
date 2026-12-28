@echo off
chcp 65001 >nul
setlocal
set "code=1"
where.exe pwsh.exe >nul 2>&1
if errorlevel 1 (
  echo 需要 PowerShell 7 或更新版本，请先安装并将 pwsh.exe 添加到 PATH。
) else (
  goto :run
)
goto :finish
:run
pwsh.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0deploy.ps1" uninstall-autostart
set "code=%errorlevel%"
:finish
if not "%code%"=="0" (
  echo 操作失败，退出码 %code%。
  if /i not "%~1"=="--no-pause" pause
)
endlocal & exit /b %code%
