@echo off
cd /d "%~dp0"
call npm run db:init
pause
