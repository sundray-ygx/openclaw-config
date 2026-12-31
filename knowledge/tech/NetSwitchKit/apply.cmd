@echo off
rem NetSwitch kit - enforce the routing policy right now instead of waiting for
rem the next one-minute guard cycle. This is the "switch it back" button: after
rem a VPN client, a DHCP renewal or a docking event changed the routing table,
rem one double-click puts the machine back into the declared state.
setlocal
set "RC=0"
set "KIT=%~dp0"
set "PS1=%KIT%scripts\NetSwitch.ps1"
if not exist "%PS1%" (
    echo NetSwitch.ps1 not found: %PS1%
    set "RC=1"
    goto done
)

net session >nul 2>&1
if errorlevel 1 (
    echo requesting administrator rights ...
    if /i "%~1"=="quiet" (
        powershell -NoProfile -Command "Start-Process -Verb RunAs -FilePath '%~f0' -ArgumentList 'quiet' -WorkingDirectory '%~dp0'"
    ) else (
        powershell -NoProfile -Command "Start-Process -Verb RunAs -FilePath '%~f0' -WorkingDirectory '%~dp0'"
    )
    exit /b 0
)

powershell -NoProfile -ExecutionPolicy Bypass -File "%PS1%" apply -Scope network
set "RC=%ERRORLEVEL%"
echo.
echo applied - exit code %RC%
echo only changes are written to logs\netswitch.log; no change means nothing to do

:done
if /i not "%~1"=="quiet" pause
exit /b %RC%
