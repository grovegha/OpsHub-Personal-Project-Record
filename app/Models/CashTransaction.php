<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class CashTransaction extends Model
{
    private const SETTLEMENT_TOLERANCE = 0.001;

    protected $fillable = [
        'user_id',
        'work_log_id',
        'parent_id',
        'tx_date',
        'tx_type',
        'item_label',
        'amount_total',
        'amount_reimbursed',
        'reimbursed_date',
        'receipt_key',
        'notes',
    ];

    protected function casts(): array
    {
        return [
            'user_id' => 'integer',
            'tx_date' => 'date:Y-m-d',
            'reimbursed_date' => 'date:Y-m-d',
            'amount_total' => 'float',
            'amount_reimbursed' => 'float',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }

    public function workLog(): BelongsTo
    {
        return $this->belongsTo(WorkLog::class, 'work_log_id');
    }

    public function parent(): BelongsTo
    {
        return $this->belongsTo(WorkParent::class, 'parent_id');
    }

    public function scopeWithLedgerStatus(Builder $query, string $status): Builder
    {
        $tolerance = self::SETTLEMENT_TOLERANCE;
        return match ($status) {
            'OUTSTANDING' => $query->where('tx_type', 'REIMBURSE')->where(fn ($pending) => $pending
                ->where('amount_reimbursed', '<=', $tolerance)
                ->orWhereRaw('amount_reimbursed + ? < amount_total', [$tolerance])),
            'UNPAID' => $query->where('tx_type', 'REIMBURSE')->where('amount_reimbursed', '<=', $tolerance),
            'PARTIAL' => $query->where('tx_type', 'REIMBURSE')->where('amount_reimbursed', '>', $tolerance)
                ->whereRaw('amount_reimbursed + ? < amount_total', [$tolerance]),
            'PAID' => $query->where('tx_type', 'REIMBURSE')->where('amount_reimbursed', '>', $tolerance)
                ->whereRaw('amount_reimbursed + ? >= amount_total', [$tolerance]),
            default => $query->where('tx_type', $status),
        };
    }

    public function getOutstandingAttribute(): float
    {
        if ($this->tx_type !== 'REIMBURSE') {
            return 0.0;
        }
        return max(0.0, (float) $this->amount_total - (float) $this->amount_reimbursed);
    }

    public function getReimburseStatusAttribute(): string
    {
        if ($this->tx_type !== 'REIMBURSE') {
            return $this->tx_type;
        }
        $total = (float) $this->amount_total;
        $paid = (float) $this->amount_reimbursed;
        if ($paid <= self::SETTLEMENT_TOLERANCE) {
            return 'UNPAID';
        }
        if ($paid + self::SETTLEMENT_TOLERANCE < $total) {
            return 'PARTIAL';
        }
        return 'PAID';
    }
}
