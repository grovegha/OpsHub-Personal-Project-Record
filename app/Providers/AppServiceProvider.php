<?php

namespace App\Providers;

use App\Support\MultiUserSchemaMigrator;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        //
    }

    public function boot(): void
    {
        Schema::defaultStringLength(191);

        if ($this->app->environment('production') && request()->isSecure()) {
            URL::forceScheme('https');
        }

        // Auto-Migrate Kumulatif v3.0 Zero-Downtime (Berjalan 1x otomatis di produksi cPanel tanpa phpMyAdmin/SSH)
        $lockFile = storage_path('framework/schema_v3_0.lock');
        if (!is_file($lockFile) && !$this->app->runningInConsole()) {
            try {
                if (MultiUserSchemaMigrator::ensureUpgraded()) {
                    @file_put_contents($lockFile, date('c'));
                }
            } catch (\Throwable) {
                // Abaikan jika koneksi DB belum siap saat cold boot
            }
        }
    }
}
