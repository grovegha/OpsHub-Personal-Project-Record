<?php

use App\Http\Controllers\AiAssistantController;
use App\Http\Controllers\AuthController;
use App\Http\Controllers\OpsHubController;
use App\Http\Controllers\ReportAndBackupController;
use App\Http\Controllers\WorkLogDraftController;
use Illuminate\Support\Facades\Route;

Route::get('/', fn () => view('opshub'));

Route::prefix('opshub-api')->group(function () {
    Route::get('/auth/status', [AuthController::class, 'status']);
    Route::post('/auth/setup', [AuthController::class, 'setupOwner']);
    Route::post('/auth/login', [AuthController::class, 'login']);
    Route::post('/auth/logout', [AuthController::class, 'logout']);

    Route::middleware('auth')->group(function () {
        Route::post('/auth/profile', [AuthController::class, 'updateProfile']);
        Route::post('/users/init-superadmin', [AuthController::class, 'initSuperadmin']);
        Route::get('/users', [AuthController::class, 'listUsers']);
        Route::post('/users/save', [AuthController::class, 'saveUser']);

        Route::get('/bootstrap', [OpsHubController::class, 'bootstrap']);
        Route::post('/entities/save', [OpsHubController::class, 'saveEntity']);
        Route::post('/entities/delete', [OpsHubController::class, 'deleteEntity']);
        Route::post('/parents/save', [OpsHubController::class, 'saveParent']);
        Route::post('/parents/delete', [OpsHubController::class, 'deleteParent']);

        Route::get('/daily', [OpsHubController::class, 'getDaily']);
        Route::post('/daily/header', [OpsHubController::class, 'saveDailyHeader']);
        Route::post('/daily/log/suggest', WorkLogDraftController::class)->middleware('throttle:6,1');
        Route::post('/daily/log/save', [OpsHubController::class, 'saveWorkLog']);
        Route::post('/daily/log/delete', [OpsHubController::class, 'deleteWorkLog']);
        Route::get('/logs/search', [OpsHubController::class, 'searchWorkLogs']);

        Route::post('/plans/save', [OpsHubController::class, 'savePlan']);
        Route::post('/plans/reschedule', [OpsHubController::class, 'reschedulePlan']);
        Route::post('/plans/status', [OpsHubController::class, 'updatePlanStatus']);
        Route::post('/plans/delete', [OpsHubController::class, 'deletePlan']);

        Route::get('/cashflow', [OpsHubController::class, 'getCashflow']);
        Route::get('/cashflow/export-csv', [ReportAndBackupController::class, 'exportCashflowCsv']);
        Route::post('/cashflow/save', [OpsHubController::class, 'saveCashTx']);
        Route::post('/cashflow/settle', [OpsHubController::class, 'settleReimburse']);
        Route::post('/cashflow/settle-batch', [OpsHubController::class, 'settleReimburseBatch']);
        Route::post('/cashflow/delete', [OpsHubController::class, 'deleteCashTx']);

        Route::get('/reports/period', [ReportAndBackupController::class, 'getPeriodReport']);
        Route::get('/reports/export-csv', [ReportAndBackupController::class, 'exportPeriodCsv']);
        Route::post('/reports/ai-summary', [AiAssistantController::class, 'summarizePeriod'])->middleware('throttle:4,1');

        Route::post('/receipts/upload', [ReportAndBackupController::class, 'uploadReceipt']);
        Route::post('/receipts/ocr', [AiAssistantController::class, 'extractReceipt'])->middleware('throttle:6,1');
        Route::get('/receipts/{filename}', [ReportAndBackupController::class, 'streamReceipt'])
            ->where('filename', '[a-zA-Z0-9_.-]+');

        Route::get('/backup/export', [ReportAndBackupController::class, 'exportBackup']);
        Route::get('/backup/export-zip', [ReportAndBackupController::class, 'exportBackupZip']);
        Route::post('/backup/import', [ReportAndBackupController::class, 'importBackup']);
        Route::get('/storage/orphans', [ReportAndBackupController::class, 'auditOrphanReceipts']);
        Route::post('/storage/orphans/sweep', [ReportAndBackupController::class, 'sweepOrphanReceipts']);
        Route::post('/demo/clear', [ReportAndBackupController::class, 'clearAllData']);
    });
});

Route::get('/login', fn () => redirect('/'))->name('login');
