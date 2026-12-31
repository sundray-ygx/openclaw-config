@echo off
rem NetSwitch kit - uninstall (self-elevating). Keeps the persistent corporate
rem routes on purpose; see docs\03-配置说明.md for how to delete them.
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

echo This removes the NetSwitch scheduled tasks and restores the Windows
echo defaults for USB power saving, the adapter metric and default-route policy.
choice /c yn /t 20 /d n /m "continue"
if errorlevel 2 goto done

powershell -NoProfile -ExecutionPolicy Bypass -File "%PS1%" uninstall
set "RC=%ERRORLEVEL%"
echo.
if not "%RC%"=="0" (echo UNINSTALL had errors - exit code %RC%) else (echo UNINSTALL OK)

:done
if /i not "%~1"=="quiet" pause
exit /b %RC%
