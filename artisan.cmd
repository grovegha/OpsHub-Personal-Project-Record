@echo off
cd /d "%~dp0"
set "PHP_DIR=%~dp0.runtime\php"
set "PATH=%PHP_DIR%;%PATH%"
"%PHP_DIR%\php.exe" -d "extension_dir=.runtime\php\ext" -d "curl.cainfo=.runtime\php\extras\ssl\cacert.pem" -d "openssl.cafile=.runtime\php\extras\ssl\cacert.pem" artisan %*
