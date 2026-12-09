<?php

namespace App\Support;

use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

class MultiUserSchemaMigrator
{
    public static function ensureUpgraded(): bool
    {
        if (!Schema::hasTable('users') || !Schema::hasTable('entities')) {
            return false;
        }

        // 1. Ensure v2.3 columns exist first (cumulative safety)
        if (Schema::hasTable('work_parents')) {
            Schema::table('work_parents', function (Blueprint $table) {
                if (!Schema::hasColumn('work_parents', 'tracking_mode')) {
                    $table->string('tracking_mode', 16)->default('PROJECT')->after('role_tag');
                }
                if (!Schema::hasColumn('work_parents', 'progress_pct')) {
                    $table->unsignedTinyInteger('progress_pct')->default(0)->after('role_tag');
                }
            });
        }

        if (Schema::hasTable('work_logs')) {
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
        }

        // 2. Upgrade users table with role & is_active
        Schema::table('users', function (Blueprint $table) {
            if (!Schema::hasColumn('users', 'role')) {
                $table->string('role', 20)->default('MEMBER')->after('name');
            }
            if (!Schema::hasColumn('users', 'is_active')) {
                $table->boolean('is_active')->default(true)->after('password');
            }
        });

        DB::table('users')
            ->whereNull('role')
            ->orWhere('role', '')
            ->update(['role' => 'MEMBER']);

        // 3. Add user_id (indexed) to all 6 operational silo tables
        $siloTables = [
            'entities',
            'work_parents',
            'daily_reports',
            'next_plans',
            'work_logs',
            'cash_transactions',
        ];

        foreach ($siloTables as $tbl) {
            if (Schema::hasTable($tbl) && !Schema::hasColumn($tbl, 'user_id')) {
                Schema::table($tbl, function (Blueprint $table) {
                    $table->unsignedBigInteger('user_id')->nullable()->index();
                });
            }
        }

        // 4. Backfill existing records to User #1 (retained as MEMBER)
        $primaryMemberId = DB::table('users')
            ->where('role', 'MEMBER')
            ->orderBy('id')
            ->value('id') ?? DB::table('users')->orderBy('id')->value('id');

        if ($primaryMemberId) {
            foreach ($siloTables as $tbl) {
                if (Schema::hasTable($tbl) && Schema::hasColumn($tbl, 'user_id')) {
                    DB::table($tbl)->whereNull('user_id')->update(['user_id' => $primaryMemberId]);
                }
            }
        }

        // 5. Replace global single-column unique indexes with per-user composite unique indexes
        self::replaceUniqueConstraint(
            table: 'entities',
            oldIndex: 'entities_code_unique',
            newColumns: ['user_id', 'code'],
            newIndex: 'entities_user_code_unique'
        );

        self::replaceUniqueConstraint(
            table: 'daily_reports',
            oldIndex: 'daily_reports_report_date_unique',
            newColumns: ['user_id', 'report_date'],
            newIndex: 'daily_reports_user_date_unique'
        );

        return Schema::hasColumn('users', 'role')
            && Schema::hasColumn('entities', 'user_id')
            && Schema::hasColumn('cash_transactions', 'user_id');
    }

    private static function replaceUniqueConstraint(string $table, string $oldIndex, array $newColumns, string $newIndex): void
    {
        if (!Schema::hasTable($table)) {
            return;
        }

        $indexes = collect(Schema::getIndexes($table))
            ->pluck('name')
            ->map(fn ($n) => strtolower((string) $n))
            ->all();

        $hasOld = in_array(strtolower($oldIndex), $indexes, true);
        $hasNew = in_array(strtolower($newIndex), $indexes, true);

        if ($hasOld) {
            Schema::table($table, function (Blueprint $t) use ($oldIndex) {
                $t->dropUnique($oldIndex);
            });
        }

        if (!$hasNew) {
            Schema::table($table, function (Blueprint $t) use ($newColumns, $newIndex) {
                $t->unique($newColumns, $newIndex);
            });
        }
    }
}
