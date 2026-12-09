<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class NextPlan extends Model
{
    protected $fillable = [
        'user_id',
        'source_date',
        'target_date',
        'parent_id',
        'plan_text',
        'status',
        'completed_log_id',
    ];

    protected function casts(): array
    {
        return [
            'user_id' => 'integer',
            'source_date' => 'date:Y-m-d',
            'target_date' => 'date:Y-m-d',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }

    public function parent(): BelongsTo
    {
        return $this->belongsTo(WorkParent::class, 'parent_id');
    }
}
