@echo off
set "PHP_DIR=%~dp0.runtime\php"
set "PATH=%PHP_DIR%;%PATH%"
"%PHP_DIR%\php.exe" "%~dp0artisan" %*
