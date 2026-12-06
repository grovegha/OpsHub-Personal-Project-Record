<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('work_logs', function (Blueprint $table) {
            if (!Schema::hasColumn('work_logs', 'attachments_json')) {
                $table->longText('attachments_json')->nullable()->after('output_summary');
            }
            if (!Schema::hasColumn('work_logs', 'external_link')) {
                $table->string('external_link', 500)->nullable()->after('attachments_json');
            }
        });
    }

    public function down(): void
    {
        Schema::table('work_logs', function (Blueprint $table) {
            $cols = [];
            if (Schema::hasColumn('work_logs', 'attachments_json')) {
                $cols[] = 'attachments_json';
            }
            if (Schema::hasColumn('work_logs', 'external_link')) {
                $cols[] = 'external_link';
            }
            if (!empty($cols)) {
                $table->dropColumn($cols);
            }
        });
    }
};
