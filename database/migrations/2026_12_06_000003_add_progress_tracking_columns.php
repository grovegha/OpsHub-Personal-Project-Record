<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('work_parents', function (Blueprint $table) {
            if (!Schema::hasColumn('work_parents', 'tracking_mode')) {
                $table->string('tracking_mode', 16)->default('PROJECT')->after('role_tag'); // PROJECT, ROUTINE
            }
            if (!Schema::hasColumn('work_parents', 'progress_pct')) {
                $table->unsignedTinyInteger('progress_pct')->default(0)->after('tracking_mode');
            }
        });

        Schema::table('work_logs', function (Blueprint $table) {
            if (!Schema::hasColumn('work_logs', 'progress_before')) {
                $table->unsignedTinyInteger('progress_before')->nullable()->after('output_summary');
            }
            if (!Schema::hasColumn('work_logs', 'progress_after')) {
                $table->unsignedTinyInteger('progress_after')->nullable()->after('progress_before');
            }
        });
    }

    public function down(): void
    {
        Schema::table('work_logs', function (Blueprint $table) {
            $cols = array_filter(['progress_before', 'progress_after'], fn ($c) => Schema::hasColumn('work_logs', $c));
            if ($cols) {
                $table->dropColumn($cols);
            }
        });

        Schema::table('work_parents', function (Blueprint $table) {
            $cols = array_filter(['tracking_mode', 'progress_pct'], fn ($c) => Schema::hasColumn('work_parents', $c));
            if ($cols) {
                $table->dropColumn($cols);
            }
        });
    }
};
