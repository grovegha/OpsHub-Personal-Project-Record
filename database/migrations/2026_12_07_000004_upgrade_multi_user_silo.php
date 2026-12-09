<?php

use App\Support\MultiUserSchemaMigrator;
use Illuminate\Database\Migrations\Migration;

return new class extends Migration
{
    public function up(): void
    {
        MultiUserSchemaMigrator::ensureUpgraded();
    }

    public function down(): void
    {
        // Forward-only schema expansion for multi-user silo integrity
    }
};
