@echo off
cd /d "%~dp0"
call npm run build || (echo Build failed. & pause & exit /b 1)
call npm run start
pause
