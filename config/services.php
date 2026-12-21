<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Third Party Services
    |--------------------------------------------------------------------------
    |
    | This file is for storing the credentials for third party services such
    | as Resend, Postmark, AWS, and more. This file provides the de facto
    | location for this type of information, allowing packages to have
    | a conventional file to locate the various service credentials.
    |
    */

    'postmark' => [
        'key' => env('POSTMARK_API_KEY'),
    ],

    'resend' => [
        'key' => env('RESEND_API_KEY'),
    ],

    'ses' => [
        'key' => env('AWS_ACCESS_KEY_ID'),
        'secret' => env('AWS_SECRET_ACCESS_KEY'),
        'region' => env('AWS_DEFAULT_REGION', 'us-east-1'),
    ],

    'opshub_ai' => [
        'enabled' => env('OPSHUB_AI_ENABLED', false),
        'provider' => env('OPSHUB_AI_PROVIDER', 'openai'),
        'key' => env('OPSHUB_AI_KEY') ?: env('OPENAI_API_KEY') ?: env('GEMINI_API_KEY'),
        'model' => env('OPSHUB_AI_MODEL', 'gpt-4.1-mini'),
        'base_url' => env('OPSHUB_AI_BASE_URL'),
    ],

    'slack' => [
        'notifications' => [
            'bot_user_oauth_token' => env('SLACK_BOT_USER_OAUTH_TOKEN'),
            'channel' => env('SLACK_BOT_USER_DEFAULT_CHANNEL'),
        ],
    ],

];
