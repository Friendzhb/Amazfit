@echo off
chcp 65001 >nul
setlocal EnableDelayedExpansion

set "SCRIPT_DIR=%~dp0"
if exist "%SCRIPT_DIR%.env" (
  for /f "usebackq tokens=1,* delims==" %%A in ("%SCRIPT_DIR%.env") do (
    set "LINE=%%A"
    if not "!LINE!"=="" if not "!LINE:~0,1!"=="#" (
      set "%%A=%%B"
    )
  )
)

if "%RELAY_SECRET%"=="" (
  echo [RingPilot Desktop] 请先复制 desktop-agent\.env.example 为 desktop-agent\.env 并填写 RELAY_SECRET
  exit /b 1
)

echo [RingPilot Desktop] 正在启动 Windows 电脑端三引擎适配守护进程 (Codex / Claude / Antigravity)...
echo [RingPilot Desktop] 本地控制台地址: http://127.0.0.1:8788
node "%SCRIPT_DIR%agent.mjs"
