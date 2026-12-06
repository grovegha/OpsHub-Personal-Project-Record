<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class WorkParent extends Model
{
    protected $fillable = [
        'entity_id',
        'title',
        'role_tag',
        'tracking_mode',
        'progress_pct',
        'description',
        'status',
    ];

    protected function casts(): array
    {
        return [
            'progress_pct' => 'integer',
        ];
    }

    public function entity(): BelongsTo
    {
        return $this->belongsTo(Entity::class, 'entity_id');
    }

    public function logs(): HasMany
    {
        return $this->hasMany(WorkLog::class, 'parent_id');
    }

    public function cashTransactions(): HasMany
    {
        return $this->hasMany(CashTransaction::class, 'parent_id');
    }

    public function plans(): HasMany
    {
        return $this->hasMany(NextPlan::class, 'parent_id');
    }
}
