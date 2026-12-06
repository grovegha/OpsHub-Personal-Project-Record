<?php

namespace App\Http\Controllers;

use App\Models\CashTransaction;
use App\Models\DailyReport;
use App\Models\Entity;
use App\Models\NextPlan;
use App\Models\WorkLog;
use App\Models\WorkParent;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

class ReportAndBackupController extends Controller
{
    private function computeBounds(string $periodType, string $refDateStr): array
    {
        try {
            $ref = Carbon::createFromFormat('Y-m-d', $refDateStr)->startOfDay();
        } catch (\Throwable) {
            $ref = Carbon::today();
        }

        return match ($periodType) {
            'daily' => [
                $ref->toDateString(),
                $ref->toDateString(),
                'Daily Report (' . $ref->toDateString() . ')',
            ],
            'weekly' => [
                $ref->copy()->startOfWeek(Carbon::MONDAY)->toDateString(),
                $ref->copy()->endOfWeek(Carbon::SUNDAY)->toDateString(),
                'Weekly Report (' . $ref->copy()->startOfWeek(Carbon::MONDAY)->toDateString() . ' s/d ' . $ref->copy()->endOfWeek(Carbon::SUNDAY)->toDateString() . ')',
            ],
            'monthly' => [
                $ref->copy()->startOfMonth()->toDateString(),
                $ref->copy()->endOfMonth()->toDateString(),
                'Monthly Report (' . $ref->format('F Y') . ')',
            ],
            'quarterly' => [
                $ref->copy()->firstOfQuarter()->toDateString(),
                $ref->copy()->lastOfQuarter()->toDateString(),
                'Quarterly Report (Q' . $ref->quarter . ' ' . $ref->year . ')',
            ],
            'semiannual' => (function () use ($ref) {
                $h = $ref->month <= 6 ? 1 : 2;
                $start = Carbon::create($ref->year, $h === 1 ? 1 : 7, 1)->toDateString();
                $end = Carbon::create($ref->year, $h === 1 ? 6 : 12, 1)->endOfMonth()->toDateString();
                return [$start, $end, "Semi-Annual Report (H{$h} {$ref->year})"];
            })(),
            default => [
                $ref->copy()->startOfYear()->toDateString(),
                $ref->copy()->endOfYear()->toDateString(),
                'Annual Report (' . $ref->year . ')',
            ],
        };
    }

    public function getPeriodReport(Request $request): JsonResponse
    {
        $periodType = (string) $request->query('period_type', 'monthly');
        $refDate = (string) $request->query('ref_date', Carbon::today()->toDateString());
        $entityId = (int) $request->query('entity_id', 0);

        [$startDate, $endDate, $periodTitle] = $this->computeBounds($periodType, $refDate);

        $logsQuery = WorkLog::with('parent.entity')
            ->whereBetween('report_date', [$startDate, $endDate])
            ->orderBy('report_date')
            ->orderBy('log_time');

        $cashQuery = CashTransaction::with('parent.entity')
            ->whereBetween('tx_date', [$startDate, $endDate])
            ->orderBy('tx_date')
            ->orderBy('id');

        $plansQuery = NextPlan::with('parent.entity')
            ->whereBetween('target_date', [$startDate, $endDate])
            ->orderBy('target_date');

        $fwdQuery = NextPlan::with('parent.entity')
            ->where('target_date', '>', $endDate)
            ->where('status', 'PENDING')
            ->orderBy('target_date');

        if ($entityId > 0) {
            $filterFn = fn ($q) => $q->where('entity_id', $entityId);
            $logsQuery->whereHas('parent', $filterFn);
            $cashQuery->whereHas('parent', $filterFn);
            $plansQuery->whereHas('parent', $filterFn);
            $fwdQuery->whereHas('parent', $filterFn);
        }

        $logs = $logsQuery->get();
        $cashRows = $cashQuery->get();
        $periodPlans = $plansQuery->get();
        $forwardPlans = $fwdQuery->get();

        $reimburseTotal = $reimbursePaid = $reimburseUnpaid = 0.0;
        $advanceIn = $advanceOut = $nonReimburse = 0.0;
        $outstandingList = [];
        $receiptGallery = [];
        $refIndex = 1;
        $today = Carbon::today();

        $formattedCash = [];
        foreach ($cashRows as $cr) {
            $refCode = null;
            if (!empty($cr->receipt_key)) {
                $refCode = sprintf('N-%02d', $refIndex++);
            }

            $rowArr = [
                'id' => $cr->id,
                'parent_id' => $cr->parent_id,
                'tx_date' => $cr->tx_date->format('Y-m-d'),
                'tx_type' => $cr->tx_type,
                'item_label' => $cr->item_label,
                'amount_total' => (float) $cr->amount_total,
                'amount_reimbursed' => (float) $cr->amount_reimbursed,
                'outstanding' => $cr->outstanding,
                'reimburse_status' => $cr->reimburse_status,
                'receipt_key' => $cr->receipt_key,
                'receipt_ref' => $refCode,
                'is_pdf' => $cr->receipt_key ? str_ends_with(strtolower($cr->receipt_key), '.pdf') : false,
                'notes' => $cr->notes,
                'age_days' => max(0, (int) $cr->tx_date->diffInDays($today, false)),
                'parent_title' => $cr->parent->title,
                'role_tag' => $cr->parent->role_tag,
                'entity_id' => $cr->parent->entity->id,
                'entity_code' => $cr->parent->entity->code,
                'entity_name' => $cr->parent->entity->name,
                'entity_color' => $cr->parent->entity->color_hex,
            ];

            if ($refCode !== null) {
                $receiptGallery[] = $rowArr;
            }

            if ($cr->tx_type === 'REIMBURSE') {
                $reimburseTotal += $rowArr['amount_total'];
                $reimbursePaid += $rowArr['amount_reimbursed'];
                $reimburseUnpaid += $rowArr['outstanding'];
                if ($rowArr['outstanding'] > 0) {
                    $outstandingList[] = $rowArr;
                }
            } elseif ($cr->tx_type === 'ADVANCE_IN') {
                $advanceIn += $rowArr['amount_total'];
            } elseif ($cr->tx_type === 'ADVANCE_OUT') {
                $advanceOut += $rowArr['amount_total'];
            } elseif ($cr->tx_type === 'NON_REIMBURSE') {
                $nonReimburse += $rowArr['amount_total'];
            }

            $formattedCash[] = $rowArr;
        }

        $grouped = [];
        $activeDates = [];
        $touchedParents = [];
        $workEvidenceGallery = [];
        $docIndex = 1;

        foreach ($logs as $lg) {
            $dStr = $lg->report_date->format('Y-m-d');
            $activeDates[$dStr] = true;
            $touchedParents[$lg->parent_id] = true;
            $ent = $lg->parent->entity;
            $eId = $ent->id;
            $pId = $lg->parent_id;

            if (!isset($grouped[$eId])) {
                $grouped[$eId] = [
                    'entity_id' => $eId,
                    'entity_code' => $ent->code,
                    'entity_name' => $ent->name,
                    'entity_color' => $ent->color_hex,
                    'log_count' => 0,
                    'reimburse_total' => 0.0,
                    'reimburse_outstanding' => 0.0,
                    'parents' => [],
                ];
            }
            if (!isset($grouped[$eId]['parents'][$pId])) {
                $grouped[$eId]['parents'][$pId] = [
                    'parent_id' => $pId,
                    'parent_title' => $lg->parent->title,
                    'role_tag' => $lg->parent->role_tag,
                    'tracking_mode' => $lg->parent->tracking_mode ?: 'PROJECT',
                    'current_progress_pct' => (int) ($lg->parent->progress_pct ?? 0),
                    'period_start_pct' => null,
                    'period_end_pct' => null,
                    'period_delta_pct' => 0,
                    'parent_status' => $lg->parent->status,
                    'logs' => [],
                    'cash_items' => [],
                ];
            }

            if (($lg->parent->tracking_mode ?: 'PROJECT') === 'PROJECT') {
                if ($grouped[$eId]['parents'][$pId]['period_start_pct'] === null && $lg->progress_before !== null) {
                    $grouped[$eId]['parents'][$pId]['period_start_pct'] = (int) $lg->progress_before;
                }
                if ($lg->progress_after !== null) {
                    $grouped[$eId]['parents'][$pId]['period_end_pct'] = (int) $lg->progress_after;
                }
            }

            $logDocRefs = [];
            $attachments = is_array($lg->attachments_json) ? $lg->attachments_json : [];
            foreach ($attachments as $att) {
                if (empty($att['file_key'])) {
                    continue;
                }
                $dCode = sprintf('D-%02d', $docIndex++);
                $logDocRefs[] = $dCode;
                $workEvidenceGallery[] = [
                    'doc_ref' => $dCode,
                    'report_date' => $dStr,
                    'log_time' => substr($lg->log_time, 0, 5),
                    'entity_code' => $ent->code,
                    'entity_name' => $ent->name,
                    'parent_title' => $lg->parent->title,
                    'role_tag' => $lg->parent->role_tag,
                    'output_summary' => $lg->output_summary,
                    'file_key' => $att['file_key'],
                    'caption' => $att['caption'] ?? '',
                    'is_pdf' => !empty($att['is_pdf']) || str_ends_with(strtolower($att['file_key']), '.pdf'),
                ];
            }

            $grouped[$eId]['log_count']++;
            $grouped[$eId]['parents'][$pId]['logs'][] = [
                'id' => $lg->id,
                'report_date' => $dStr,
                'log_time' => substr($lg->log_time, 0, 5),
                'work_description' => $lg->work_description,
                'output_summary' => $lg->output_summary,
                'progress_before' => $lg->progress_before,
                'progress_after' => $lg->progress_after,
                'external_link' => $lg->external_link,
                'doc_refs' => $logDocRefs,
            ];
        }

        foreach ($formattedCash as $fc) {
            $eId = $fc['entity_id'];
            $pId = $fc['parent_id'];
            $touchedParents[$pId] = true;

            if (!isset($grouped[$eId])) {
                $grouped[$eId] = [
                    'entity_id' => $eId,
                    'entity_code' => $fc['entity_code'],
                    'entity_name' => $fc['entity_name'],
                    'entity_color' => $fc['entity_color'],
                    'log_count' => 0,
                    'reimburse_total' => 0.0,
                    'reimburse_outstanding' => 0.0,
                    'parents' => [],
                ];
            }
            if (!isset($grouped[$eId]['parents'][$pId])) {
                $pModel = WorkParent::find($pId);
                $grouped[$eId]['parents'][$pId] = [
                    'parent_id' => $pId,
                    'parent_title' => $fc['parent_title'],
                    'role_tag' => $fc['role_tag'],
                    'tracking_mode' => $pModel?->tracking_mode ?: 'PROJECT',
                    'current_progress_pct' => (int) ($pModel?->progress_pct ?? 0),
                    'period_start_pct' => null,
                    'period_end_pct' => null,
                    'period_delta_pct' => 0,
                    'parent_status' => $pModel?->status ?: 'ACTIVE',
                    'logs' => [],
                    'cash_items' => [],
                ];
            }
            if ($fc['tx_type'] === 'REIMBURSE') {
                $grouped[$eId]['reimburse_total'] += $fc['amount_total'];
                $grouped[$eId]['reimburse_outstanding'] += $fc['outstanding'];
            }
            $grouped[$eId]['parents'][$pId]['cash_items'][] = $fc;
        }

        ksort($grouped);
        $entitiesBreakdown = [];
        foreach ($grouped as $entGroup) {
            foreach ($entGroup['parents'] as &$prItem) {
                $prItem['execution_count'] = count($prItem['logs']);
                if ($prItem['tracking_mode'] === 'PROJECT') {
                    $endPct = $prItem['period_end_pct'] !== null ? $prItem['period_end_pct'] : $prItem['current_progress_pct'];
                    $startPct = $prItem['period_start_pct'] !== null ? $prItem['period_start_pct'] : $endPct;
                    $prItem['period_end_pct'] = $endPct;
                    $prItem['period_start_pct'] = $startPct;
                    $prItem['period_delta_pct'] = $endPct - $startPct;
                }
            }
            unset($prItem);
            $entGroup['parents'] = array_values($entGroup['parents']);
            $entitiesBreakdown[] = $entGroup;
        }

        $plansTotal = $periodPlans->count();
        $plansDone = $periodPlans->where('status', 'DONE')->count();

        return response()->json([
            'ok' => true,
            'meta' => [
                'period_type' => $periodType,
                'period_title' => $periodTitle,
                'start_date' => $startDate,
                'end_date' => $endDate,
                'entity_id' => $entityId,
                'generated_at' => Carbon::now()->format('Y-m-d H:i:s'),
            ],
            'summary' => [
                'active_days' => count($activeDates),
                'total_logs' => $logs->count(),
                'touched_parents' => count($touchedParents),
                'plans_total' => $plansTotal,
                'plans_done' => $plansDone,
                'plan_completion_pct' => $plansTotal > 0 ? round(($plansDone / $plansTotal) * 100, 1) : null,
                'reimburse_total' => $reimburseTotal,
                'reimburse_paid' => $reimbursePaid,
                'reimburse_unpaid' => $reimburseUnpaid,
                'advance_in' => $advanceIn,
                'advance_out' => $advanceOut,
                'advance_net' => $advanceIn - $advanceOut,
                'non_reimburse' => $nonReimburse,
            ],
            'entities_breakdown' => $entitiesBreakdown,
            'outstanding_reimbursements' => $outstandingList,
            'work_evidence_gallery' => $workEvidenceGallery,
            'receipt_gallery' => $receiptGallery,
            'forward_plans' => $forwardPlans->map(fn (NextPlan $fp) => [
                'target_date' => $fp->target_date->format('Y-m-d'),
                'entity_code' => $fp->parent->entity->code,
                'parent_title' => $fp->parent->title,
                'plan_text' => $fp->plan_text,
            ])->values(),
        ]);
    }

    public function uploadReceipt(Request $request): JsonResponse
    {
        $request->validate([
            'file' => ['required', 'file', 'mimes:jpg,jpeg,png,webp,pdf', 'max:5120'],
        ]);

        $file = $request->file('file');
        $ext = strtolower($file->guessExtension() ?: $file->getClientOriginalExtension());
        if ($ext === 'jpeg') {
            $ext = 'jpg';
        }

        $safeName = now()->format('Ymd_His') . '_' . Str::lower(Str::random(14)) . '.' . $ext;
        Storage::disk('local')->putFileAs('receipts', $file, $safeName);

        return response()->json([
            'ok' => true,
            'receipt_key' => $safeName,
            'stored_bytes' => $file->getSize(),
        ]);
    }

    public function streamReceipt(string $filename): Response
    {
        $clean = basename($filename);
        if (!preg_match('/^[a-zA-Z0-9_.-]+\.(jpg|png|webp|pdf)$/', $clean)) {
            abort(400, 'Invalid receipt identifier.');
        }

        $disk = Storage::disk('local');
        $relPath = 'receipts/' . $clean;
        if (!$disk->exists($relPath)) {
            abort(404, 'Nota tidak ditemukan.');
        }

        $fullPath = $disk->path($relPath);
        $mime = $disk->mimeType($relPath) ?: 'application/octet-stream';

        return response()->file($fullPath, [
            'Content-Type' => $mime,
            'Cache-Control' => 'private, max-age=86400',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }

    public function exportBackup(): Response
    {
        $dump = [
            'exported_at' => now()->toIso8601String(),
            'app' => 'OpsHub Laravel Edition',
            'version' => '2.0.0',
            'data' => [
                'entities' => Entity::orderBy('id')->get()->toArray(),
                'work_parents' => WorkParent::orderBy('id')->get()->toArray(),
                'daily_reports' => DailyReport::orderBy('id')->get()->map(fn ($r) => [
                    'id' => $r->id,
                    'report_date' => $r->report_date->format('Y-m-d'),
                    'report_time' => $r->report_time,
                    'general_note' => $r->general_note,
                    'created_at' => $r->created_at?->toDateTimeString(),
                    'updated_at' => $r->updated_at?->toDateTimeString(),
                ])->toArray(),
                'next_plans' => NextPlan::orderBy('id')->get()->map(fn ($p) => [
                    'id' => $p->id,
                    'source_date' => $p->source_date->format('Y-m-d'),
                    'target_date' => $p->target_date->format('Y-m-d'),
                    'parent_id' => $p->parent_id,
                    'plan_text' => $p->plan_text,
                    'status' => $p->status,
                    'completed_log_id' => $p->completed_log_id,
                    'created_at' => $p->created_at?->toDateTimeString(),
                    'updated_at' => $p->updated_at?->toDateTimeString(),
                ])->toArray(),
                'work_logs' => WorkLog::orderBy('id')->get()->map(fn ($w) => [
                    'id' => $w->id,
                    'daily_report_id' => $w->daily_report_id,
                    'report_date' => $w->report_date->format('Y-m-d'),
                    'log_time' => $w->log_time,
                    'parent_id' => $w->parent_id,
                    'work_description' => $w->work_description,
                    'output_summary' => $w->output_summary,
                    'progress_before' => $w->progress_before,
                    'progress_after' => $w->progress_after,
                    'attachments_json' => $w->attachments_json,
                    'external_link' => $w->external_link,
                    'from_plan_id' => $w->from_plan_id,
                    'created_at' => $w->created_at?->toDateTimeString(),
                    'updated_at' => $w->updated_at?->toDateTimeString(),
                ])->toArray(),
                'cash_transactions' => CashTransaction::orderBy('id')->get()->map(fn ($c) => [
                    'id' => $c->id,
                    'work_log_id' => $c->work_log_id,
                    'parent_id' => $c->parent_id,
                    'tx_date' => $c->tx_date->format('Y-m-d'),
                    'tx_type' => $c->tx_type,
                    'item_label' => $c->item_label,
                    'amount_total' => (float) $c->amount_total,
                    'amount_reimbursed' => (float) $c->amount_reimbursed,
                    'reimbursed_date' => $c->reimbursed_date?->format('Y-m-d'),
                    'receipt_key' => $c->receipt_key,
                    'notes' => $c->notes,
                    'created_at' => $c->created_at?->toDateTimeString(),
                    'updated_at' => $c->updated_at?->toDateTimeString(),
                ])->toArray(),
            ],
        ];

        $filename = 'opshub_backup_' . now()->format('Ymd_His') . '.json';
        $json = json_encode($dump, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

        return response($json, 200, [
            'Content-Type' => 'application/json; charset=utf-8',
            'Content-Disposition' => 'attachment; filename="' . $filename . '"',
        ]);
    }

    public function importBackup(Request $request): JsonResponse
    {
        $request->validate([
            'file' => ['required', 'file', 'max:10240'],
        ]);

        $raw = file_get_contents($request->file('file')->getRealPath());
        $decoded = json_decode((string) $raw, true);

        if (!is_array($decoded) || !isset($decoded['data']) || !is_array($decoded['data'])) {
            return response()->json(['ok' => false, 'error' => 'Format file backup JSON tidak valid.'], 422);
        }

        $d = $decoded['data'];
        $requiredTables = ['entities', 'work_parents', 'daily_reports', 'next_plans', 'work_logs', 'cash_transactions'];
        foreach ($requiredTables as $tbl) {
            if (!isset($d[$tbl]) || !is_array($d[$tbl])) {
                return response()->json(['ok' => false, 'error' => "Tabel '{$tbl}' tidak ditemukan di dalam file backup."], 422);
            }
        }

        $counts = DB::transaction(function () use ($d) {
            // Delete in strict child -> parent topological order
            DB::table('cash_transactions')->delete();
            DB::table('work_logs')->delete();
            DB::table('next_plans')->delete();
            DB::table('daily_reports')->delete();
            DB::table('work_parents')->delete();
            DB::table('entities')->delete();

            $now = now()->toDateTimeString();

            foreach ($d['entities'] as $row) {
                DB::table('entities')->insert([
                    'id' => (int) $row['id'],
                    'code' => (string) $row['code'],
                    'name' => (string) $row['name'],
                    'entity_type' => (string) ($row['entity_type'] ?? 'CORPORATE'),
                    'color_hex' => (string) ($row['color_hex'] ?? '#2563eb'),
                    'is_active' => (bool) ($row['is_active'] ?? true),
                    'created_at' => $row['created_at'] ?? $now,
                    'updated_at' => $row['updated_at'] ?? $now,
                ]);
            }

            foreach ($d['work_parents'] as $row) {
                DB::table('work_parents')->insert([
                    'id' => (int) $row['id'],
                    'entity_id' => (int) $row['entity_id'],
                    'title' => (string) $row['title'],
                    'role_tag' => (string) ($row['role_tag'] ?? 'OPS'),
                    'tracking_mode' => (string) ($row['tracking_mode'] ?? 'PROJECT'),
                    'progress_pct' => (int) ($row['progress_pct'] ?? 0),
                    'description' => $row['description'] ?? null,
                    'status' => (string) ($row['status'] ?? 'ACTIVE'),
                    'created_at' => $row['created_at'] ?? $now,
                    'updated_at' => $row['updated_at'] ?? $now,
                ]);
            }

            foreach ($d['daily_reports'] as $row) {
                DB::table('daily_reports')->insert([
                    'id' => (int) $row['id'],
                    'report_date' => substr((string) $row['report_date'], 0, 10),
                    'report_time' => (string) ($row['report_time'] ?? '17:00'),
                    'general_note' => $row['general_note'] ?? null,
                    'created_at' => $row['created_at'] ?? $now,
                    'updated_at' => $row['updated_at'] ?? $now,
                ]);
            }

            foreach ($d['next_plans'] as $row) {
                DB::table('next_plans')->insert([
                    'id' => (int) $row['id'],
                    'source_date' => substr((string) $row['source_date'], 0, 10),
                    'target_date' => substr((string) $row['target_date'], 0, 10),
                    'parent_id' => (int) $row['parent_id'],
                    'plan_text' => (string) $row['plan_text'],
                    'status' => (string) ($row['status'] ?? 'PENDING'),
                    'completed_log_id' => !empty($row['completed_log_id']) ? (int) $row['completed_log_id'] : null,
                    'created_at' => $row['created_at'] ?? $now,
                    'updated_at' => $row['updated_at'] ?? $now,
                ]);
            }

            foreach ($d['work_logs'] as $row) {
                DB::table('work_logs')->insert([
                    'id' => (int) $row['id'],
                    'daily_report_id' => (int) $row['daily_report_id'],
                    'report_date' => substr((string) $row['report_date'], 0, 10),
                    'log_time' => (string) ($row['log_time'] ?? '09:00'),
                    'parent_id' => (int) $row['parent_id'],
                    'work_description' => (string) $row['work_description'],
                    'output_summary' => $row['output_summary'] ?? null,
                    'progress_before' => isset($row['progress_before']) && $row['progress_before'] !== null ? (int) $row['progress_before'] : null,
                    'progress_after' => isset($row['progress_after']) && $row['progress_after'] !== null ? (int) $row['progress_after'] : null,
                    'attachments_json' => isset($row['attachments_json'])
                        ? (is_string($row['attachments_json']) ? $row['attachments_json'] : json_encode($row['attachments_json'], JSON_UNESCAPED_UNICODE))
                        : null,
                    'external_link' => $row['external_link'] ?? null,
                    'from_plan_id' => !empty($row['from_plan_id']) ? (int) $row['from_plan_id'] : null,
                    'created_at' => $row['created_at'] ?? $now,
                    'updated_at' => $row['updated_at'] ?? $now,
                ]);
            }

            foreach ($d['cash_transactions'] as $row) {
                DB::table('cash_transactions')->insert([
                    'id' => (int) $row['id'],
                    'work_log_id' => !empty($row['work_log_id']) ? (int) $row['work_log_id'] : null,
                    'parent_id' => (int) $row['parent_id'],
                    'tx_date' => substr((string) $row['tx_date'], 0, 10),
                    'tx_type' => (string) ($row['tx_type'] ?? 'REIMBURSE'),
                    'item_label' => (string) $row['item_label'],
                    'amount_total' => (float) ($row['amount_total'] ?? 0),
                    'amount_reimbursed' => (float) ($row['amount_reimbursed'] ?? 0),
                    'reimbursed_date' => !empty($row['reimbursed_date']) ? substr((string) $row['reimbursed_date'], 0, 10) : null,
                    'receipt_key' => $row['receipt_key'] ?? null,
                    'notes' => $row['notes'] ?? null,
                    'created_at' => $row['created_at'] ?? $now,
                    'updated_at' => $row['updated_at'] ?? $now,
                ]);
            }

            return [
                'entities' => count($d['entities']),
                'parents' => count($d['work_parents']),
                'logs' => count($d['work_logs']),
                'cash' => count($d['cash_transactions']),
            ];
        });

        return response()->json([
            'ok' => true,
            'restored' => $counts,
        ]);
    }

    public function loadDemoData(): JsonResponse
    {
        $today = Carbon::today();
        $sToday = $today->toDateString();
        $sYest = $today->copy()->subDay()->toDateString();
        $sTwo = $today->copy()->subDays(2)->toDateString();
        $sTom = $today->copy()->addDay()->toDateString();

        $ents = Entity::orderBy('id')->get();
        if ($ents->isEmpty()) {
            return response()->json(['ok' => false, 'error' => 'Entitas belum tersedia.'], 400);
        }

        DB::transaction(function () use ($ents, $sToday, $sYest, $sTwo, $sTom) {
            $e1 = $ents[0]->id;
            $e2 = ($ents[1] ?? $ents[0])->id;
            $eAkd = ($ents[3] ?? $ents[0])->id;

            $p1 = WorkParent::create([
                'entity_id' => $e1,
                'title' => 'Audit Rekonsiliasi Kas & Gudang Q4',
                'role_tag' => 'AUD',
                'description' => 'Pemeriksaan rutin selisih stok dan mutasi kas operasional',
                'status' => 'ACTIVE',
            ]);
            $p2 = WorkParent::create([
                'entity_id' => $e2,
                'title' => 'Migrasi & Hardening Sistem ERP Internal',
                'role_tag' => 'SYS',
                'description' => 'Pembaruan modul akses user dan backup terjadwal',
                'status' => 'ACTIVE',
            ]);
            $p3 = WorkParent::create([
                'entity_id' => $eAkd,
                'title' => 'Praktikum & Riset Network Security Lab',
                'role_tag' => 'SEC',
                'description' => 'Pengujian IDS/IPS dan analisis paket jaringan',
                'status' => 'ACTIVE',
            ]);

            $drTwo = DailyReport::firstOrCreate(['report_date' => $sTwo], ['report_time' => '17:30', 'general_note' => 'Pembukaan audit stok dan penerimaan uang muka operasional.']);
            $drYest = DailyReport::firstOrCreate(['report_date' => $sYest], ['report_time' => '18:00', 'general_note' => 'Eksekusi lapangan dan konfigurasi firewall lab.']);
            $drToday = DailyReport::firstOrCreate(['report_date' => $sToday], ['report_time' => '16:45', 'general_note' => 'Penutupan temuan selisih dan klaim sebagian biaya lapangan.']);

            $wl1 = WorkLog::create([
                'daily_report_id' => $drTwo->id,
                'report_date' => $sTwo,
                'log_time' => '09:30',
                'parent_id' => $p1->id,
                'work_description' => 'Menerima uang muka operasional survei gudang cabang dan melakukan pengecekan fisik blok A.',
                'output_summary' => 'BA Pemeriksaan Blok A selesai',
            ]);
            CashTransaction::create([
                'work_log_id' => $wl1->id,
                'parent_id' => $p1->id,
                'tx_date' => $sTwo,
                'tx_type' => 'ADVANCE_IN',
                'item_label' => 'Drop Dana Operasional Audit Gudang',
                'amount_total' => 1500000,
                'notes' => 'Transfer dari Finance',
            ]);
            CashTransaction::create([
                'work_log_id' => $wl1->id,
                'parent_id' => $p1->id,
                'tx_date' => $sTwo,
                'tx_type' => 'ADVANCE_OUT',
                'item_label' => 'Konsumsi tim opname & cetak form kertas kerja',
                'amount_total' => 325000,
                'notes' => 'Potong saldo uang muka',
            ]);

            $wl2 = WorkLog::create([
                'daily_report_id' => $drYest->id,
                'report_date' => $sYest,
                'log_time' => '13:15',
                'parent_id' => $p2->id,
                'work_description' => 'Perpanjangan lisensi SSL wildcard darurat dan transport ke data center.',
                'output_summary' => 'Server produksi kembali aktif',
            ]);
            CashTransaction::create([
                'work_log_id' => $wl2->id,
                'parent_id' => $p2->id,
                'tx_date' => $sYest,
                'tx_type' => 'REIMBURSE',
                'item_label' => 'Talangan perpanjangan lisensi & IP statis',
                'amount_total' => 850000,
                'amount_reimbursed' => 500000,
                'reimbursed_date' => $sToday,
                'notes' => 'Baru ditransfer DP 500rb oleh bagian keuangan',
            ]);
            CashTransaction::create([
                'work_log_id' => $wl2->id,
                'parent_id' => $p2->id,
                'tx_date' => $sYest,
                'tx_type' => 'REIMBURSE',
                'item_label' => 'Transport & parkir kunjungan lokasi server',
                'amount_total' => 145000,
                'amount_reimbursed' => 0,
                'notes' => 'Menunggu rekap klaim mingguan',
            ]);

            $wl3 = WorkLog::create([
                'daily_report_id' => $drToday->id,
                'report_date' => $sToday,
                'log_time' => '15:00',
                'parent_id' => $p3->id,
                'work_description' => 'Menyusun aturan deteksi anomali Suricata dan dokumentasi laporan praktikum.',
                'output_summary' => 'Rule set tervalidasi 100%',
            ]);
            CashTransaction::create([
                'work_log_id' => $wl3->id,
                'parent_id' => $p3->id,
                'tx_date' => $sToday,
                'tx_type' => 'NON_REIMBURSE',
                'item_label' => 'Sewa VPS cloud lab pengujian 1 bulan',
                'amount_total' => 95000,
                'notes' => 'Biaya riset pribadi',
            ]);

            NextPlan::create(['source_date' => $sYest, 'target_date' => $sToday, 'parent_id' => $p1->id, 'plan_text' => 'Finalisasi berita acara rekonsiliasi kas kecil dengan kasir utama', 'status' => 'PENDING']);
            NextPlan::create(['source_date' => $sToday, 'target_date' => $sTom, 'parent_id' => $p2->id, 'plan_text' => 'Uji restore database backup di server staging sebelum rilis akhir pekan', 'status' => 'PENDING']);
            NextPlan::create(['source_date' => $sToday, 'target_date' => $sTom, 'parent_id' => $p1->id, 'plan_text' => 'Tagih sisa pelunasan reimburse lisensi Rp 350.000 ke Finance', 'status' => 'PENDING']);
        });

        return response()->json(['ok' => true]);
    }

    public function clearAllData(): JsonResponse
    {
        DB::transaction(function () {
            DB::table('cash_transactions')->delete();
            DB::table('work_logs')->delete();
            DB::table('next_plans')->delete();
            DB::table('daily_reports')->delete();
            DB::table('work_parents')->delete();
        });

        return response()->json(['ok' => true]);
    }
}
