<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class CashTransaction extends Model
{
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
        if ($paid <= 0.001) {
            return 'UNPAID';
        }
        if ($paid + 0.001 < $total) {
            return 'PARTIAL';
        }
        return 'PAID';
    }
}
