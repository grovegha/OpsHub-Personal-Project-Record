@echo off
cd /d "%~dp0public"
set "PHP_DIR=%~dp0.runtime\php"
set "PATH=%PHP_DIR%;%PATH%"
echo Menjalankan Server Lokal OpsHub Laravel di http://127.0.0.1:8000 ...
"%PHP_DIR%\php.exe" -d "extension_dir=..\.runtime\php\ext" -d "curl.cainfo=..\.runtime\php\extras\ssl\cacert.pem" -d "openssl.cafile=..\.runtime\php\extras\ssl\cacert.pem" -S 127.0.0.1:8000 ..\vendor\laravel\framework\src\Illuminate\Foundation\resources\server.php
