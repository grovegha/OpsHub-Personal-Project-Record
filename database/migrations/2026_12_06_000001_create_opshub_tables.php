<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('entities', function (Blueprint $table) {
            $table->id();
            $table->string('code', 20)->unique();
            $table->string('name', 120);
            $table->string('entity_type', 24)->default('CORPORATE'); // CORPORATE, ACADEMIC, PERSONAL
            $table->string('color_hex', 16)->default('#2563eb');
            $table->boolean('is_active')->default(true);
            $table->timestamps();
        });

        Schema::create('work_parents', function (Blueprint $table) {
            $table->id();
            $table->foreignId('entity_id')->constrained('entities')->restrictOnDelete();
            $table->string('title', 180);
            $table->string('role_tag', 16)->default('OPS'); // FIN, OPS, AUD, SYS, SEC, GEN
            $table->text('description')->nullable();
            $table->string('status', 20)->default('ACTIVE'); // ACTIVE, ON_HOLD, COMPLETED
            $table->timestamps();

            $table->index(['entity_id', 'status']);
        });

        Schema::create('daily_reports', function (Blueprint $table) {
            $table->id();
            $table->date('report_date')->unique();
            $table->string('report_time', 8)->default('17:00');
            $table->text('general_note')->nullable();
            $table->timestamps();
        });

        Schema::create('next_plans', function (Blueprint $table) {
            $table->id();
            $table->date('source_date');
            $table->date('target_date');
            $table->foreignId('parent_id')->constrained('work_parents')->cascadeOnDelete();
            $table->text('plan_text');
            $table->string('status', 20)->default('PENDING'); // PENDING, DONE, CANCELLED
            $table->unsignedBigInteger('completed_log_id')->nullable();
            $table->timestamps();

            $table->index(['target_date', 'status']);
        });

        Schema::create('work_logs', function (Blueprint $table) {
            $table->id();
            $table->foreignId('daily_report_id')->constrained('daily_reports')->cascadeOnDelete();
            $table->date('report_date')->index();
            $table->string('log_time', 8);
            $table->foreignId('parent_id')->constrained('work_parents')->restrictOnDelete();
            $table->text('work_description');
            $table->string('output_summary', 255)->nullable();
            $table->unsignedBigInteger('from_plan_id')->nullable();
            $table->timestamps();
        });

        Schema::create('cash_transactions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('work_log_id')->nullable()->constrained('work_logs')->nullOnDelete();
            $table->foreignId('parent_id')->constrained('work_parents')->restrictOnDelete();
            $table->date('tx_date')->index();
            $table->string('tx_type', 24)->default('REIMBURSE'); // REIMBURSE, ADVANCE_IN, ADVANCE_OUT, NON_REIMBURSE
            $table->string('item_label', 200);
            $table->decimal('amount_total', 15, 2)->default(0);
            $table->decimal('amount_reimbursed', 15, 2)->default(0);
            $table->date('reimbursed_date')->nullable();
            $table->string('receipt_key', 255)->nullable();
            $table->string('notes', 255)->nullable();
            $table->timestamps();

            $table->index(['parent_id', 'tx_type']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('cash_transactions');
        Schema::dropIfExists('work_logs');
        Schema::dropIfExists('next_plans');
        Schema::dropIfExists('daily_reports');
        Schema::dropIfExists('work_parents');
        Schema::dropIfExists('entities');
    }
};
