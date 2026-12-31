@echo off
rem NetSwitch kit - health check. No elevation needed.
rem   status.cmd         interactive: pauses at the end
rem   status.cmd quiet   no pause (for scripted use)
setlocal
set "PS1=%~dp0scripts\NetSwitch.ps1"
if not exist "%PS1%" (
    echo NetSwitch.ps1 not found: %PS1%
    goto done
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%PS1%" status
echo.
echo exit code %ERRORLEVEL%  ^(0 = OK, 1 = attention, 2 = broken^)

:done
if /i not "%~1"=="quiet" pause
exit /b %ERRORLEVEL%
