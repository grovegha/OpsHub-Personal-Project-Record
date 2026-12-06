# Changelog

All notable changes to **OpsHub — Personal Project Record** are documented in this file.
This project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [2.3.0] - 2026-12-06

### Added
- **Dual Initiative Tracking Modes (`PROJECT` vs `ROUTINE`)**:
  - `PROJECT` initiatives now track cumulative completion (`0–100%`) along with per-session `progress_before` and `progress_after` deltas on every work log.
  - `ROUTINE` initiatives track execution cadence/frequency and total hours without misleading percentage bars.
- **Work Log Evidence & External Links**:
  - Multi-file attachment support (`attachments_json`) and external deliverable reference links (`external_link`) per daily work log, indexed automatically (`#D-xx`) in period reports.
- **Zero-Downtime Cumulative Auto-Migration**:
  - Boot-time lock-guarded schema check (`storage/framework/schema_v2_3.lock`) in `AppServiceProvider` for seamless production updates without SSH/phpMyAdmin intervention.
- **POSIX Patch Builder**:
  - Added `scripts/build_cpanel_patch.py` to generate Linux-safe incremental release archives (`0644` permissions, forward slashes) directly from Windows.

### Security
- Sanitized public templates, deployment guides, and entity placeholders for public repository release.
- Enforced authenticated private streaming (`/opshub-api/receipts/{filename}`) without public storage symlinks.

---

## [2.0.0] - 2026-12-06

### Added
- **Laravel 13 Full-Stack Migration**:
  - Migrated core backend to Laravel 13 with dual SQLite (local) and MySQL/MariaDB (`VARCHAR(191)` index-safe) persistence.
  - Implemented Single-Owner Setup Lock (`/opshub-api/auth/setup`), CSRF protection, session authentication, and IP-based login rate limiting.
  - Built 6-tier hierarchical period reporting (`Daily`, `Weekly`, `Monthly`, `Quarterly`, `Semi-Annual`, `Annual`).
  - Added corporate petty cash & out-of-pocket ledger (`REIMBURSE` partial/full settlement & `ADVANCE` tracking) with `#N-xx` receipt indexing.
  - Added full JSON export & restore backup portability across local and remote instances.
