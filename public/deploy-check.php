<?php
/**
 * OPSHUB CPANEL PRE-FLIGHT DIAGNOSTIC & AUTO-INSTALLER
 * Berjalan mandiri tanpa memuat vendor/autoload.php sehingga tetap tampil
 * walaupun versi PHP di cPanel masih salah (< 8.3) atau ekstensi belum lengkap.
 * Otomatis terkunci permanen begitu akun pemilik pertama sudah dibuat.
 */

$baseDir = dirname(__DIR__);
$envPath = $baseDir . '/.env';

function parse_simple_env(string $path): array {
    if (!is_file($path)) {
        return [];
    }
    $vars = [];
    foreach (file($path, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) as $line) {
        $line = trim($line);
        if ($line === '' || $line[0] === '#' || strpos($line, '=') === false) {
            continue;
        }
        [$k, $v] = explode('=', $line, 2);
        $v = trim($v);
        if (strlen($v) >= 2 && (($v[0] === '"' && substr($v, -1) === '"') || ($v[0] === "'" && substr($v, -1) === "'"))) {
            $v = substr($v, 1, -1);
        }
        $vars[trim($k)] = $v;
    }
    return $vars;
}

$env = parse_simple_env($envPath);

// Ensure required Laravel runtime directories exist on Linux after ZIP extraction
$requiredDirs = [
    'storage/app/private/receipts',
    'storage/framework/cache/data',
    'storage/framework/sessions',
    'storage/framework/views',
    'storage/logs',
    'bootstrap/cache',
];
foreach ($requiredDirs as $rel) {
    $full = $baseDir . '/' . $rel;
    if (!is_dir($full)) {
        @mkdir($full, 0755, true);
    }
}

// Clear any stale Windows compiled cache files if present
foreach (['config.php', 'routes-v7.php', 'packages.php', 'services.php'] as $cacheFile) {
    $cf = $baseDir . '/bootstrap/cache/' . $cacheFile;
    if (is_file($cf) && strpos((string)@file_get_contents($cf), 'C:\\') !== false) {
        @unlink($cf);
    }
}

// Test Database Connection & Check Lock Status
$dbConnected = false;
$dbError = '';
$tablesReady = false;
$ownerExists = false;
$pdo = null;

$dbDriver = $env['DB_CONNECTION'] ?? '';
if ($dbDriver === 'mysql' && extension_loaded('pdo_mysql')) {
    try {
        $dsn = sprintf(
            'mysql:host=%s;port=%s;dbname=%s;charset=utf8mb4',
            $env['DB_HOST'] ?? '127.0.0.1',
            $env['DB_PORT'] ?? '3306',
            $env['DB_DATABASE'] ?? ''
        );
        $pdo = new PDO($dsn, $env['DB_USERNAME'] ?? '', $env['DB_PASSWORD'] ?? '', [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        ]);
        $dbConnected = true;

        $tblCheck = $pdo->query("SHOW TABLES LIKE 'users'")->fetchColumn();
        $opsCheck = $pdo->query("SHOW TABLES LIKE 'cash_transactions'")->fetchColumn();
        $tablesReady = !empty($tblCheck) && !empty($opsCheck);

        if ($tablesReady) {
            $userCount = (int)$pdo->query('SELECT COUNT(*) FROM `users`')->fetchColumn();
            $ownerExists = $userCount > 0;
        }
    } catch (Throwable $e) {
        $dbError = $e->getMessage();
    }
} elseif ($dbDriver === 'sqlite' && extension_loaded('pdo_sqlite')) {
    $dbConnected = true;
    $tablesReady = true;
}

// SECURITY LOCK: Once owner account exists, lock this diagnostic file permanently
if ($ownerExists) {
    http_response_code(403);
    exit('403 Forbidden — Sistem produksi sudah aktif. Hapus file public/deploy-check.php melalui File Manager cPanel.');
}

$actionMsg = '';
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $act = $_POST['action'] ?? '';
    if ($act === 'init_schema' && $dbConnected && $pdo !== null && !$tablesReady) {
        $sqlFile = $baseDir . '/database/mysql_schema.sql';
        if (is_file($sqlFile)) {
            try {
                $sql = file_get_contents($sqlFile);
                $pdo->exec($sql);
                $tablesReady = true;
                $actionMsg = 'SUKSES: Seluruh tabel MySQL berhasil dibuat secara otomatis.';
            } catch (Throwable $e) {
                $actionMsg = 'GAGAL membuat tabel: ' . $e->getMessage();
            }
        } else {
            $actionMsg = 'File database/mysql_schema.sql tidak ditemukan.';
        }
    } elseif ($act === 'self_destruct') {
        if (@unlink(__FILE__)) {
            header('Location: ./');
            exit;
        }
        $actionMsg = 'Gagal menghapus otomatis karena izin folder. Hapus deploy-check.php manual di File Manager.';
    }
}

$checks = [];
$phpOk = PHP_VERSION_ID >= 80300;
$checks[] = [
    'label' => 'Versi PHP Server (Wajib >= 8.3.0)',
    'ok' => $phpOk,
    'detail' => 'Terdeteksi: PHP ' . PHP_VERSION . ($phpOk ? '' : ' -> Ubah ke PHP 8.3 di menu MultiPHP Manager / Select PHP Version cPanel!'),
];

$exts = ['pdo_mysql', 'mbstring', 'fileinfo', 'openssl', 'ctype', 'tokenizer', 'xml', 'json'];
$missingExts = [];
foreach ($exts as $ex) {
    if (!extension_loaded($ex)) {
        $missingExts[] = $ex;
    }
}
$checks[] = [
    'label' => 'Ekstensi PHP Laravel',
    'ok' => empty($missingExts),
    'detail' => empty($missingExts) ? 'Lengkap (' . implode(', ', $exts) . ')' : 'Kurang ekstensi: ' . implode(', ', $missingExts),
];

$unwritable = [];
foreach ($requiredDirs as $rel) {
    if (!is_writable($baseDir . '/' . $rel)) {
        $unwritable[] = $rel;
    }
}
$checks[] = [
    'label' => 'Izin Tulis Direktori Storage & Cache',
    'ok' => empty($unwritable),
    'detail' => empty($unwritable) ? 'Seluruh folder storage/ dan bootstrap/cache/ siap ditulis' : 'Folder belum writable (ubah permission ke 0755/0775): ' . implode(', ', $unwritable),
];

$envExists = is_file($envPath) && !empty($env['APP_KEY']);
$checks[] = [
    'label' => 'Konfigurasi File .env & APP_KEY',
    'ok' => $envExists,
    'detail' => $envExists ? 'File .env ditemukan & APP_KEY terisi (Upload Max: ' . ini_get('upload_max_filesize') . ')' : 'File .env belum ada di root folder Laravel atau APP_KEY kosong!',
];

$checks[] = [
    'label' => 'Koneksi Database MySQL',
    'ok' => $dbConnected,
    'detail' => $dbConnected
        ? 'Terhubung ke database: ' . htmlspecialchars($env['DB_DATABASE'] ?? 'SQLite')
        : 'Gagal konek MySQL: ' . htmlspecialchars($dbError ?: 'Periksa DB_DATABASE, DB_USERNAME, DB_PASSWORD di file .env'),
];

$checks[] = [
    'label' => 'Kelengkapan Tabel Database OpsHub',
    'ok' => $tablesReady,
    'detail' => $tablesReady
        ? 'Seluruh tabel siap digunakan'
        : 'Tabel belum diinisialisasi. Klik tombol "Inisialisasi Tabel MySQL Otomatis" di bawah atau import via phpMyAdmin.',
];

$allGreen = array_reduce($checks, fn($carry, $item) => $carry && $item['ok'], true);
?>
<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>OpsHub — Pemeriksaan Pra-Deploy cPanel</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0f172a; color: #0f172a; margin: 0; padding: 28px 16px; }
    .box { max-width: 680px; margin: 0 auto; background: #fff; border-radius: 12px; padding: 24px; box-shadow: 0 20px 40px rgba(0,0,0,0.35); }
    h1 { font-size: 19px; margin: 0 0 6px; }
    p.sub { font-size: 13px; color: #64748b; margin: 0 0 18px; }
    .row { border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 14px; margin-bottom: 10px; display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
    .badge { padding: 3px 9px; border-radius: 99px; font-size: 11px; font-weight: 700; white-space: nowrap; }
    .ok { background: #d1fae5; color: #065f46; }
    .fail { background: #fee2e2; color: #991b1b; }
    .btn { display: inline-block; padding: 10px 16px; border-radius: 8px; border: none; font-weight: 700; font-size: 13px; cursor: pointer; text-decoration: none; }
    .btn-blue { background: #0284c7; color: #fff; }
    .btn-dark { background: #0f172a; color: #fff; }
    .alert { background: #e0f2fe; border: 1px solid #7dd3fc; color: #0369a1; padding: 10px 14px; border-radius: 8px; margin-bottom: 14px; font-size: 13px; font-weight: 600; }
  </style>
</head>
<body>
  <div class="box">
    <h1>OpsHub — Diagnostik Pra-Deploy cPanel</h1>
    <p class="sub">Memverifikasi kesiapan lingkungan server sebelum membuka aplikasi utama Laravel.</p>

    <?php if ($actionMsg): ?>
      <div class="alert"><?= htmlspecialchars($actionMsg) ?></div>
    <?php endif; ?>

    <?php foreach ($checks as $c): ?>
      <div class="row">
        <div>
          <strong style="font-size:13.5px;"><?= htmlspecialchars($c['label']) ?></strong>
          <div style="font-size:12.5px;color:#475569;margin-top:3px;"><?= $c['detail'] ?></div>
        </div>
        <span class="badge <?= $c['ok'] ? 'ok' : 'fail' ?>"><?= $c['ok'] ? 'LULUS' : 'PERIKSA' ?></span>
      </div>
    <?php endforeach; ?>

    <div style="margin-top:18px;display:flex;gap:10px;flex-wrap:wrap;">
      <?php if ($dbConnected && !$tablesReady): ?>
        <form method="POST">
          <input type="hidden" name="action" value="init_schema" />
          <button type="submit" class="btn btn-blue">Inisialisasi Tabel MySQL Otomatis Sekarang</button>
        </form>
      <?php endif; ?>

      <?php if ($allGreen): ?>
        <form method="POST">
          <input type="hidden" name="action" value="self_destruct" />
          <button type="submit" class="btn btn-dark">Semua Siap — Hapus File Diagnostik Ini & Buka Aplikasi</button>
        </form>
      <?php else: ?>
        <a href="./deploy-check.php" class="btn btn-blue">Muat Ulang Pemeriksaan</a>
      <?php endif; ?>
    </div>
  </div>
</body>
</html>
