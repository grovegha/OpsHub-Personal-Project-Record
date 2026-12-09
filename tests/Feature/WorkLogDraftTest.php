<?php

namespace Tests\Feature;

use App\Models\Entity;
use App\Models\User;
use App\Models\WorkLog;
use App\Models\WorkParent;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class WorkLogDraftTest extends TestCase
{
    use RefreshDatabase;

    public function test_suggestions_use_only_the_members_projects_and_create_no_log(): void
    {
        config(['services.opshub_ai.enabled' => true, 'services.opshub_ai.key' => 'fake-test-key']);
        $member = User::factory()->create(['username' => 'member1', 'role' => 'MEMBER', 'is_active' => true]);
        $other = User::factory()->create(['username' => 'member2', 'role' => 'MEMBER', 'is_active' => true]);
        $project = $this->projectFor($member, 'Gudang');
        $otherProject = $this->projectFor($other, 'Proyek privat');

        Http::preventStrayRequests();
        Http::fake(['https://api.openai.com/v1/responses' => Http::response([
            'status' => 'completed',
            'output' => [[
                'type' => 'message',
                'content' => [[
                    'type' => 'output_text',
                    'text' => json_encode([
                        'parent_id' => $otherProject->id,
                        'description' => 'Mengecek stok gudang.',
                        'output' => '',
                        'follow_up' => '',
                    ]),
                ]],
            ]],
        ])]);

        $this->actingAs($member)->postJson('/opshub-api/daily/log/suggest', ['note' => 'Cek stok gudang'])
            ->assertOk()->assertJsonPath('parent_id', null)->assertJsonPath('description', 'Mengecek stok gudang.');

        Http::assertSent(function (Request $request) use ($project) {
            $payload = json_decode($request['input'], true);

            return $request['store'] === false && array_column($payload['projects'], 'id') === [$project->id];
        });
        $this->assertDatabaseCount(WorkLog::class, 0);
    }

    public function test_disabled_ai_and_read_only_accounts_send_no_request(): void
    {
        Http::fake();
        config(['services.opshub_ai.enabled' => false, 'services.opshub_ai.key' => 'fake-test-key']);
        $member = User::factory()->create(['username' => 'member1', 'role' => 'MEMBER', 'is_active' => true]);
        $admin = User::factory()->create(['username' => 'admin1', 'role' => 'SUPERADMIN', 'is_active' => true]);

        $this->actingAs($member)->postJson('/opshub-api/daily/log/suggest', ['note' => 'Cek stok'])->assertNotFound();
        config(['services.opshub_ai.enabled' => true]);
        $this->actingAs($admin)->postJson('/opshub-api/daily/log/suggest', ['note' => 'Cek stok'])->assertForbidden();
        Http::assertNothingSent();
    }

    private function projectFor(User $user, string $title): WorkParent
    {
        $entity = Entity::create(['user_id' => $user->id, 'code' => 'QA', 'name' => 'Pengujian']);

        return WorkParent::create(['user_id' => $user->id, 'entity_id' => $entity->id, 'title' => $title]);
    }
}
