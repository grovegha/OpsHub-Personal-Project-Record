<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class WorkLog extends Model
{
    protected $fillable = [
        'user_id',
        'daily_report_id',
        'report_date',
        'log_time',
        'parent_id',
        'work_description',
        'output_summary',
        'progress_before',
        'progress_after',
        'attachments_json',
        'external_link',
        'from_plan_id',
    ];

    protected function casts(): array
    {
        return [
            'user_id' => 'integer',
            'report_date' => 'date:Y-m-d',
            'progress_before' => 'integer',
            'progress_after' => 'integer',
            'attachments_json' => 'array',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }

    public function dailyReport(): BelongsTo
    {
        return $this->belongsTo(DailyReport::class, 'daily_report_id');
    }

    public function parent(): BelongsTo
    {
        return $this->belongsTo(WorkParent::class, 'parent_id');
    }

    public function cashTransactions(): HasMany
    {
        return $this->hasMany(CashTransaction::class, 'work_log_id');
    }
}
