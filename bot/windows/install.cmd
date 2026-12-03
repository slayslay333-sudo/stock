@echo off
rem Auto-trade installer / updater: downloads the program from GitHub and runs setup.ps1
set "ROOT=%USERPROFILE%\autotrade"
if not exist "%ROOT%" mkdir "%ROOT%"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $r=$env:USERPROFILE+'\autotrade'; $z=Join-Path $r 'p.zip'; $t=Join-Path $r 'new'; [Net.ServicePointManager]::SecurityProtocol='Tls12'; Invoke-WebRequest 'https://github.com/slayslay333-sudo/stock/archive/refs/heads/live.zip' -OutFile $z -UseBasicParsing; if(Test-Path $t){Remove-Item $t -Recurse -Force}; Expand-Archive $z $t; Remove-Item $z; & (Join-Path $t 'stock-live\bot\windows\setup.ps1') -From (Join-Path $t 'stock-live')"
echo.
pause
