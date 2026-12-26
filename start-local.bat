@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Для запуска нужен Node.js 20.19 или новее.
  pause
  exit /b 1
)
if not exist "node_modules\exceljs\package.json" (
  echo Установка зависимостей проекта...
  call npm ci --no-fund --no-audit
  if errorlevel 1 goto failed
)
if not exist "build\server\main.js" goto build
if not exist "dist\index.html" goto build
goto run
:build
call npm run build
if errorlevel 1 goto failed
:run
echo Чтобы остановить сервер, закройте это окно.
node build\server\main.js --open
if errorlevel 1 goto failed
exit /b 0
:failed
echo Запуск не удался.
pause
exit /b 1
