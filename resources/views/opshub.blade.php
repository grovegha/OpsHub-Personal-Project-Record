<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <meta name="theme-color" content="#09090b" />
  <meta name="csrf-token" content="{{ csrf_token() }}" />
  <title>OpsHub</title>
  <link rel="manifest" href="./manifest.json" />
  <link rel="icon" type="image/svg+xml" href="./assets/icon.svg" />
  <link rel="apple-touch-icon" href="./assets/icon.svg" />
  <script>
    (function() {
      try {
        var t = localStorage.getItem('opshub-theme');
        if (!t) t = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
        document.documentElement.setAttribute('data-theme', t);
        if (localStorage.getItem('opshub-sidebar') === 'collapsed') {
          document.documentElement.setAttribute('data-sidebar', 'collapsed');
        }
      } catch (e) {}
    })();
  </script>
  <link rel="stylesheet" href="./assets/styles.css?v=3.2" />
</head>
<body>

  <!-- AUTHENTICATION SCREEN -->
  <div id="auth-screen" class="auth-wrapper hidden">
    <div class="auth-card">
      <div class="auth-brand" style="justify-content:space-between;">
        <div style="display:flex;align-items:center;gap:12px;">
          <div class="auth-brand-mark">OH</div>
          <div>
            <h1>OpsHub</h1>
          </div>
        </div>
        <button type="button" class="theme-toggle-btn js-theme-toggle" title="Ganti Tema Light / Dark" aria-label="Ganti Tema">
          <svg class="theme-icon-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>
          <svg class="theme-icon-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>
        </button>
      </div>

      <div id="auth-error" class="auth-error-box hidden"></div>

      <!-- Initial Setup Form -->
      <form id="setup-form" class="hidden">
        <div style="margin-bottom:12px;">
          <label class="field-label">Nama Tampilan</label>
          <input type="text" id="setup-display" placeholder="Nama Lengkap" required />
        </div>
        <div style="margin-bottom:12px;">
          <label class="field-label">Username</label>
          <input type="text" id="setup-username" placeholder="username" minlength="3" required />
        </div>
        <div style="margin-bottom:18px;">
          <label class="field-label">Password</label>
          <input type="password" id="setup-password" minlength="8" placeholder="Minimal 8 karakter" required />
        </div>
        <button type="submit" class="btn btn-primary" style="width:100%;">Aktifkan OpsHub</button>
      </form>

      <!-- Login Form -->
      <form id="login-form" class="hidden">
        <div style="margin-bottom:12px;">
          <label class="field-label">Username</label>
          <input type="text" id="login-username" autocomplete="username" required />
        </div>
        <div style="margin-bottom:18px;">
          <label class="field-label">Password</label>
          <input type="password" id="login-password" autocomplete="current-password" required />
        </div>
        <button type="submit" class="btn btn-primary" style="width:100%;">Masuk</button>
      </form>
    </div>
  </div>

  <!-- MAIN APPLICATION SHELL -->
  <div id="app-shell" class="hidden">
    <!-- Mobile Topbar -->
    <header class="mobile-topbar no-print">
      <div class="brand-lockup">
        <button type="button" id="btn-open-mobile-sidebar" class="theme-toggle-btn" title="Buka Menu Sidebar" aria-label="Buka Sidebar">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/></svg>
        </button>
        <span class="brand-square">OH</span>
        <span class="sidebar-title">OpsHub</span>
        <span id="mobile-role-pill" class="role-pill">MEMBER</span>
      </div>
      <div class="sidebar-footer-actions">
        <button type="button" class="theme-toggle-btn js-theme-toggle" title="Ganti Tema Light / Dark" aria-label="Ganti Tema">
          <svg class="theme-icon-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>
          <svg class="theme-icon-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>
        </button>
        <button id="btn-logout-mobile" class="btn btn-sm btn-outline">Keluar</button>
      </div>
    </header>

    <div id="sidebar-backdrop" class="sidebar-backdrop hidden no-print"></div>

    <div class="app-layout">
      <!-- Desktop Sidebar (3 Parent Groups -> 6 Menus) -->
      <aside class="sidebar no-print">
        <div class="sidebar-header">
          <div class="brand-lockup">
            <span class="brand-square">OH</span>
            <span class="sidebar-title">OpsHub</span>
            <span id="desktop-role-pill" class="role-pill">MEMBER</span>
          </div>
          <button type="button" id="btn-toggle-sidebar" class="theme-toggle-btn" title="Buka / Tutup Sidebar (Ctrl+B)" aria-label="Buka atau Tutup Sidebar">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/></svg>
          </button>
        </div>

        <div class="sidebar-nav-scroll">
          <div>
            <div class="nav-group-label"><span class="nav-group-num">01</span> WORKSPACE</div>
            <ul class="nav-list">
              <li>
                <button class="nav-btn active" data-view="dashboard" title="Dashboard">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/></svg>
                  <span>Dashboard</span>
                </button>
              </li>
              <li>
                <button class="nav-btn" data-view="daily" title="Daily Report">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>
                  <span>Daily Report</span>
                </button>
              </li>
              <li>
                <button class="nav-btn" data-view="reports" title="Report Archive">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8M10 9H8"/></svg>
                  <span>Report Archive</span>
                </button>
              </li>
            </ul>
          </div>

          <div>
            <div class="nav-group-label"><span class="nav-group-num">02</span> FINANCE</div>
            <ul class="nav-list">
              <li>
                <button class="nav-btn" data-view="cashflow" title="Cashflow">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/></svg>
                  <span>Cashflow</span>
                </button>
              </li>
            </ul>
          </div>

          <div>
            <div class="nav-group-label"><span class="nav-group-num">03</span> SYSTEM</div>
            <ul class="nav-list">
              <li>
                <button class="nav-btn" data-view="configuration" title="Configuration">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/></svg>
                  <span>Configuration</span>
                </button>
              </li>
              <li>
                <button class="nav-btn" data-view="settings" title="Settings">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1.02 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
                  <span>Settings</span>
                </button>
              </li>
            </ul>
          </div>
        </div>

        <div class="sidebar-footer">
          <div class="sidebar-user-meta">
            <div class="sidebar-user-name" id="sidebar-user">Member</div>
            <div class="sidebar-user-handle" id="sidebar-handle">@user</div>
          </div>
          <div class="sidebar-footer-actions">
            <button type="button" class="theme-toggle-btn js-theme-toggle" title="Ganti Tema Light / Dark" aria-label="Ganti Tema">
              <svg class="theme-icon-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>
              <svg class="theme-icon-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>
            </button>
            <button id="btn-logout-desktop" class="btn btn-sm btn-outline" title="Keluar">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:13px;height:13px;flex-shrink:0;"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
              <span class="logout-label">Keluar</span>
            </button>
          </div>
        </div>
      </aside>

      <!-- Main Workspace -->
      <main class="main-area">
        <!-- Superadmin Read-Only Governance Filter Bar -->
        <div id="sa-monitor-bar" class="sa-monitor-bar no-print hidden">
          <div class="sa-monitor-left">
            <span class="sa-dot"></span>
            <strong>MODE PEMANTAUAN DIVISI (READ-ONLY)</strong>
          </div>
          <div style="display:flex;align-items:center;gap:8px;">
            <span style="font-size:12px;color:#a1a1aa;">Ruang Kerja:</span>
            <select id="sa-member-filter" class="sa-monitor-select"></select>
          </div>
        </div>

        <!-- =============================================================== -->
        <!-- VIEW A: DASHBOARD UTAMA -->
        <!-- =============================================================== -->
        <section id="view-dashboard" class="view-section">
          <div class="page-header no-print">
            <div>
              <div class="page-kicker" id="dash-kicker">01 / WORKSPACE</div>
              <h1 class="page-title" id="dash-title">Dashboard</h1>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" class="btn btn-outline" id="btn-dash-to-reports">Buka Report Archive</button>
              <button type="button" class="btn btn-primary write-only" id="btn-dash-to-daily">+ Isi Daily Report</button>
            </div>
          </div>

          <div class="kpi-grid">
            <div class="kpi-card">
              <div class="kpi-head">
                <span class="kpi-label">Log Hari Ini</span>
                <span class="kpi-index">01</span>
              </div>
              <div class="kpi-val" id="kpi-today-logs">0</div>
              <div class="kpi-sub" id="kpi-month-logs">0 log bulan ini</div>
            </div>
            <div class="kpi-card">
              <div class="kpi-head">
                <span class="kpi-label">Proyek Aktif</span>
                <span class="kpi-index">02</span>
              </div>
              <div class="kpi-val" id="kpi-active-parents">0</div>
              <div class="kpi-sub" id="kpi-completed-parents">0 selesai</div>
            </div>
            <div class="kpi-card">
              <div class="kpi-head">
                <span class="kpi-label">Piutang Reimburse</span>
                <span class="kpi-index">03</span>
              </div>
              <div class="kpi-val is-alert" id="kpi-unpaid-reimburse">Rp 0</div>
              <div class="kpi-sub" id="kpi-unpaid-count">0 item belum cair</div>
            </div>
            <div class="kpi-card">
              <div class="kpi-head">
                <span class="kpi-label">Saldo Uang Muka</span>
                <span class="kpi-index">04</span>
              </div>
              <div class="kpi-val" id="kpi-advance-net">Rp 0</div>
              <div class="kpi-sub" id="kpi-advance-flow">Masuk Rp 0 · Keluar Rp 0</div>
            </div>
          </div>

          <!-- Superadmin Division Matrix -->
          <div id="dash-division-matrix-card" class="card hidden">
            <div class="card-header">
              <h2 class="card-title">Matriks Produktivitas & Arus Kas Anggota Divisi</h2>
            </div>
            <div id="dash-division-matrix-table"></div>
          </div>

          <div class="bento-2col">
            <!-- Active Project Progress -->
            <div class="card">
              <div class="card-header">
                <h2 class="card-title">Progres Parent & Proyek Aktif</h2>
                <button type="button" class="btn btn-sm btn-outline" id="btn-dash-to-config">Kelola</button>
              </div>
              <div id="dash-active-projects"></div>
            </div>

            <!-- Due / Carryover Plans -->
            <div class="card">
              <div class="card-header">
                <h2 class="card-title">Antrean Plan Jatuh Tempo (<span id="kpi-due-plans">0</span>)</h2>
                <button type="button" class="btn btn-sm btn-outline" id="btn-dash-to-plans">Daily Report</button>
              </div>
              <div id="dash-due-plans"></div>
            </div>
          </div>

          <div class="bento-2col">
            <!-- Recent Work Logs -->
            <div class="card">
              <div class="card-header">
                <h2 class="card-title">Aktivitas Terbaru</h2>
              </div>
              <div id="dash-recent-logs"></div>
            </div>

            <!-- Recent Cashflow -->
            <div class="card">
              <div class="card-header">
                <h2 class="card-title">Mutasi Kas & Reimburse Terbaru</h2>
                <button type="button" class="btn btn-sm btn-outline" id="btn-dash-to-cash">Buku Kas</button>
              </div>
              <div id="dash-recent-cash"></div>
            </div>
          </div>
        </section>

        <!-- =============================================================== -->
        <!-- VIEW B: DAILY REPORT -->
        <!-- =============================================================== -->
        <section id="view-daily" class="view-section hidden">
          <div class="page-header no-print">
            <div>
              <div class="page-kicker">01 / WORKSPACE</div>
              <h1 class="page-title">Daily Report</h1>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button type="button" class="btn btn-sm btn-outline" id="btn-prev-day">Sebelumnya</button>
              <button type="button" class="btn btn-sm btn-primary" id="btn-today">Hari Ini</button>
              <button type="button" class="btn btn-sm btn-outline" id="btn-next-day">Berikutnya</button>
            </div>
          </div>

          <div class="card">
            <div class="card-header">
              <h2 class="card-title">Identitas Tanggal Laporan</h2>
            </div>

            <div class="form-grid">
              <div class="col-3">
                <label class="field-label">Tanggal</label>
                <input type="date" id="daily-date" />
              </div>
              <div class="col-2">
                <label class="field-label">Jam Rekap</label>
                <input type="time" id="daily-time" />
              </div>
              <div class="col-5">
                <label class="field-label">Catatan Harian</label>
                <input type="text" id="daily-general-note" placeholder="Fokus operasional hari ini..." />
              </div>
              <div class="col-2 write-only" style="display:flex;align-items:flex-end;">
                <button type="button" id="btn-save-daily-header" class="btn btn-outline" style="width:100%;">Simpan</button>
              </div>
            </div>
          </div>

          <!-- Carryover Queue -->
          <div id="carryover-container" class="carryover-box hidden">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
              <strong style="font-size:13px;">Antrean Rencana Terjadwal (Carryover)</strong>
            </div>
            <div id="carryover-list"></div>
          </div>

          <!-- Form Input Pekerjaan + Cashflow (Member Only) -->
          <div class="card write-only" id="work-log-form-card">
            <div class="card-header">
              <h2 class="card-title" id="log-form-heading">Input Pekerjaan & Cashflow</h2>
              <button type="button" id="btn-cancel-edit-log" class="btn btn-sm btn-outline hidden">Batal Edit</button>
            </div>

            <form id="work-log-form">
              <input type="hidden" id="log-edit-id" value="" />
              <input type="hidden" id="log-from-plan-id" value="" />

              <div id="from-plan-banner" class="hidden" style="background:var(--surface-alt);border:1px solid var(--primary);padding:8px 12px;border-radius:6px;margin-bottom:12px;font-size:12.5px;display:flex;justify-content:space-between;align-items:center;">
                <span id="from-plan-text" style="font-weight:600;">Mengeksekusi rencana terjadwal</span>
                <button type="button" id="btn-clear-from-plan" class="btn btn-sm btn-outline">Lepas</button>
              </div>

              <div class="form-grid">
                <div class="col-9">
                  <label class="field-label">Parent Pekerjaan</label>
                  <select id="log-parent-select" required></select>
                </div>
                <div class="col-3">
                  <label class="field-label">Jam</label>
                  <input type="time" id="log-time" required />
                </div>

                <!-- Inline New Parent -->
                <div id="inline-new-parent-box" class="col-12 subform-panel hidden">
                  <div style="font-size:12px;font-weight:700;margin-bottom:8px;">Parent Pekerjaan Baru</div>
                  <div class="form-grid">
                    <div class="col-3">
                      <label class="field-label">Entitas</label>
                      <select id="new-parent-entity"></select>
                    </div>
                    <div class="col-4">
                      <label class="field-label">Nama Parent</label>
                      <input type="text" id="new-parent-title" placeholder="Nama proyek / pengawasan..." />
                    </div>
                    <div class="col-2">
                      <label class="field-label">Fungsi</label>
                      <select id="new-parent-role">
                        <option value="OPS">OPS</option>
                        <option value="FIN">FIN</option>
                        <option value="AUD">AUD</option>
                        <option value="SYS">SYS</option>
                        <option value="SEC">SEC</option>
                        <option value="GEN">GEN</option>
                      </select>
                    </div>
                    <div class="col-3">
                      <label class="field-label">Tipe Pelacakan</label>
                      <select id="new-parent-tracking">
                        <option value="PROJECT">Proyek (0-100%)</option>
                        <option value="ROUTINE">Rutinitas</option>
                      </select>
                    </div>
                  </div>
                </div>

                <!-- Project Progress Bar -->
                <div id="log-progress-panel" class="col-12 hidden">
                  <div class="prog-box">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
                      <div>
                        <strong style="font-size:12.5px;">Progres Proyek</strong>
                        <span id="log-prog-delta-label" style="font-size:11.5px;margin-left:8px;font-weight:700;color:var(--text-muted);"></span>
                      </div>
                      <div style="display:flex;align-items:center;gap:6px;">
                        <input type="number" id="log-progress-num" min="0" max="100" value="0" style="width:72px;padding:5px 8px;text-align:right;font-weight:700;" />
                        <span style="font-weight:700;">%</span>
                      </div>
                    </div>

                    <div class="prog-track" style="margin-bottom:8px;">
                      <div id="log-prog-bar-fill" class="prog-fill prog-fill-active" style="width:0%;"></div>
                    </div>

                    <input type="range" id="log-progress-slider" min="0" max="100" step="5" value="0" style="width:100%;cursor:pointer;accent-color:var(--primary);" />

                    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
                      <div class="milestone-chips">
                        <button type="button" class="chip-btn" data-pct="0">0%</button>
                        <button type="button" class="chip-btn" data-pct="25">25%</button>
                        <button type="button" class="chip-btn" data-pct="50">50%</button>
                        <button type="button" class="chip-btn" data-pct="75">75%</button>
                        <button type="button" class="chip-btn" data-pct="90">90%</button>
                        <button type="button" class="chip-btn" data-pct="100">100%</button>
                      </div>
                      <label id="log-auto-complete-wrap" class="hidden" style="font-size:12px;font-weight:600;color:var(--success);display:flex;align-items:center;gap:5px;cursor:pointer;margin-top:6px;">
                        <input type="checkbox" id="log-auto-complete" checked />
                        <span>Tandai COMPLETED (100%)</span>
                      </label>
                    </div>
                  </div>
                </div>

                <div id="log-routine-notice" class="col-12 hidden">
                  <div class="subform-panel" style="font-size:12px;color:var(--text-muted);">
                    <strong>Mode Rutinitas:</strong> Dilacak berdasarkan frekuensi eksekusi.
                  </div>
                </div>

                <div class="col-12">
                  <label class="field-label">Deskripsi Pekerjaan</label>
                  <textarea id="log-description" placeholder="Rincian pekerjaan, temuan, atau hasil tindak lanjut..." required></textarea>
                </div>

                <div class="col-6">
                  <label class="field-label">Output Konkret</label>
                  <input type="text" id="log-output" placeholder="Ringkasan hasil (opsional)" />
                </div>

                <div class="col-6">
                  <label class="field-label">Tautan Eksternal</label>
                  <input type="text" id="log-external-link" placeholder="https://... (opsional)" />
                </div>

                <!-- Work Evidence -->
                <div class="col-12">
                  <div class="doc-subbox">
                    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
                      <strong style="font-size:12.5px;">Dokumentasi Bukti Kerja (Ctrl+V Screenshot / File)</strong>
                      <div>
                        <button type="button" id="btn-pick-work-docs" class="btn btn-sm btn-outline">+ Unggah Foto / PDF</button>
                        <input type="file" id="log-doc-files" accept="image/*,application/pdf" multiple class="hidden" />
                      </div>
                    </div>
                    <div id="log-doc-status" style="font-size:11.5px;color:var(--text-muted);margin-top:4px;font-weight:600;"></div>
                    <div id="log-doc-cards" class="doc-cards-grid"></div>
                  </div>
                </div>

                <!-- Inline Cashflow -->
                <div class="col-12">
                  <div class="cash-subbox">
                    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
                      <strong style="font-size:12.5px;">Biaya / Kas Terkait Pekerjaan</strong>
                      <button type="button" id="btn-add-cash-row" class="btn btn-sm btn-outline">+ Tambah Baris Kas</button>
                    </div>
                    <div id="log-cash-rows"></div>
                  </div>
                </div>

                <div class="col-12" style="display:flex;justify-content:flex-end;gap:8px;margin-top:4px;">
                  <button type="submit" class="btn btn-primary" id="btn-submit-work-log">Simpan Log Pekerjaan</button>
                </div>
              </div>
            </form>
          </div>

          <!-- Recorded Logs -->
          <div class="card">
            <div class="card-header">
              <h2 class="card-title">Kronologi Pekerjaan (<span id="label-logs-date"></span>)</h2>
            </div>
            <div id="daily-logs-list"></div>
          </div>

          <!-- Tomorrow Plans -->
          <div class="card">
            <div class="card-header">
              <h2 class="card-title">Rencana Kerja Lanjutan</h2>
            </div>

            <form id="plan-form" class="form-grid write-only" style="margin-bottom:14px;">
              <div class="col-4">
                <label class="field-label">Parent Pekerjaan</label>
                <select id="plan-parent-select" required></select>
              </div>
              <div class="col-2">
                <label class="field-label">Target Tanggal</label>
                <input type="date" id="plan-target-date" required />
              </div>
              <div class="col-4">
                <label class="field-label">Rencana Tindakan</label>
                <input type="text" id="plan-text" placeholder="Rencana kerja selanjutnya..." required />
              </div>
              <div class="col-2" style="display:flex;align-items:flex-end;">
                <button type="submit" class="btn btn-primary" style="width:100%;">+ Tambah Plan</button>
              </div>
            </form>

            <div id="tomorrow-plans-list"></div>
          </div>
        </section>

        <!-- =============================================================== -->
        <!-- VIEW C: REPORT ARCHIVE (DAILY -> ANNUAL) -->
        <!-- =============================================================== -->
        <section id="view-reports" class="view-section hidden">
          <div class="page-header no-print">
            <div>
              <div class="page-kicker">01 / WORKSPACE</div>
              <h1 class="page-title">Report Archive</h1>
            </div>
            <button type="button" id="btn-print-report" class="btn btn-primary">Cetak / Simpan PDF</button>
          </div>

          <div class="card no-print">
            <div style="margin-bottom:14px;">
              <div class="seg-tabs" id="report-period-tabs">
                <button type="button" class="seg-btn" data-period="daily">Daily</button>
                <button type="button" class="seg-btn" data-period="weekly">Weekly</button>
                <button type="button" class="seg-btn active" data-period="monthly">Monthly</button>
                <button type="button" class="seg-btn" data-period="quarterly">Quarterly</button>
                <button type="button" class="seg-btn" data-period="semiannual">Semi-Annual</button>
                <button type="button" class="seg-btn" data-period="annual">Annual</button>
              </div>
            </div>

            <div class="form-grid" style="margin-bottom:12px;">
              <div class="col-3">
                <label class="field-label">Tanggal Acuan</label>
                <input type="date" id="report-ref-date" />
              </div>
              <div class="col-6">
                <label class="field-label">Filter Entitas</label>
                <select id="report-entity-filter"></select>
              </div>
              <div class="col-3" style="display:flex;align-items:flex-end;">
                <button type="button" id="btn-refresh-report" class="btn btn-outline" style="width:100%;">Muat Laporan</button>
              </div>
            </div>

            <div style="display:flex;gap:18px;flex-wrap:wrap;padding-top:10px;border-top:1px solid var(--border);font-size:12.5px;">
              <label style="display:flex;align-items:center;gap:6px;cursor:pointer;font-weight:600;">
                <input type="checkbox" id="chk-include-work-docs" checked />
                <span>Lampiran Bukti Kerja (#D-xx)</span>
              </label>
              <label style="display:flex;align-items:center;gap:6px;cursor:pointer;font-weight:600;">
                <input type="checkbox" id="chk-include-receipts" checked />
                <span>Lampiran Nota Kas (#N-xx)</span>
              </label>
              <label style="display:flex;align-items:center;gap:6px;cursor:pointer;font-weight:500;color:var(--text-muted);">
                <input type="checkbox" id="chk-claim-only" />
                <span>Khusus Klaim Reimburse</span>
              </label>
            </div>
          </div>

          <div id="report-output-area"></div>
        </section>

        <!-- =============================================================== -->
        <!-- VIEW D: CASHFLOW -->
        <!-- =============================================================== -->
        <section id="view-cashflow" class="view-section hidden">
          <div class="page-header no-print">
            <div>
              <div class="page-kicker">02 / FINANCE</div>
              <h1 class="page-title">Cashflow</h1>
            </div>
            <button type="button" id="btn-open-standalone-cash" class="btn btn-primary write-only">+ Catat Transaksi Kas</button>
          </div>

          <div class="card">
            <div class="card-header">
              <h2 class="card-title">Posisi Uang Muka Kantor (Cash Advance per Parent)</h2>
            </div>
            <div id="advance-balances-wrap"></div>
          </div>

          <div class="card">
            <div class="card-header">
              <h2 class="card-title">Buku Besar Pengeluaran, Reimburse & Bon</h2>
            </div>

            <div class="form-grid" style="margin-bottom:14px;">
              <div class="col-6">
                <label class="field-label">Filter Entitas</label>
                <select id="cash-filter-entity"></select>
              </div>
              <div class="col-6">
                <label class="field-label">Filter Status / Jenis</label>
                <select id="cash-filter-status">
                  <option value="ALL">Semua Transaksi Kas</option>
                  <option value="OUTSTANDING">Reimburse Belum Lunas</option>
                  <option value="UNPAID">Belum Direimburse</option>
                  <option value="PARTIAL">Direimburse Sebagian</option>
                  <option value="PAID">Sudah Direimburse Lunas</option>
                  <option value="ADVANCE_IN">Uang Muka Masuk</option>
                  <option value="ADVANCE_OUT">Pemakaian Uang Muka</option>
                  <option value="NON_REIMBURSE">Non-Reimburse</option>
                </select>
              </div>
            </div>

            <div id="cash-ledger-table"></div>
          </div>
        </section>

        <!-- =============================================================== -->
        <!-- VIEW E: CONFIGURATION (PARENTS & ENTITIES) -->
        <!-- =============================================================== -->
        <section id="view-configuration" class="view-section hidden">
          <div class="page-header no-print">
            <div>
              <div class="page-kicker">03 / SYSTEM</div>
              <h1 class="page-title">Configuration</h1>
            </div>
          </div>

          <!-- Work Parents -->
          <div class="card">
            <div class="card-header">
              <h2 class="card-title">Work Parents</h2>
            </div>

            <form id="master-parent-form" class="form-grid subform-panel write-only" style="margin-bottom:16px;">
              <input type="hidden" id="mp-id" value="" />
              <div class="col-3">
                <label class="field-label">Entitas</label>
                <select id="mp-entity" required></select>
              </div>
              <div class="col-5">
                <label class="field-label">Nama Parent Pekerjaan</label>
                <input type="text" id="mp-title" placeholder="Nama proyek / pengawasan..." required />
              </div>
              <div class="col-2">
                <label class="field-label">Fungsi</label>
                <select id="mp-role">
                  <option value="OPS">OPS</option>
                  <option value="FIN">FIN</option>
                  <option value="AUD">AUD</option>
                  <option value="SYS">SYS</option>
                  <option value="SEC">SEC</option>
                  <option value="GEN">GEN</option>
                </select>
              </div>
              <div class="col-2">
                <label class="field-label">Status</label>
                <select id="mp-status">
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="ON_HOLD">ON_HOLD</option>
                  <option value="COMPLETED">COMPLETED</option>
                </select>
              </div>
              <div class="col-3">
                <label class="field-label">Tipe Pelacakan</label>
                <select id="mp-tracking">
                  <option value="PROJECT">Proyek (0-100%)</option>
                  <option value="ROUTINE">Rutinitas</option>
                </select>
              </div>
              <div class="col-2" id="mp-prog-wrap">
                <label class="field-label">Progres (%)</label>
                <input type="number" id="mp-progress" min="0" max="100" value="0" />
              </div>
              <div class="col-5">
                <label class="field-label">Ruang Lingkup</label>
                <input type="text" id="mp-desc" placeholder="Keterangan singkat (opsional)" />
              </div>
              <div class="col-2" style="display:flex;align-items:flex-end;gap:6px;">
                <button type="submit" id="btn-submit-mp" class="btn btn-primary" style="flex:1;">Simpan</button>
                <button type="button" id="btn-cancel-mp" class="btn btn-outline hidden">Batal</button>
              </div>
            </form>

            <div id="master-parents-table"></div>
          </div>

          <!-- Master Entities -->
          <div class="card">
            <div class="card-header">
              <h2 class="card-title">Master Entitas</h2>
            </div>

            <form id="master-entity-form" class="form-grid subform-panel write-only" style="margin-bottom:16px;">
              <input type="hidden" id="me-id" value="" />
              <div class="col-2">
                <label class="field-label">Kode</label>
                <input type="text" id="me-code" placeholder="ENT-A" maxlength="20" required />
              </div>
              <div class="col-4">
                <label class="field-label">Nama Entitas</label>
                <input type="text" id="me-name" placeholder="Nama entitas / unit..." required />
              </div>
              <div class="col-2">
                <label class="field-label">Kategori</label>
                <select id="me-type">
                  <option value="CORPORATE">CORPORATE</option>
                  <option value="ACADEMIC">ACADEMIC</option>
                  <option value="PERSONAL">PERSONAL</option>
                </select>
              </div>
              <div class="col-2">
                <label class="field-label">Status</label>
                <select id="me-active">
                  <option value="1">Aktif</option>
                  <option value="0">Arsip</option>
                </select>
              </div>
              <div class="col-1">
                <label class="field-label">Warna</label>
                <input type="color" id="me-color" value="#18181b" style="height:35px;width:100%;padding:2px;border:1px solid var(--border-strong);border-radius:6px;background:var(--input-bg);" />
              </div>
              <div class="col-1" style="display:flex;align-items:flex-end;gap:6px;">
                <button type="submit" id="btn-submit-me" class="btn btn-primary" style="width:100%;">Simpan</button>
              </div>
              <div class="col-12 hidden" id="me-cancel-wrap" style="display:flex;justify-content:flex-end;">
                <button type="button" id="btn-cancel-me" class="btn btn-sm btn-outline">Batal Ubah Entitas</button>
              </div>
            </form>

            <div id="master-entities-table"></div>
          </div>
        </section>

        <!-- =============================================================== -->
        <!-- VIEW F: SETTINGS (USERS, PROFILE, BACKUP & LOGOUT) -->
        <!-- =============================================================== -->
        <section id="view-settings" class="view-section hidden">
          <div class="page-header no-print">
            <div>
              <div class="page-kicker">03 / SYSTEM</div>
              <h1 class="page-title">Settings</h1>
            </div>
          </div>

          <!-- One-Time Superadmin Provisioning Card (Visible only to User #1 when no Superadmin exists) -->
          <div id="claim-superadmin-card" class="card hidden" style="border-top:3px solid var(--swiss-red);">
            <div class="card-header">
              <h2 class="card-title">Inisialisasi Akun Superadmin Divisi (Satu Kali)</h2>
            </div>
            <form id="claim-superadmin-form" class="form-grid">
              <div class="col-4">
                <label class="field-label">Username Superadmin</label>
                <input type="text" id="csa-username" placeholder="superadmin" minlength="3" required />
              </div>
              <div class="col-4">
                <label class="field-label">Nama Tampilan</label>
                <input type="text" id="csa-display" placeholder="Superadmin Divisi" required />
              </div>
              <div class="col-4">
                <label class="field-label">Password Superadmin</label>
                <input type="password" id="csa-password" minlength="8" placeholder="Minimal 8 karakter" required />
              </div>
              <div class="col-12" style="display:flex;justify-content:flex-end;">
                <button type="submit" class="btn btn-primary">Buat Akun Superadmin & Kunci Panel Ini</button>
              </div>
            </form>
          </div>

          <!-- Superadmin User Management Card -->
          <div id="sa-user-management-card" class="card hidden">
            <div class="card-header">
              <h2 class="card-title">Manajemen Anggota Divisi</h2>
            </div>

            <form id="sa-user-form" class="form-grid subform-panel" style="margin-bottom:16px;">
              <input type="hidden" id="sau-id" value="" />
              <div class="col-3">
                <label class="field-label">Username</label>
                <input type="text" id="sau-username" placeholder="anggota_1" minlength="3" required />
              </div>
              <div class="col-3">
                <label class="field-label">Nama Lengkap</label>
                <input type="text" id="sau-display" placeholder="Nama Anggota" required />
              </div>
              <div class="col-3">
                <label class="field-label" id="sau-pass-label">Password</label>
                <input type="password" id="sau-password" minlength="8" placeholder="Min. 8 karakter" />
              </div>
              <div class="col-1">
                <label class="field-label">Status</label>
                <select id="sau-active">
                  <option value="1">Aktif</option>
                  <option value="0">Nonaktif</option>
                </select>
              </div>
              <div class="col-2" style="display:flex;align-items:flex-end;gap:6px;">
                <button type="submit" id="btn-submit-sau" class="btn btn-primary" style="flex:1;">+ Tambah</button>
                <button type="button" id="btn-cancel-sau" class="btn btn-outline hidden">Batal</button>
              </div>
            </form>

            <div id="sa-users-table"></div>
          </div>

          <div class="bento-2col">
            <!-- Profile & Password -->
            <div class="card">
              <div class="card-header">
                <h2 class="card-title">Profil & Password</h2>
              </div>
              <form id="profile-form" class="form-grid">
                <div class="col-12">
                  <label class="field-label">Nama Tampilan</label>
                  <input type="text" id="prof-display" required />
                </div>
                <div class="col-6">
                  <label class="field-label">Password Saat Ini</label>
                  <input type="password" id="prof-current-pass" placeholder="Isi jika ganti password" />
                </div>
                <div class="col-6">
                  <label class="field-label">Password Baru</label>
                  <input type="password" id="prof-new-pass" minlength="8" placeholder="Min. 8 karakter" />
                </div>
                <div class="col-12" style="display:flex;justify-content:flex-end;">
                  <button type="submit" class="btn btn-primary">Simpan Profil</button>
                </div>
              </form>
            </div>

            <!-- Backup, PWA & Session Logout -->
            <div class="card">
              <div class="card-header">
                <h2 class="card-title">Backup & Sesi Aplikasi</h2>
              </div>

              <div style="display:flex;flex-direction:column;gap:14px;">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding-bottom:12px;border-bottom:1px solid var(--border);">
                  <div style="font-size:12.5px;font-weight:700;">Tema Tampilan</div>
                  <div class="seg-tabs" id="settings-theme-tabs">
                    <button type="button" class="seg-btn" data-theme-choice="light">Light</button>
                    <button type="button" class="seg-btn" data-theme-choice="dark">Dark</button>
                  </div>
                </div>

                <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
                  <button type="button" id="btn-export-backup" class="btn btn-primary">Unduh Backup (.JSON)</button>
                  <button type="button" id="btn-install-pwa" class="btn btn-outline hidden">Install Aplikasi (PWA)</button>
                </div>

                <!-- Superadmin-Only Restore & Reset -->
                <div id="sa-restore-controls" class="subform-panel hidden">
                  <div style="font-size:12px;font-weight:700;margin-bottom:8px;">Pemulihan & Reset Sistem (Khusus Superadmin)</div>
                  <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
                    <button type="button" id="btn-trigger-import" class="btn btn-outline">Import & Restore (.JSON)</button>
                    <input type="file" id="input-import-backup" accept=".json,application/json" class="hidden" />
                    <button type="button" id="btn-clear-data" class="btn btn-danger">Reset Data Operasional</button>
                  </div>
                </div>

                <!-- Session & Logout Block -->
                <div style="padding-top:12px;border-top:1px solid var(--border);display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
                  <div>
                    <div style="font-size:12.5px;font-weight:700;" id="settings-session-user">Akun Aktif</div>
                    <div style="font-size:11.5px;color:var(--text-light);font-family:var(--font-mono);" id="settings-session-role">MEMBER</div>
                  </div>
                  <button type="button" id="btn-logout-settings" class="btn btn-danger">Keluar dari Akun (Logout)</button>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>

    <!-- Mobile Bottom Navigation (6 Compact Items) -->
    <nav class="bottom-nav no-print">
      <div class="bottom-nav-grid">
        <button class="bnav-btn active" data-view="dashboard">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/></svg>
          <span>Home</span>
        </button>
        <button class="bnav-btn" data-view="daily">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>
          <span>Daily</span>
        </button>
        <button class="bnav-btn" data-view="reports">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M16 13H8"/></svg>
          <span>Archive</span>
        </button>
        <button class="bnav-btn" data-view="cashflow">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/></svg>
          <span>Cash</span>
        </button>
        <button class="bnav-btn" data-view="configuration">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/></svg>
          <span>Config</span>
        </button>
        <button class="bnav-btn" data-view="settings">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>
          <span>Settings</span>
        </button>
      </div>
    </nav>
  </div>

  <!-- MODAL UPDATE PENCAIRAN REIMBURSE -->
  <div id="modal-settle" class="modal-backdrop hidden">
    <div class="modal-card">
      <h3 style="font-size:15.5px;font-weight:700;margin-bottom:4px;">Update Pencairan Reimburse</h3>
      <p id="settle-item-title" style="font-size:12.5px;color:var(--text-muted);margin-bottom:14px;"></p>
      <form id="settle-form">
        <input type="hidden" id="settle-tx-id" />
        <input type="hidden" id="settle-max-total" />
        <div style="margin-bottom:12px;">
          <label class="field-label">Total Pengeluaran</label>
          <input type="text" id="settle-total-display" disabled style="font-weight:700;" />
        </div>
        <div style="margin-bottom:12px;">
          <label class="field-label">Nominal Sudah Cair Kumulatif (Rp)</label>
          <div style="display:flex;gap:6px;">
            <input type="number" id="settle-reimbursed-input" min="0" step="any" required />
            <button type="button" id="btn-settle-full" class="btn btn-sm btn-success">Lunasi 100%</button>
          </div>
          <div id="settle-live-preview" style="font-size:12px;margin-top:5px;font-weight:600;"></div>
        </div>
        <div style="margin-bottom:12px;">
          <label class="field-label">Tanggal Pencairan</label>
          <input type="date" id="settle-date" required />
        </div>
        <div style="margin-bottom:16px;">
          <label class="field-label">Catatan</label>
          <input type="text" id="settle-notes" placeholder="Referensi transfer (opsional)" />
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px;">
          <button type="button" id="btn-close-settle" class="btn btn-outline">Batal</button>
          <button type="submit" class="btn btn-primary">Simpan</button>
        </div>
      </form>
    </div>
  </div>

  <!-- MODAL TRANSAKSI KAS MANDIRI -->
  <div id="modal-standalone-cash" class="modal-backdrop hidden">
    <div class="modal-card">
      <h3 style="font-size:15.5px;font-weight:700;margin-bottom:14px;">Catat Transaksi Kas Mandiri</h3>
      <form id="standalone-cash-form">
        <div style="margin-bottom:10px;">
          <label class="field-label">Parent Pekerjaan</label>
          <select id="sc-parent" required></select>
        </div>
        <div style="margin-bottom:10px;">
          <label class="field-label">Tanggal</label>
          <input type="date" id="sc-date" required />
        </div>
        <div style="margin-bottom:10px;">
          <label class="field-label">Jenis Transaksi</label>
          <select id="sc-type">
            <option value="ADVANCE_IN">Uang Muka Masuk (Drop Dana)</option>
            <option value="ADVANCE_OUT">Pemakaian Uang Muka</option>
            <option value="REIMBURSE">Talangan Pribadi (Klaim Reimburse)</option>
            <option value="NON_REIMBURSE">Biaya Non-Reimburse</option>
          </select>
        </div>
        <div style="margin-bottom:10px;">
          <label class="field-label">Keterangan Item</label>
          <input type="text" id="sc-label" placeholder="Keterangan transaksi..." required />
        </div>
        <div style="margin-bottom:10px;">
          <label class="field-label">Nominal Total (Rp)</label>
          <input type="number" id="sc-amount" min="1" step="any" required />
        </div>
        <div id="sc-reimburse-box" class="hidden" style="margin-bottom:10px;">
          <label class="field-label">Nominal Sudah Diganti (Rp)</label>
          <input type="number" id="sc-reimbursed" min="0" step="any" value="0" />
        </div>
        <div style="margin-bottom:10px;">
          <label class="field-label">Bukti / Nota</label>
          <input type="file" id="sc-file" accept="image/*,application/pdf" style="font-size:12px;" />
          <input type="hidden" id="sc-receipt-key" value="" />
          <div id="sc-receipt-status" style="font-size:11.5px;color:var(--text-muted);margin-top:3px;"></div>
        </div>
        <div style="margin-bottom:14px;">
          <label class="field-label">Catatan</label>
          <input type="text" id="sc-notes" placeholder="Opsional" />
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px;">
          <button type="button" id="btn-close-sc" class="btn btn-outline">Batal</button>
          <button type="submit" class="btn btn-primary">Simpan</button>
        </div>
      </form>
    </div>
  </div>

  <div id="toast" class="toast hidden"></div>

  <script src="./assets/app.js?v=3.2"></script>
</body>
</html>
