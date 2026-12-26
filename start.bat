@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Запуск «MedLog»...
docker compose up -d --wait
if errorlevel 1 (
  echo Запустите Docker Desktop. Для работы без Docker есть start-local.bat.
  pause
  exit /b 1
)
if not exist "node_modules\playwright-core\package.json" (
  call npm ci --no-audit --no-fund
  if errorlevel 1 goto nohelper
)
if not exist "build\server\desktop.js" (
  call npx --no-install tsc -p tsconfig.server.json
  if errorlevel 1 goto nohelper
)
node build\server\desktop.js --open
if errorlevel 1 goto nohelper
exit /b
:nohelper
echo Сайт доступен по адресу http://127.0.0.1:4318/
echo Для подключения ИНВИТРО нужен Node.js 20.19 или новее.
pause
