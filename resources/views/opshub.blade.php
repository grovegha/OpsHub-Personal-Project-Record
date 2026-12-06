<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <meta name="theme-color" content="#0f172a" />
  <meta name="csrf-token" content="{{ csrf_token() }}" />
  <title>OpsHub — Sistem Pelaporan Multi-Peran & Cashflow</title>
  <link rel="manifest" href="./manifest.json" />
  <link rel="icon" type="image/svg+xml" href="./assets/icon.svg" />
  <link rel="apple-touch-icon" href="./assets/icon.svg" />
  <link rel="stylesheet" href="./assets/styles.css?v=2.3" />
</head>
<body>

  <!-- LAYAR AUTENTIKASI / SETUP AWAL -->
  <div id="auth-screen" class="auth-wrapper hidden">
    <div class="auth-card">
      <div class="auth-brand">
        <img src="./assets/icon.svg" alt="OpsHub" />
        <div>
          <h1>OpsHub Control Plane</h1>
          <p id="auth-mode-subtitle">Laravel Edition — Multi-Entity Reporting</p>
        </div>
      </div>

      <div id="auth-error" class="card hidden" style="background:#fee2e2;border-color:#fca5a5;color:#991b1b;padding:10px 12px;margin-bottom:14px;font-size:12.5px;"></div>

      <!-- Form Setup Pemilik Pertama Kali -->
      <form id="setup-form" class="hidden">
        <p style="font-size:13px;color:#475569;margin-bottom:14px;">
          Inisialisasi akun tunggal pemilik sistem. Setelah akun ini dibuat, pendaftaran publik otomatis dikunci permanen.
        </p>
        <div style="margin-bottom:12px;">
          <label class="field-label">Nama Tampilan</label>
          <input type="text" id="setup-display" placeholder="Contoh: Administrator" required />
        </div>
        <div style="margin-bottom:12px;">
          <label class="field-label">Username (huruf/angka tanpa spasi)</label>
          <input type="text" id="setup-username" placeholder="Contoh: ops_admin" minlength="3" required />
        </div>
        <div style="margin-bottom:16px;">
          <label class="field-label">Password (minimal 8 karakter)</label>
          <input type="password" id="setup-password" minlength="8" required />
        </div>
        <button type="submit" class="btn btn-primary" style="width:100%;">Aktifkan Sistem OpsHub</button>
      </form>

      <!-- Form Login -->
      <form id="login-form" class="hidden">
        <div style="margin-bottom:12px;">
          <label class="field-label">Username</label>
          <input type="text" id="login-username" autocomplete="username" required />
        </div>
        <div style="margin-bottom:16px;">
          <label class="field-label">Password</label>
          <input type="password" id="login-password" autocomplete="current-password" required />
        </div>
        <button type="submit" class="btn btn-dark" style="width:100%;">Masuk ke Sistem</button>
      </form>
    </div>
  </div>

  <!-- APLIKASI UTAMA -->
  <div id="app-shell" class="hidden">
    <!-- Topbar Mobile -->
    <header class="mobile-topbar no-print">
      <div style="display:flex;align-items:center;gap:9px;">
        <img src="./assets/icon.svg" alt="OpsHub" style="width:28px;height:28px;" />
        <div>
          <div style="font-weight:700;font-size:14px;line-height:1.1;">OpsHub</div>
          <div id="mobile-env-label" style="font-size:10.5px;color:#94a3b8;">Laravel Edition</div>
        </div>
      </div>
      <button id="btn-logout-mobile" class="btn btn-sm btn-outline" style="background:#1e293b;color:#f8fafc;border-color:#334155;">Keluar</button>
    </header>

    <div class="app-layout">
      <!-- Sidebar Desktop -->
      <aside class="sidebar no-print">
        <div class="sidebar-header">
          <img src="./assets/icon.svg" alt="OpsHub" />
          <div>
            <div class="sidebar-title">OpsHub</div>
            <div class="sidebar-sub" id="desktop-env-label">Laravel Edition</div>
          </div>
        </div>

        <ul class="nav-list">
          <li>
            <button class="nav-btn active" data-view="daily">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>
              <span>Daily Report & Plan</span>
            </button>
          </li>
          <li>
            <button class="nav-btn" data-view="reports">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8M10 9H8"/></svg>
              <span>Laporan (Daily - Annual)</span>
            </button>
          </li>
          <li>
            <button class="nav-btn" data-view="cashflow">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/></svg>
              <span>Kas, Reimburse & Bon</span>
            </button>
          </li>
          <li>
            <button class="nav-btn" data-view="master">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/></svg>
              <span>Parent, Entitas & Backup</span>
            </button>
          </li>
        </ul>

        <div class="sidebar-footer">
          <span id="sidebar-user">Owner</span>
          <button id="btn-logout-desktop" class="btn btn-sm btn-outline" style="background:#1e293b;color:#e2e8f0;border-color:#334155;">Keluar</button>
        </div>
      </aside>

      <!-- Area Konten Utama -->
      <main class="main-area">
        <!-- Strip KPI Global -->
        <section class="kpi-grid no-print" id="global-kpi-strip">
          <div class="kpi-card">
            <div class="kpi-label">Log Kerja Hari Ini</div>
            <div class="kpi-val" id="kpi-today-logs">0</div>
            <div class="kpi-sub" id="kpi-active-parents">0 Parent Aktif</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Piutang Reimburse (Nyangkut)</div>
            <div class="kpi-val" id="kpi-unpaid-reimburse" style="color:#dc2626;">Rp 0</div>
            <div class="kpi-sub" id="kpi-unpaid-count">0 item belum lunas</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Saldo Bersih Uang Muka</div>
            <div class="kpi-val" id="kpi-advance-net">Rp 0</div>
            <div class="kpi-sub">Dana pegangan operasional</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Antrean Plan Hari Ini</div>
            <div class="kpi-val" id="kpi-due-plans">0</div>
            <div class="kpi-sub">Siap dieksekusi jadi log</div>
          </div>
        </section>

        <!-- =============================================================== -->
        <!-- VIEW 1: DAILY REPORT & PLAN -->
        <!-- =============================================================== -->
        <section id="view-daily" class="view-section">
          <div class="card">
            <div class="card-header">
              <div>
                <h2 class="card-title">1. Identitas Waktu Daily Report</h2>
                <p class="card-subtitle">Seluruh input di bawah ini otomatis teragregasi ke laporan Weekly hingga Annual.</p>
              </div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button type="button" class="btn btn-sm btn-outline" id="btn-prev-day">Hari Sebelumnya</button>
                <button type="button" class="btn btn-sm btn-dark" id="btn-today">Hari Ini</button>
                <button type="button" class="btn btn-sm btn-outline" id="btn-next-day">Hari Berikutnya</button>
              </div>
            </div>

            <div class="form-grid">
              <div class="col-4">
                <label class="field-label">Tanggal Laporan</label>
                <input type="date" id="daily-date" />
              </div>
              <div class="col-3">
                <label class="field-label">Waktu Rekap Laporan</label>
                <input type="time" id="daily-time" />
              </div>
              <div class="col-8">
                <label class="field-label">Catatan Umum Harian (Opsional)</label>
                <input type="text" id="daily-general-note" placeholder="Ringkasan fokus atau kondisi operasional hari ini..." />
              </div>
              <div class="col-4" style="display:flex;align-items:flex-end;">
                <button type="button" id="btn-save-daily-header" class="btn btn-outline" style="width:100%;">Simpan Header Tanggal</button>
              </div>
            </div>
          </div>

          <!-- Kotak Auto-Carryover dari Plan Kemarin -->
          <div id="carryover-container" class="carryover-box hidden">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
              <div>
                <strong style="font-size:13.5px;color:#92400e;">Antrean Rencana Kerja (Auto-Carryover)</strong>
                <div style="font-size:12px;color:#b45309;">Rencana yang dijadwalkan untuk tanggal ini atau belum selesai dari hari sebelumnya.</div>
              </div>
            </div>
            <div id="carryover-list"></div>
          </div>

          <!-- 2 & 3. Form Input Pekerjaan per Parent + Cashflow -->
          <div class="card" id="work-log-form-card">
            <div class="card-header">
              <div>
                <h2 class="card-title" id="log-form-heading">2 & 3. Tambah Eksekusi Pekerjaan & Cashflow</h2>
                <p class="card-subtitle">Foto nota dari kamera HP otomatis dikompresi ke ~150-250 KB sebelum dikirim ke server.</p>
              </div>
              <button type="button" id="btn-cancel-edit-log" class="btn btn-sm btn-outline hidden">Batal Edit</button>
            </div>

            <form id="work-log-form">
              <input type="hidden" id="log-edit-id" value="" />
              <input type="hidden" id="log-from-plan-id" value="" />

              <div id="from-plan-banner" class="hidden" style="background:#e0f2fe;border:1px solid #7dd3fc;color:#0369a1;padding:8px 12px;border-radius:7px;margin-bottom:12px;font-size:12.5px;display:flex;justify-content:space-between;align-items:center;">
                <span id="from-plan-text">Mengeksekusi rencana kerja terjadwal</span>
                <button type="button" id="btn-clear-from-plan" class="btn btn-sm btn-outline">Lepas Tautan</button>
              </div>

              <div class="form-grid">
                <div class="col-8">
                  <label class="field-label">Parent Pekerjaan (Tersimpan per Entitas)</label>
                  <select id="log-parent-select" required></select>
                </div>
                <div class="col-4">
                  <label class="field-label">Waktu Pengerjaan</label>
                  <input type="time" id="log-time" required />
                </div>

                <!-- Sub-form Pembuatan Parent Baru Langsung -->
                <div id="inline-new-parent-box" class="col-12 hidden" style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;padding:12px;">
                  <div style="font-size:12px;font-weight:700;margin-bottom:8px;color:#0f172a;">Buat Parent Pekerjaan Baru (Otomatis Tersimpan ke Master)</div>
                  <div class="form-grid">
                    <div class="col-3">
                      <label class="field-label">Entitas / Domain</label>
                      <select id="new-parent-entity"></select>
                    </div>
                    <div class="col-4">
                      <label class="field-label">Nama Parent Pekerjaan</label>
                      <input type="text" id="new-parent-title" placeholder="Contoh: Setup Sistem / Audit Q4" />
                    </div>
                    <div class="col-3">
                      <label class="field-label">Fungsi</label>
                      <select id="new-parent-role">
                        <option value="OPS">OPS - Operasional</option>
                        <option value="FIN">FIN - Keuangan</option>
                        <option value="AUD">AUD - Audit</option>
                        <option value="SYS">SYS - Sistem/IT</option>
                        <option value="SEC">SEC - Keamanan Siber</option>
                        <option value="GEN">GEN - Umum</option>
                      </select>
                    </div>
                    <div class="col-3">
                      <label class="field-label">Tipe Pelacakan</label>
                      <select id="new-parent-tracking">
                        <option value="PROJECT">Proyek (Bar 0-100%)</option>
                        <option value="ROUTINE">Rutinitas (Frekuensi)</option>
                      </select>
                    </div>
                  </div>
                </div>

                <!-- Panel Update Capaian Progres Proyek (Otomatis Muncul jika Mode PROJECT) -->
                <div id="log-progress-panel" class="col-12 hidden">
                  <div class="prog-box">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
                      <div>
                        <strong style="font-size:13px;color:#0f172a;">Capaian Progres Proyek (0% - 100%)</strong>
                        <span id="log-prog-delta-label" style="font-size:12px;margin-left:8px;font-weight:700;color:#0284c7;"></span>
                      </div>
                      <div style="display:flex;align-items:center;gap:6px;">
                        <input type="number" id="log-progress-num" min="0" max="100" value="0" style="width:74px;padding:5px 8px;text-align:right;font-weight:700;" />
                        <span style="font-weight:700;">%</span>
                      </div>
                    </div>

                    <div class="prog-track" style="margin-bottom:8px;">
                      <div id="log-prog-bar-fill" class="prog-fill prog-fill-active" style="width:0%;"></div>
                    </div>

                    <input type="range" id="log-progress-slider" min="0" max="100" step="5" value="0" style="width:100%;cursor:pointer;" />

                    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
                      <div class="milestone-chips">
                        <button type="button" class="chip-btn" data-pct="0">0%</button>
                        <button type="button" class="chip-btn" data-pct="25">25% Inisiasi</button>
                        <button type="button" class="chip-btn" data-pct="50">50% Eksekusi Inti</button>
                        <button type="button" class="chip-btn" data-pct="75">75% Review/Uji</button>
                        <button type="button" class="chip-btn" data-pct="90">90% Finalisasi</button>
                        <button type="button" class="chip-btn" data-pct="100">100% Selesai</button>
                      </div>
                      <label id="log-auto-complete-wrap" class="hidden" style="font-size:12px;font-weight:600;color:#059669;display:flex;align-items:center;gap:5px;cursor:pointer;margin-top:6px;">
                        <input type="checkbox" id="log-auto-complete" checked />
                        <span>Otomatis tandai Parent COMPLETED (100%)</span>
                      </label>
                    </div>
                  </div>
                </div>

                <div id="log-routine-notice" class="col-12 hidden">
                  <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:7px;padding:8px 12px;font-size:12px;color:#475569;">
                    <strong>Mode Rutinitas Berkelanjutan:</strong> Parent ini dilacak berdasarkan frekuensi eksekusi pada laporan (tanpa bar persentase).
                  </div>
                </div>

                <div class="col-12">
                  <label class="field-label">Deskripsi Pekerjaan Detail</label>
                  <textarea id="log-description" placeholder="Jabarkan pekerjaan yang dieksekusi, temuan, atau tindak lanjut..." required></textarea>
                </div>

                <div class="col-12">
                  <label class="field-label">Output / Hasil Konkret Singkat (Opsional — tampil menonjol di laporan bulanan/tahunan)</label>
                  <input type="text" id="log-output" placeholder="Contoh: Berita acara ditandatangani / Bug login teratasi" />
                </div>

                <!-- Sub-box Dokumentasi / Bukti Pekerjaan -->
                <div class="col-12">
                  <div class="doc-subbox">
                    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
                      <div>
                        <strong style="font-size:13px;color:#0c4a6e;">Bukti / Dokumentasi Pekerjaan (Opsional)</strong>
                        <div style="font-size:11.5px;color:#0369a1;">
                          Unggah banyak foto/PDF sekaligus, atau tekan <strong>Ctrl + V</strong> langsung di form ini setelah melakukan <em>screenshot</em> layar.
                        </div>
                      </div>
                      <div>
                        <button type="button" id="btn-pick-work-docs" class="btn btn-sm btn-primary">+ Pilih Foto / PDF Bukti Kerja</button>
                        <input type="file" id="log-doc-files" accept="image/*,application/pdf" multiple class="hidden" />
                      </div>
                    </div>

                    <div id="log-doc-status" style="font-size:11.5px;color:#0369a1;margin-top:6px;font-weight:600;"></div>
                    <div id="log-doc-cards" class="doc-cards-grid"></div>

                    <div style="margin-top:10px;">
                      <label class="field-label" style="color:#0c4a6e;">Tautan Dokumentasi Eksternal (Opsional — Google Drive / Repo / Link Dokumen)</label>
                      <input type="text" id="log-external-link" placeholder="https://drive.google.com/... atau link referensi kerja" />
                    </div>
                  </div>
                </div>

                <!-- Sub-box Cashflow pada Pekerjaan Ini -->
                <div class="col-12">
                  <div class="cash-subbox">
                    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap;gap:8px;">
                      <div>
                        <strong style="font-size:13px;">3. Cashflow Pekerjaan Ini (Opsional)</strong>
                        <div style="font-size:11.5px;color:#64748b;">Catat biaya talangan reimburse (belum/sebagian/lunas), penerimaan uang muka, atau pemakaian uang muka.</div>
                      </div>
                      <button type="button" id="btn-add-cash-row" class="btn btn-sm btn-outline">+ Tambah Baris Biaya / Kas</button>
                    </div>
                    <div id="log-cash-rows"></div>
                  </div>
                </div>

                <div class="col-12" style="display:flex;justify-content:flex-end;gap:8px;margin-top:4px;">
                  <button type="submit" class="btn btn-primary" id="btn-submit-work-log">Simpan ke Daily Report</button>
                </div>
              </div>
            </form>
          </div>

          <!-- Daftar Log Pekerjaan Tanggal Ini -->
          <div class="card">
            <div class="card-header">
              <div>
                <h2 class="card-title">Daftar Pekerjaan Tercatat (<span id="label-logs-date"></span>)</h2>
                <p class="card-subtitle">Kronologi aktivitas dan pengeluaran pada tanggal terpilih.</p>
              </div>
            </div>
            <div id="daily-logs-list"></div>
          </div>

          <!-- 4. Komponen Plan untuk Besok -->
          <div class="card">
            <div class="card-header">
              <div>
                <h2 class="card-title">4. Plan untuk Besok (Rencana Kerja Lanjutan)</h2>
                <p class="card-subtitle">Otomatis muncul di kotak Carryover pada tanggal target dan menghitung metrik Plan vs Actual.</p>
              </div>
            </div>

            <form id="plan-form" class="form-grid" style="margin-bottom:14px;">
              <div class="col-4">
                <label class="field-label">Parent Pekerjaan</label>
                <select id="plan-parent-select" required></select>
              </div>
              <div class="col-3">
                <label class="field-label">Target Tanggal</label>
                <input type="date" id="plan-target-date" required />
              </div>
              <div class="col-8">
                <label class="field-label">Rencana yang Akan Dikerjakan</label>
                <input type="text" id="plan-text" placeholder="Tulis rencana tindakan untuk besok..." required />
              </div>
              <div class="col-4" style="display:flex;align-items:flex-end;">
                <button type="submit" class="btn btn-dark" style="width:100%;">+ Simpan Plan Besok</button>
              </div>
            </form>

            <div id="tomorrow-plans-list"></div>
          </div>
        </section>

        <!-- =============================================================== -->
        <!-- VIEW 2: LAPORAN OTOMATIS (DAILY -> ANNUAL) + LAMPIRAN NOTA -->
        <!-- =============================================================== -->
        <section id="view-reports" class="view-section hidden">
          <div class="card no-print">
            <div class="card-header">
              <div>
                <h2 class="card-title">Generator Laporan Otomatis (Daily s/d Annual)</h2>
                <p class="card-subtitle">Mendukung cetak laporan kerja lengkap maupun cetak khusus berkas klaim reimburse beserta lampiran bukti nota.</p>
              </div>
              <button type="button" id="btn-print-report" class="btn btn-dark">Cetak / Simpan PDF</button>
            </div>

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
              <div class="col-4">
                <label class="field-label">Tanggal Acuan Periode</label>
                <input type="date" id="report-ref-date" />
              </div>
              <div class="col-6">
                <label class="field-label">Filter Isolasi Entitas (Penting saat Cetak Laporan ke Perusahaan)</label>
                <select id="report-entity-filter"></select>
              </div>
              <div class="col-3" style="display:flex;align-items:flex-end;">
                <button type="button" id="btn-refresh-report" class="btn btn-primary" style="width:100%;">Tarik Laporan</button>
              </div>
            </div>

            <div style="display:flex;gap:18px;flex-wrap:wrap;padding-top:10px;border-top:1px solid #e2e8f0;font-size:13px;">
              <label style="display:flex;align-items:center;gap:7px;cursor:pointer;font-weight:600;color:#0369a1;">
                <input type="checkbox" id="chk-include-work-docs" checked />
                <span>Sertakan Lampiran Dokumentasi Pekerjaan (#D-xx)</span>
              </label>
              <label style="display:flex;align-items:center;gap:7px;cursor:pointer;font-weight:600;color:#0f172a;">
                <input type="checkbox" id="chk-include-receipts" checked />
                <span>Sertakan Lampiran Bukti Nota Kas (#N-xx)</span>
              </label>
              <label style="display:flex;align-items:center;gap:7px;cursor:pointer;font-weight:500;color:#475569;">
                <input type="checkbox" id="chk-claim-only" />
                <span>Mode Cetak Khusus Klaim Reimburse Saja (Sembunyikan Detail & Bukti Pekerjaan saat Print)</span>
              </label>
            </div>
          </div>

          <!-- Hasil Render Laporan -->
          <div id="report-output-area"></div>
        </section>

        <!-- =============================================================== -->
        <!-- VIEW 3: BUKU KAS, REIMBURSE & CASH ADVANCE -->
        <!-- =============================================================== -->
        <section id="view-cashflow" class="view-section hidden">
          <div class="card">
            <div class="card-header">
              <div>
                <h2 class="card-title">Kontrol Saldo Uang Muka Kantor (Cash Advance per Parent)</h2>
                <p class="card-subtitle">Memantau selisih dana operasional kantor yang dipegang vs yang sudah dibelanjakan.</p>
              </div>
              <button type="button" id="btn-open-standalone-cash" class="btn btn-primary">+ Catat Uang Muka / Kas Mandiri</button>
            </div>
            <div id="advance-balances-wrap"></div>
          </div>

          <div class="card">
            <div class="card-header">
              <div>
                <h2 class="card-title">Buku Besar Pengeluaran, Reimburse & Mutasi Kas</h2>
                <p class="card-subtitle">Perbarui pencairan penuh maupun cicilan sebagian secara presisi.</p>
              </div>
            </div>

            <div class="form-grid" style="margin-bottom:14px;">
              <div class="col-4">
                <label class="field-label">Filter Entitas</label>
                <select id="cash-filter-entity"></select>
              </div>
              <div class="col-4">
                <label class="field-label">Filter Status / Jenis</label>
                <select id="cash-filter-status">
                  <option value="ALL">Semua Transaksi Kas</option>
                  <option value="OUTSTANDING">Reimburse Belum Lunas (Belum + Sebagian)</option>
                  <option value="UNPAID">Belum Direimburse Sama Sekali</option>
                  <option value="PARTIAL">Direimburse Sebagian</option>
                  <option value="PAID">Sudah Direimburse Lunas</option>
                  <option value="ADVANCE_IN">Uang Muka Masuk (Drop Dana)</option>
                  <option value="ADVANCE_OUT">Pemakaian Uang Muka</option>
                  <option value="NON_REIMBURSE">Biaya Kerja Non-Reimburse</option>
                </select>
              </div>
            </div>

            <div id="cash-ledger-table"></div>
          </div>
        </section>

        <!-- =============================================================== -->
        <!-- VIEW 4: MASTER PARENT, ENTITAS & BACKUP / RESTORE -->
        <!-- =============================================================== -->
        <section id="view-master" class="view-section hidden">
          <!-- Master Parent Pekerjaan -->
          <div class="card">
            <div class="card-header">
              <div>
                <h2 class="card-title">Master "Parent" Pekerjaan</h2>
                <p class="card-subtitle">Induk pengelompokan aktivitas harian agar laporan mingguan hingga tahunan tersusun rapi.</p>
              </div>
            </div>

            <form id="master-parent-form" class="form-grid" style="margin-bottom:16px;background:#f8fafc;padding:14px;border-radius:8px;border:1px solid #e2e8f0;">
              <input type="hidden" id="mp-id" value="" />
              <div class="col-3">
                <label class="field-label">Entitas</label>
                <select id="mp-entity" required></select>
              </div>
              <div class="col-4">
                <label class="field-label">Nama Parent Pekerjaan</label>
                <input type="text" id="mp-title" placeholder="Nama proyek / pengawasan rutin..." required />
              </div>
              <div class="col-3">
                <label class="field-label">Fungsi</label>
                <select id="mp-role">
                  <option value="OPS">OPS - Operasional</option>
                  <option value="FIN">FIN - Keuangan</option>
                  <option value="AUD">AUD - Audit</option>
                  <option value="SYS">SYS - Sistem/IT</option>
                  <option value="SEC">SEC - Keamanan Siber</option>
                  <option value="GEN">GEN - Umum</option>
                </select>
              </div>
              <div class="col-3">
                <label class="field-label">Tipe Pelacakan</label>
                <select id="mp-tracking">
                  <option value="PROJECT">Proyek (Progress Bar 0-100%)</option>
                  <option value="ROUTINE">Rutinitas (Frekuensi Eksekusi)</option>
                </select>
              </div>
              <div class="col-3" id="mp-prog-wrap">
                <label class="field-label">Progres Saat Ini (%)</label>
                <input type="number" id="mp-progress" min="0" max="100" value="0" />
              </div>
              <div class="col-3">
                <label class="field-label">Status</label>
                <select id="mp-status">
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="ON_HOLD">ON_HOLD</option>
                  <option value="COMPLETED">COMPLETED</option>
                </select>
              </div>
              <div class="col-8">
                <label class="field-label">Keterangan Ruang Lingkup (Opsional)</label>
                <input type="text" id="mp-desc" placeholder="Deskripsi singkat cakupan pekerjaan..." />
              </div>
              <div class="col-4" style="display:flex;align-items:flex-end;gap:6px;">
                <button type="submit" id="btn-submit-mp" class="btn btn-primary" style="flex:1;">Simpan Parent</button>
                <button type="button" id="btn-cancel-mp" class="btn btn-outline hidden">Batal</button>
              </div>
            </form>

            <div id="master-parents-table"></div>
          </div>

          <!-- Master Entitas -->
          <div class="card">
            <div class="card-header">
              <div>
                <h2 class="card-title">Master Entitas / Domain (Isolasi Konteks)</h2>
                <p class="card-subtitle">Tambah, ubah, arsipkan, atau hapus entitas yang belum memiliki riwayat pekerjaan.</p>
              </div>
            </div>

            <form id="master-entity-form" class="form-grid" style="margin-bottom:16px;background:#f8fafc;padding:14px;border-radius:8px;border:1px solid #e2e8f0;">
              <input type="hidden" id="me-id" value="" />
              <div class="col-3">
                <label class="field-label">Kode Singkat</label>
                <input type="text" id="me-code" placeholder="Misal: CORP-A / TECH-B" maxlength="20" required />
              </div>
              <div class="col-4">
                <label class="field-label">Nama Entitas / Domain</label>
                <input type="text" id="me-name" placeholder="Nama resmi entitas..." required />
              </div>
              <div class="col-3">
                <label class="field-label">Kategori</label>
                <select id="me-type">
                  <option value="CORPORATE">Perusahaan / Bisnis</option>
                  <option value="ACADEMIC">Akademik / Riset</option>
                  <option value="PERSONAL">Personal / Independen</option>
                </select>
              </div>
              <div class="col-3">
                <label class="field-label">Status Entitas</label>
                <select id="me-active">
                  <option value="1">Aktif (Muncul di Input)</option>
                  <option value="0">Arsip (Sembunyikan dari Input Baru)</option>
                </select>
              </div>
              <div class="col-3">
                <label class="field-label">Warna Identitas</label>
                <input type="color" id="me-color" value="#2563eb" style="height:38px;width:100%;padding:3px;border:1px solid #cbd5e1;border-radius:7px;" />
              </div>
              <div class="col-4" style="display:flex;align-items:flex-end;gap:6px;">
                <button type="submit" id="btn-submit-me" class="btn btn-dark" style="flex:1;">Simpan Entitas</button>
                <button type="button" id="btn-cancel-me" class="btn btn-outline hidden">Batal</button>
              </div>
            </form>

            <div id="master-entities-table"></div>
          </div>

          <!-- Pemeliharaan, Export/Import Backup Mandiri & PWA -->
          <div class="card">
            <div class="card-header">
              <div>
                <h2 class="card-title">Backup & Restore Mandiri (.JSON) & Pengaturan Sistem</h2>
                <p class="card-subtitle">Unduh cadangan penuh secara berkala atau pulihkan seluruh data transaksi lintas perangkat.</p>
              </div>
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;">
              <a href="./opshub-api/backup/export" class="btn btn-primary">Unduh Full Backup (.JSON)</a>
              <button type="button" id="btn-trigger-import" class="btn btn-dark">Import & Restore Backup (.JSON)</button>
              <input type="file" id="input-import-backup" accept=".json,application/json" class="hidden" />
              <button type="button" id="btn-install-pwa" class="btn btn-outline hidden">Install Aplikasi ke Perangkat (PWA)</button>
              <button type="button" id="btn-clear-data" class="btn btn-danger">Reset Seluruh Transaksi & Parent</button>
            </div>
          </div>
        </section>
      </main>
    </div>

    <!-- Navigasi Bawah Mobile -->
    <nav class="bottom-nav no-print">
      <div class="bottom-nav-grid">
        <button class="bnav-btn active" data-view="daily">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>
          <span>Daily</span>
        </button>
        <button class="bnav-btn" data-view="reports">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8"/></svg>
          <span>Laporan</span>
        </button>
        <button class="bnav-btn" data-view="cashflow">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/></svg>
          <span>Kas & Bon</span>
        </button>
        <button class="bnav-btn" data-view="master">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/></svg>
          <span>Master</span>
        </button>
      </div>
    </nav>
  </div>

  <!-- MODAL UPDATE PENCAIRAN REIMBURSE -->
  <div id="modal-settle" class="modal-backdrop hidden">
    <div class="modal-card">
      <h3 style="font-size:16px;font-weight:700;margin-bottom:6px;">Update Status Pencairan Reimburse</h3>
      <p id="settle-item-title" style="font-size:12.5px;color:#64748b;margin-bottom:14px;"></p>
      <form id="settle-form">
        <input type="hidden" id="settle-tx-id" />
        <input type="hidden" id="settle-max-total" />
        <div style="margin-bottom:12px;">
          <label class="field-label">Total Pengeluaran Awal</label>
          <input type="text" id="settle-total-display" disabled style="background:#f1f5f9;font-weight:700;" />
        </div>
        <div style="margin-bottom:12px;">
          <label class="field-label">Total Nominal yang Sudah Diganti / Cair Kumulatif (Rp)</label>
          <div style="display:flex;gap:6px;">
            <input type="number" id="settle-reimbursed-input" min="0" step="any" required />
            <button type="button" id="btn-settle-full" class="btn btn-sm btn-success" style="white-space:nowrap;">Lunasi 100%</button>
          </div>
          <div id="settle-live-preview" style="font-size:12px;margin-top:5px;font-weight:600;"></div>
        </div>
        <div style="margin-bottom:12px;">
          <label class="field-label">Tanggal Pencairan</label>
          <input type="date" id="settle-date" required />
        </div>
        <div style="margin-bottom:16px;">
          <label class="field-label">Catatan Pencairan (Opsional)</label>
          <input type="text" id="settle-notes" placeholder="Misal: Transfer BCA tahap 1..." />
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px;">
          <button type="button" id="btn-close-settle" class="btn btn-outline">Batal</button>
          <button type="submit" class="btn btn-primary">Simpan Perubahan</button>
        </div>
      </form>
    </div>
  </div>

  <!-- MODAL TRANSAKSI KAS MANDIRI -->
  <div id="modal-standalone-cash" class="modal-backdrop hidden">
    <div class="modal-card">
      <h3 style="font-size:16px;font-weight:700;margin-bottom:6px;">Catat Uang Muka / Transaksi Kas Mandiri</h3>
      <p style="font-size:12.5px;color:#64748b;margin-bottom:14px;">Gunakan untuk mencatat penerimaan drop dana kantor (Cash Advance) atau pengeluaran di luar log kerja spesifik.</p>
      <form id="standalone-cash-form">
        <div style="margin-bottom:10px;">
          <label class="field-label">Parent Pekerjaan</label>
          <select id="sc-parent" required></select>
        </div>
        <div style="margin-bottom:10px;">
          <label class="field-label">Tanggal Transaksi</label>
          <input type="date" id="sc-date" required />
        </div>
        <div style="margin-bottom:10px;">
          <label class="field-label">Jenis Transaksi Kas</label>
          <select id="sc-type">
            <option value="ADVANCE_IN">Terima Uang Muka Kantor (Cash Advance Masuk)</option>
            <option value="ADVANCE_OUT">Pemakaian Saldo Uang Muka</option>
            <option value="REIMBURSE">Talangan Pribadi (Klaim Reimburse)</option>
            <option value="NON_REIMBURSE">Biaya Kerja Pribadi Non-Reimburse</option>
          </select>
        </div>
        <div style="margin-bottom:10px;">
          <label class="field-label">Keterangan Item</label>
          <input type="text" id="sc-label" placeholder="Contoh: Drop dana operasional proyek bulan ini" required />
        </div>
        <div style="margin-bottom:10px;">
          <label class="field-label">Nominal Total (Rp)</label>
          <input type="number" id="sc-amount" min="1" step="any" required />
        </div>
        <div id="sc-reimburse-box" class="hidden" style="margin-bottom:10px;">
          <label class="field-label">Nominal Sudah Diganti Saat Ini (Rp)</label>
          <input type="number" id="sc-reimbursed" min="0" step="any" value="0" />
        </div>
        <div style="margin-bottom:10px;">
          <label class="field-label">Foto Nota / Bukti Transfer (Otomatis Dikompresi)</label>
          <input type="file" id="sc-file" accept="image/*,application/pdf" style="font-size:12px;" />
          <input type="hidden" id="sc-receipt-key" value="" />
          <div id="sc-receipt-status" style="font-size:11.5px;color:#0284c7;margin-top:3px;"></div>
        </div>
        <div style="margin-bottom:14px;">
          <label class="field-label">Catatan (Opsional)</label>
          <input type="text" id="sc-notes" placeholder="Nomor referensi / bukti transfer..." />
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px;">
          <button type="button" id="btn-close-sc" class="btn btn-outline">Batal</button>
          <button type="submit" class="btn btn-primary">Simpan Transaksi</button>
        </div>
      </form>
    </div>
  </div>

  <div id="toast" class="toast hidden"></div>

  <script src="./assets/app.js?v=2.3"></script>
</body>
</html>
