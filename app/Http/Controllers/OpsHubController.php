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
use Illuminate\Validation\Rule;

class OpsHubController extends Controller
{
    private function requireMemberUserId(): int
    {
        /** @var User $user */
        $user = Auth::user();
        if ($user->isSuperadmin()) {
            abort(response()->json([
                'ok' => false,
                'error' => 'Akun Superadmin bersifat Read-Only dan tidak dapat menulis atau mengubah laporan operasional.',
            ], 403));
        }

        return (int) $user->id;
    }

    /**
     * @return array{0: array<int,int>, 1: bool, 2: int}
     */
    private function resolveScope(Request $request): array
    {
        /** @var User $user */
        $user = Auth::user();

        if (!$user->isSuperadmin()) {
            $uid = (int) $user->id;
            return [[$uid], false, $uid];
        }

        $targetId = (int) $request->query('target_user_id', 0);
        if ($targetId > 0) {
            $exists = User::where('id', $targetId)->where('role', 'MEMBER')->exists();
            if ($exists) {
                return [[$targetId], true, $targetId];
            }
        }

        $memberIds = User::where('role', 'MEMBER')
            ->orderBy('id')
            ->pluck('id')
            ->map(fn ($id) => (int) $id)
            ->all();

        return [!empty($memberIds) ? $memberIds : [-1], true, 0];
    }

    public function bootstrap(Request $request): JsonResponse
    {
        /** @var User $actor */
        $actor = Auth::user();
        [$userIds, $isSuperadmin, $selectedUserId] = $this->resolveScope($request);

        // Ensure current member always has starter entities if somehow empty
        if (!$isSuperadmin) {
            AuthController::seedDefaultEntitiesForUser((int) $actor->id);
        }

        $today = Carbon::today()->toDateString();
        $monthStart = Carbon::today()->startOfMonth()->toDateString();
        $monthEnd = Carbon::today()->endOfMonth()->toDateString();

        $entities = Entity::with('user:id,username,name')
            ->whereIn('user_id', $userIds)
            ->withCount('parents as parent_count')
            ->orderByDesc('is_active')
            ->orderBy('id')
            ->get()
            ->map(fn (Entity $e) => [
                'id' => $e->id,
                'user_id' => $e->user_id,
                'owner_name' => $e->user?->name ?? 'Member',
                'code' => $e->code,
                'name' => $e->name,
                'entity_type' => $e->entity_type,
                'color_hex' => $e->color_hex,
                'is_active' => (bool) $e->is_active,
                'parent_count' => (int) $e->parent_count,
            ]);

        $parents = WorkParent::with(['entity', 'user:id,username,name'])
            ->whereIn('user_id', $userIds)
            ->withCount('logs as log_count')
            ->orderByRaw("CASE WHEN status = 'ACTIVE' THEN 0 ELSE 1 END")
            ->orderByDesc('updated_at')
            ->orderByDesc('id')
            ->get();

        $cashAgg = CashTransaction::whereIn('user_id', $userIds)
            ->selectRaw("
                parent_id,
                SUM(CASE WHEN tx_type = 'ADVANCE_IN' THEN amount_total ELSE 0 END) as advance_in,
                SUM(CASE WHEN tx_type = 'ADVANCE_OUT' THEN amount_total ELSE 0 END) as advance_out,
                SUM(CASE WHEN tx_type = 'REIMBURSE' AND amount_total > amount_reimbursed THEN (amount_total - amount_reimbursed) ELSE 0 END) as unpaid_reimburse
            ")
            ->groupBy('parent_id')
            ->get()
            ->keyBy('parent_id');

        $formattedParents = $parents->map(function (WorkParent $p) use ($cashAgg) {
            $agg = $cashAgg->get($p->id);
            $advIn = (float) ($agg->advance_in ?? 0);
            $advOut = (float) ($agg->advance_out ?? 0);
            $unpaid = (float) ($agg->unpaid_reimburse ?? 0);

            return [
                'id' => $p->id,
                'user_id' => $p->user_id,
                'owner_name' => $p->user?->name ?? 'Member',
                'entity_id' => $p->entity_id,
                'title' => $p->title,
                'role_tag' => $p->role_tag,
                'tracking_mode' => $p->tracking_mode ?: 'PROJECT',
                'progress_pct' => (int) ($p->progress_pct ?? 0),
                'description' => $p->description,
                'status' => $p->status,
                'entity_code' => $p->entity?->code ?? '-',
                'entity_name' => $p->entity?->name ?? '-',
                'entity_color' => $p->entity?->color_hex ?? '#18181b',
                'log_count' => (int) $p->log_count,
                'advance_in' => $advIn,
                'advance_out' => $advOut,
                'advance_balance' => $advIn - $advOut,
                'unpaid_reimburse' => $unpaid,
                'updated_at_str' => $p->updated_at?->format('Y-m-d H:i'),
            ];
        })->values();

        $unpaidQuery = CashTransaction::whereIn('user_id', $userIds)
            ->where('tx_type', 'REIMBURSE')
            ->whereColumn('amount_total', '>', 'amount_reimbursed');

        $unpaidTotal = (float) (clone $unpaidQuery)->selectRaw('COALESCE(SUM(amount_total - amount_reimbursed), 0) as s')->value('s');
        $unpaidCount = (int) (clone $unpaidQuery)->count();

        $advInTotal = (float) CashTransaction::whereIn('user_id', $userIds)->where('tx_type', 'ADVANCE_IN')->sum('amount_total');
        $advOutTotal = (float) CashTransaction::whereIn('user_id', $userIds)->where('tx_type', 'ADVANCE_OUT')->sum('amount_total');
        $reimbPaidTotal = (float) CashTransaction::whereIn('user_id', $userIds)->where('tx_type', 'REIMBURSE')->sum('amount_reimbursed');
        $nonReimbTotal = (float) CashTransaction::whereIn('user_id', $userIds)->where('tx_type', 'NON_REIMBURSE')->sum('amount_total');

        $todayLogsCount = WorkLog::whereIn('user_id', $userIds)->whereDate('report_date', $today)->count();
        $monthLogsCount = WorkLog::whereIn('user_id', $userIds)->whereBetween('report_date', [$monthStart, $monthEnd])->count();

        $duePlans = NextPlan::with(['parent.entity', 'user:id,username,name'])
            ->whereIn('user_id', $userIds)
            ->where('status', 'PENDING')
            ->whereDate('target_date', '<=', $today)
            ->orderBy('target_date')
            ->orderBy('id')
            ->get()
            ->map(fn (NextPlan $np) => [
                'id' => $np->id,
                'user_id' => $np->user_id,
                'owner_name' => $np->user?->name ?? 'Member',
                'source_date' => $np->source_date->format('Y-m-d'),
                'target_date' => $np->target_date->format('Y-m-d'),
                'parent_id' => $np->parent_id,
                'plan_text' => $np->plan_text,
                'status' => $np->status,
                'parent_title' => $np->parent?->title ?? '-',
                'role_tag' => $np->parent?->role_tag ?? 'OPS',
                'entity_code' => $np->parent?->entity?->code ?? '-',
                'entity_name' => $np->parent?->entity?->name ?? '-',
                'entity_color' => $np->parent?->entity?->color_hex ?? '#18181b',
            ]);

        // Dashboard payload: recent logs & recent cash transactions
        $recentLogs = WorkLog::with(['parent.entity', 'user:id,username,name'])
            ->whereIn('user_id', $userIds)
            ->orderByDesc('report_date')
            ->orderByDesc('log_time')
            ->orderByDesc('id')
            ->limit(8)
            ->get()
            ->map(fn (WorkLog $wl) => [
                'id' => $wl->id,
                'parent_id' => (int) $wl->parent_id,
                'owner_name' => $wl->user?->name ?? 'Member',
                'report_date' => $wl->report_date->format('Y-m-d'),
                'log_time' => substr((string) $wl->log_time, 0, 5),
                'work_description' => $wl->work_description,
                'output_summary' => $wl->output_summary,
                'progress_before' => $wl->progress_before,
                'progress_after' => $wl->progress_after,
                'parent_title' => $wl->parent?->title ?? '-',
                'role_tag' => $wl->parent?->role_tag ?? 'OPS',
                'tracking_mode' => $wl->parent?->tracking_mode ?: 'PROJECT',
                'entity_code' => $wl->parent?->entity?->code ?? '-',
                'entity_color' => $wl->parent?->entity?->color_hex ?? '#18181b',
            ]);

        $recentCash = CashTransaction::with(['parent.entity', 'user:id,username,name'])
            ->whereIn('user_id', $userIds)
            ->orderByDesc('tx_date')
            ->orderByDesc('id')
            ->limit(8)
            ->get()
            ->map(fn (CashTransaction $ct) => [
                'id' => $ct->id,
                'owner_name' => $ct->user?->name ?? 'Member',
                'tx_date' => $ct->tx_date->format('Y-m-d'),
                'tx_type' => $ct->tx_type,
                'item_label' => $ct->item_label,
                'amount_total' => (float) $ct->amount_total,
                'amount_reimbursed' => (float) $ct->amount_reimbursed,
                'outstanding' => $ct->outstanding,
                'reimburse_status' => $ct->reimburse_status,
                'receipt_key' => $ct->receipt_key,
                'parent_title' => $ct->parent?->title ?? '-',
                'entity_code' => $ct->parent?->entity?->code ?? '-',
                'entity_color' => $ct->parent?->entity?->color_hex ?? '#18181b',
            ]);

        $membersList = [];
        $memberMatrix = [];
        if ($isSuperadmin) {
            $members = User::where('role', 'MEMBER')->orderBy('id')->get();
            $membersList = $members->map(fn (User $m) => [
                'id' => $m->id,
                'username' => $m->username,
                'display_name' => $m->name,
                'is_active' => (bool) $m->is_active,
            ])->values();

            $mTodayLogs = WorkLog::whereDate('report_date', $today)
                ->selectRaw('user_id, COUNT(*) as c')
                ->groupBy('user_id')
                ->pluck('c', 'user_id');

            $mMonthLogs = WorkLog::whereBetween('report_date', [$monthStart, $monthEnd])
                ->selectRaw('user_id, COUNT(*) as c')
                ->groupBy('user_id')
                ->pluck('c', 'user_id');

            $mCashByUser = CashTransaction::selectRaw("
                    user_id,
                    SUM(CASE WHEN tx_type = 'ADVANCE_IN' THEN amount_total ELSE 0 END) as adv_in,
                    SUM(CASE WHEN tx_type = 'ADVANCE_OUT' THEN amount_total ELSE 0 END) as adv_out,
                    SUM(CASE WHEN tx_type = 'REIMBURSE' THEN amount_total ELSE 0 END) as reimb_total,
                    SUM(CASE WHEN tx_type = 'REIMBURSE' AND amount_total > amount_reimbursed THEN (amount_total - amount_reimbursed) ELSE 0 END) as reimb_unpaid
                ")
                ->groupBy('user_id')
                ->get()
                ->keyBy('user_id');

            $mParentsByUser = WorkParent::where('status', 'ACTIVE')
                ->selectRaw("
                    user_id,
                    COUNT(*) as active_cnt,
                    AVG(CASE WHEN tracking_mode = 'PROJECT' OR tracking_mode IS NULL THEN progress_pct ELSE NULL END) as avg_prog
                ")
                ->groupBy('user_id')
                ->get()
                ->keyBy('user_id');

            $memberMatrix = $members->map(function (User $m) use ($mTodayLogs, $mMonthLogs, $mCashByUser, $mParentsByUser) {
                $ca = $mCashByUser->get($m->id);
                $pa = $mParentsByUser->get($m->id);
                $advIn = (float) ($ca->adv_in ?? 0);
                $advOut = (float) ($ca->adv_out ?? 0);

                return [
                    'user_id' => $m->id,
                    'username' => $m->username,
                    'display_name' => $m->name,
                    'is_active' => (bool) $m->is_active,
                    'today_logs' => (int) ($mTodayLogs[$m->id] ?? 0),
                    'month_logs' => (int) ($mMonthLogs[$m->id] ?? 0),
                    'active_parents' => (int) ($pa->active_cnt ?? 0),
                    'avg_project_progress' => $pa && $pa->avg_prog !== null ? (int) round((float) $pa->avg_prog) : null,
                    'advance_in' => $advIn,
                    'advance_out' => $advOut,
                    'advance_net' => $advIn - $advOut,
                    'reimburse_total' => (float) ($ca->reimb_total ?? 0),
                    'unpaid_reimburse' => (float) ($ca->reimb_unpaid ?? 0),
                ];
            })->values();
        }

        $superadminExists = User::where('role', 'SUPERADMIN')->exists();
        $firstMemberId = User::where('role', 'MEMBER')->orderBy('id')->value('id');

        return response()->json([
            'ok' => true,
            'today' => $today,
            'role' => $isSuperadmin ? 'SUPERADMIN' : 'MEMBER',
            'read_only' => $isSuperadmin,
            'selected_user_id' => $selectedUserId,
            'can_claim_superadmin' => !$superadminExists && !$isSuperadmin && (int) $actor->id === (int) $firstMemberId,
            'members' => $membersList,
            'entities' => $entities,
            'parents' => $formattedParents,
            'due_plans' => $duePlans,
            'kpis' => [
                'today_logs' => $todayLogsCount,
                'month_logs' => $monthLogsCount,
                'active_parents' => $formattedParents->where('status', 'ACTIVE')->count(),
                'completed_parents' => $formattedParents->where('status', 'COMPLETED')->count(),
                'unpaid_reimburse_total' => $unpaidTotal,
                'unpaid_reimburse_count' => $unpaidCount,
                'reimburse_paid_total' => $reimbPaidTotal,
                'advance_in_total' => $advInTotal,
                'advance_out_total' => $advOutTotal,
                'advance_net_balance' => $advInTotal - $advOutTotal,
                'non_reimburse_total' => $nonReimbTotal,
                'due_plans_count' => $duePlans->count(),
            ],
            'dashboard' => [
                'recent_logs' => $recentLogs,
                'recent_cash' => $recentCash,
                'member_matrix' => $memberMatrix,
            ],
        ]);
    }

    public function saveEntity(Request $request): JsonResponse
    {
        $userId = $this->requireMemberUserId();
        $id = (int) $request->input('id', 0);

        $data = $request->validate([
            'code' => [
                'required',
                'string',
                'max:20',
                Rule::unique('entities', 'code')
                    ->where(fn ($q) => $q->where('user_id', $userId))
                    ->ignore($id),
            ],
            'name' => ['required', 'string', 'max:120'],
            'entity_type' => ['required', Rule::in(['CORPORATE', 'ACADEMIC', 'PERSONAL'])],
            'color_hex' => ['required', 'regex:/^#[0-9a-fA-F]{6}$/'],
            'is_active' => ['nullable', 'boolean'],
        ]);

        $payload = [
            'user_id' => $userId,
            'code' => strtoupper(trim($data['code'])),
            'name' => trim($data['name']),
            'entity_type' => $data['entity_type'],
            'color_hex' => $data['color_hex'],
            'is_active' => $data['is_active'] ?? true,
        ];

        if ($id > 0) {
            $ent = Entity::where('user_id', $userId)->findOrFail($id);
            $ent->update($payload);
        } else {
            $ent = Entity::create($payload);
        }

        return response()->json(['ok' => true, 'id' => $ent->id]);
    }

    public function deleteEntity(Request $request): JsonResponse
    {
        $userId = $this->requireMemberUserId();
        $id = (int) $request->input('id', 0);
        $ent = Entity::where('user_id', $userId)->findOrFail($id);

        if (Entity::where('user_id', $userId)->count() <= 1) {
            return response()->json([
                'ok' => false,
                'error' => 'Minimal harus tersisa 1 Entitas aktif di dalam ruang kerja.',
            ], 422);
        }

        if (WorkParent::where('user_id', $userId)->where('entity_id', $ent->id)->exists()) {
            return response()->json([
                'ok' => false,
                'error' => 'Entitas ini sudah memiliki Parent Pekerjaan terkait. Ubah statusnya menjadi Arsip.',
            ], 422);
        }

        $ent->delete();

        return response()->json(['ok' => true]);
    }

    public function saveParent(Request $request): JsonResponse
    {
        $userId = $this->requireMemberUserId();
        $id = (int) $request->input('id', 0);

        $data = $request->validate([
            'entity_id' => [
                'required',
                'integer',
                Rule::exists('entities', 'id')->where(fn ($q) => $q->where('user_id', $userId)),
            ],
            'title' => ['required', 'string', 'max:180'],
            'role_tag' => ['required', Rule::in(['FIN', 'OPS', 'AUD', 'SYS', 'SEC', 'GEN'])],
            'tracking_mode' => ['nullable', Rule::in(['PROJECT', 'ROUTINE'])],
            'progress_pct' => ['nullable', 'integer', 'min:0', 'max:100'],
            'description' => ['nullable', 'string'],
            'status' => ['required', Rule::in(['ACTIVE', 'ON_HOLD', 'COMPLETED'])],
        ]);

        $tMode = $data['tracking_mode'] ?? 'PROJECT';
        $prog = $tMode === 'ROUTINE' ? 0 : (int) ($data['progress_pct'] ?? 0);
        if ($tMode === 'PROJECT' && $data['status'] === 'COMPLETED' && !isset($data['progress_pct'])) {
            $prog = 100;
        }
        $data['user_id'] = $userId;
        $data['tracking_mode'] = $tMode;
        $data['progress_pct'] = min(100, max(0, $prog));

        if ($id > 0) {
            $parent = WorkParent::where('user_id', $userId)->findOrFail($id);
            $parent->update($data);
        } else {
            $parent = WorkParent::create($data);
        }

        return response()->json(['ok' => true, 'id' => $parent->id]);
    }

    public function deleteParent(Request $request): JsonResponse
    {
        $userId = $this->requireMemberUserId();
        $id = (int) $request->input('id', 0);
        $parent = WorkParent::where('user_id', $userId)->findOrFail($id);

        if (
            WorkLog::where('user_id', $userId)->where('parent_id', $parent->id)->exists() ||
            CashTransaction::where('user_id', $userId)->where('parent_id', $parent->id)->exists()
        ) {
            return response()->json([
                'ok' => false,
                'error' => 'Parent Pekerjaan sudah memiliki riwayat log atau kas. Ubah status menjadi COMPLETED atau ON_HOLD.',
            ], 422);
        }

        $parent->delete();

        return response()->json(['ok' => true]);
    }

    public function getDaily(Request $request): JsonResponse
    {
        [$userIds, $isSuperadmin, $selectedUserId] = $this->resolveScope($request);

        $date = $request->query('date', Carbon::today()->toDateString());
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', (string) $date)) {
            $date = Carbon::today()->toDateString();
        }

        $reportModel = count($userIds) === 1
            ? DailyReport::where('user_id', $userIds[0])->whereDate('report_date', $date)->first()
            : null;

        $report = $reportModel ? [
            'id' => $reportModel->id,
            'report_date' => $reportModel->report_date->format('Y-m-d'),
            'report_time' => substr((string) $reportModel->report_time, 0, 5),
            'general_note' => $reportModel->general_note ?? '',
        ] : [
            'id' => null,
            'report_date' => $date,
            'report_time' => Carbon::now()->format('H:i'),
            'general_note' => '',
        ];

        $carryover = NextPlan::with(['parent.entity', 'user:id,username,name'])
            ->whereIn('user_id', $userIds)
            ->where('status', 'PENDING')
            ->whereDate('target_date', '<=', $date)
            ->orderBy('target_date')
            ->orderBy('id')
            ->get()
            ->map(fn (NextPlan $np) => [
                'id' => $np->id,
                'owner_name' => $np->user?->name ?? 'Member',
                'source_date' => $np->source_date->format('Y-m-d'),
                'target_date' => $np->target_date->format('Y-m-d'),
                'parent_id' => $np->parent_id,
                'plan_text' => $np->plan_text,
                'status' => $np->status,
                'parent_title' => $np->parent?->title ?? '-',
                'role_tag' => $np->parent?->role_tag ?? 'OPS',
                'entity_id' => $np->parent?->entity?->id ?? 0,
                'entity_code' => $np->parent?->entity?->code ?? '-',
                'entity_name' => $np->parent?->entity?->name ?? '-',
                'entity_color' => $np->parent?->entity?->color_hex ?? '#18181b',
            ]);

        $logs = WorkLog::with(['parent.entity', 'cashTransactions', 'user:id,username,name'])
            ->whereIn('user_id', $userIds)
            ->whereDate('report_date', $date)
            ->orderBy('log_time')
            ->orderBy('id')
            ->get()
            ->map(function (WorkLog $wl) {
                return [
                    'id' => $wl->id,
                    'owner_name' => $wl->user?->name ?? 'Member',
                    'report_date' => $wl->report_date->format('Y-m-d'),
                    'log_time' => substr((string) $wl->log_time, 0, 5),
                    'parent_id' => $wl->parent_id,
                    'work_description' => $wl->work_description,
                    'output_summary' => $wl->output_summary,
                    'progress_before' => $wl->progress_before,
                    'progress_after' => $wl->progress_after,
                    'attachments' => is_array($wl->attachments_json) ? $wl->attachments_json : [],
                    'external_link' => $wl->external_link,
                    'from_plan_id' => $wl->from_plan_id,
                    'parent_title' => $wl->parent?->title ?? '-',
                    'role_tag' => $wl->parent?->role_tag ?? 'OPS',
                    'tracking_mode' => $wl->parent?->tracking_mode ?: 'PROJECT',
                    'entity_id' => $wl->parent?->entity?->id ?? 0,
                    'entity_code' => $wl->parent?->entity?->code ?? '-',
                    'entity_name' => $wl->parent?->entity?->name ?? '-',
                    'entity_color' => $wl->parent?->entity?->color_hex ?? '#18181b',
                    'cash_entries' => $wl->cashTransactions->map(fn (CashTransaction $ct) => [
                        'id' => $ct->id,
                        'tx_type' => $ct->tx_type,
                        'item_label' => $ct->item_label,
                        'amount_total' => (float) $ct->amount_total,
                        'amount_reimbursed' => (float) $ct->amount_reimbursed,
                        'outstanding' => $ct->outstanding,
                        'reimburse_status' => $ct->reimburse_status,
                        'reimbursed_date' => $ct->reimbursed_date?->format('Y-m-d'),
                        'receipt_key' => $ct->receipt_key,
                        'notes' => $ct->notes,
                    ])->values(),
                ];
            });

        $tomorrowPlans = NextPlan::with(['parent.entity', 'user:id,username,name'])
            ->whereIn('user_id', $userIds)
            ->whereDate('source_date', $date)
            ->orderBy('target_date')
            ->orderBy('id')
            ->get()
            ->map(fn (NextPlan $np) => [
                'id' => $np->id,
                'owner_name' => $np->user?->name ?? 'Member',
                'source_date' => $np->source_date->format('Y-m-d'),
                'target_date' => $np->target_date->format('Y-m-d'),
                'parent_id' => $np->parent_id,
                'plan_text' => $np->plan_text,
                'status' => $np->status,
                'parent_title' => $np->parent?->title ?? '-',
                'role_tag' => $np->parent?->role_tag ?? 'OPS',
                'entity_code' => $np->parent?->entity?->code ?? '-',
                'entity_name' => $np->parent?->entity?->name ?? '-',
                'entity_color' => $np->parent?->entity?->color_hex ?? '#18181b',
            ]);

        return response()->json([
            'ok' => true,
            'date' => $date,
            'read_only' => $isSuperadmin,
            'selected_user_id' => $selectedUserId,
            'report' => $report,
            'carryover_plans' => $carryover,
            'work_logs' => $logs,
            'tomorrow_plans' => $tomorrowPlans,
        ]);
    }

    public function saveDailyHeader(Request $request): JsonResponse
    {
        $userId = $this->requireMemberUserId();
        $data = $request->validate([
            'report_date' => ['required', 'date_format:Y-m-d'],
            'report_time' => ['required', 'string', 'max:8'],
            'general_note' => ['nullable', 'string'],
        ]);

        $report = DailyReport::where('user_id', $userId)
            ->whereDate('report_date', $data['report_date'])
            ->first();

        if ($report) {
            $report->update([
                'report_time' => $data['report_time'],
                'general_note' => trim((string) ($data['general_note'] ?? '')),
            ]);
        } else {
            $report = DailyReport::create([
                'user_id' => $userId,
                'report_date' => $data['report_date'],
                'report_time' => $data['report_time'],
                'general_note' => trim((string) ($data['general_note'] ?? '')),
            ]);
        }

        return response()->json(['ok' => true, 'id' => $report->id]);
    }

    public function saveWorkLog(Request $request): JsonResponse
    {
        $userId = $this->requireMemberUserId();

        $logId = (int) $request->input('id', 0);
        $date = (string) $request->input('report_date', Carbon::today()->toDateString());
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) {
            $date = Carbon::today()->toDateString();
        }
        $time = (string) $request->input('log_time', Carbon::now()->format('H:i'));
        $desc = trim((string) $request->input('work_description', ''));
        $output = trim((string) $request->input('output_summary', ''));
        $extLink = trim((string) $request->input('external_link', ''));
        if ($extLink !== '' && !preg_match('/^https?:\/\//i', $extLink)) {
            $extLink = 'https://' . $extLink;
        }
        $extLink = mb_substr($extLink, 0, 500);

        $rawAttachments = is_array($request->input('attachments')) ? $request->input('attachments') : [];
        $cleanAttachments = [];
        foreach ($rawAttachments as $att) {
            if (!is_array($att) || empty($att['file_key'])) {
                continue;
            }
            $fKey = basename((string) $att['file_key']);
            if (!preg_match('/^[a-zA-Z0-9_.-]+\.(jpg|png|webp|pdf)$/i', $fKey)) {
                continue;
            }
            $cleanAttachments[] = [
                'file_key' => $fKey,
                'caption' => mb_substr(trim((string) ($att['caption'] ?? '')), 0, 180),
                'is_pdf' => str_ends_with(strtolower($fKey), '.pdf'),
            ];
        }

        $fromPlanId = $request->input('from_plan_id') ? (int) $request->input('from_plan_id') : null;
        $parentId = (int) $request->input('parent_id', 0);
        $newParent = $request->input('new_parent');
        $reqProgressAfter = $request->has('progress_after') && $request->input('progress_after') !== null
            ? min(100, max(0, (int) $request->input('progress_after')))
            : null;
        $autoCompleteParent = (bool) $request->input('auto_complete_parent', true);
        $cashEntries = is_array($request->input('cash_entries')) ? $request->input('cash_entries') : [];

        if ($desc === '') {
            return response()->json(['ok' => false, 'error' => 'Deskripsi pekerjaan wajib diisi.'], 422);
        }

        $result = DB::transaction(function () use (
            $userId,
            $logId,
            $date,
            $time,
            $desc,
            $output,
            $extLink,
            $cleanAttachments,
            $fromPlanId,
            $parentId,
            $newParent,
            $reqProgressAfter,
            $autoCompleteParent,
            $cashEntries
        ) {
            if ($parentId <= 0 && is_array($newParent)) {
                $entId = (int) ($newParent['entity_id'] ?? 0);
                $pTitle = trim((string) ($newParent['title'] ?? ''));
                $pRole = in_array($newParent['role_tag'] ?? '', ['FIN', 'OPS', 'AUD', 'SYS', 'SEC', 'GEN'], true)
                    ? $newParent['role_tag']
                    : 'OPS';
                $pTrack = in_array($newParent['tracking_mode'] ?? '', ['PROJECT', 'ROUTINE'], true)
                    ? $newParent['tracking_mode']
                    : 'PROJECT';

                $ownedEntity = Entity::where('user_id', $userId)->find($entId);
                if (!$ownedEntity || $pTitle === '') {
                    abort(response()->json(['ok' => false, 'error' => 'Pilih Parent Pekerjaan atau lengkapi Parent baru.'], 422));
                }

                $createdParent = WorkParent::create([
                    'user_id' => $userId,
                    'entity_id' => $ownedEntity->id,
                    'title' => $pTitle,
                    'role_tag' => $pRole,
                    'tracking_mode' => $pTrack,
                    'progress_pct' => 0,
                    'status' => 'ACTIVE',
                ]);
                $parentId = $createdParent->id;
            }

            $parentModel = WorkParent::where('user_id', $userId)->find($parentId);
            if (!$parentModel) {
                abort(response()->json(['ok' => false, 'error' => 'Parent Pekerjaan tidak valid atau bukan milik akun Anda.'], 422));
            }

            $daily = DailyReport::where('user_id', $userId)->whereDate('report_date', $date)->first();
            if (!$daily) {
                $daily = DailyReport::create([
                    'user_id' => $userId,
                    'report_date' => $date,
                    'report_time' => $time,
                ]);
            }

            $isRoutine = ($parentModel->tracking_mode === 'ROUTINE');
            $progBefore = null;
            $progAfter = null;

            if ($logId > 0) {
                $wl = WorkLog::where('user_id', $userId)->findOrFail($logId);
                if (!$isRoutine) {
                    $progBefore = $wl->progress_before !== null ? (int) $wl->progress_before : (int) $parentModel->progress_pct;
                    $progAfter = $reqProgressAfter !== null ? $reqProgressAfter : (int) ($wl->progress_after ?? $parentModel->progress_pct);
                }
                $wl->update([
                    'log_time' => $time,
                    'parent_id' => $parentId,
                    'work_description' => $desc,
                    'output_summary' => $output ?: null,
                    'progress_before' => $progBefore,
                    'progress_after' => $progAfter,
                    'attachments_json' => !empty($cleanAttachments) ? $cleanAttachments : null,
                    'external_link' => $extLink !== '' ? $extLink : null,
                ]);
                CashTransaction::where('user_id', $userId)->where('work_log_id', $wl->id)->delete();
            } else {
                if (!$isRoutine) {
                    $progBefore = (int) ($parentModel->progress_pct ?? 0);
                    $progAfter = $reqProgressAfter !== null ? $reqProgressAfter : $progBefore;
                }
                $wl = WorkLog::create([
                    'user_id' => $userId,
                    'daily_report_id' => $daily->id,
                    'report_date' => $date,
                    'log_time' => $time,
                    'parent_id' => $parentId,
                    'work_description' => $desc,
                    'output_summary' => $output ?: null,
                    'progress_before' => $progBefore,
                    'progress_after' => $progAfter,
                    'attachments_json' => !empty($cleanAttachments) ? $cleanAttachments : null,
                    'external_link' => $extLink !== '' ? $extLink : null,
                    'from_plan_id' => $fromPlanId,
                ]);
            }

            if (!$isRoutine && $progAfter !== null) {
                $parentUpdates = ['progress_pct' => $progAfter, 'updated_at' => now()];
                if ($progAfter >= 100 && $autoCompleteParent) {
                    $parentUpdates['status'] = 'COMPLETED';
                } elseif ($progAfter < 100 && $parentModel->status === 'COMPLETED') {
                    $parentUpdates['status'] = 'ACTIVE';
                }
                $parentModel->update($parentUpdates);
            } else {
                $parentModel->update(['updated_at' => now()]);
            }

            if ($fromPlanId) {
                NextPlan::where('user_id', $userId)->whereKey($fromPlanId)->update([
                    'status' => 'DONE',
                    'completed_log_id' => $wl->id,
                ]);
            }

            foreach ($cashEntries as $ce) {
                if (!is_array($ce)) {
                    continue;
                }
                $label = trim((string) ($ce['item_label'] ?? ''));
                $amt = (float) ($ce['amount_total'] ?? 0);
                if ($amt <= 0 && $label === '') {
                    continue;
                }
                $txType = in_array($ce['tx_type'] ?? '', ['REIMBURSE', 'ADVANCE_IN', 'ADVANCE_OUT', 'NON_REIMBURSE'], true)
                    ? $ce['tx_type']
                    : 'REIMBURSE';
                $reimb = $txType === 'REIMBURSE' ? min($amt, max(0.0, (float) ($ce['amount_reimbursed'] ?? 0))) : 0.0;
                $rDate = !empty($ce['reimbursed_date']) ? $ce['reimbursed_date'] : ($reimb > 0 ? $date : null);
                $rKey = !empty($ce['receipt_key']) ? basename((string) $ce['receipt_key']) : null;
                $notes = trim((string) ($ce['notes'] ?? ''));

                CashTransaction::create([
                    'user_id' => $userId,
                    'work_log_id' => $wl->id,
                    'parent_id' => $parentId,
                    'tx_date' => $date,
                    'tx_type' => $txType,
                    'item_label' => $label ?: 'Pengeluaran Operasional',
                    'amount_total' => $amt,
                    'amount_reimbursed' => $reimb,
                    'reimbursed_date' => $rDate,
                    'receipt_key' => $rKey,
                    'notes' => $notes ?: null,
                ]);
            }

            return ['log_id' => $wl->id, 'parent_id' => $parentId];
        });

        return response()->json(['ok' => true] + $result);
    }

    public function deleteWorkLog(Request $request): JsonResponse
    {
        $userId = $this->requireMemberUserId();
        $id = (int) $request->input('id', 0);
        $wl = WorkLog::where('user_id', $userId)->findOrFail($id);

        DB::transaction(function () use ($userId, $wl) {
            CashTransaction::where('user_id', $userId)->where('work_log_id', $wl->id)->delete();
            $wl->delete();
        });

        return response()->json(['ok' => true]);
    }

    public function savePlan(Request $request): JsonResponse
    {
        $userId = $this->requireMemberUserId();
        $data = $request->validate([
            'source_date' => ['required', 'date_format:Y-m-d'],
            'target_date' => ['required', 'date_format:Y-m-d'],
            'parent_id' => [
                'required',
                'integer',
                Rule::exists('work_parents', 'id')->where(fn ($q) => $q->where('user_id', $userId)),
            ],
            'plan_text' => ['required', 'string'],
        ]);

        $plan = NextPlan::create([
            'user_id' => $userId,
            'source_date' => $data['source_date'],
            'target_date' => $data['target_date'],
            'parent_id' => $data['parent_id'],
            'plan_text' => trim($data['plan_text']),
            'status' => 'PENDING',
        ]);

        return response()->json(['ok' => true, 'id' => $plan->id]);
    }

    public function updatePlanStatus(Request $request): JsonResponse
    {
        $userId = $this->requireMemberUserId();
        $data = $request->validate([
            'id' => ['required', 'integer'],
            'status' => ['required', Rule::in(['PENDING', 'DONE', 'CANCELLED'])],
        ]);
        NextPlan::where('user_id', $userId)->whereKey($data['id'])->update(['status' => $data['status']]);

        return response()->json(['ok' => true]);
    }

    public function deletePlan(Request $request): JsonResponse
    {
        $userId = $this->requireMemberUserId();
        $id = (int) $request->input('id', 0);
        NextPlan::where('user_id', $userId)->whereKey($id)->delete();

        return response()->json(['ok' => true]);
    }

    public function getCashflow(Request $request): JsonResponse
    {
        [$userIds, $isSuperadmin] = $this->resolveScope($request);
        $filters = $request->validate([
            'page' => ['sometimes', 'integer', 'min:1'],
            'date_from' => ['nullable', 'date_format:Y-m-d'],
            'date_to' => ['nullable', 'date_format:Y-m-d', Rule::when($request->filled('date_from'), 'after_or_equal:date_from')],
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
            $term = '%'.strtr(mb_strtolower($filters['search']), ['!' => '!!', '%' => '!%', '_' => '!_']).'%';
            $query->where(function ($match) use ($term) {
                $match->whereRaw("LOWER(item_label) LIKE ? ESCAPE '!'", [$term])
                    ->orWhereRaw("LOWER(notes) LIKE ? ESCAPE '!'", [$term])
                    ->orWhereHas('parent', fn ($parent) => $parent->whereRaw("LOWER(title) LIKE ? ESCAPE '!'", [$term]));
            });
        }
        if ($statusFilter !== 'ALL') {
            $query->withLedgerStatus($statusFilter);
        }

        $page = isset($filters['page']) ? $query->paginate(30) : null;
        $today = Carbon::today();
        $items = [];

        foreach ($page ?? $query->get() as $ct) {
            $items[] = [
                'id' => $ct->id,
                'owner_name' => $ct->user?->name ?? 'Member',
                'work_log_id' => $ct->work_log_id,
                'parent_id' => $ct->parent_id,
                'tx_date' => $ct->tx_date->format('Y-m-d'),
                'tx_type' => $ct->tx_type,
                'item_label' => $ct->item_label,
                'amount_total' => (float) $ct->amount_total,
                'amount_reimbursed' => (float) $ct->amount_reimbursed,
                'outstanding' => $ct->outstanding,
                'reimburse_status' => $ct->reimburse_status,
                'reimbursed_date' => $ct->reimbursed_date?->format('Y-m-d'),
                'receipt_key' => $ct->receipt_key,
                'notes' => $ct->notes,
                'age_days' => max(0, (int) $ct->tx_date->diffInDays($today, false)),
                'parent_title' => $ct->parent?->title ?? '-',
                'role_tag' => $ct->parent?->role_tag ?? 'OPS',
                'entity_id' => $ct->parent?->entity?->id ?? 0,
                'entity_code' => $ct->parent?->entity?->code ?? '-',
                'entity_name' => $ct->parent?->entity?->name ?? '-',
                'entity_color' => $ct->parent?->entity?->color_hex ?? '#18181b',
            ];
        }

        return response()->json([
            'ok' => true,
            'read_only' => $isSuperadmin,
            'transactions' => $items,
            ...($page ? ['pagination' => [
                'page' => $page->currentPage(),
                'last_page' => $page->lastPage(),
                'total' => $page->total(),
            ]] : []),
        ]);
    }

    public function saveCashTx(Request $request): JsonResponse
    {
        $userId = $this->requireMemberUserId();
        $data = $request->validate([
            'parent_id' => [
                'required',
                'integer',
                Rule::exists('work_parents', 'id')->where(fn ($q) => $q->where('user_id', $userId)),
            ],
            'tx_date' => ['required', 'date_format:Y-m-d'],
            'tx_type' => ['required', Rule::in(['REIMBURSE', 'ADVANCE_IN', 'ADVANCE_OUT', 'NON_REIMBURSE'])],
            'item_label' => ['required', 'string', 'max:200'],
            'amount_total' => ['required', 'numeric', 'gt:0'],
            'amount_reimbursed' => ['nullable', 'numeric', 'min:0'],
            'reimbursed_date' => ['nullable', 'date_format:Y-m-d'],
            'receipt_key' => ['nullable', 'string', 'max:255'],
            'notes' => ['nullable', 'string', 'max:255'],
        ]);

        $amt = (float) $data['amount_total'];
        $reimb = $data['tx_type'] === 'REIMBURSE'
            ? min($amt, max(0.0, (float) ($data['amount_reimbursed'] ?? 0)))
            : 0.0;

        $tx = CashTransaction::create([
            'user_id' => $userId,
            'work_log_id' => null,
            'parent_id' => $data['parent_id'],
            'tx_date' => $data['tx_date'],
            'tx_type' => $data['tx_type'],
            'item_label' => trim($data['item_label']),
            'amount_total' => $amt,
            'amount_reimbursed' => $reimb,
            'reimbursed_date' => $reimb > 0 ? ($data['reimbursed_date'] ?? $data['tx_date']) : null,
            'receipt_key' => !empty($data['receipt_key']) ? basename($data['receipt_key']) : null,
            'notes' => !empty($data['notes']) ? trim($data['notes']) : null,
        ]);

        return response()->json(['ok' => true, 'id' => $tx->id]);
    }

    public function settleReimburse(Request $request): JsonResponse
    {
        $userId = $this->requireMemberUserId();
        $data = $request->validate([
            'tx_id' => ['required', 'integer'],
            'amount_reimbursed' => ['required', 'numeric', 'min:0'],
            'reimbursed_date' => ['nullable', 'date_format:Y-m-d'],
            'notes' => ['nullable', 'string', 'max:255'],
        ]);

        $tx = CashTransaction::where('user_id', $userId)
            ->where('tx_type', 'REIMBURSE')
            ->findOrFail($data['tx_id']);

        $reimb = min((float) $tx->amount_total, max(0.0, (float) $data['amount_reimbursed']));

        $tx->update([
            'amount_reimbursed' => $reimb,
            'reimbursed_date' => $reimb > 0 ? ($data['reimbursed_date'] ?? Carbon::today()->toDateString()) : null,
            'notes' => isset($data['notes']) ? trim((string) $data['notes']) : $tx->notes,
        ]);

        return response()->json(['ok' => true]);
    }

    public function deleteCashTx(Request $request): JsonResponse
    {
        $userId = $this->requireMemberUserId();
        $id = (int) $request->input('id', 0);
        CashTransaction::where('user_id', $userId)->whereKey($id)->delete();

        return response()->json(['ok' => true]);
    }
}
