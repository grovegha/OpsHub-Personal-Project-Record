<?php

namespace Tests\Feature;

use App\Models\CashTransaction;
use App\Models\Entity;
use App\Models\User;
use App\Models\WorkParent;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class CashLedgerTest extends TestCase
{
    use RefreshDatabase;

    public function test_ledger_filters_before_pagination_and_preserves_user_scope(): void
    {
        $member = User::factory()->create(['username' => 'cash1', 'role' => 'MEMBER', 'is_active' => true]);
        $other = User::factory()->create(['username' => 'cash2', 'role' => 'MEMBER', 'is_active' => true]);
        $own = $this->project($member);
        $private = $this->project($other);
        for ($i = 0; $i < 31; $i++) {
            $this->transaction($own, 'Stok 100% nomor '.$i, $i ? 0 : 50);
        }
        $this->transaction($own, 'Stok 100% lunas', 100);
        $this->transaction($own, 'Stok 100x', 0);
        $this->transaction($own, 'Stok 100% bulan lalu', 0, '2026-11-30');
        $this->transaction($private, 'Stok 100% privat', 0);

        $path = '/opshub-api/cashflow?'.http_build_query([
            'status' => 'OUTSTANDING', 'search' => 'STOK 100%', 'date_from' => '2026-12-01', 'date_to' => '2026-12-31',
        ]);

        $this->actingAs($member)->getJson($path.'&page=1')
            ->assertOk()->assertJsonCount(30, 'transactions')->assertJsonPath('pagination.total', 31);
        $this->getJson($path.'&page=2')->assertOk()->assertJsonCount(1, 'transactions')
            ->assertJsonPath('transactions.0.reimburse_status', 'PARTIAL');
        $this->getJson($path)->assertOk()->assertJsonCount(31, 'transactions')->assertJsonMissingPath('pagination');
        $this->getJson('/opshub-api/cashflow?status=PAID&date_to=2026-12-31&page=1')
            ->assertOk()->assertJsonCount(1, 'transactions')->assertJsonPath('transactions.0.reimburse_status', 'PAID');
        $this->getJson('/opshub-api/cashflow?date_from=2026-12-31&date_to=2026-12-01&page=1')->assertUnprocessable();
    }

    private function project(User $user): WorkParent
    {
        $entity = Entity::create(['user_id' => $user->id, 'code' => 'OPS', 'name' => 'Operasional']);

        return WorkParent::create(['user_id' => $user->id, 'entity_id' => $entity->id, 'title' => 'Gudang']);
    }

    private function transaction(WorkParent $parent, string $label, int $paid, string $date = '2026-12-09'): void
    {
        CashTransaction::create([
            'user_id' => $parent->user_id,
            'parent_id' => $parent->id,
            'tx_date' => $date,
            'tx_type' => 'REIMBURSE',
            'item_label' => $label,
            'amount_total' => 100,
            'amount_reimbursed' => $paid,
        ]);
    }
}
