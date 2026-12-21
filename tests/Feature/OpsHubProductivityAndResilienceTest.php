<?php

namespace Tests\Feature;

use App\Models\CashTransaction;
use App\Models\DailyReport;
use App\Models\Entity;
use App\Models\NextPlan;
use App\Models\User;
use App\Models\WorkLog;
use App\Models\WorkParent;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request as HttpClientRequest;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class OpsHubProductivityAndResilienceTest extends TestCase
{
    use RefreshDatabase;

    private function createUser(string $username, string $role = 'MEMBER'): User
    {
        return User::factory()->create([
            'username' => $username,
            'name' => ucfirst($username),
            'role' => $role,
            'password' => Hash::make('secret123'),
            'is_active' => true,
        ]);
    }

    private function createProject(User $user, string $title, string $code = 'OPS'): WorkParent
    {
        $entity = Entity::firstOrCreate(
            ['user_id' => $user->id, 'code' => $code],
            ['name' => 'Operasional', 'entity_type' => 'CORPORATE', 'color_hex' => '#18181b', 'is_active' => true],
        );

        return WorkParent::create([
            'user_id' => $user->id,
            'entity_id' => $entity->id,
            'title' => $title,
            'role_tag' => 'OPS',
            'tracking_mode' => 'PROJECT',
            'progress_pct' => 25,
            'status' => 'ACTIVE',
        ]);
    }

    public function test_plan_edit_and_reschedule_handles_overdue_and_explicit_dates(): void
    {
        $member = $this->createUser('plan_u1');
        $project = $this->createProject($member, 'Kontrol Rutin');

        $plan = NextPlan::create([
            'user_id' => $member->id,
            'source_date' => '2026-11-01',
            'target_date' => '2026-11-02',
            'parent_id' => $project->id,
            'plan_text' => 'Rencana awal',
            'status' => 'PENDING',
        ]);

        // +1 day on an overdue plan shifts relative to today (tomorrow)
        $tomorrow = Carbon::today()->addDay()->toDateString();
        $this->actingAs($member)->postJson('/opshub-api/plans/reschedule', [
            'id' => $plan->id,
            'days' => 1,
        ])->assertOk()->assertJsonPath('target_date', $tomorrow);

        // Edit plan in place preserves source_date
        $this->actingAs($member)->postJson('/opshub-api/plans/save', [
            'id' => $plan->id,
            'parent_id' => $project->id,
            'target_date' => '2026-12-28',
            'plan_text' => 'Rencana direvisi',
        ])->assertOk();

        $plan->refresh();
        $this->assertSame('2026-11-01', $plan->source_date->format('Y-m-d'));
        $this->assertSame('2026-12-28', $plan->target_date->format('Y-m-d'));
        $this->assertSame('Rencana direvisi', $plan->plan_text);
    }

    public function test_cash_edit_and_batch_settle_enforces_user_scope(): void
    {
        $m1 = $this->createUser('cash_m1');
        $m2 = $this->createUser('cash_m2');
        $p1 = $this->createProject($m1, 'Pengadaan');
        $p2 = $this->createProject($m2, 'Privat');

        $tx1 = CashTransaction::create([
            'user_id' => $m1->id,
            'parent_id' => $p1->id,
            'tx_date' => '2026-12-01',
            'tx_type' => 'REIMBURSE',
            'item_label' => 'Beli tinta',
            'amount_total' => 100000,
            'amount_reimbursed' => 0,
        ]);
        $tx2 = CashTransaction::create([
            'user_id' => $m1->id,
            'parent_id' => $p1->id,
            'tx_date' => '2026-12-02',
            'tx_type' => 'REIMBURSE',
            'item_label' => 'Kertas A4',
            'amount_total' => 80000,
            'amount_reimbursed' => 20000,
            'notes' => 'DP awal',
        ]);
        $txPaid = CashTransaction::create([
            'user_id' => $m1->id,
            'parent_id' => $p1->id,
            'tx_date' => '2026-12-03',
            'tx_type' => 'REIMBURSE',
            'item_label' => 'Sudah lunas',
            'amount_total' => 50000,
            'amount_reimbursed' => 50000,
            'reimbursed_date' => '2026-12-04',
        ]);
        $txOther = CashTransaction::create([
            'user_id' => $m2->id,
            'parent_id' => $p2->id,
            'tx_date' => '2026-12-03',
            'tx_type' => 'REIMBURSE',
            'item_label' => 'Milik m2',
            'amount_total' => 90000,
            'amount_reimbursed' => 0,
        ]);

        // Edit tx1 in place
        $this->actingAs($m1)->postJson('/opshub-api/cashflow/save', [
            'id' => $tx1->id,
            'parent_id' => $p1->id,
            'tx_date' => '2026-12-01',
            'tx_type' => 'REIMBURSE',
            'item_label' => 'Beli tinta warna',
            'amount_total' => 120000,
            'amount_reimbursed' => 0,
        ])->assertOk();
        $this->assertSame('Beli tinta warna', $tx1->fresh()->item_label);
        $this->assertEquals(120000.0, (float) $tx1->fresh()->amount_total);

        // Batch settle attempts all 4 IDs -> settles only m1's 2 unpaid/partial rows (120k + 60k = 180k)
        $this->actingAs($m1)->postJson('/opshub-api/cashflow/settle-batch', [
            'tx_ids' => [$tx1->id, $tx2->id, $txPaid->id, $txOther->id],
            'reimbursed_date' => '2026-12-20',
            'notes' => 'Transfer BCA #99',
        ])->assertOk()
            ->assertJsonPath('settled_count', 2)
            ->assertJsonPath('settled_amount', 180000);

        $this->assertSame('PAID', $tx1->fresh()->reimburse_status);
        $this->assertSame('2026-12-20', $tx1->fresh()->reimbursed_date?->format('Y-m-d'));
        $this->assertSame('DP awal · Transfer BCA #99', $tx2->fresh()->notes);
        $this->assertSame('UNPAID', $txOther->fresh()->reimburse_status);
    }

    public function test_work_log_search_and_project_timeline_summary_preserves_scope(): void
    {
        $m1 = $this->createUser('search_m1');
        $m2 = $this->createUser('search_m2');
        $p1 = $this->createProject($m1, 'Keamanan Jaringan');
        $p2 = $this->createProject($m2, 'Keamanan Privat');

        $d1 = DailyReport::create(['user_id' => $m1->id, 'report_date' => '2026-12-10', 'report_time' => '17:00']);
        $d2 = DailyReport::create(['user_id' => $m2->id, 'report_date' => '2026-12-10', 'report_time' => '17:00']);

        WorkLog::create([
            'user_id' => $m1->id,
            'daily_report_id' => $d1->id,
            'report_date' => '2026-12-10',
            'log_time' => '09:30',
            'parent_id' => $p1->id,
            'work_description' => 'Audit firewall kantor pusat',
            'output_summary' => 'Rule dibersihkan',
        ]);
        WorkLog::create([
            'user_id' => $m2->id,
            'daily_report_id' => $d2->id,
            'report_date' => '2026-12-10',
            'log_time' => '10:00',
            'parent_id' => $p2->id,
            'work_description' => 'Audit firewall milik m2',
        ]);

        $this->actingAs($m1)->getJson('/opshub-api/logs/search?q=firewall')
            ->assertOk()
            ->assertJsonCount(1, 'logs')
            ->assertJsonPath('logs.0.work_description', 'Audit firewall kantor pusat');

        $this->actingAs($m1)->getJson('/opshub-api/logs/search?parent_id=' . $p1->id)
            ->assertOk()
            ->assertJsonPath('parent_summary.title', 'Keamanan Jaringan')
            ->assertJsonPath('parent_summary.log_count', 1);
    }

    public function test_custom_date_range_report_and_csv_exports_escape_formulas(): void
    {
        $member = $this->createUser('csv_u1');
        $project = $this->createProject($member, 'Operasional Cut-Off');

        CashTransaction::create([
            'user_id' => $member->id,
            'parent_id' => $project->id,
            'tx_date' => '2026-11-28',
            'tx_type' => 'REIMBURSE',
            'item_label' => '=SUM(A1:A5)',
            'amount_total' => 75000,
            'amount_reimbursed' => 0,
            'notes' => '+cmd|calc',
        ]);
        CashTransaction::create([
            'user_id' => $member->id,
            'parent_id' => $project->id,
            'tx_date' => '2026-12-10',
            'tx_type' => 'REIMBURSE',
            'item_label' => 'Tol bandara',
            'amount_total' => 35000,
            'amount_reimbursed' => 0,
        ]);

        $this->actingAs($member)
            ->getJson('/opshub-api/reports/period?period_type=custom&start_date=2026-11-26&end_date=2026-12-25')
            ->assertOk()
            ->assertJsonPath('meta.start_date', '2026-11-26')
            ->assertJsonPath('meta.end_date', '2026-12-25')
            ->assertJsonPath('summary.reimburse_total', 110000);

        $cashCsv = $this->actingAs($member)->get('/opshub-api/cashflow/export-csv')->assertOk();
        $body = (string) $cashCsv->getContent();
        $this->assertStringStartsWith("\xEF\xBB\xBF", $body);
        $this->assertStringContainsString("'=SUM(A1:A5)", $body);
        $this->assertStringContainsString("'+cmd|calc", $body);

        $reportCsv = $this->actingAs($member)
            ->get('/opshub-api/reports/export-csv?period_type=custom&start_date=2026-11-26&end_date=2026-12-25&claim_only=1')
            ->assertOk();
        $this->assertStringContainsString('Tol bandara', (string) $reportCsv->getContent());
    }

    public function test_full_zip_backup_export_and_mode_a_restore_remaps_receipt_files(): void
    {
        Storage::fake('local');

        $sa = $this->createUser('sa_zip', 'SUPERADMIN');
        $m1 = $this->createUser('zip_src');
        $m2 = $this->createUser('zip_dst');
        $p1 = $this->createProject($m1, 'Proyek ZIP');

        $docKey = 'u' . $m1->id . '_20261210_090000_docproof0001.jpg';
        $notaKey = 'u' . $m1->id . '_20261210_090500_notaproof001.jpg';
        Storage::disk('local')->put('receipts/' . $docKey, 'doc-binary-payload');
        Storage::disk('local')->put('receipts/' . $notaKey, 'nota-binary-payload');

        $daily = DailyReport::create(['user_id' => $m1->id, 'report_date' => '2026-12-10', 'report_time' => '17:00']);
        $log = WorkLog::create([
            'user_id' => $m1->id,
            'daily_report_id' => $daily->id,
            'report_date' => '2026-12-10',
            'log_time' => '09:00',
            'parent_id' => $p1->id,
            'work_description' => 'Log dengan bukti fisik',
            'attachments_json' => [['file_key' => $docKey, 'caption' => 'Foto panel', 'is_pdf' => false]],
        ]);
        CashTransaction::create([
            'user_id' => $m1->id,
            'work_log_id' => $log->id,
            'parent_id' => $p1->id,
            'tx_date' => '2026-12-10',
            'tx_type' => 'REIMBURSE',
            'item_label' => 'Nota fisik',
            'amount_total' => 45000,
            'amount_reimbursed' => 0,
            'receipt_key' => $notaKey,
        ]);

        $exportRes = $this->actingAs($m1)->get('/opshub-api/backup/export-zip')->assertOk();
        $zipPath = $exportRes->baseResponse->getFile()->getPathname();
        $zipBytes = (string) file_get_contents($zipPath);
        @unlink($zipPath);

        $upload = UploadedFile::fake()->createWithContent('full_backup.zip', $zipBytes);

        $this->actingAs($sa)->post('/opshub-api/backup/import', [
            'file' => $upload,
            'target_user_id' => $m2->id,
        ])->assertOk()->assertJsonPath('restored.receipt_files', 2);

        $restoredLog = WorkLog::where('user_id', $m2->id)->firstOrFail();
        $restoredCash = CashTransaction::where('user_id', $m2->id)->firstOrFail();

        $expectedDoc = 'u' . $m2->id . '_20261210_090000_docproof0001.jpg';
        $expectedNota = 'u' . $m2->id . '_20261210_090500_notaproof001.jpg';

        $this->assertSame($expectedDoc, $restoredLog->attachments_json[0]['file_key']);
        $this->assertSame($expectedNota, $restoredCash->receipt_key);
        Storage::disk('local')->assertExists('receipts/' . $expectedDoc);
        Storage::disk('local')->assertExists('receipts/' . $expectedNota);

        // Member 2 can stream both remapped files cleanly
        $this->actingAs($m2)->get('/opshub-api/receipts/' . $expectedDoc)->assertOk();
        $this->actingAs($m2)->get('/opshub-api/receipts/' . $expectedNota)->assertOk();
    }

    public function test_orphan_receipt_audit_and_sweep_protects_referenced_and_recent_files(): void
    {
        Storage::fake('local');

        $sa = $this->createUser('sa_sweep', 'SUPERADMIN');
        $member = $this->createUser('sweep_m1');
        $project = $this->createProject($member, 'Storage Audit');

        $refKey = 'u' . $member->id . '_20261210_090000_referenced01.jpg';
        $freshOrphan = 'u' . $member->id . '_20261221_120000_freshorph001.jpg';
        $oldOrphan = 'u' . $member->id . '_20261201_080000_oldorphan001.jpg';

        Storage::disk('local')->put('receipts/' . $refKey, 'referenced-bytes');
        Storage::disk('local')->put('receipts/' . $freshOrphan, 'fresh-orphan');
        Storage::disk('local')->put('receipts/' . $oldOrphan, 'old-orphan');
        touch(Storage::disk('local')->path('receipts/' . $oldOrphan), now()->subHours(48)->getTimestamp());

        CashTransaction::create([
            'user_id' => $member->id,
            'parent_id' => $project->id,
            'tx_date' => '2026-12-10',
            'tx_type' => 'REIMBURSE',
            'item_label' => 'Nota aktif',
            'amount_total' => 20000,
            'amount_reimbursed' => 0,
            'receipt_key' => $refKey,
        ]);

        // Members cannot access storage sweeper
        $this->actingAs($member)->getJson('/opshub-api/storage/orphans')->assertForbidden();
        $this->actingAs($member)->postJson('/opshub-api/storage/orphans/sweep')->assertForbidden();

        // Superadmin audits & sweeps only >24h orphan
        $this->actingAs($sa)->getJson('/opshub-api/storage/orphans?min_age_hours=24')
            ->assertOk()
            ->assertJsonPath('total_files', 3)
            ->assertJsonPath('orphan_count', 2)
            ->assertJsonPath('eligible_count', 1);

        $this->actingAs($sa)->postJson('/opshub-api/storage/orphans/sweep', ['min_age_hours' => 24])
            ->assertOk()
            ->assertJsonPath('deleted_count', 1)
            ->assertJsonPath('remaining_orphans', 1);

        Storage::disk('local')->assertExists('receipts/' . $refKey);
        Storage::disk('local')->assertExists('receipts/' . $freshOrphan);
        Storage::disk('local')->assertMissing('receipts/' . $oldOrphan);
    }

    public function test_gemini_provider_supports_draft_receipt_ocr_and_report_summary(): void
    {
        Storage::fake('local');
        config([
            'services.opshub_ai.enabled' => true,
            'services.opshub_ai.provider' => 'gemini',
            'services.opshub_ai.key' => 'fake-gemini-key',
            'services.opshub_ai.model' => 'gemini-2.5-flash',
        ]);

        $member = $this->createUser('ai_m1');
        $other = $this->createUser('ai_m2');
        $project = $this->createProject($member, 'Upgrade Jaringan');

        $notaKey = 'u' . $member->id . '_20261215_100000_ocrreceipt01.jpg';
        $otherNotaKey = 'u' . $other->id . '_20261215_100000_otherrec0001.jpg';
        Storage::disk('local')->put('receipts/' . $notaKey, 'fake-jpeg-bytes');
        Storage::disk('local')->put('receipts/' . $otherNotaKey, 'fake-jpeg-bytes');

        $daily = DailyReport::create(['user_id' => $member->id, 'report_date' => '2026-12-15', 'report_time' => '17:00']);
        WorkLog::create([
            'user_id' => $member->id,
            'daily_report_id' => $daily->id,
            'report_date' => '2026-12-15',
            'log_time' => '10:00',
            'parent_id' => $project->id,
            'work_description' => 'Konfigurasi switch lantai 2 selesai',
            'output_summary' => 'VLAN aktif',
            'progress_before' => 25,
            'progress_after' => 60,
        ]);

        Http::preventStrayRequests();
        Http::fake([
            'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent' => Http::sequence()
                ->push([
                    'candidates' => [[
                        'content' => ['parts' => [['text' => json_encode([
                            'parent_id' => $project->id,
                            'description' => 'Menyelesaikan konfigurasi switch lantai 2.',
                            'output' => 'VLAN aktif',
                            'follow_up' => 'Uji failover besok',
                        ])]]],
                    ]],
                ])
                ->push([
                    'candidates' => [[
                        'content' => ['parts' => [['text' => json_encode([
                            'item_label' => 'Toko Kabel — Patch Cord Cat6',
                            'amount_total' => 145000,
                            'tx_date' => '2026-12-15',
                            'notes' => 'INV-2026-88',
                        ])]]],
                    ]],
                ])
                ->push([
                    'candidates' => [[
                        'content' => ['parts' => [['text' => json_encode([
                            'headline' => 'Progres jaringan meningkat 35% pada periode ini.',
                            'highlights' => ['[OPS] Upgrade Jaringan naik 25% -> 60%'],
                            'followups' => ['Uji failover'],
                            'cash_note' => 'Belum ada piutang reimburse terbuka.',
                            'whatsapp_text' => "Update Periode:\n- Upgrade Jaringan 60%",
                        ])]]],
                    ]],
                ]),
        ]);

        // 1. Work log draft via Gemini
        $this->actingAs($member)->postJson('/opshub-api/daily/log/suggest', ['note' => 'switch lt 2 beres'])
            ->assertOk()
            ->assertJsonPath('parent_id', $project->id)
            ->assertJsonPath('output', 'VLAN aktif');

        // 2. Receipt OCR (own receipt succeeds, other user's receipt blocked with 422)
        $this->actingAs($member)->postJson('/opshub-api/receipts/ocr', ['receipt_key' => $otherNotaKey])
            ->assertUnprocessable();

        $this->actingAs($member)->postJson('/opshub-api/receipts/ocr', ['receipt_key' => $notaKey])
            ->assertOk()
            ->assertJsonPath('item_label', 'Toko Kabel — Patch Cord Cat6')
            ->assertJsonPath('amount_total', 145000)
            ->assertJsonPath('tx_date', '2026-12-15');

        // 3. Report AI Summary
        $this->actingAs($member)->postJson('/opshub-api/reports/ai-summary', [
            'period_type' => 'monthly',
            'ref_date' => '2026-12-15',
        ])->assertOk()
            ->assertJsonPath('provider', 'gemini')
            ->assertJsonPath('summary.headline', 'Progres jaringan meningkat 35% pada periode ini.');

        Http::assertSent(fn (HttpClientRequest $req) => $req->hasHeader('x-goog-api-key', 'fake-gemini-key'));
    }

    public function test_home_shell_renders_v3_6_es_module_and_command_palette(): void
    {
        $this->get('/')
            ->assertOk()
            ->assertSee('type="module"', false)
            ->assertSee('./assets/app.js?v=' . config('app.version'), false)
            ->assertSee('dialog-command-palette', false);
    }
}
