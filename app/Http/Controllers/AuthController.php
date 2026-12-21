<?php

namespace App\Http\Controllers;

use App\Models\CashTransaction;
use App\Models\Entity;
use App\Models\User;
use App\Models\WorkLog;
use App\Models\WorkParent;
use App\Services\OpsHubAiClient;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Validation\Rule;

class AuthController extends Controller
{
    public static function seedDefaultEntitiesForUser(int $userId): void
    {
        if (Entity::where('user_id', $userId)->exists()) {
            return;
        }

        $defaults = [
            ['code' => 'ENT-A', 'name' => 'Entitas Utama', 'entity_type' => 'CORPORATE', 'color_hex' => '#18181b'],
            ['code' => 'DIV', 'name' => 'Operasional Divisi', 'entity_type' => 'CORPORATE', 'color_hex' => '#dc2626'],
            ['code' => 'PRS', 'name' => 'Pengembangan & Personal', 'entity_type' => 'PERSONAL', 'color_hex' => '#52525b'],
        ];

        foreach ($defaults as $d) {
            Entity::create($d + [
                'user_id' => $userId,
                'is_active' => true,
            ]);
        }
    }

    public function status(Request $request): JsonResponse
    {
        $userCount = User::count();
        /** @var User|null $user */
        $user = Auth::user();

        if ($user !== null && !$user->is_active) {
            Auth::logout();
            $request->session()->invalidate();
            $request->session()->regenerateToken();
            $user = null;
        }

        $superadminExists = User::where('role', 'SUPERADMIN')->exists();
        $firstMemberId = User::where('role', 'MEMBER')->orderBy('id')->value('id');
        $canClaimSuperadmin = !$superadminExists
            && $user !== null
            && $firstMemberId !== null
            && (int) $user->id === (int) $firstMemberId;

        return response()->json([
            'ok' => true,
            'setup_required' => $userCount === 0,
            'authenticated' => $user !== null,
            'user_id' => $user?->id,
            'username' => $user?->username,
            'display_name' => $user?->name,
            'role' => $user ? ($user->isSuperadmin() ? 'SUPERADMIN' : 'MEMBER') : null,
            'can_claim_superadmin' => $canClaimSuperadmin,
            'csrf_token' => csrf_token(),
            'mode' => 'LARAVEL_' . strtoupper((string) config('database.default')),
            'app_version' => (string) config('app.version', '3.6.0'),
            'ai_enabled' => OpsHubAiClient::isConfigured(),
            'ai_provider' => OpsHubAiClient::provider(),
        ]);
    }

    public function setupOwner(Request $request): JsonResponse
    {
        if (User::count() > 0) {
            return response()->json([
                'ok' => false,
                'error' => 'Sistem sudah terinisialisasi. Pendaftaran publik dikunci.',
            ], 403);
        }

        $validated = $request->validate([
            'username' => ['required', 'string', 'min:3', 'max:64', 'alpha_dash'],
            'password' => ['required', 'string', 'min:8'],
            'display_name' => ['nullable', 'string', 'max:100'],
        ]);

        $username = strtolower(trim($validated['username']));
        $displayName = trim($validated['display_name'] ?? 'Member Utama') ?: 'Member Utama';

        $user = DB::transaction(function () use ($username, $displayName, $validated) {
            $u = User::create([
                'username' => $username,
                'name' => $displayName,
                'role' => 'MEMBER',
                'email' => null,
                'password' => Hash::make($validated['password']),
                'is_active' => true,
            ]);

            self::seedDefaultEntitiesForUser($u->id);

            return $u;
        });

        Auth::login($user, true);
        $request->session()->regenerate();

        return response()->json([
            'ok' => true,
            'user_id' => $user->id,
            'username' => $user->username,
            'display_name' => $user->name,
            'role' => 'MEMBER',
            'can_claim_superadmin' => true,
            'csrf_token' => csrf_token(),
        ]);
    }

    public function login(Request $request): JsonResponse
    {
        $credentials = $request->validate([
            'username' => ['required', 'string'],
            'password' => ['required', 'string'],
        ]);

        $username = strtolower(trim($credentials['username']));
        $userIpKey = 'opshub-login:' . sha1($username . '|' . $request->ip());
        $ipKey = 'opshub-login-ip:' . $request->ip();

        if (RateLimiter::tooManyAttempts($userIpKey, 5) || RateLimiter::tooManyAttempts($ipKey, 25)) {
            $seconds = max(RateLimiter::availableIn($userIpKey), RateLimiter::availableIn($ipKey));
            return response()->json([
                'ok' => false,
                'error' => "Terlalu banyak percobaan gagal. Coba lagi dalam {$seconds} detik.",
            ], 429);
        }

        $candidate = User::where('username', $username)->first();

        if ($candidate === null || !Hash::check($credentials['password'], $candidate->password)) {
            RateLimiter::hit($userIpKey, 900);
            RateLimiter::hit($ipKey, 900);
            return response()->json([
                'ok' => false,
                'error' => 'Username atau password tidak valid.',
            ], 401);
        }

        if (!$candidate->is_active) {
            RateLimiter::hit($userIpKey, 900);
            RateLimiter::hit($ipKey, 900);
            return response()->json([
                'ok' => false,
                'error' => 'Akun ini sedang dinonaktifkan oleh Superadmin.',
            ], 403);
        }

        Auth::login($candidate, true);
        RateLimiter::clear($userIpKey);
        $request->session()->regenerate();
        /** @var User $user */
        $user = Auth::user();

        $superadminExists = User::where('role', 'SUPERADMIN')->exists();
        $firstMemberId = User::where('role', 'MEMBER')->orderBy('id')->value('id');

        return response()->json([
            'ok' => true,
            'user_id' => $user->id,
            'username' => $user->username,
            'display_name' => $user->name,
            'role' => $user->isSuperadmin() ? 'SUPERADMIN' : 'MEMBER',
            'can_claim_superadmin' => !$superadminExists && (int) $user->id === (int) $firstMemberId,
            'csrf_token' => csrf_token(),
        ]);
    }

    public function logout(Request $request): JsonResponse
    {
        Auth::logout();
        $request->session()->invalidate();
        $request->session()->regenerateToken();

        return response()->json(['ok' => true]);
    }

    public function updateProfile(Request $request): JsonResponse
    {
        /** @var User $user */
        $user = Auth::user();

        $data = $request->validate([
            'display_name' => ['required', 'string', 'max:100'],
            'current_password' => ['nullable', 'string'],
            'new_password' => ['nullable', 'string', 'min:8'],
        ]);

        $updates = [
            'name' => trim($data['display_name']),
        ];

        if (!empty($data['new_password'])) {
            if (empty($data['current_password']) || !Hash::check($data['current_password'], $user->password)) {
                return response()->json([
                    'ok' => false,
                    'error' => 'Password saat ini tidak sesuai.',
                ], 422);
            }
            $updates['password'] = Hash::make($data['new_password']);
        }

        $user->update($updates);

        return response()->json([
            'ok' => true,
            'display_name' => $user->name,
        ]);
    }

    public function initSuperadmin(Request $request): JsonResponse
    {
        /** @var User $actor */
        $actor = Auth::user();

        if (User::where('role', 'SUPERADMIN')->exists()) {
            return response()->json([
                'ok' => false,
                'error' => 'Akun Superadmin sudah terdaftar. Inisialisasi satu-kali telah dikunci permanen.',
            ], 403);
        }

        $firstMemberId = User::where('role', 'MEMBER')->orderBy('id')->value('id');
        if ($firstMemberId === null || (int) $actor->id !== (int) $firstMemberId) {
            return response()->json([
                'ok' => false,
                'error' => 'Hanya akun Member pertama (User #1) yang diizinkan menginisialisasi Superadmin.',
            ], 403);
        }

        $data = $request->validate([
            'username' => ['required', 'string', 'min:3', 'max:64', 'alpha_dash', Rule::unique('users', 'username')],
            'display_name' => ['required', 'string', 'max:100'],
            'password' => ['required', 'string', 'min:8'],
        ]);

        $sa = User::create([
            'username' => strtolower(trim($data['username'])),
            'name' => trim($data['display_name']),
            'role' => 'SUPERADMIN',
            'email' => null,
            'password' => Hash::make($data['password']),
            'is_active' => true,
        ]);

        return response()->json([
            'ok' => true,
            'superadmin_username' => $sa->username,
        ]);
    }

    public function listUsers(): JsonResponse
    {
        /** @var User $actor */
        $actor = Auth::user();
        if (!$actor->isSuperadmin()) {
            return response()->json(['ok' => false, 'error' => 'Akses khusus Superadmin.'], 403);
        }

        $logCounts = WorkLog::selectRaw('user_id, COUNT(*) as c')->groupBy('user_id')->pluck('c', 'user_id');
        $parentCounts = WorkParent::selectRaw('user_id, COUNT(*) as c')->groupBy('user_id')->pluck('c', 'user_id');
        $unpaidByUser = CashTransaction::where('tx_type', 'REIMBURSE')
            ->whereColumn('amount_total', '>', 'amount_reimbursed')
            ->selectRaw('user_id, COALESCE(SUM(amount_total - amount_reimbursed), 0) as s')
            ->groupBy('user_id')
            ->pluck('s', 'user_id');

        $users = User::orderByRaw("CASE WHEN role = 'SUPERADMIN' THEN 0 ELSE 1 END")
            ->orderBy('id')
            ->get()
            ->map(fn (User $u) => [
                'id' => $u->id,
                'username' => $u->username,
                'display_name' => $u->name,
                'role' => $u->isSuperadmin() ? 'SUPERADMIN' : 'MEMBER',
                'is_active' => (bool) $u->is_active,
                'logs_count' => (int) ($logCounts[$u->id] ?? 0),
                'parents_count' => (int) ($parentCounts[$u->id] ?? 0),
                'unpaid_reimburse' => (float) ($unpaidByUser[$u->id] ?? 0),
                'created_at' => $u->created_at?->format('Y-m-d'),
            ]);

        return response()->json([
            'ok' => true,
            'users' => $users,
        ]);
    }

    public function saveUser(Request $request): JsonResponse
    {
        /** @var User $actor */
        $actor = Auth::user();
        if (!$actor->isSuperadmin()) {
            return response()->json(['ok' => false, 'error' => 'Akses khusus Superadmin.'], 403);
        }

        $id = (int) $request->input('id', 0);

        $rules = [
            'username' => ['required', 'string', 'min:3', 'max:64', 'alpha_dash', Rule::unique('users', 'username')->ignore($id)],
            'display_name' => ['required', 'string', 'max:100'],
            'role' => ['nullable', Rule::in(['MEMBER', 'SUPERADMIN'])],
            'is_active' => ['nullable', 'boolean'],
            'password' => $id > 0 ? ['nullable', 'string', 'min:8'] : ['required', 'string', 'min:8'],
        ];

        $data = $request->validate($rules);
        $username = strtolower(trim($data['username']));
        $displayName = trim($data['display_name']);
        $isActive = array_key_exists('is_active', $data) ? (bool) $data['is_active'] : true;

        if ($id > 0) {
            $target = User::findOrFail($id);
            if ((int) $target->id === (int) $actor->id && !$isActive) {
                return response()->json([
                    'ok' => false,
                    'error' => 'Tidak dapat menonaktifkan akun Superadmin yang sedang digunakan.',
                ], 422);
            }

            $updates = [
                'username' => $username,
                'name' => $displayName,
                'is_active' => $isActive,
            ];

            if (!empty($data['password'])) {
                $updates['password'] = Hash::make($data['password']);
            }

            $target->update($updates);

            return response()->json(['ok' => true, 'id' => $target->id]);
        }

        $role = $data['role'] ?? 'MEMBER';
        $created = DB::transaction(function () use ($username, $displayName, $role, $isActive, $data) {
            $u = User::create([
                'username' => $username,
                'name' => $displayName,
                'role' => $role,
                'email' => null,
                'password' => Hash::make($data['password']),
                'is_active' => $isActive,
            ]);

            if ($role === 'MEMBER') {
                self::seedDefaultEntitiesForUser($u->id);
            }

            return $u;
        });

        return response()->json(['ok' => true, 'id' => $created->id]);
    }
}
