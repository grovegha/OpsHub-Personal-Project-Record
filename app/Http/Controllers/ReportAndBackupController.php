<?php

namespace App\Http\Controllers;

use App\Models\CashTransaction;
use App\Models\DailyReport;
use App\Models\Entity;
use App\Models\NextPlan;
use App\Models\User;
use App\Models\WorkLog;
use App\Models\WorkParent;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

class ReportAndBackupController extends Controller
{
    /**
     * @return array{0: array<int,int>, 1: bool, 2: int, 3: string}
     */
    private function resolveScope(Request $request): array
    {
        /** @var User $user */
        $user = Auth::user();

        if (!$user->isSuperadmin()) {
            $uid = (int) $user->id;
            return [[$uid], false, $uid, $user->name];
        }

        $targetId = (int) $request->query('target_user_id', 0);
        if ($targetId > 0) {
            $member = User::where('id', $targetId)->where('role', 'MEMBER')->first();
            if ($member) {
                return [[(int) $member->id], true, (int) $member->id, $member->name];
            }
        }

        $memberIds = User::where('role', 'MEMBER')
            ->orderBy('id')
            ->pluck('id')
            ->map(fn ($id) => (int) $id)
            ->all();

        return [!empty($memberIds) ? $memberIds : [-1], true, 0, 'Semua Anggota Divisi'];
    }

    private static function computeBounds(
        string $periodType,
        string $refDateStr,
        ?string $customStart = null,
        ?string $customEnd = null,
    ): array {
        if ($periodType === 'custom') {
            $today = Carbon::today()->toDateString();
            $s = ($customStart !== null && preg_match('/^\d{4}-\d{2}-\d{2}$/', $customStart)) ? $customStart : $today;
            $e = ($customEnd !== null && preg_match('/^\d{4}-\d{2}-\d{2}$/', $customEnd)) ? $customEnd : $s;
            if ($e < $s) {
                [$s, $e] = [$e, $s];
            }
            return [$s, $e, "Custom Report ({$s} s/d {$e})"];
        }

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

    /**
     * @return array<string, mixed>
     */
    public function buildPeriodReportData(Request $request): array
    {
        [$userIds, $isSuperadmin, $selectedUserId, $ownerLabel] = $this->resolveScope($request);

        $periodType = (string) $request->input('period_type', 'monthly');
        $refDate = (string) $request->input('ref_date', Carbon::today()->toDateString());
        $customStart = $request->input('start_date') ? (string) $request->input('start_date') : null;
        $customEnd = $request->input('end_date') ? (string) $request->input('end_date') : null;
        $entityId = (int) $request->input('entity_id', 0);

        [$startDate, $endDate, $periodTitle] = self::computeBounds($periodType, $refDate, $customStart, $customEnd);

        $logsQuery = WorkLog::with(['parent.entity', 'user:id,username,name'])
            ->whereIn('user_id', $userIds)
            ->whereBetween('report_date', [$startDate, $endDate])
            ->orderBy('report_date')
            ->orderBy('log_time');

        $cashQuery = CashTransaction::with(['parent.entity', 'user:id,username,name'])
            ->whereIn('user_id', $userIds)
            ->whereBetween('tx_date', [$startDate, $endDate])
            ->orderBy('tx_date')
            ->orderBy('id');

        $plansQuery = NextPlan::with(['parent.entity', 'user:id,username,name'])
            ->whereIn('user_id', $userIds)
            ->whereBetween('target_date', [$startDate, $endDate])
            ->orderBy('target_date');

        $fwdQuery = NextPlan::with(['parent.entity', 'user:id,username,name'])
            ->whereIn('user_id', $userIds)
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
        $cashParentsById = [];
        foreach ($cashRows as $cr) {
            if ($cr->parent !== null) {
                $cashParentsById[$cr->parent_id] = $cr->parent;
            }
            $refCode = null;
            if (!empty($cr->receipt_key)) {
                $refCode = sprintf('N-%02d', $refIndex++);
            }

            $rowArr = [
                'id' => $cr->id,
                'owner_name' => $cr->user?->name ?? 'Member',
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
                'parent_title' => $cr->parent?->title ?? '-',
                'role_tag' => $cr->parent?->role_tag ?? 'OPS',
                'entity_id' => $cr->parent?->entity?->id ?? 0,
                'entity_code' => $cr->parent?->entity?->code ?? '-',
                'entity_name' => $cr->parent?->entity?->name ?? '-',
                'entity_color' => $cr->parent?->entity?->color_hex ?? '#18181b',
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
            $ent = $lg->parent?->entity;
            if (!$ent) {
                continue;
            }
            $eId = $ent->id;
            $pId = $lg->parent_id;

            if (!isset($grouped[$eId])) {
                $grouped[$eId] = [
                    'entity_id' => $eId,
                    'owner_name' => $lg->user?->name ?? 'Member',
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
                    'owner_name' => $lg->user?->name ?? 'Member',
                    'report_date' => $dStr,
                    'log_time' => substr((string) $lg->log_time, 0, 5),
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
                'owner_name' => $lg->user?->name ?? 'Member',
                'report_date' => $dStr,
                'log_time' => substr((string) $lg->log_time, 0, 5),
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
            if ($eId <= 0) {
                continue;
            }
            $touchedParents[$pId] = true;

            if (!isset($grouped[$eId])) {
                $grouped[$eId] = [
                    'entity_id' => $eId,
                    'owner_name' => $fc['owner_name'],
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
                $pModel = $cashParentsById[$pId] ?? null;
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

        return [
            'ok' => true,
            'meta' => [
                'period_type' => $periodType,
                'period_title' => $periodTitle,
                'start_date' => $startDate,
                'end_date' => $endDate,
                'entity_id' => $entityId,
                'selected_user_id' => $selectedUserId,
                'owner_label' => $ownerLabel,
                'is_consolidated_division' => $isSuperadmin && $selectedUserId === 0,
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
            'all_cash_rows' => $formattedCash,
            'work_evidence_gallery' => $workEvidenceGallery,
            'receipt_gallery' => $receiptGallery,
            'forward_plans' => $forwardPlans->map(fn (NextPlan $fp) => [
                'owner_name' => $fp->user?->name ?? 'Member',
                'target_date' => $fp->target_date->format('Y-m-d'),
                'entity_code' => $fp->parent?->entity?->code ?? '-',
                'parent_title' => $fp->parent?->title ?? '-',
                'plan_text' => $fp->plan_text,
            ])->values(),
        ];
    }

    public function getPeriodReport(Request $request): JsonResponse
    {
        $data = $this->buildPeriodReportData($request);
        unset($data['all_cash_rows']);

        return response()->json($data);
    }

    private static function csvSafe(mixed $val): string
    {
        $str = (string) ($val ?? '');
        if ($str !== '' && preg_match('/^[=+\-@\t\r]/', $str)) {
            return "'" . $str;
        }

        return $str;
    }

    private function buildCsvResponse(array $headers, iterable $rows, string $filename): Response
    {
        $stream = fopen('php://temp', 'r+');
        fwrite($stream, "\xEF\xBB\xBF");
        fputcsv($stream, $headers);
        foreach ($rows as $row) {
            fputcsv($stream, $row);
        }
        rewind($stream);
        $csv = (string) stream_get_contents($stream);
        fclose($stream);

        return response($csv, 200, [
            'Content-Type' => 'text/csv; charset=utf-8',
            'Content-Disposition' => 'attachment; filename="' . $filename . '"',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }

    public function exportCashflowCsv(Request $request): Response
    {
        [$userIds, , , $ownerLabel] = $this->resolveScope($request);
        $filters = $request->validate([
            'date_from' => ['nullable', 'date_format:Y-m-d'],
            'date_to' => ['nullable', 'date_format:Y-m-d'],
            'search' => ['nullable', 'string', 'max:100'],
        ]);

        $entityId = (int) $request->query('entity_id', 0);
        $statusFilter = (string) $request->query('status', 'ALL');

        $query = CashTransaction::with(['parent.entity', 'user:id,username,name'])
            ->whereIn('user_id', $userIds)
            ->orderByDesc('tx_date')
            ->orderByDesc('id');

        if ($entityId > 0) {
            $query->whereHas('parent', fn ($q) => $q->where('entity_id', $entityId));
        }
        if (isset($filters['date_from'])) {
            $query->where('tx_date', '>=', $filters['date_from']);
        }
        if (isset($filters['date_to'])) {
            $query->where('tx_date', '<=', $filters['date_to']);
        }
        if (filled($filters['search'] ?? null)) {
            $term = '%' . strtr(mb_strtolower($filters['search']), ['!' => '!!', '%' => '!%', '_' => '!_']) . '%';
            $query->where(function ($match) use ($term) {
                $match->whereRaw("LOWER(item_label) LIKE ? ESCAPE '!'", [$term])
                    ->orWhereRaw("LOWER(notes) LIKE ? ESCAPE '!'", [$term])
                    ->orWhereHas('parent', fn ($parent) => $parent->whereRaw("LOWER(title) LIKE ? ESCAPE '!'", [$term]));
            });
        }
        if ($statusFilter !== 'ALL') {
            $query->withLedgerStatus($statusFilter);
        }

        $rows = [];
        foreach ($query->get() as $ct) {
            $rows[] = [
                $ct->tx_date->format('Y-m-d'),
                self::csvSafe($ct->user?->name ?? 'Member'),
                self::csvSafe($ct->parent?->entity?->code ?? '-'),
                self::csvSafe($ct->parent?->title ?? '-'),
                $ct->tx_type,
                $ct->reimburse_status,
                self::csvSafe($ct->item_label),
                number_format((float) $ct->amount_total, 2, '.', ''),
                number_format((float) $ct->amount_reimbursed, 2, '.', ''),
                number_format($ct->outstanding, 2, '.', ''),
                $ct->reimbursed_date?->format('Y-m-d') ?? '',
                self::csvSafe($ct->notes ?? ''),
                self::csvSafe($ct->receipt_key ?? ''),
            ];
        }

        $slug = Str::slug($ownerLabel ?: 'opshub', '_');
        $filename = 'opshub_cashflow_' . $slug . '_' . now()->format('Ymd_His') . '.csv';

        return $this->buildCsvResponse(
            ['Tanggal', 'Anggota', 'Entitas', 'Proyek / Rutinitas', 'Jenis Kas', 'Status', 'Keterangan', 'Total', 'Sudah Cair', 'Sisa Piutang', 'Tanggal Cair', 'Catatan', 'Berkas Nota'],
            $rows,
            $filename,
        );
    }

    public function exportPeriodCsv(Request $request): Response
    {
        $report = $this->buildPeriodReportData($request);
        $claimOnly = filter_var($request->query('claim_only', false), FILTER_VALIDATE_BOOLEAN);
        $source = $claimOnly ? $report['outstanding_reimbursements'] : $report['all_cash_rows'];

        $rows = [];
        foreach ($source as $item) {
            $rows[] = [
                $item['tx_date'],
                self::csvSafe($item['receipt_ref'] ?? '-'),
                self::csvSafe($item['owner_name'] ?? 'Member'),
                self::csvSafe($item['entity_code'] ?? '-'),
                self::csvSafe($item['parent_title'] ?? '-'),
                $item['tx_type'],
                $item['reimburse_status'],
                self::csvSafe($item['item_label'] ?? ''),
                number_format((float) $item['amount_total'], 2, '.', ''),
                number_format((float) $item['amount_reimbursed'], 2, '.', ''),
                number_format((float) $item['outstanding'], 2, '.', ''),
                (int) ($item['age_days'] ?? 0),
                self::csvSafe($item['notes'] ?? ''),
            ];
        }

        $prefix = $claimOnly ? 'opshub_klaim_reimburse_' : 'opshub_kas_periode_';
        $range = $report['meta']['start_date'] . '_sd_' . $report['meta']['end_date'];

        return $this->buildCsvResponse(
            ['Tanggal', 'Ref Nota', 'Anggota', 'Entitas', 'Proyek / Rutinitas', 'Jenis Kas', 'Status', 'Keterangan', 'Total', 'Sudah Cair', 'Sisa Tagihan', 'Umur (Hari)', 'Catatan'],
            $rows,
            $prefix . $range . '.csv',
        );
    }

    public function uploadReceipt(Request $request): JsonResponse
    {
        /** @var User $user */
        $user = Auth::user();
        if ($user->isSuperadmin()) {
            return response()->json([
                'ok' => false,
                'error' => 'Mode Superadmin bersifat Read-Only dan tidak dapat mengunggah berkas.',
            ], 403);
        }

        $request->validate([
            'file' => ['required', 'file', 'mimes:jpg,jpeg,png,webp,pdf', 'max:5120'],
        ]);

        $file = $request->file('file');
        $ext = strtolower($file->guessExtension() ?: $file->getClientOriginalExtension());
        if ($ext === 'jpeg') {
            $ext = 'jpg';
        }

        $safeName = 'u' . $user->id . '_' . now()->format('Ymd_His') . '_' . Str::lower(Str::random(12)) . '.' . $ext;
        Storage::disk('local')->putFileAs('receipts', $file, $safeName);

        return response()->json([
            'ok' => true,
            'receipt_key' => $safeName,
            'stored_bytes' => $file->getSize(),
        ]);
    }

    public static function sanitizeReceiptKey(?string $rawKey): ?string
    {
        if ($rawKey === null || trim($rawKey) === '') {
            return null;
        }

        $clean = basename(trim($rawKey));
        if (str_contains($clean, '..') || !preg_match('/^[a-zA-Z0-9_.-]+\.(jpg|png|webp|pdf)$/i', $clean)) {
            return null;
        }

        return $clean;
    }

    public static function userOwnsReceiptKey(int $userId, string $cleanKey): bool
    {
        if (preg_match('/^u(\d+)_/', $cleanKey, $m)) {
            return (int) $m[1] === $userId;
        }

        $ownsCash = CashTransaction::where('user_id', $userId)
            ->where('receipt_key', $cleanKey)
            ->exists();
        if ($ownsCash) {
            return true;
        }

        return WorkLog::where('user_id', $userId)
            ->where('attachments_json', 'like', '%' . $cleanKey . '%')
            ->get(['attachments_json'])
            ->contains(fn (WorkLog $wl) => collect($wl->attachments_json ?? [])->contains(
                fn ($att) => is_array($att) && ($att['file_key'] ?? null) === $cleanKey
            ));
    }

    public function streamReceipt(string $filename): Response
    {
        $clean = self::sanitizeReceiptKey($filename);
        if ($clean === null) {
            abort(400, 'Invalid receipt identifier.');
        }

        /** @var User $viewer */
        $viewer = Auth::user();
        if (!$viewer->isSuperadmin() && !self::userOwnsReceiptKey((int) $viewer->id, $clean)) {
            abort(403, 'Akses berkas ditolak.');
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

    /**
     * @param  array<int, int>  $userIds
     * @return array<string, mixed>
     */
    private function buildBackupPayload(array $userIds, bool $isSuperadmin, int $selectedUserId, string $ownerLabel): array
    {
        return [
            'exported_at' => now()->toIso8601String(),
            'app' => 'OpsHub Laravel Edition',
            'version' => (string) config('app.version', '3.6.0'),
            'scope' => $isSuperadmin && $selectedUserId === 0 ? 'FULL_DIVISION' : 'SINGLE_USER',
            'owner_label' => $ownerLabel,
            'data' => [
                'entities' => Entity::whereIn('user_id', $userIds)->orderBy('id')->get()->toArray(),
                'work_parents' => WorkParent::whereIn('user_id', $userIds)->orderBy('id')->get()->toArray(),
                'daily_reports' => DailyReport::whereIn('user_id', $userIds)->orderBy('id')->get()->map(fn ($r) => [
                    'id' => $r->id,
                    'user_id' => $r->user_id,
                    'report_date' => $r->report_date->format('Y-m-d'),
                    'report_time' => $r->report_time,
                    'general_note' => $r->general_note,
                    'created_at' => $r->created_at?->toDateTimeString(),
                    'updated_at' => $r->updated_at?->toDateTimeString(),
                ])->toArray(),
                'next_plans' => NextPlan::whereIn('user_id', $userIds)->orderBy('id')->get()->map(fn ($p) => [
                    'id' => $p->id,
                    'user_id' => $p->user_id,
                    'source_date' => $p->source_date->format('Y-m-d'),
                    'target_date' => $p->target_date->format('Y-m-d'),
                    'parent_id' => $p->parent_id,
                    'plan_text' => $p->plan_text,
                    'status' => $p->status,
                    'completed_log_id' => $p->completed_log_id,
                    'created_at' => $p->created_at?->toDateTimeString(),
                    'updated_at' => $p->updated_at?->toDateTimeString(),
                ])->toArray(),
                'work_logs' => WorkLog::whereIn('user_id', $userIds)->orderBy('id')->get()->map(fn ($w) => [
                    'id' => $w->id,
                    'user_id' => $w->user_id,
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
                'cash_transactions' => CashTransaction::whereIn('user_id', $userIds)->orderBy('id')->get()->map(fn ($c) => [
                    'id' => $c->id,
                    'user_id' => $c->user_id,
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
    }

    public function exportBackup(Request $request): Response
    {
        [$userIds, $isSuperadmin, $selectedUserId, $ownerLabel] = $this->resolveScope($request);
        $dump = $this->buildBackupPayload($userIds, $isSuperadmin, $selectedUserId, $ownerLabel);

        $slug = Str::slug($ownerLabel ?: 'opshub', '_');
        $filename = 'opshub_backup_' . $slug . '_' . now()->format('Ymd_His') . '.json';
        $json = json_encode($dump, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

        return response($json, 200, [
            'Content-Type' => 'application/json; charset=utf-8',
            'Content-Disposition' => 'attachment; filename="' . $filename . '"',
        ]);
    }

    public function exportBackupZip(Request $request): Response
    {
        if (!class_exists(\ZipArchive::class)) {
            return response()->json([
                'ok' => false,
                'error' => 'Ekstensi PHP ZipArchive tidak tersedia pada server ini.',
            ], 501);
        }

        [$userIds, $isSuperadmin, $selectedUserId, $ownerLabel] = $this->resolveScope($request);
        $dump = $this->buildBackupPayload($userIds, $isSuperadmin, $selectedUserId, $ownerLabel);

        $referencedKeys = [];
        foreach ($dump['data']['cash_transactions'] as $ct) {
            $k = self::sanitizeReceiptKey($ct['receipt_key'] ?? null);
            if ($k !== null) {
                $referencedKeys[$k] = true;
            }
        }
        foreach ($dump['data']['work_logs'] as $wl) {
            $atts = is_array($wl['attachments_json'] ?? null) ? $wl['attachments_json'] : [];
            foreach ($atts as $att) {
                if (!is_array($att)) {
                    continue;
                }
                $k = self::sanitizeReceiptKey($att['file_key'] ?? null);
                if ($k !== null) {
                    $referencedKeys[$k] = true;
                }
            }
        }

        $tmpDir = storage_path('framework/cache');
        if (!is_dir($tmpDir)) {
            @mkdir($tmpDir, 0755, true);
        }
        $tmpPath = $tmpDir . DIRECTORY_SEPARATOR . 'opshub_zip_' . Str::random(16) . '.zip';

        $zip = new \ZipArchive();
        if ($zip->open($tmpPath, \ZipArchive::CREATE | \ZipArchive::OVERWRITE) !== true) {
            return response()->json(['ok' => false, 'error' => 'Gagal membuat arsip backup ZIP.'], 500);
        }

        $disk = Storage::disk('local');
        $includedFiles = 0;
        try {
            $json = json_encode($dump, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
            $zip->addFromString('backup.json', (string) $json);

            foreach (array_keys($referencedKeys) as $key) {
                $relPath = 'receipts/' . $key;
                if ($disk->exists($relPath)) {
                    $zip->addFromString('receipts/' . $key, $disk->get($relPath));
                    $includedFiles++;
                }
            }
            $zip->addFromString('manifest.json', (string) json_encode([
                'app' => 'OpsHub Laravel Edition',
                'version' => $dump['version'],
                'exported_at' => $dump['exported_at'],
                'receipt_files' => $includedFiles,
            ], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
        } finally {
            $zip->close();
        }

        $slug = Str::slug($ownerLabel ?: 'opshub', '_');
        $filename = 'opshub_full_backup_' . $slug . '_' . now()->format('Ymd_His') . '.zip';

        return response()->download($tmpPath, $filename, [
            'Content-Type' => 'application/zip',
            'X-Content-Type-Options' => 'nosniff',
        ])->deleteFileAfterSend(true);
    }

    private static function remapKeyForUser(string $cleanKey, int $targetUserId): string
    {
        if (preg_match('/^u\d+_(.+)$/', $cleanKey, $m)) {
            return 'u' . $targetUserId . '_' . $m[1];
        }

        return 'u' . $targetUserId . '_' . $cleanKey;
    }

    public function importBackup(Request $request): JsonResponse
    {
        /** @var User $actor */
        $actor = Auth::user();
        if (!$actor->isSuperadmin()) {
            return response()->json([
                'ok' => false,
                'error' => 'Fitur Restore Backup dikunci khusus untuk akun Superadmin demi melindungi data divisi.',
            ], 403);
        }

        $request->validate([
            'file' => ['required', 'file', 'max:51200'],
            'target_user_id' => ['nullable', 'integer'],
        ]);

        $uploadedFile = $request->file('file');
        $realPath = $uploadedFile->getRealPath();
        $ext = strtolower((string) $uploadedFile->getClientOriginalExtension());
        $zipReceipts = [];
        $raw = null;

        if ($ext === 'zip' || (class_exists(\ZipArchive::class) && str_starts_with((string) file_get_contents($realPath, false, null, 0, 4), "PK\x03\x04"))) {
            if (!class_exists(\ZipArchive::class)) {
                return response()->json(['ok' => false, 'error' => 'Ekstensi PHP ZipArchive tidak tersedia untuk membaca file ZIP.'], 501);
            }
            $zip = new \ZipArchive();
            if ($zip->open($realPath) !== true) {
                return response()->json(['ok' => false, 'error' => 'Arsip ZIP backup tidak dapat dibuka atau rusak.'], 422);
            }
            try {
                $raw = $zip->getFromName('backup.json');
                if ($raw === false) {
                    return response()->json(['ok' => false, 'error' => 'Arsip ZIP tidak berisi file backup.json.'], 422);
                }
                for ($i = 0; $i < $zip->numFiles; $i++) {
                    $entryName = (string) $zip->getNameIndex($i);
                    if (!str_starts_with($entryName, 'receipts/') || str_ends_with($entryName, '/')) {
                        continue;
                    }
                    $cleanKey = self::sanitizeReceiptKey(substr($entryName, strlen('receipts/')));
                    if ($cleanKey === null) {
                        continue;
                    }
                    $stat = $zip->statIndex($i);
                    if ($stat !== false && ($stat['size'] ?? 0) > 5 * 1024 * 1024) {
                        continue;
                    }
                    $bytes = $zip->getFromIndex($i);
                    if (is_string($bytes) && $bytes !== '') {
                        $zipReceipts[$cleanKey] = $bytes;
                    }
                }
            } finally {
                $zip->close();
            }
        } else {
            $raw = file_get_contents($realPath);
        }

        $decoded = json_decode((string) $raw, true);

        if (!is_array($decoded) || !isset($decoded['data']) || !is_array($decoded['data'])) {
            return response()->json(['ok' => false, 'error' => 'Format file backup JSON/ZIP tidak valid.'], 422);
        }

        $d = $decoded['data'];
        $requiredTables = ['entities', 'work_parents', 'daily_reports', 'next_plans', 'work_logs', 'cash_transactions'];
        foreach ($requiredTables as $tbl) {
            if (!isset($d[$tbl]) || !is_array($d[$tbl])) {
                return response()->json(['ok' => false, 'error' => "Tabel '{$tbl}' tidak ditemukan di dalam file backup."], 422);
            }
        }

        $targetUserId = (int) $request->input('target_user_id', 0);
        $fallbackUserId = (int) (User::where('role', 'MEMBER')->orderBy('id')->value('id') ?? $actor->id);
        $validMemberIds = User::where('role', 'MEMBER')->pluck('id')->map(fn ($id) => (int) $id)->all();

        // Mode A: Restore into one specific member's silo safely with auto ID + receipt prefix remapping
        if ($targetUserId > 0) {
            if (!in_array($targetUserId, $validMemberIds, true)) {
                return response()->json(['ok' => false, 'error' => 'Target user anggota tidak valid.'], 422);
            }

            $receiptRemap = [];
            $remapKey = function (?string $orig) use ($targetUserId, &$receiptRemap): ?string {
                $clean = self::sanitizeReceiptKey($orig);
                if ($clean === null) {
                    return null;
                }
                $dest = self::remapKeyForUser($clean, $targetUserId);
                $receiptRemap[$clean] = $dest;

                return $dest;
            };

            $counts = DB::transaction(function () use ($d, $targetUserId, $remapKey) {
                DB::table('cash_transactions')->where('user_id', $targetUserId)->delete();
                DB::table('work_logs')->where('user_id', $targetUserId)->delete();
                DB::table('next_plans')->where('user_id', $targetUserId)->delete();
                DB::table('daily_reports')->where('user_id', $targetUserId)->delete();
                DB::table('work_parents')->where('user_id', $targetUserId)->delete();
                DB::table('entities')->where('user_id', $targetUserId)->delete();

                $now = now()->toDateTimeString();
                $entMap = [];
                $parentMap = [];
                $reportMap = [];
                $planMap = [];
                $logMap = [];

                foreach ($d['entities'] as $row) {
                    $newId = DB::table('entities')->insertGetId([
                        'user_id' => $targetUserId,
                        'code' => (string) $row['code'],
                        'name' => (string) $row['name'],
                        'entity_type' => (string) ($row['entity_type'] ?? 'CORPORATE'),
                        'color_hex' => (string) ($row['color_hex'] ?? '#18181b'),
                        'is_active' => (bool) ($row['is_active'] ?? true),
                        'created_at' => $row['created_at'] ?? $now,
                        'updated_at' => $row['updated_at'] ?? $now,
                    ]);
                    $entMap[(int) $row['id']] = $newId;
                }

                foreach ($d['work_parents'] as $row) {
                    $mappedEnt = $entMap[(int) $row['entity_id']] ?? reset($entMap);
                    if (!$mappedEnt) {
                        continue;
                    }
                    $newId = DB::table('work_parents')->insertGetId([
                        'user_id' => $targetUserId,
                        'entity_id' => $mappedEnt,
                        'title' => (string) $row['title'],
                        'role_tag' => (string) ($row['role_tag'] ?? 'OPS'),
                        'tracking_mode' => (string) ($row['tracking_mode'] ?? 'PROJECT'),
                        'progress_pct' => (int) ($row['progress_pct'] ?? 0),
                        'description' => $row['description'] ?? null,
                        'status' => (string) ($row['status'] ?? 'ACTIVE'),
                        'created_at' => $row['created_at'] ?? $now,
                        'updated_at' => $row['updated_at'] ?? $now,
                    ]);
                    $parentMap[(int) $row['id']] = $newId;
                }

                foreach ($d['daily_reports'] as $row) {
                    $newId = DB::table('daily_reports')->insertGetId([
                        'user_id' => $targetUserId,
                        'report_date' => substr((string) $row['report_date'], 0, 10),
                        'report_time' => (string) ($row['report_time'] ?? '17:00'),
                        'general_note' => $row['general_note'] ?? null,
                        'created_at' => $row['created_at'] ?? $now,
                        'updated_at' => $row['updated_at'] ?? $now,
                    ]);
                    $reportMap[(int) $row['id']] = $newId;
                }

                $pendingCompletedLogMap = [];
                foreach ($d['next_plans'] as $row) {
                    $mappedParent = $parentMap[(int) $row['parent_id']] ?? null;
                    if (!$mappedParent) {
                        continue;
                    }
                    $newId = DB::table('next_plans')->insertGetId([
                        'user_id' => $targetUserId,
                        'source_date' => substr((string) $row['source_date'], 0, 10),
                        'target_date' => substr((string) $row['target_date'], 0, 10),
                        'parent_id' => $mappedParent,
                        'plan_text' => (string) $row['plan_text'],
                        'status' => (string) ($row['status'] ?? 'PENDING'),
                        'completed_log_id' => null,
                        'created_at' => $row['created_at'] ?? $now,
                        'updated_at' => $row['updated_at'] ?? $now,
                    ]);
                    $planMap[(int) $row['id']] = $newId;
                    if (!empty($row['completed_log_id'])) {
                        $pendingCompletedLogMap[$newId] = (int) $row['completed_log_id'];
                    }
                }

                foreach ($d['work_logs'] as $row) {
                    $mappedReport = $reportMap[(int) $row['daily_report_id']] ?? null;
                    $mappedParent = $parentMap[(int) $row['parent_id']] ?? null;
                    if (!$mappedReport || !$mappedParent) {
                        continue;
                    }

                    $rawAtts = $row['attachments_json'] ?? null;
                    if (is_string($rawAtts)) {
                        $rawAtts = json_decode($rawAtts, true);
                    }
                    $remappedAtts = null;
                    if (is_array($rawAtts) && !empty($rawAtts)) {
                        $remappedAtts = [];
                        foreach ($rawAtts as $att) {
                            if (!is_array($att) || empty($att['file_key'])) {
                                continue;
                            }
                            $destKey = $remapKey((string) $att['file_key']);
                            if ($destKey !== null) {
                                $att['file_key'] = $destKey;
                                $remappedAtts[] = $att;
                            }
                        }
                    }

                    $newId = DB::table('work_logs')->insertGetId([
                        'user_id' => $targetUserId,
                        'daily_report_id' => $mappedReport,
                        'report_date' => substr((string) $row['report_date'], 0, 10),
                        'log_time' => (string) ($row['log_time'] ?? '09:00'),
                        'parent_id' => $mappedParent,
                        'work_description' => (string) $row['work_description'],
                        'output_summary' => $row['output_summary'] ?? null,
                        'progress_before' => isset($row['progress_before']) && $row['progress_before'] !== null ? (int) $row['progress_before'] : null,
                        'progress_after' => isset($row['progress_after']) && $row['progress_after'] !== null ? (int) $row['progress_after'] : null,
                        'attachments_json' => !empty($remappedAtts)
                            ? json_encode($remappedAtts, JSON_UNESCAPED_UNICODE)
                            : null,
                        'external_link' => $row['external_link'] ?? null,
                        'from_plan_id' => !empty($row['from_plan_id']) ? ($planMap[(int) $row['from_plan_id']] ?? null) : null,
                        'created_at' => $row['created_at'] ?? $now,
                        'updated_at' => $row['updated_at'] ?? $now,
                    ]);
                    $logMap[(int) $row['id']] = $newId;
                }

                foreach ($pendingCompletedLogMap as $newPlanId => $oldLogId) {
                    if (isset($logMap[$oldLogId])) {
                        DB::table('next_plans')
                            ->where('id', $newPlanId)
                            ->update(['completed_log_id' => $logMap[$oldLogId]]);
                    }
                }

                foreach ($d['cash_transactions'] as $row) {
                    $mappedParent = $parentMap[(int) $row['parent_id']] ?? null;
                    if (!$mappedParent) {
                        continue;
                    }
                    $remappedReceipt = !empty($row['receipt_key']) ? $remapKey((string) $row['receipt_key']) : null;
                    DB::table('cash_transactions')->insert([
                        'user_id' => $targetUserId,
                        'work_log_id' => !empty($row['work_log_id']) ? ($logMap[(int) $row['work_log_id']] ?? null) : null,
                        'parent_id' => $mappedParent,
                        'tx_date' => substr((string) $row['tx_date'], 0, 10),
                        'tx_type' => (string) ($row['tx_type'] ?? 'REIMBURSE'),
                        'item_label' => (string) $row['item_label'],
                        'amount_total' => (float) ($row['amount_total'] ?? 0),
                        'amount_reimbursed' => (float) ($row['amount_reimbursed'] ?? 0),
                        'reimbursed_date' => !empty($row['reimbursed_date']) ? substr((string) $row['reimbursed_date'], 0, 10) : null,
                        'receipt_key' => $remappedReceipt,
                        'notes' => $row['notes'] ?? null,
                        'created_at' => $row['created_at'] ?? $now,
                        'updated_at' => $row['updated_at'] ?? $now,
                    ]);
                }

                return [
                    'entities' => count($entMap),
                    'parents' => count($parentMap),
                    'logs' => count($logMap),
                    'cash' => count($d['cash_transactions']),
                ];
            });

            $restoredFiles = 0;
            $disk = Storage::disk('local');
            foreach ($zipReceipts as $origKey => $bytes) {
                $destKey = $receiptRemap[$origKey] ?? self::remapKeyForUser($origKey, $targetUserId);
                $disk->put('receipts/' . $destKey, $bytes);
                $restoredFiles++;
            }
            $counts['receipt_files'] = $restoredFiles;

            return response()->json(['ok' => true, 'restored' => $counts]);
        }

        // Mode B: Full Division Restore
        $resolveUid = function (array $row) use ($validMemberIds, $fallbackUserId): int {
            $uid = isset($row['user_id']) ? (int) $row['user_id'] : 0;
            return in_array($uid, $validMemberIds, true) ? $uid : $fallbackUserId;
        };

        $counts = DB::transaction(function () use ($d, $resolveUid) {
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
                    'user_id' => $resolveUid($row),
                    'code' => (string) $row['code'],
                    'name' => (string) $row['name'],
                    'entity_type' => (string) ($row['entity_type'] ?? 'CORPORATE'),
                    'color_hex' => (string) ($row['color_hex'] ?? '#18181b'),
                    'is_active' => (bool) ($row['is_active'] ?? true),
                    'created_at' => $row['created_at'] ?? $now,
                    'updated_at' => $row['updated_at'] ?? $now,
                ]);
            }

            foreach ($d['work_parents'] as $row) {
                DB::table('work_parents')->insert([
                    'id' => (int) $row['id'],
                    'user_id' => $resolveUid($row),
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
                    'user_id' => $resolveUid($row),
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
                    'user_id' => $resolveUid($row),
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
                    'user_id' => $resolveUid($row),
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
                    'user_id' => $resolveUid($row),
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

        $restoredFiles = 0;
        $disk = Storage::disk('local');
        foreach ($zipReceipts as $cleanKey => $bytes) {
            $disk->put('receipts/' . $cleanKey, $bytes);
            $restoredFiles++;
        }
        $counts['receipt_files'] = $restoredFiles;

        return response()->json([
            'ok' => true,
            'restored' => $counts,
        ]);
    }

    /**
     * @return array<string, mixed>
     */
    private function scanOrphanReceipts(int $minAgeHours): array
    {
        $referenced = [];
        foreach (CashTransaction::whereNotNull('receipt_key')->pluck('receipt_key') as $rk) {
            $clean = self::sanitizeReceiptKey((string) $rk);
            if ($clean !== null) {
                $referenced[$clean] = true;
            }
        }
        foreach (WorkLog::whereNotNull('attachments_json')->get(['attachments_json']) as $wl) {
            $atts = is_array($wl->attachments_json) ? $wl->attachments_json : [];
            foreach ($atts as $att) {
                if (!is_array($att) || empty($att['file_key'])) {
                    continue;
                }
                $clean = self::sanitizeReceiptKey((string) $att['file_key']);
                if ($clean !== null) {
                    $referenced[$clean] = true;
                }
            }
        }

        $disk = Storage::disk('local');
        $cutoff = now()->subHours($minAgeHours)->getTimestamp();
        $totalFiles = 0;
        $totalBytes = 0;
        $orphanCount = 0;
        $orphanBytes = 0;
        $eligiblePaths = [];
        $eligibleBytes = 0;

        foreach ($disk->files('receipts') as $relPath) {
            $name = basename($relPath);
            if ($name === '.gitignore' || str_starts_with($name, '.')) {
                continue;
            }
            $size = (int) $disk->size($relPath);
            $mtime = (int) $disk->lastModified($relPath);
            $totalFiles++;
            $totalBytes += $size;

            if (!isset($referenced[$name])) {
                $orphanCount++;
                $orphanBytes += $size;
                if ($minAgeHours === 0 || $mtime <= $cutoff) {
                    $eligiblePaths[] = $relPath;
                    $eligibleBytes += $size;
                }
            }
        }

        return [
            'min_age_hours' => $minAgeHours,
            'total_files' => $totalFiles,
            'total_bytes' => $totalBytes,
            'referenced_files' => count($referenced),
            'orphan_count' => $orphanCount,
            'orphan_bytes' => $orphanBytes,
            'eligible_count' => count($eligiblePaths),
            'eligible_bytes' => $eligibleBytes,
            'eligible_paths' => $eligiblePaths,
        ];
    }

    public function auditOrphanReceipts(Request $request): JsonResponse
    {
        /** @var User $actor */
        $actor = Auth::user();
        if (!$actor->isSuperadmin()) {
            return response()->json(['ok' => false, 'error' => 'Akses khusus Superadmin.'], 403);
        }

        $minAgeHours = max(0, min(720, (int) $request->query('min_age_hours', 24)));
        $scan = $this->scanOrphanReceipts($minAgeHours);
        unset($scan['eligible_paths']);

        return response()->json(['ok' => true] + $scan);
    }

    public function sweepOrphanReceipts(Request $request): JsonResponse
    {
        /** @var User $actor */
        $actor = Auth::user();
        if (!$actor->isSuperadmin()) {
            return response()->json(['ok' => false, 'error' => 'Akses khusus Superadmin.'], 403);
        }

        $data = $request->validate([
            'min_age_hours' => ['nullable', 'integer', 'min:0', 'max:720'],
        ]);
        $minAgeHours = (int) ($data['min_age_hours'] ?? 24);
        $scan = $this->scanOrphanReceipts($minAgeHours);
        $disk = Storage::disk('local');

        $deleted = 0;
        $freed = 0;
        foreach ($scan['eligible_paths'] as $path) {
            $sz = $disk->exists($path) ? (int) $disk->size($path) : 0;
            if ($disk->delete($path)) {
                $deleted++;
                $freed += $sz;
            }
        }

        return response()->json([
            'ok' => true,
            'deleted_count' => $deleted,
            'freed_bytes' => $freed,
            'remaining_orphans' => max(0, $scan['orphan_count'] - $deleted),
        ]);
    }

    public function clearAllData(Request $request): JsonResponse
    {
        /** @var User $actor */
        $actor = Auth::user();
        if (!$actor->isSuperadmin()) {
            return response()->json([
                'ok' => false,
                'error' => 'Reset transaksi hanya diizinkan melalui akun Superadmin.',
            ], 403);
        }

        $targetUserId = (int) $request->input('target_user_id', 0);

        DB::transaction(function () use ($targetUserId) {
            $apply = function ($q) use ($targetUserId) {
                if ($targetUserId > 0) {
                    $q->where('user_id', $targetUserId);
                }
                return $q;
            };

            $apply(DB::table('cash_transactions'))->delete();
            $apply(DB::table('work_logs'))->delete();
            $apply(DB::table('next_plans'))->delete();
            $apply(DB::table('daily_reports'))->delete();
            $apply(DB::table('work_parents'))->delete();
        });

        return response()->json(['ok' => true]);
    }
}
