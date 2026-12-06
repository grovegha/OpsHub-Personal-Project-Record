<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class DailyReport extends Model
{
    protected $fillable = [
        'report_date',
        'report_time',
        'general_note',
    ];

    protected function casts(): array
    {
        return [
            'report_date' => 'date:Y-m-d',
        ];
    }

    public function logs(): HasMany
    {
        return $this->hasMany(WorkLog::class, 'daily_report_id');
    }
}
