<?php

namespace App\Services;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;
use RuntimeException;

class OpsHubAiClient
{
    public static function isConfigured(): bool
    {
        return (bool) config('services.opshub_ai.enabled') && filled(config('services.opshub_ai.key'));
    }

    public static function provider(): string
    {
        $raw = strtolower(trim((string) config('services.opshub_ai.provider', 'openai')));

        return in_array($raw, ['openai', 'gemini', 'openai_compatible'], true) ? $raw : 'openai';
    }

    public static function model(): string
    {
        $configured = trim((string) config('services.opshub_ai.model', ''));
        if ($configured !== '') {
            return $configured;
        }

        return self::provider() === 'gemini' ? 'gemini-2.5-flash' : 'gpt-4.1-mini';
    }

    /**
     * Request strict JSON output from the configured AI provider.
     *
     * @param  array<string, mixed>  $payload
     * @param  array<string, mixed>  $schema
     * @param  array{mime: string, base64: string}|null  $imageAttachment
     * @return array<string, mixed>
     */
    public function generateJson(
        string $instructions,
        array $payload,
        array $schema,
        string $schemaName,
        int $maxTokens = 800,
        ?array $imageAttachment = null,
    ): array {
        $provider = self::provider();

        return match ($provider) {
            'gemini' => $this->callGemini($instructions, $payload, $schema, $maxTokens, $imageAttachment),
            'openai_compatible' => $this->callOpenAiCompatible($instructions, $payload, $schema, $maxTokens, $imageAttachment),
            default => $this->callOpenAiResponses($instructions, $payload, $schema, $schemaName, $maxTokens, $imageAttachment),
        };
    }

    /**
     * @param  array<string, mixed>  $payload
     * @param  array<string, mixed>  $schema
     * @param  array{mime: string, base64: string}|null  $imageAttachment
     * @return array<string, mixed>
     */
    private function callOpenAiResponses(
        string $instructions,
        array $payload,
        array $schema,
        string $schemaName,
        int $maxTokens,
        ?array $imageAttachment,
    ): array {
        $key = (string) config('services.opshub_ai.key');
        $jsonInput = json_encode($payload, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);

        $inputField = $imageAttachment === null
            ? $jsonInput
            : [[
                'role' => 'user',
                'content' => [
                    ['type' => 'input_text', 'text' => $jsonInput],
                    [
                        'type' => 'input_image',
                        'image_url' => 'data:' . $imageAttachment['mime'] . ';base64,' . $imageAttachment['base64'],
                    ],
                ],
            ]];

        try {
            $response = Http::withToken($key)->acceptJson()->connectTimeout(5)->timeout(25)
                ->post('https://api.openai.com/v1/responses', [
                    'model' => self::model(),
                    'store' => false,
                    'max_output_tokens' => $maxTokens,
                    'instructions' => $instructions,
                    'input' => $inputField,
                    'text' => ['format' => [
                        'type' => 'json_schema',
                        'name' => $schemaName,
                        'strict' => true,
                        'schema' => $schema,
                    ]],
                ]);
        } catch (ConnectionException) {
            throw new RuntimeException('Layanan AI (OpenAI) tidak dapat dihubungi. Coba lagi nanti.', 503);
        }

        $text = collect($response->json('output', []))
            ->where('type', 'message')->pluck('content')->collapse()
            ->firstWhere('type', 'output_text')['text'] ?? '';

        $decoded = $this->decodeJsonText((string) $text);
        if (!$response->successful() || $response->json('status') !== 'completed' || !is_array($decoded)) {
            throw new RuntimeException('Respons AI belum tersedia. Coba lagi nanti.', 502);
        }

        return $decoded;
    }

    /**
     * @param  array<string, mixed>  $payload
     * @param  array<string, mixed>  $schema
     * @param  array{mime: string, base64: string}|null  $imageAttachment
     * @return array<string, mixed>
     */
    private function callGemini(
        string $instructions,
        array $payload,
        array $schema,
        int $maxTokens,
        ?array $imageAttachment,
    ): array {
        $key = (string) config('services.opshub_ai.key');
        $model = self::model();
        $endpoint = 'https://generativelanguage.googleapis.com/v1beta/models/' . rawurlencode($model) . ':generateContent';

        $parts = [
            ['text' => json_encode($payload, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE)],
        ];
        if ($imageAttachment !== null) {
            $parts[] = [
                'inlineData' => [
                    'mimeType' => $imageAttachment['mime'],
                    'data' => $imageAttachment['base64'],
                ],
            ];
        }

        try {
            $response = Http::withHeaders(['x-goog-api-key' => $key])
                ->acceptJson()
                ->connectTimeout(5)
                ->timeout(25)
                ->post($endpoint, [
                    'systemInstruction' => [
                        'parts' => [['text' => $instructions]],
                    ],
                    'contents' => [
                        ['role' => 'user', 'parts' => $parts],
                    ],
                    'generationConfig' => [
                        'responseMimeType' => 'application/json',
                        'responseSchema' => $this->toGeminiSchema($schema),
                        'maxOutputTokens' => $maxTokens,
                    ],
                ]);
        } catch (ConnectionException) {
            throw new RuntimeException('Layanan AI (Gemini) tidak dapat dihubungi. Coba lagi nanti.', 503);
        }

        $text = (string) ($response->json('candidates.0.content.parts.0.text') ?? '');
        $decoded = $this->decodeJsonText($text);
        if (!$response->successful() || !is_array($decoded)) {
            throw new RuntimeException('Respons AI Gemini belum tersedia. Coba lagi nanti.', 502);
        }

        return $decoded;
    }

    /**
     * @param  array<string, mixed>  $payload
     * @param  array<string, mixed>  $schema
     * @param  array{mime: string, base64: string}|null  $imageAttachment
     * @return array<string, mixed>
     */
    private function callOpenAiCompatible(
        string $instructions,
        array $payload,
        array $schema,
        int $maxTokens,
        ?array $imageAttachment,
    ): array {
        $key = (string) config('services.opshub_ai.key');
        $baseUrl = rtrim((string) (config('services.opshub_ai.base_url') ?: 'https://api.openai.com/v1'), '/');
        $jsonInput = json_encode($payload, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);

        $userContent = $imageAttachment === null
            ? $jsonInput
            : [
                ['type' => 'text', 'text' => $jsonInput],
                [
                    'type' => 'image_url',
                    'image_url' => [
                        'url' => 'data:' . $imageAttachment['mime'] . ';base64,' . $imageAttachment['base64'],
                    ],
                ],
            ];

        $schemaHint = json_encode($schema, JSON_UNESCAPED_UNICODE);

        try {
            $response = Http::withToken($key)->acceptJson()->connectTimeout(5)->timeout(25)
                ->post($baseUrl . '/chat/completions', [
                    'model' => self::model(),
                    'max_tokens' => $maxTokens,
                    'response_format' => ['type' => 'json_object'],
                    'messages' => [
                        ['role' => 'system', 'content' => $instructions . "\nReturn ONLY valid JSON matching schema: " . $schemaHint],
                        ['role' => 'user', 'content' => $userContent],
                    ],
                ]);
        } catch (ConnectionException) {
            throw new RuntimeException('Layanan AI tidak dapat dihubungi. Coba lagi nanti.', 503);
        }

        $text = (string) ($response->json('choices.0.message.content') ?? '');
        $decoded = $this->decodeJsonText($text);
        if (!$response->successful() || !is_array($decoded)) {
            throw new RuntimeException('Respons AI belum tersedia. Coba lagi nanti.', 502);
        }

        return $decoded;
    }

    /**
     * @return array<string, mixed>|null
     */
    private function decodeJsonText(string $text): ?array
    {
        $clean = trim($text);
        if ($clean === '') {
            return null;
        }
        if (preg_match('/^```(?:json)?\s*(.*?)\s*```$/s', $clean, $m)) {
            $clean = $m[1];
        }
        $decoded = json_decode($clean, true);

        return is_array($decoded) ? $decoded : null;
    }

    /**
     * Convert standard JSON Schema subset to Gemini responseSchema format.
     *
     * @param  array<string, mixed>  $schema
     * @return array<string, mixed>
     */
    private function toGeminiSchema(array $schema): array
    {
        $out = [];
        $type = $schema['type'] ?? 'string';
        $nullable = false;

        if (is_array($type)) {
            $nullable = in_array('null', $type, true);
            $nonNull = array_values(array_filter($type, fn ($t) => $t !== 'null'));
            $type = $nonNull[0] ?? 'string';
        }

        $out['type'] = strtoupper((string) $type);
        if ($nullable) {
            $out['nullable'] = true;
        }

        if (isset($schema['properties']) && is_array($schema['properties'])) {
            $out['properties'] = [];
            foreach ($schema['properties'] as $k => $prop) {
                $out['properties'][$k] = $this->toGeminiSchema($prop);
            }
        }
        if (isset($schema['items']) && is_array($schema['items'])) {
            $out['items'] = $this->toGeminiSchema($schema['items']);
        }
        if (isset($schema['required']) && is_array($schema['required'])) {
            $out['required'] = $schema['required'];
        }

        return $out;
    }
}
