<?php

namespace App\Providers;

use Illuminate\Database\Schema\Blueprint;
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

        // Auto-Migrate Kumulatif v2.3 Zero-Downtime (Berjalan 1x otomatis di produksi tanpa phpMyAdmin)
        $lockFile = storage_path('framework/schema_v2_3.lock');
        if (!is_file($lockFile) && !$this->app->runningInConsole()) {
            try {
                if (Schema::hasTable('work_parents') && Schema::hasTable('work_logs')) {
                    Schema::table('work_parents', function (Blueprint $table) {
                        if (!Schema::hasColumn('work_parents', 'tracking_mode')) {
                            $table->string('tracking_mode', 16)->default('PROJECT')->after('role_tag');
                        }
                        if (!Schema::hasColumn('work_parents', 'progress_pct')) {
                            $table->unsignedTinyInteger('progress_pct')->default(0)->after('role_tag');
                        }
                    });

                    Schema::table('work_logs', function (Blueprint $table) {
                        if (!Schema::hasColumn('work_logs', 'attachments_json')) {
                            $table->longText('attachments_json')->nullable()->after('output_summary');
                        }
                        if (!Schema::hasColumn('work_logs', 'external_link')) {
                            $table->string('external_link', 500)->nullable()->after('output_summary');
                        }
                        if (!Schema::hasColumn('work_logs', 'progress_before')) {
                            $table->unsignedTinyInteger('progress_before')->nullable()->after('output_summary');
                        }
                        if (!Schema::hasColumn('work_logs', 'progress_after')) {
                            $table->unsignedTinyInteger('progress_after')->nullable()->after('output_summary');
                        }
                    });

                    if (
                        Schema::hasColumn('work_parents', 'progress_pct') &&
                        Schema::hasColumn('work_logs', 'progress_after') &&
                        Schema::hasColumn('work_logs', 'attachments_json')
                    ) {
                        @file_put_contents($lockFile, date('c'));
                    }
                }
            } catch (\Throwable) {
                // Abaikan jika koneksi DB belum siap
            }
        }
    }
}
