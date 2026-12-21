<?php

namespace Tests\Feature;

use App\Models\CashTransaction;
use App\Models\DailyReport;
use App\Models\Entity;
use App\Models\NextPlan;
use App\Models\User;
use App\Models\WorkLog;
use App\Models\WorkParent;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class OpsHubIntegrityAndSecurityTest extends TestCase
{
    use RefreshDatabase;

    private function createMember(string $username, bool $active = true, string $password = 'secret123'): User
    {
        return User::factory()->create([
            'username' => $username,
            'name' => ucfirst($username),
            'role' => 'MEMBER',
            'password' => Hash::make($password),
            'is_active' => $active,
        ]);
    }

    private function createProject(User $user, string $title, int $progress = 0, string $mode = 'PROJECT'): WorkParent
    {
        $entity = Entity::firstOrCreate(
            ['user_id' => $user->id, 'code' => 'OPS'],
            ['name' => 'Operasional', 'entity_type' => 'CORPORATE', 'color_hex' => '#18181b', 'is_active' => true],
        );

        return WorkParent::create([
            'user_id' => $user->id,
            'entity_id' => $entity->id,
            'title' => $title,
            'role_tag' => 'OPS',
            'tracking_mode' => $mode,
            'progress_pct' => $progress,
            'status' => 'ACTIVE',
        ]);
    }

    public function test_editing_work_log_preserves_cash_id_and_reimbursed_date_and_syncs_rows(): void
    {
        $member = $this->createMember('integrity1');
        $project = $this->createProject($member, 'Migrasi Server');

        $saveRes = $this->actingAs($member)->postJson('/opshub-api/daily/log/save', [
            'report_date' => '2026-12-05',
            'log_time' => '10:00',
            'parent_id' => $project->id,
            'work_description' => 'Pembelian kabel dan transport',
            'progress_after' => 30,
            'cash_entries' => [
                [
                    'tx_type' => 'REIMBURSE',
                    'item_label' => 'Kabel LAN',
                    'amount_total' => 50000,
                    'amount_reimbursed' => 0,
                ],
                [
                    'tx_type' => 'REIMBURSE',
                    'item_label' => 'Parkir',
                    'amount_total' => 10000,
                    'amount_reimbursed' => 0,
                ],
            ],
        ])->assertOk();

        $logId = $saveRes->json('log_id');
        $cashA = CashTransaction::where('work_log_id', $logId)->where('item_label', 'Kabel LAN')->firstOrFail();
        $cashB = CashTransaction::where('work_log_id', $logId)->where('item_label', 'Parkir')->firstOrFail();

        $this->actingAs($member)->postJson('/opshub-api/cashflow/settle', [
            'tx_id' => $cashA->id,
            'amount_reimbursed' => 50000,
            'reimbursed_date' => '2026-12-15',
            'notes' => 'Transfer batch #1',
        ])->assertOk();

        // Edit log: keep cashA (even without passing reimbursed_date explicitly), drop cashB, add cashC
        $this->actingAs($member)->postJson('/opshub-api/daily/log/save', [
            'id' => $logId,
            'report_date' => '2026-12-05',
            'log_time' => '10:00',
            'parent_id' => $project->id,
            'work_description' => 'Pembelian kabel dan transport (revisi)',
            'progress_after' => 35,
            'cash_entries' => [
                [
                    'id' => $cashA->id,
                    'tx_type' => 'REIMBURSE',
                    'item_label' => 'Kabel LAN Cat6',
                    'amount_total' => 50000,
                    'amount_reimbursed' => 50000,
                    'notes' => 'Transfer batch #1',
                ],
                [
                    'tx_type' => 'NON_REIMBURSE',
                    'item_label' => 'Biaya meterai',
                    'amount_total' => 12000,
                ],
            ],
        ])->assertOk();

        $cashA->refresh();
        $this->assertSame('Kabel LAN Cat6', $cashA->item_label);
        $this->assertSame('2026-12-15', $cashA->reimbursed_date?->format('Y-m-d'));
        $this->assertDatabaseMissing('cash_transactions', ['id' => $cashB->id]);
        $this->assertDatabaseHas('cash_transactions', [
            'work_log_id' => $logId,
            'item_label' => 'Biaya meterai',
            'amount_total' => 12000,
        ]);

        // Reject negative cash amount
        $this->actingAs($member)->postJson('/opshub-api/daily/log/save', [
            'report_date' => '2026-12-05',
            'log_time' => '11:00',
            'parent_id' => $project->id,
            'work_description' => 'Tes nominal negatif',
            'cash_entries' => [
                [
                    'tx_type' => 'REIMBURSE',
                    'item_label' => 'Salah input',
                    'amount_total' => -5000,
                ],
            ],
        ])->assertUnprocessable();
    }

    public function test_editing_older_log_and_backdated_log_preserve_latest_parent_progress(): void
    {
        $member = $this->createMember('prog1');
        $project = $this->createProject($member, 'Audit Sistem', 0);

        $log1Id = $this->actingAs($member)->postJson('/opshub-api/daily/log/save', [
            'report_date' => '2026-12-01',
            'log_time' => '09:00',
            'parent_id' => $project->id,
            'work_description' => 'Tahap 1',
            'progress_after' => 40,
        ])->assertOk()->json('log_id');

        $log2Id = $this->actingAs($member)->postJson('/opshub-api/daily/log/save', [
            'report_date' => '2026-12-05',
            'log_time' => '14:00',
            'parent_id' => $project->id,
            'work_description' => 'Tahap 2',
            'progress_after' => 80,
        ])->assertOk()->json('log_id');

        $this->assertSame(80, $project->fresh()->progress_pct);

        // Editing older log must NOT drop parent progress from 80% back to 45%
        $this->actingAs($member)->postJson('/opshub-api/daily/log/save', [
            'id' => $log1Id,
            'report_date' => '2026-12-01',
            'log_time' => '09:00',
            'parent_id' => $project->id,
            'work_description' => 'Tahap 1 diperbaiki',
            'progress_after' => 45,
        ])->assertOk();

        $this->assertSame(45, WorkLog::findOrFail($log1Id)->progress_after);
        $this->assertSame(80, $project->fresh()->progress_pct);

        // Creating a backdated log between log1 and log2 must NOT overwrite parent progress
        $log3Id = $this->actingAs($member)->postJson('/opshub-api/daily/log/save', [
            'report_date' => '2026-12-03',
            'log_time' => '10:00',
            'parent_id' => $project->id,
            'work_description' => 'Tahap sisipan',
            'progress_after' => 55,
        ])->assertOk()->json('log_id');

        $log3 = WorkLog::findOrFail($log3Id);
        $this->assertSame(45, $log3->progress_before);
        $this->assertSame(55, $log3->progress_after);
        $this->assertSame(80, $project->fresh()->progress_pct);

        // Completing via latest log marks COMPLETED, editing old log keeps COMPLETED, lowering latest log reopens ACTIVE
        $this->actingAs($member)->postJson('/opshub-api/daily/log/save', [
            'id' => $log2Id,
            'report_date' => '2026-12-05',
            'log_time' => '14:00',
            'parent_id' => $project->id,
            'work_description' => 'Tahap 2 selesai',
            'progress_after' => 100,
            'auto_complete_parent' => true,
        ])->assertOk();
        $this->assertSame('COMPLETED', $project->fresh()->status);
        $this->assertSame(100, $project->fresh()->progress_pct);

        $this->actingAs($member)->postJson('/opshub-api/daily/log/save', [
            'id' => $log2Id,
            'report_date' => '2026-12-05',
            'log_time' => '14:00',
            'parent_id' => $project->id,
            'work_description' => 'Tahap 2 revisi',
            'progress_after' => 90,
        ])->assertOk();
        $this->assertSame('ACTIVE', $project->fresh()->status);
        $this->assertSame(90, $project->fresh()->progress_pct);
    }

    public function test_deleting_work_log_recalculates_parent_progress_and_reopens_plan(): void
    {
        $member = $this->createMember('del1');
        $project = $this->createProject($member, 'Deployment', 20);
        $plan = NextPlan::create([
            'user_id' => $member->id,
            'source_date' => '2026-12-01',
            'target_date' => '2026-12-02',
            'parent_id' => $project->id,
            'plan_text' => 'Siapkan konfigurasi server',
            'status' => 'PENDING',
        ]);

        $log1Id = $this->actingAs($member)->postJson('/opshub-api/daily/log/save', [
            'report_date' => '2026-12-02',
            'log_time' => '09:00',
            'parent_id' => $project->id,
            'work_description' => 'Konfigurasi selesai',
            'progress_after' => 60,
            'from_plan_id' => $plan->id,
        ])->assertOk()->json('log_id');

        $this->assertSame('DONE', $plan->fresh()->status);
        $this->assertSame($log1Id, $plan->fresh()->completed_log_id);

        $log2Id = $this->actingAs($member)->postJson('/opshub-api/daily/log/save', [
            'report_date' => '2026-12-03',
            'log_time' => '16:00',
            'parent_id' => $project->id,
            'work_description' => 'Go live',
            'progress_after' => 100,
            'auto_complete_parent' => true,
        ])->assertOk()->json('log_id');

        $this->assertSame('COMPLETED', $project->fresh()->status);

        // Delete latest log -> reverts to log1 (60%, ACTIVE)
        $this->actingAs($member)->postJson('/opshub-api/daily/log/delete', ['id' => $log2Id])->assertOk();
        $this->assertSame(60, $project->fresh()->progress_pct);
        $this->assertSame('ACTIVE', $project->fresh()->status);

        // Delete remaining log -> reverts to progress_before (20%) and reopens linked NextPlan
        $this->actingAs($member)->postJson('/opshub-api/daily/log/delete', ['id' => $log1Id])->assertOk();
        $this->assertSame(20, $project->fresh()->progress_pct);
        $this->assertSame('PENDING', $plan->fresh()->status);
        $this->assertNull($plan->fresh()->completed_log_id);
    }

    public function test_switching_work_log_parent_recalculates_both_parents(): void
    {
        $member = $this->createMember('switch1');
        $projectA = $this->createProject($member, 'Proyek A', 0);
        $projectB = $this->createProject($member, 'Proyek B', 10);

        $logId = $this->actingAs($member)->postJson('/opshub-api/daily/log/save', [
            'report_date' => '2026-12-04',
            'log_time' => '11:00',
            'parent_id' => $projectA->id,
            'work_description' => 'Salah pilih proyek',
            'progress_after' => 70,
        ])->assertOk()->json('log_id');

        $this->assertSame(70, $projectA->fresh()->progress_pct);

        $this->actingAs($member)->postJson('/opshub-api/daily/log/save', [
            'id' => $logId,
            'report_date' => '2026-12-04',
            'log_time' => '11:00',
            'parent_id' => $projectB->id,
            'work_description' => 'Dipindah ke Proyek B',
            'progress_after' => 50,
        ])->assertOk();

        $this->assertSame(0, $projectA->fresh()->progress_pct);
        $this->assertSame(50, $projectB->fresh()->progress_pct);
    }

    public function test_cross_tenant_receipt_and_attachment_reference_injection_is_blocked(): void
    {
        Storage::fake('local');

        $member1 = $this->createMember('tenant1');
        $member2 = $this->createMember('tenant2');
        $project1 = $this->createProject($member1, 'Proyek 1');
        $project2 = $this->createProject($member2, 'Proyek 2');

        $member1Key = 'u' . $member1->id . '_20261206_120000_aaaaaaaaaaaa.jpg';
        $member2Key = 'u' . $member2->id . '_20261206_120000_bbbbbbbbbbbb.jpg';
        $legacyKey = 'legacy_receipt_2026.jpg';

        Storage::disk('local')->put('receipts/' . $member1Key, 'img-m1');
        Storage::disk('local')->put('receipts/' . $legacyKey, 'img-legacy');
        Storage::disk('local')->put('receipts/' . $member2Key, 'img-m2');

        CashTransaction::create([
            'user_id' => $member1->id,
            'parent_id' => $project1->id,
            'tx_date' => '2026-12-06',
            'tx_type' => 'REIMBURSE',
            'item_label' => 'Nota lama milik tenant 1',
            'amount_total' => 25000,
            'amount_reimbursed' => 0,
            'receipt_key' => $legacyKey,
        ]);

        // Member 2 cannot attach member 1's prefixed file or legacy unprefixed file
        $this->actingAs($member2)->postJson('/opshub-api/daily/log/save', [
            'report_date' => '2026-12-06',
            'log_time' => '09:00',
            'parent_id' => $project2->id,
            'work_description' => 'Mencoba sisipkan bukti milik user lain',
            'attachments' => [['file_key' => $member1Key, 'caption' => 'curi']],
        ])->assertUnprocessable();

        $this->actingAs($member2)->postJson('/opshub-api/daily/log/save', [
            'report_date' => '2026-12-06',
            'log_time' => '09:00',
            'parent_id' => $project2->id,
            'work_description' => 'Mencoba sisipkan bukti legacy user lain',
            'attachments' => [['file_key' => $legacyKey, 'caption' => 'curi legacy']],
        ])->assertUnprocessable();

        $this->actingAs($member2)->postJson('/opshub-api/cashflow/save', [
            'parent_id' => $project2->id,
            'tx_date' => '2026-12-06',
            'tx_type' => 'REIMBURSE',
            'item_label' => 'Klaim palsu',
            'amount_total' => 25000,
            'receipt_key' => $legacyKey,
        ])->assertUnprocessable();

        $this->actingAs($member2)->get('/opshub-api/receipts/' . $member1Key)->assertForbidden();
        $this->actingAs($member2)->get('/opshub-api/receipts/' . $legacyKey)->assertForbidden();

        // Member 2 CAN attach and stream their own prefixed file
        $this->actingAs($member2)->postJson('/opshub-api/daily/log/save', [
            'report_date' => '2026-12-06',
            'log_time' => '09:00',
            'parent_id' => $project2->id,
            'work_description' => 'Bukti sah milik sendiri',
            'attachments' => [['file_key' => $member2Key, 'caption' => 'sah']],
        ])->assertOk();

        $this->actingAs($member2)->get('/opshub-api/receipts/' . $member2Key)->assertOk();
    }

    public function test_login_rate_limit_is_scoped_by_username_and_blocks_inactive_enumeration(): void
    {
        RateLimiter::clear('opshub-login:' . sha1('alice|127.0.0.1'));
        RateLimiter::clear('opshub-login:' . sha1('bob|127.0.0.1'));
        RateLimiter::clear('opshub-login:' . sha1('charlie|127.0.0.1'));
        RateLimiter::clear('opshub-login-ip:127.0.0.1');

        $this->createMember('alice', true, 'alicepass123');
        $this->createMember('bob', true, 'bobpass123');
        $this->createMember('charlie', false, 'charliepass123');

        // 5 failed attempts for alice lock out alice
        for ($i = 0; $i < 5; $i++) {
            $this->postJson('/opshub-api/auth/login', [
                'username' => 'alice',
                'password' => 'wrong-password',
            ])->assertUnauthorized();
        }
        $this->postJson('/opshub-api/auth/login', [
            'username' => 'alice',
            'password' => 'alicepass123',
        ])->assertStatus(429);

        // Bob on the exact same IP is NOT locked out
        $this->postJson('/opshub-api/auth/login', [
            'username' => 'bob',
            'password' => 'bobpass123',
        ])->assertOk()->assertJsonPath('username', 'bob');

        $this->postJson('/opshub-api/auth/logout')->assertOk();

        // Inactive user with wrong password returns generic 401 (no account enumeration)
        $this->postJson('/opshub-api/auth/login', [
            'username' => 'charlie',
            'password' => 'wrong-password',
        ])->assertUnauthorized();

        // Inactive user with real password receives explicit 403 disabled notice
        $this->postJson('/opshub-api/auth/login', [
            'username' => 'charlie',
            'password' => 'charliepass123',
        ])->assertForbidden();
    }

    public function test_bootstrap_kpis_are_accurate_and_period_report_avoids_n_plus_one(): void
    {
        $member = $this->createMember('perf1');
        $p1 = $this->createProject($member, 'Operasi 1', 40);
        $p2 = $this->createProject($member, 'Operasi 2', 0, 'ROUTINE');
        $p3 = $this->createProject($member, 'Operasi 3', 75);

        CashTransaction::create([
            'user_id' => $member->id,
            'parent_id' => $p1->id,
            'tx_date' => '2026-12-10',
            'tx_type' => 'REIMBURSE',
            'item_label' => 'Item 1',
            'amount_total' => 100000,
            'amount_reimbursed' => 30000,
        ]);
        CashTransaction::create([
            'user_id' => $member->id,
            'parent_id' => $p2->id,
            'tx_date' => '2026-12-11',
            'tx_type' => 'ADVANCE_IN',
            'item_label' => 'Drop dana',
            'amount_total' => 500000,
            'amount_reimbursed' => 0,
        ]);
        CashTransaction::create([
            'user_id' => $member->id,
            'parent_id' => $p2->id,
            'tx_date' => '2026-12-12',
            'tx_type' => 'ADVANCE_OUT',
            'item_label' => 'Belanja kas',
            'amount_total' => 125000,
            'amount_reimbursed' => 0,
        ]);
        CashTransaction::create([
            'user_id' => $member->id,
            'parent_id' => $p3->id,
            'tx_date' => '2026-12-13',
            'tx_type' => 'NON_REIMBURSE',
            'item_label' => 'Biaya pribadi',
            'amount_total' => 20000,
            'amount_reimbursed' => 0,
        ]);

        $this->actingAs($member)->getJson('/opshub-api/bootstrap')
            ->assertOk()
            ->assertJsonPath('kpis.unpaid_reimburse_total', 70000)
            ->assertJsonPath('kpis.unpaid_reimburse_count', 1)
            ->assertJsonPath('kpis.reimburse_paid_total', 30000)
            ->assertJsonPath('kpis.advance_in_total', 500000)
            ->assertJsonPath('kpis.advance_out_total', 125000)
            ->assertJsonPath('kpis.advance_net_balance', 375000)
            ->assertJsonPath('kpis.non_reimburse_total', 20000);

        DB::flushQueryLog();
        DB::enableQueryLog();

        $reportRes = $this->actingAs($member)->getJson('/opshub-api/reports/period?period_type=monthly&ref_date=2026-12-15')
            ->assertOk();

        $queries = DB::getQueryLog();
        DB::disableQueryLog();

        $perParentFinds = array_filter($queries, fn (array $q) => preg_match('/from ["`]?work_parents["`]? where ["`]?work_parents["`]?\.\["`]?id["`]? = \?/i', $q['query'])
            || preg_match('/from ["`]?work_parents["`]? where ["`]?work_parents["`]?\.["`]?id["`]? = \?/i', $q['query']));

        $this->assertCount(0, $perParentFinds, 'getPeriodReport should not run WorkParent::find() inside cash loop.');
        $this->assertCount(3, $reportRes->json('entities_breakdown.0.parents'));
    }

    public function test_backup_export_uses_app_version_and_mode_a_restore_remaps_completed_log_id(): void
    {
        $superadmin = User::factory()->create([
            'username' => 'sa_backup',
            'name' => 'Superadmin',
            'role' => 'SUPERADMIN',
            'password' => Hash::make('secret123'),
            'is_active' => true,
        ]);
        $sourceMember = $this->createMember('src_user');
        $targetMember = $this->createMember('dst_user');
        $project = $this->createProject($sourceMember, 'Backup Test');

        $daily = DailyReport::create([
            'user_id' => $sourceMember->id,
            'report_date' => '2026-12-08',
            'report_time' => '17:00',
        ]);
        $plan = NextPlan::create([
            'user_id' => $sourceMember->id,
            'source_date' => '2026-12-07',
            'target_date' => '2026-12-08',
            'parent_id' => $project->id,
            'plan_text' => 'Eksekusi backup',
            'status' => 'DONE',
        ]);
        $log = WorkLog::create([
            'user_id' => $sourceMember->id,
            'daily_report_id' => $daily->id,
            'report_date' => '2026-12-08',
            'log_time' => '10:00',
            'parent_id' => $project->id,
            'work_description' => 'Backup selesai',
            'from_plan_id' => $plan->id,
        ]);
        $plan->update(['completed_log_id' => $log->id]);

        $exportRes = $this->actingAs($sourceMember)->get('/opshub-api/backup/export')->assertOk();
        $payload = json_decode((string) $exportRes->getContent(), true);
        $this->assertSame(config('app.version'), $payload['version']);

        $upload = UploadedFile::fake()->createWithContent('backup.json', (string) $exportRes->getContent());

        $this->actingAs($superadmin)->post('/opshub-api/backup/import', [
            'file' => $upload,
            'target_user_id' => $targetMember->id,
        ])->assertOk()->assertJsonPath('restored.logs', 1);

        $restoredLog = WorkLog::where('user_id', $targetMember->id)->firstOrFail();
        $restoredPlan = NextPlan::where('user_id', $targetMember->id)->firstOrFail();

        $this->assertNotSame($log->id, $restoredLog->id);
        $this->assertSame($restoredLog->id, (int) $restoredPlan->completed_log_id);
        $this->assertSame($restoredPlan->id, (int) $restoredLog->from_plan_id);
    }
}
