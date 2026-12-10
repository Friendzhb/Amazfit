@echo off
setlocal
pushd "%~dp0" || exit /b 1
call npm run preview:zeus -- -t "Amazfit T-Rex 3"
set "RINGPILOT_PREVIEW_EXIT=%errorlevel%"
popd
pause
exit /b %RINGPILOT_PREVIEW_EXIT%
