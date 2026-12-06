<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Entity extends Model
{
    protected $fillable = [
        'code',
        'name',
        'entity_type',
        'color_hex',
        'is_active',
    ];

    protected function casts(): array
    {
        return [
            'is_active' => 'boolean',
        ];
    }

    public function parents(): HasMany
    {
        return $this->hasMany(WorkParent::class, 'entity_id');
    }
}
