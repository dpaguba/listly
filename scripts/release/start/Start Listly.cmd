@echo off
setlocal DisableDelayedExpansion
title Listly

if not exist "%~dp0app\node.exe" goto :alone

set "NODE_OPTIONS="
set "NODE_PATH="
if not defined LISTLY_HOME set "LISTLY_HOME=%LOCALAPPDATA%\Listly"
if not defined LISTLY_OPEN set "LISTLY_OPEN=1"

echo Keep this window open while you use Listly. Press Ctrl+C here to stop it.
"%~dp0app\node.exe" "%~dp0app\server\dist\index.js"
set "RESULT=%ERRORLEVEL%"
if not "%RESULT%"=="0" pause
exit /b %RESULT%

:alone
echo Listly cannot start from here. Right-click the downloaded zip, choose "Extract All",
echo and open "Start Listly" in the new folder.
pause
exit /b 1
