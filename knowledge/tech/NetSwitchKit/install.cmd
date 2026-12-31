@echo off
rem NetSwitch kit - install (self-elevating, idempotent).
rem   install.cmd          interactive: pauses at the end
rem   install.cmd quiet    no pause (for scripted use)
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

echo ============================================================
echo  NetSwitch install
echo  kit     : %KIT%
echo  machine : %COMPUTERNAME%
echo ============================================================
powershell -NoProfile -ExecutionPolicy Bypass -File "%PS1%" install
set "RC=%ERRORLEVEL%"
echo.
if not "%RC%"=="0" (
    echo INSTALL FAILED - exit code %RC%
    echo check logs\netswitch.log
) else (
    echo INSTALL OK
    echo next: run status.cmd to confirm every check is OK
)

:done
if /i not "%~1"=="quiet" pause
exit /b %RC%
