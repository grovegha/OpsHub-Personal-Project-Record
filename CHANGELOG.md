# Changelog

All notable changes to **OpsHub — Personal Project Record** are documented in this file.
This project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [3.6.2] - 2026-12-28

### Added
- **Modular Interactive Bento Dashboard & Widget Editor**:
  - Redesigned the Dashboard into a calm 3-tier 4-column Bento canvas: 4 KPI tiles (with Hero inverted `Log Hari Ini`), 7-day monochrome pill activity bar chart (`Aktivitas 7 Hari`), interactive weekly calendar strip (`Kalender Pekan`), circular SVG project progress ring (`Progres Proyek`), and a unified tabbed workspace card (`Tindak Lanjut`, `Proyek`, `Aktivitas`, `Mutasi Kas`) replacing 4 stacked list boxes.
  - Added full Edit Layout mode (`Atur Layout` toggle): pointer drag-to-reorder with 60fps FLIP animations, curved bottom-right corner drag-to-resize with live ghost outline, `S`/`M`/`L`/`W` size presets, hide/show widget pills (including optional standalone `Tindak Lanjut`, `Proyek Aktif`, and `Mutasi Kas` cards), `Reset Default`, and per-user `localStorage` persistence.
  - Enriched `/opshub-api/bootstrap` with lightweight 7-day activity series (`dashboard.activity_7d`), 28-day date activity counts (`dashboard.activity_by_date`), and `kpis.avg_project_progress` with zero database schema changes.

---

## [3.6.1] - 2026-12-28

### Changed
- **Authentic shadcn/ui (`base-nova` Neutral/Zinc) UI Refresh**:
  - Replaced noisy dot-grid/architectural backgrounds and heavy solid accent borders with a calm OKLCH neutral canvas (`Light` and zero-blue `Dark`) and floating `16px`-radius elevated cards with delicate hairline borders.
  - Added the inverted Hero KPI card (`Log Hari Ini`), Geist typography with offline system fallback, cleaner sentence-case sidebar/table headers without numbered Swiss prefixes, circular card action icons, pill search bar (`Ctrl+K`) and pill controls/badges, hairline `divide-y` feed rows, soft-tinted destructive buttons, and frosted-backdrop shadcn modal footers while preserving 100% of A4 print styles and mobile ergonomics.
  - Added custom zero-dependency shadcn/ui Calendar Date Picker (with month/year switcher and monochrome selection), Select Dropdown (with checkmarks & keyboard navigation), and Time Picker popovers replacing native browser controls across all views and modals.
  - Bumped PWA cache and static asset version to `v3.6.1`.

---

## [3.6.0] - 2026-12-21

### Added
- **Daily Speed & Navigation (`v3.5` Productivity Layer)**:
  - URL hash / browser history routing (`#dashboard`, `#daily/YYYY-MM-DD`, `#reports`, `#cashflow`, `#configuration`, `#settings`) and Global Command Palette (`Ctrl+K`) plus `Ctrl+Enter` form submission.
  - Interactive Dashboard cards (click active projects for Project Timeline & quick `+ Log`; duplicate recent/daily logs for routines; 1-click `+1 Hr` plan reschedule).
  - Full `NextPlan` edit & reschedule (`/opshub-api/plans/save`, `/opshub-api/plans/reschedule`), `CashTransaction` edit (`/opshub-api/cashflow/save`), and multi-select **Batch Settle Reimburse** (`/opshub-api/cashflow/settle-batch`).
  - Global Work Log Search & Project Detail Timeline (`/opshub-api/logs/search`) and live Search/Entity/Status/Mode filters on Configuration Work Parents.
  - Report Archive **Custom Date Range**, 1-click **Copy Plain-Text / WhatsApp Summary**, and Excel-ready UTF-8 BOM **CSV Export** (`/opshub-api/cashflow/export-csv`, `/opshub-api/reports/export-csv`) with formula-injection neutralization.
  - Custom accessible confirmation dialog (`#dialog-confirm`) replacing native `alert()`/`confirm()`/`prompt()`, plus `Esc` and backdrop-click closing for modals.
- **Smart AI, Full ZIP Backup & Resilient PWA (`v3.6` Smart & Resilient Layer)**:
  - Multi-provider AI adapter (`App\Services\OpsHubAiClient`) supporting `openai`, `gemini`, and `openai_compatible` via `.env`.
  - **AI Receipt OCR** (`/opshub-api/receipts/ocr`) for auto-extracting merchant label, amount, date, and reference notes from uploaded receipt images.
  - **AI Executive Report Summary** (`/opshub-api/reports/ai-summary`) generating structured highlights, follow-ups, financial notes, and ready-to-send WhatsApp updates.
  - **Full ZIP Backup & Restore** (`/opshub-api/backup/export-zip`, unified `.zip`/`.json` import) bundling `backup.json` + private receipt/evidence files with Zip Slip protection and Mode A per-user filename prefix remapping.
  - Superadmin **Orphan Storage Audit & Sweeper** (`/opshub-api/storage/orphans`, `/opshub-api/storage/orphans/sweep`) safely pruning unreferenced files older than 24 hours.
  - Native ES Module frontend architecture (`public/assets/js/{core,dashboard,daily,reports,cashflow,admin}.js`), offline-capable HTML shell caching in `public/sw.js`, and live offline status banner.

### Fixed
- Preserve existing `CashTransaction` IDs and `reimbursed_date` values via in-place sync when editing work logs, instead of deleting and recreating linked rows.
- Recalculate `WorkParent.progress_pct` and `status` from the chronologically latest work log across edits, backdated entries, parent switches, and deletions; reopen linked `NextPlan` items when their completing log is deleted.
- Remap `next_plans.completed_log_id` after single-user silo backup restores (`importBackup` Mode A).
- Eliminate N+1 `WorkParent::find()` queries in `getPeriodReport()` and consolidate `bootstrap()` cash KPI aggregates into a single grouped SQL query.

### Security
- Enforce receipt and attachment ownership validation (`sanitizeReceiptKey` + `userOwnsReceiptKey`) on work log and cash transaction saves, and harden legacy non-prefixed attachment checks in `streamReceipt()`.
- Scope login brute-force throttling by `username|ip` alongside an IP cap, and verify credentials before returning deactivated-account responses to prevent username enumeration.

### Changed
- Centralize application version in `config/app.php` (`3.6.0`) for backup metadata and PWA cache-busting (`opshub.blade.php`, `sw.js`).

---

## [3.3.0] - Unreleased

### Added
- Searchable project and routine picker for work logs, plans, and standalone cash transactions.
- Local text drafts for new work logs, scoped to the signed-in account and report date.
- Optional AI suggestions for work logs, with review before applying suggestions or saving a log.

### Changed
- Put the work log editor first in the daily view and collapse optional fields.
- Reflow cash and project tables on narrow screens and keep archive actions inside the viewport.
- Show due work before project progress and surface recently used projects in the picker.
- Load archive images when their appendix is opened and prepare selected images before printing.
- Format PDF reports for A4 with page numbers, keep headings with their content, and suggest filenames based on the selected period.
- Apply the new OpsHub identity to sign-in, navigation, report headers, favicons, and PWA app icons.
- Let users print with unavailable attachment references marked. An unavailable logo no longer blocks printing.
- Add transaction search, date presets, server-side status filters, and 30-row ledger pages.
- Keep active uploads separate between work log forms and wait for attachments before saving.

The v3.3 patch targets instances already on the v3.2 cPanel package.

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
