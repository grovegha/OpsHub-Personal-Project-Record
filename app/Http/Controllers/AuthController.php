<?php

namespace App\Http\Controllers;

use App\Models\Entity;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;

class AuthController extends Controller
{
    public function status(Request $request): JsonResponse
    {
        $userCount = User::count();
        $user = Auth::user();

        return response()->json([
            'ok' => true,
            'setup_required' => $userCount === 0,
            'authenticated' => $user !== null,
            'username' => $user?->username,
            'display_name' => $user?->name,
            'csrf_token' => csrf_token(),
            'mode' => 'LARAVEL_' . strtoupper((string) config('database.default')),
        ]);
    }

    public function setupOwner(Request $request): JsonResponse
    {
        if (User::count() > 0) {
            return response()->json([
                'ok' => false,
                'error' => 'Akun pemilik sudah terkonfigurasi. Pendaftaran publik dikunci.',
            ], 403);
        }

        $validated = $request->validate([
            'username' => ['required', 'string', 'min:3', 'max:64', 'alpha_dash'],
            'password' => ['required', 'string', 'min:8'],
            'display_name' => ['nullable', 'string', 'max:100'],
        ]);

        $username = strtolower(trim($validated['username']));
        $displayName = trim($validated['display_name'] ?? 'Owner') ?: 'Owner';

        $user = DB::transaction(function () use ($username, $displayName, $validated) {
            $u = User::create([
                'username' => $username,
                'name' => $displayName,
                'email' => null,
                'password' => Hash::make($validated['password']),
            ]);

            if (Entity::count() === 0) {
                $defaults = [
                    ['code' => 'ENT-A', 'name' => 'Entitas Bisnis 1', 'entity_type' => 'CORPORATE', 'color_hex' => '#2563eb'],
                    ['code' => 'ENT-B', 'name' => 'Entitas Bisnis 2', 'entity_type' => 'CORPORATE', 'color_hex' => '#0d9488'],
                    ['code' => 'ENT-C', 'name' => 'Entitas Bisnis 3', 'entity_type' => 'CORPORATE', 'color_hex' => '#7c3aed'],
                    ['code' => 'AKD', 'name' => 'Akademik & Riset Siber', 'entity_type' => 'ACADEMIC', 'color_hex' => '#d97706'],
                    ['code' => 'PRS', 'name' => 'Independen / Personal', 'entity_type' => 'PERSONAL', 'color_hex' => '#475569'],
                ];
                foreach ($defaults as $d) {
                    Entity::create($d + ['is_active' => true]);
                }
            }

            return $u;
        });

        Auth::login($user, true);
        $request->session()->regenerate();

        return response()->json([
            'ok' => true,
            'username' => $user->username,
            'display_name' => $user->name,
            'csrf_token' => csrf_token(),
        ]);
    }

    public function login(Request $request): JsonResponse
    {
        $throttleKey = 'opshub-login:' . $request->ip();

        if (RateLimiter::tooManyAttempts($throttleKey, 5)) {
            $seconds = RateLimiter::availableIn($throttleKey);
            return response()->json([
                'ok' => false,
                'error' => "Terlalu banyak percobaan gagal. Coba lagi dalam {$seconds} detik.",
            ], 429);
        }

        $credentials = $request->validate([
            'username' => ['required', 'string'],
            'password' => ['required', 'string'],
        ]);

        $username = strtolower(trim($credentials['username']));

        if (!Auth::attempt(['username' => $username, 'password' => $credentials['password']], true)) {
            RateLimiter::hit($throttleKey, 900);
            return response()->json([
                'ok' => false,
                'error' => 'Username atau password tidak valid.',
            ], 401);
        }

        RateLimiter::clear($throttleKey);
        $request->session()->regenerate();
        $user = Auth::user();

        return response()->json([
            'ok' => true,
            'username' => $user->username,
            'display_name' => $user->name,
            'csrf_token' => csrf_token(),
        ]);
    }

    public function logout(Request $request): JsonResponse
    {
        Auth::logout();
        $request->session()->invalidate();
        $request->session()->regenerateToken();

        return response()->json([
            'ok' => true,
            'csrf_token' => csrf_token(),
        ]);
    }
}
