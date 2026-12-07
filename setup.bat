@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>&1 || (echo Install Node.js LTS 22 or 24 first. & pause & exit /b 1)
if not exist .env copy .env.example .env >nul
call npm install || (echo npm install failed. & pause & exit /b 1)
echo Setup complete. Edit .env, then run init-database.bat.
pause
