@echo off
set "PHP_DIR=%~dp0.runtime\php"
set "PATH=%PHP_DIR%;%PATH%"
echo Menjalankan Server Lokal OpsHub Laravel di http://127.0.0.1:8000 ...
"%PHP_DIR%\php.exe" "%~dp0artisan" serve --host=127.0.0.1 --port=8000
