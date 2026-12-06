# Deploying OpsHub (Laravel Edition) to Linux Shared Hosting / cPanel

This architecture is tailored for standard Linux **cPanel / LiteSpeed** environments so that core Laravel files (`.env`, `storage/`, `vendor/`) stay **isolated outside the public webroot** and operate cleanly without requiring filesystem `symlink` permissions.

---

## 1. PHP Runtime Requirements
1. Open **cPanel** -> **Select PHP Version** (or **MultiPHP Manager**).
2. Set the subdomain PHP version to **PHP 8.3+** with `pdo_mysql`, `mbstring`, `fileinfo`, `openssl`, `ctype`, `tokenizer`, `xml`, and `json` enabled.

---

## 2. Upload Application Outside Public Webroot
1. Package the application files into `opshub_laravel.zip` *(excluding local `database/database.sqlite` and `.env`)*.
2. In **cPanel File Manager**, create an isolated application directory (e.g., `/home/<cpanel_user>/opshub_laravel/`).
3. Upload and extract `opshub_laravel.zip` into `/home/<cpanel_user>/opshub_laravel/`.
4. Copy `.env.cpanel.example` to `.env`, generate a fresh `APP_KEY` (`php artisan key:generate --show`), and set file permissions on `.env` to `0600`.

---

## 3. Point Subdomain Document Root to `public/`
1. Open **Domains** in cPanel -> **Create A New Domain**.
2. Enter your subdomain (e.g., `ops.example.com`).
3. Uncheck *Share document root* and set **Document Root** to:
   `opshub_laravel/public`
   *(Only `public/` is web-accessible; `.env` and private attachments inside `storage/app/private/receipts` remain completely isolated).*
4. Enable HTTPS via **SSL/TLS Status** -> **Run AutoSSL**.

---

## 4. Initialize MySQL / MariaDB Schema
1. Open **MySQL Database Wizard** -> create a database (e.g., `cpaneluser_opshub`) and database user with **ALL PRIVILEGES**.
2. Update `DB_DATABASE`, `DB_USERNAME`, and `DB_PASSWORD` in `.env`.
3. Initialize tables using either method:
   - **Option A (No SSH / via phpMyAdmin or Pre-Flight Installer)**: Import `database/mysql_schema.sql` via phpMyAdmin, or open `/deploy-check.php` once before creating the owner account (auto-locks with `403 Forbidden` afterward).
   - **Option B (SSH / Terminal)**: Run `php artisan migrate --force`.

---

## 5. Zero-Downtime Incremental Patching
When building incremental updates from Windows for Linux cPanel extraction, always generate POSIX-normalized archives (`0644` permissions, forward slashes) using:

```bash
python scripts/build_cpanel_patch.py v2.4 --git
```
