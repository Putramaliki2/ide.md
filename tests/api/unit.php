<?php
declare(strict_types=1);

require_once __DIR__ . '/../../config/helpers.php';

$passed = 0;
$failed = 0;

$_SERVER['HTTP_X_FORWARDED_PROTO'] = 'https';
start_secure_session();

function test(string $name, callable $case): void
{
    global $passed, $failed;
    try {
        $case();
        $passed++;
        echo "PASS: {$name}\n";
    } catch (Throwable $exception) {
        $failed++;
        fwrite(STDERR, "FAIL: {$name} — {$exception->getMessage()}\n");
    }
}

function assert_true(bool $condition, string $message): void
{
    if (!$condition) {
        throw new RuntimeException($message);
    }
}

function assert_api_error(callable $callback, int $status): void
{
    try {
        $callback();
    } catch (ApiException $exception) {
        assert_true($exception->httpStatus === $status, 'Unexpected API status.');
        return;
    }
    throw new RuntimeException('Expected an API validation exception.');
}

test('UUIDs are valid version 4 identifiers', static function (): void {
    $uuid = api_uuid();
    assert_true(
        preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/D', $uuid) === 1,
        'Generated UUID has an invalid format.'
    );
});

test('UTF-8 character counts handle Indonesian text and emoji', static function (): void {
    assert_true(api_text_length('Barang temuan') === 13, 'Unexpected Indonesian text length.');
    assert_true(api_text_length('🧭') === 1, 'Emoji must count as one character.');
});

test('required strings are trimmed and bounded', static function (): void {
    assert_true(api_required_string(['name' => '  Tas  '], 'name', 3) === 'Tas', 'Value was not trimmed.');
    assert_api_error(static fn() => api_required_string(['name' => ' '], 'name', 10), 422);
    assert_api_error(static fn() => api_required_string(['name' => 'four'], 'name', 3), 422);
});

test('date validation accepts calendar dates and rejects impossible dates', static function (): void {
    assert_true(api_validate_date('2026-12-02') === '2026-12-02', 'Valid date was rejected.');
    assert_api_error(static fn() => api_validate_date('2026-02-30'), 422);
    assert_api_error(static fn() => api_validate_date('02/12/2026'), 422);
});

test('secure session cookies use HttpOnly, SameSite Lax, and forwarded HTTPS', static function (): void {
    $cookie = session_get_cookie_params();
    assert_true($cookie['httponly'] === true, 'Session cookie is not HttpOnly.');
    assert_true($cookie['samesite'] === 'Lax', 'Unexpected SameSite policy.');
    assert_true($cookie['secure'] === true, 'HTTPS session cookie is not Secure.');
});

test('CSRF token is stable within a session and rejects missing tokens', static function (): void {
    $token = api_csrf_token();
    assert_true(hash_equals($token, api_csrf_token()), 'CSRF token changed unexpectedly.');
    $_SERVER['HTTP_X_CSRF_TOKEN'] = '';
    assert_api_error(static fn() => api_require_csrf(), 403);
    $_SERVER['HTTP_X_CSRF_TOKEN'] = $token;
    api_require_csrf();
});

if (session_status() === PHP_SESSION_ACTIVE) {
    session_destroy();
}

echo "{$passed} passed, {$failed} failed\n";
if ($failed > 0) {
    exit(1);
}
