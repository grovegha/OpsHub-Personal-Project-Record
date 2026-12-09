# OpsHub — Brand & Design Identity Guidelines (v1.0)

Dokumen ini adalah pedoman resmi identitas visual, sistem desain, dan standar penulisan antarmuka untuk **OpsHub Control Plane** (`ops.lvghaa.me`). Seluruh token warna, tipografi, dan geometri pada panduan ini diselaraskan dengan implementasi utama pada `public/assets/styles.css`.

---

## 1. Esensi Brand & Arketipe Desain

* **Nama Resmi**: **OpsHub** (*OpsHub Control Plane*)
* **Arketipe Visual**: **Swiss Architectural Control Plane** — terinspirasi dari *International Typographic Style* (Swiss Design) dan instrumen presisi industrial.
* **Prinsip Desain Inti**:
  1. **Presisi Audit (*Audit-Grade Clarity*)**: Setiap garis, angka, dan penanda status memiliki fungsi informasional yang jelas; tidak ada dekorasi kosong atau gradasi berlebihan.
  2. **Monokrom Dominan, Sinyal Tegas**: Permukaan netral berbasis Zinc menjaga fokus penuh pada data operasional dan finansial; warna hanya dipakai untuk status semantik atau sinyal kendali (*Swiss Red*).
  3. **Isolasi Terstruktur**: Pemisahan antar-entitas, peran, dan periode pelaporan (*Daily -> Weekly -> Monthly -> Quarterly -> Semi-Annual -> Annual*) direpresentasikan melalui grid tegas, *hairline border* `1px`, dan hierarki bernomor (`01`, `02`, `03`).
  4. **Kecepatan Operasional**: Dirancang agar ringan, responsif, dan nyaman digunakan pada *Light Mode* maupun *Dark Mode* di desktop serta mobile PWA.

---

## 2. Logo Resmi: Ledger Frame & Delta Signal

Logo resmi **OpsHub** adalah **Ledger Frame & Delta Signal** — kombinasi bingkai buku besar (*ledger frame*) terbuka, tiga batang strata progres bertingkat (*Daily -> Monthly -> Annual* & progres `0-100%`), dan sinyal sudut persegi **Swiss Red (`#dc2626`)** sebagai penanda status aktif dan verifikasi kendali.

### Daftar Aset SVG Resmi (`public/assets/brand/`)

| File | Kanvas | Varian | Kegunaan Utama |
| :--- | :--- | :--- | :--- |
| `public/assets/brand/opshub-icon-dark.svg` | `512x512` | App Icon (Obsidian `#09090b`) | Default Light Mode, PWA manifest, ikon aplikasi |
| `public/assets/brand/opshub-icon-light.svg` | `512x512` | App Icon (Paper `#fafafa`) | Dark Mode UI, presentasi atau kop gelap |
| `public/assets/brand/opshub-mark-mono.svg` | `64x64` | Bare Mark (`currentColor`) | Cetak hitam-putih, stempel laporan PDF, watermark, inline CSS |
| `public/assets/brand/opshub-lockup-light.svg` | `240x64` | Horizontal Lockup (Light BG) | Kop dokumen, layar login Light Mode, header laporan |
| `public/assets/brand/opshub-lockup-dark.svg` | `240x64` | Horizontal Lockup (Dark BG) | Header Dark Mode, slide gelap, layar autentikasi gelap |
| `public/assets/brand/opshub-favicon.svg` | `64x64` | Favicon Optically Tuned | Tab browser `16x16` / `32x32` dengan bobot garis dipertebal |

### Aturan Pemakaian Logo (*Clearspace, Skala, Do & Don't*)

* **Clearspace Minimum**: Sisakan ruang kosong minimal **`0.25 x tinggi logo`** di keempat sisi.
* **Ukuran Minimum**:
  * App Icon / Favicon: minimal `16px x 16px` (gunakan `opshub-favicon.svg` di bawah `24px`).
  * Horizontal Lockup: tinggi ikon minimal `24px`.
* **Do**:
  * Gunakan varian kontras tinggi: ikon gelap pada latar terang, ikon terang pada latar gelap.
  * Gunakan `opshub-mark-mono.svg` untuk cetak monokrom atau dokumen formal satu warna.
* **Don't**:
  * Jangan mengubah rasio aspek, memutar, atau memiringkan logo.
  * Jangan menambahkan efek *drop shadow* neon, gradasi warna, atau *outline* tambahan di luar spesifikasi.
  * Jangan mengganti warna sinyal sudut `#dc2626` dengan warna lain di luar sistem token OpsHub.

---

## 3. Sistem Warna Resmi (*Color Tokens*)

OpsHub menerapkan aturan proporsi visual **90 / 8 / 2**:
* **90%** Kanvas & permukaan netral (*Zinc Monochrome*)
* **8%** Teks sekunder, *hairline border*, dan elemen struktur
* **2%** Aksen **Swiss Red** dan indikator status semantik

### A. Core Brand & Surface Tokens

| Peran Token | CSS Variable | Light Mode | Dark Mode | Penggunaan |
| :--- | :--- | :--- | :--- | :--- |
| **Canvas Background** | `--bg` | `#fafafa` | `#09090b` | Latar utama aplikasi + pola *dot-grid* |
| **Primary Surface** | `--surface` | `#ffffff` | `#111114` | Kartu, sidebar, modal, permukaan tabel |
| **Secondary Surface** | `--surface-alt` | `#f4f4f5` | `#18181b` | Header tabel, *pill* netral, elemen pasif |
| **Primary Ink / Brand** | `--primary` / `--text` | `#09090b` | `#fafafa` | Tombol primer, logo, judul, dan teks utama |
| **Muted Text** | `--text-muted` | `#52525b` | `#a1a1aa` | Subjudul, metadata, label sekunder |
| **Light Text** | `--text-light` | `#71717a` | `#71717a` | Label grup navigasi, placeholder, catatan mikro |
| **Hairline Border** | `--border` | `#e4e4e7` | `#27272a` | Garis pemisah kartu, sidebar, dan tabel |
| **Strong Border** | `--border-strong` | `#d4d4d8` | `#3f3f46` | Border input aktif, badge, tombol *outline* |
| **Brand Accent** | `--swiss-red` | `#dc2626` | `#f87171` | Sinyal logo, nomor grup nav (`01`), penanda prioritas |

### B. Semantic Status Tokens (Khusus Status Data)

| Status | Light (`text` / `soft` / `border`) | Dark (`text` / `soft` / `border`) | Penggunaan |
| :--- | :--- | :--- | :--- |
| **Success** | `#15803d` / `#f0fdf4` / `#bbf7d0` | `#4ade80` / `rgba(34,197,94,0.14)` / `rgba(34,197,94,0.32)` | Selesai, lunas (*Settled*), terverifikasi |
| **Warning** | `#b45309` / `#fffbeb` / `#fde68a` | `#fbbf24` / `rgba(245,158,11,0.14)` / `rgba(245,158,11,0.32)` | Parsial (*Partial Reimburse*), menunggu tindak lanjut |
| **Danger** | `#dc2626` / `#fef2f2` / `#fecaca` | `#f87171` / `rgba(239,68,68,0.14)` / `rgba(239,68,68,0.34)` | Error validasi, *overdue*, selisih kritis |
| **Info** | `#1d4ed8` / `#eff6ff` / `#bfdbfe` | `#60a5fa` / `rgba(59,130,246,0.14)` / `rgba(59,130,246,0.32)` | *Cash Advance* berjalan, status informasional |
| **Special** | `#6b21a8` / `#f3e8ff` / `#e9d5ff` | `#c084fc` / `rgba(168,85,247,0.15)` / `rgba(168,85,247,0.32)` | Kategori khusus / penanda arsip |

---

## 4. Tipografi & Hierarki Data

* **Primary UI Font (`--font-sans`)**: `"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif`
* **Monospace Font (`--font-mono`)**: `ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace`
* **Tabular Numerals (Wajib)**: Seluruh angka KPI, nominal Rupiah, persentase progres, delta (`+15%`), dan sel tabel wajib memakai `font-variant-numeric: tabular-nums` agar seluruh digit sejajar secara vertikal.

| Elemen | Font | Ukuran | Weight | Letter Spacing |
| :--- | :--- | :--- | :--- | :--- |
| **Wordmark (`OpsHub`)** | Sans | `16px-18px` | `800` | `-0.03em` |
| **Page Heading (`H1`)** | Sans | `20px-24px` | `800` | `-0.03em` |
| **Card / Section Title (`H2`)** | Sans | `15px-16px` | `700` | `-0.02em` |
| **Body & Table Cell** | Sans | `13.5px` | `400-500` | `0` |
| **Nav Group Label (`01 WORKSPACE`)** | Mono | `10.5px` | `700` (Uppercase) | `+0.08em` |
| **Role Pill & Artefak ID** | Mono | `10px` | `700` (Uppercase) | `+0.05em` |

---

## 5. Grid, Surface, Radius & Elevasi

* **Pola Kanvas**:
  * Ruang kerja utama: *Dot-grid* radial `24px x 24px` (`0.75px`, `--dot-grid`).
  * Layar autentikasi: *Blueprint grid* `40px x 40px` (`1px`, `--auth-grid`).
* **Geometri Sudut**:
  * Kartu & modal: `8px` (`--radius`)
  * Tombol, input, kotak ikon sidebar: `6px` (`--radius-sm`)
  * Role pill & tag: `4px`
  * App Icon PWA: proporsi *squircle* `rx="112"` pada `512x512` (`~22%`)
* **Aksen Struktural & Elevasi**:
  * Kartu prioritas (misal autentikasi) diberi garis aksen atas `border-top: 3px solid var(--primary)`.
  * Pemisahan komponen mengandalkan *hairline border* `1px`; bayangan dijaga sangat tipis (`--shadow-xs` untuk kartu, `--shadow-md` khusus modal/auth).

---

## 6. Standar Voice, Tone & Microcopy UI

* **Gaya Bahasa**: Bahasa Indonesia operasional yang lugas, objektif, dan ringkas. Istilah teknis baku (*Dashboard, Reimburse, Cash Advance, Parent, Rollup*) dipertahankan secara konsisten.
* **Kebijakan Bebas Emoji**: Dilarang menempatkan emoji pada label antarmuka, tombol, pesan error, notifikasi, kode sumber, maupun laporan cetak.
* **Konvensi Penanda Artefak**:
  * Bukti dokumentasi pekerjaan: `#D-xx` (`font-mono`, tebal).
  * Nota atau kuitansi biaya: `#N-xx` (`font-mono`, tebal).
* **Format Numerik**:
  * Mata uang: `Rp 1.250.000` (pemisah titik ribuan, spasi setelah `Rp`).
  * Progres proyek: `65% (+15%)` dengan tanda delta eksplisit.
