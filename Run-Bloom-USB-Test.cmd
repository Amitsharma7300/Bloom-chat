@echo off
setlocal
node "%~dp0APP\scripts\run-usb-test.mjs" %*
endlocal & exit /b %errorlevel%
