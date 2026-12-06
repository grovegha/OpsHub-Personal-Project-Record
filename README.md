# OpsHub — Personal Project Record

<p align="left">
  <img src="https://img.shields.io/badge/version-v2.3.0-0f172a?style=flat-square" alt="Version v2.3.0" />
  <img src="https://img.shields.io/badge/Laravel-13.x-FF2D20?style=flat-square&logo=laravel&logoColor=white" alt="Laravel 13" />
  <img src="https://img.shields.io/badge/PHP-8.3%2B-777BB4?style=flat-square&logo=php&logoColor=white" alt="PHP 8.3+" />
  <img src="https://img.shields.io/badge/PWA-Vanilla_JS_SPA-0284c7?style=flat-square" alt="PWA SPA" />
  <img src="https://img.shields.io/badge/Database-SQLite_%7C_MySQL-0d9488?style=flat-square" alt="SQLite & MySQL" />
  <img src="https://img.shields.io/badge/License-MIT-475569?style=flat-square" alt="MIT License" />
</p>

**OpsHub — Personal Project Record** is a self-hosted operational control plane built to manage multi-entity work logs, project milestone deltas, recurring operational routines, and petty-cash accountability from a single Progressive Web Application (PWA).

Designed for engineers, auditors, and multi-hat operators juggling concurrent responsibilities across distinct organizations (`CORPORATE`, `ACADEMIC`, and `PERSONAL`), OpsHub turns daily execution logs into structured period rollups—from **Daily** standups all the way to **Annual** executive reviews—complete with cross-referenced work evidence (`#D-xx`) and financial receipts (`#N-xx`).

---

## Architecture Overview

```mermaid
flowchart LR
    subgraph Client["Installable PWA Shell"]
        UI["Blade SPA + Vanilla JS (v2.3)"]
        SW["Service Worker Cache"]
    end

    subgraph Security["Laravel 13 Security Layer"]
        LOCK["Single-Owner Setup Lock"]
        AUTH["Session Auth + CSRF + Rate Limiter"]
    end

    subgraph Core["OpsHub Domain Controllers"]
        OPS["Work Logs & Progress Delta Engine"]
        CASH["Reimburse & Cash Advance Ledger"]
        RPT["6-Tier Period Rollup & JSON Backup"]
    end

    subgraph Storage["Isolated Persistence"]
        DB[("SQLite (Local) / MySQL (Prod)")]
        PRIV["Private Evidence Vault\nstorage/app/private/receipts"]
    end

    UI <--> SW
    UI -->|"JSON + Multipart"| AUTH
    LOCK -.->|"403 once initialized"| AUTH
    AUTH --> OPS & CASH & RPT
    OPS & CASH & RPT --> DB
    RPT <-->|"Auth-gated stream (No Symlink)"| PRIV
```

---

## Key Engineering Highlights

### 1. Multi-Entity & Multi-Role Work Isolation
- Partition initiatives (`WorkParent`) by independent entity codes (`CORPORATE`, `ACADEMIC`, `PERSONAL`) and role tags without mixing operational or financial metrics.
- Filter dashboards, period rollups, and cash ledgers globally or per entity in real time.

### 2. Dual Progress Tracking Engine (`PROJECT` vs `ROUTINE`)
- **Project Milestone Mode (`PROJECT`)**: Tracks cumulative completion (`0% – 100%`) and records immutable per-log deltas (`progress_before` -> `progress_after`) so stakeholders can see exact progress velocity per reporting window.
- **Recurring Operations Mode (`ROUTINE`)**: Avoids artificial percentages for ongoing duties (e.g., security audits, weekly reconciliations, server maintenance) by measuring execution frequency (`Nx`) and total hours invested.

### 3. Six-Tier Hierarchical Period Rollup
- Automatically aggregates granular daily work logs, next-action plans, and financial entries across six reporting horizons:
  - **Daily** -> **Weekly** -> **Monthly** -> **Quarterly** -> **Semi-Annual** -> **Annual**
- Generates print-ready and exportable executive summaries with automatic evidence indexing (`#D-01` for work documentation, `#N-01` for expense receipts).

### 4. Reimburse & Cash Advance Accountability Ledger
- **Out-of-Pocket Reimbursement (`REIMBURSE`)**: Supports **full and partial settlement** workflows, tracking outstanding receivables per entity until settled (`OPEN` -> `PARTIAL` -> `SETTLED`).
- **Corporate Cash Advance (`ADVANCE`)**: Tracks company-issued operational funds, deductions, and remaining balances independently from personal reimbursements.

### 5. Security-First & Shared-Hosting Resilient Design
- **Single-Owner Hard Lock**: The initial setup endpoint (`/opshub-api/auth/setup`) and pre-flight installer permanently lock with `403 Forbidden` the moment the owner account is created, paired with brute-force login rate limiting (`5` attempts / `15` min window).
- **Zero-Symlink Private Evidence Streaming**: Uploaded documentation and financial receipts are stored outside the public webroot (`storage/app/private/receipts`) and served exclusively via an authenticated stream route (`/opshub-api/receipts/{filename}`) protected by strict filename pattern validation (`[a-zA-Z0-9_.-]+`)—eliminating `storage:link` exposure risks.
- **Zero-Downtime Lock-Based Schema Sync**: Idempotent boot-time schema checks (`AppServiceProvider`) guarded by lock files (`storage/framework/schema_v2_3.lock`) allow seamless upgrades on SSH-restricted hosting environments.
- **POSIX Release Packager**: Includes [`scripts/build_cpanel_patch.py`](scripts/build_cpanel_patch.py) to build lightweight incremental ZIP patches from Windows with POSIX forward-slashes and `0644` Unix file permissions.

---

## Project Structure

```text
├── app/
│   ├── Http/Controllers/
│   │   ├── AuthController.php             # Single-owner initialization, session auth & rate limiting
│   │   ├── OpsHubController.php           # Entities, initiatives, daily logs, plans & cashflow ledger
│   │   └── ReportAndBackupController.php  # 6-tier period rollup, private receipt stream & JSON backup
│   ├── Models/                            # Eloquent models (Entity, WorkParent, DailyReport, WorkLog, etc.)
│   └── Providers/AppServiceProvider.php   # VARCHAR(191) index safety & zero-downtime schema lock
├── database/
│   ├── migrations/                        # Incremental Laravel migrations (SQLite & MySQL compatible)
│   └── mysql_schema.sql                   # Standalone MariaDB/MySQL bootstrap schema
├── public/
│   ├── assets/                            # Vanilla JS SPA controller (app.js) & responsive UI (styles.css)
│   ├── manifest.json                      # Installable PWA manifest
│   └── sw.js                              # Offline shell Service Worker
├── resources/views/opshub.blade.php       # Single-page application shell & modals
├── routes/web.php                         # CSRF + session-authenticated API endpoints (/opshub-api/*)
└── scripts/build_cpanel_patch.py          # POSIX-safe incremental release packager
```

---

## Quick Start (Local Development)

### Prerequisites
- **PHP 8.3+** with `pdo_sqlite` / `pdo_mysql`, `mbstring`, `fileinfo`, `openssl`
- **Composer 2.x**

### Setup & Run
```bash
# 1. Clone repository
git clone https://github.com/grovegha/OpsHub-Personal-Project-Record.git
cd OpsHub-Personal-Project-Record

# 2. Install PHP dependencies
composer install

# 3. Configure local environment & SQLite database
cp .env.example .env
php artisan key:generate
touch database/database.sqlite
php artisan migrate

# 4. Launch local server
php artisan serve
```

Open `http://127.0.0.1:8000` in your browser to initialize the owner account and start logging operations. For production Linux cPanel deployment outside the public webroot, see [`DEPLOY_LARAVEL_CPANEL.md`](DEPLOY_LARAVEL_CPANEL.md).

---

## Version Tracking & Release Workflow

This repository serves as the canonical version tracker for **OpsHub**. See [`CHANGELOG.md`](CHANGELOG.md) for detailed release history.

When shipping a new version (`v2.x`):
1. Add database migrations in `database/migrations/` (and update the lock-guarded block in `AppServiceProvider` if schema changes affect production).
2. Bump PWA asset cache versions (`?v=2.x` in `resources/views/opshub.blade.php` and `CACHE_NAME` in `public/sw.js`).
3. Document changes in [`CHANGELOG.md`](CHANGELOG.md), commit, and create an annotated Git tag (`git tag -a v2.x.0 -m "Release v2.x.0"`).

---

## License

Released under the [MIT License](https://opensource.org/licenses/MIT).
