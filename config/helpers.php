<?php
declare(strict_types=1);

const KATEGORI = ['Dompet dan tas', 'Elektronik', 'Kunci', 'Dokumen dan kartu', 'Pakaian dan aksesori', 'Lainnya'];

final class ApiException extends RuntimeException
{
    public function __construct(public readonly int $httpStatus, string $message)
    {
        parent::__construct($message);
    }
}

function start_secure_session(): void
{
    if (session_status() === PHP_SESSION_ACTIVE) {
        return;
    }

    ini_set('session.use_strict_mode', '1');
    ini_set('session.use_only_cookies', '1');
    $forwardedProto = strtolower(trim(explode(',', $_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')[0]));
    $secure = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || $forwardedProto === 'https';
    session_set_cookie_params([
        'lifetime' => 0,
        'path' => '/',
        'secure' => $secure,
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
    session_start();
}

function api_json_response(array $payload, int $status = 200): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store, private');
    header('X-Content-Type-Options: nosniff');
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

function api_error(int $status, string $message): never
{
    throw new ApiException($status, $message);
}

function api_request_json(): array
{
    $contentType = strtolower(trim(explode(';', $_SERVER['CONTENT_TYPE'] ?? '')[0]));
    if ($contentType !== 'application/json') {
        api_error(415, 'Content-Type must be application/json.');
    }

    $raw = file_get_contents('php://input');
    if ($raw === false || $raw === '') {
        api_error(400, 'A JSON request body is required.');
    }

    try {
        $decoded = json_decode($raw, false, 32, JSON_THROW_ON_ERROR);
    } catch (JsonException) {
        api_error(400, 'The request body must be valid JSON.');
    }

    if (!$decoded instanceof stdClass) {
        api_error(400, 'The JSON request body must be an object.');
    }
    return get_object_vars($decoded);
}

function api_csrf_token(): string
{
    if (!isset($_SESSION['csrf_token']) || !is_string($_SESSION['csrf_token'])) {
        $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
    }
    return $_SESSION['csrf_token'];
}

function api_require_csrf(): void
{
    $provided = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
    if (!is_string($provided) || !hash_equals(api_csrf_token(), $provided)) {
        api_error(403, 'CSRF token is missing or invalid.');
    }
}

function api_current_user(PDO $pdo): ?array
{
    $userId = $_SESSION['user_id'] ?? null;
    if (!is_string($userId)) {
        return null;
    }

    $statement = $pdo->prepare('SELECT user_id, email, role FROM profiles WHERE user_id = :user_id');
    $statement->execute(['user_id' => $userId]);
    $user = $statement->fetch();
    if (!$user) {
        unset($_SESSION['user_id']);
        return null;
    }
    return $user;
}

function api_require_user(PDO $pdo): array
{
    $user = api_current_user($pdo);
    if ($user === null) {
        api_error(401, 'Authentication is required.');
    }
    return $user;
}

function api_require_admin(PDO $pdo): array
{
    $user = api_require_user($pdo);
    if ($user['role'] !== 'admin') {
        api_error(403, 'Administrator access is required.');
    }
    return $user;
}

function api_uuid(): string
{
    $bytes = random_bytes(16);
    $bytes[6] = chr((ord($bytes[6]) & 0x0f) | 0x40);
    $bytes[8] = chr((ord($bytes[8]) & 0x3f) | 0x80);
    $hex = bin2hex($bytes);
    return substr($hex, 0, 8) . '-' . substr($hex, 8, 4) . '-' . substr($hex, 12, 4) . '-'
        . substr($hex, 16, 4) . '-' . substr($hex, 20);
}

function api_text_length(string $value): int
{
    $count = preg_match_all('/./us', $value);
    if ($count === false) {
        api_error(422, 'Text fields must contain valid UTF-8.');
    }
    return $count;
}

function api_required_string(array $body, string $key, int $maxLength): string
{
    $value = $body[$key] ?? null;
    if (!is_string($value)) {
        api_error(422, ucfirst($key) . ' is required.');
    }
    $value = trim($value);
    $length = api_text_length($value);
    if ($length < 1 || $length > $maxLength) {
        api_error(422, ucfirst($key) . ' must be between 1 and ' . $maxLength . ' characters.');
    }
    return $value;
}

function api_validate_date(mixed $value): string
{
    if (!is_string($value) || !preg_match('/^\d{4}-\d{2}-\d{2}$/D', $value)) {
        api_error(422, 'Date must use the YYYY-MM-DD format.');
    }
    $date = DateTimeImmutable::createFromFormat('!Y-m-d', $value);
    $errors = DateTimeImmutable::getLastErrors();
    if (!$date || ($errors !== false && ($errors['warning_count'] || $errors['error_count']))
        || $date->format('Y-m-d') !== $value) {
        api_error(422, 'Date is not a valid calendar date.');
    }
    return $value;
}

function e(mixed $value): string
{
    return htmlspecialchars((string) $value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

function redirect(string $to): never
{
    header('Location: ' . $to, true, 302);
    exit;
}

function flash(?string $message = null): ?string
{
    if ($message !== null) {
        $_SESSION['flash'] = $message;
        return null;
    }
    $stored = $_SESSION['flash'] ?? null;
    unset($_SESSION['flash']);
    return is_string($stored) ? $stored : null;
}

function tanggal(string $date): string
{
    return date('d/m/Y', strtotime($date));
}

function kelasStatus(array $row): string
{
    return $row['status'] === 'dikembalikan' ? 'kembali' : $row['jenis'];
}

function labelStatus(array $row): string
{
    return ['kembali' => 'Sudah kembali', 'hilang' => 'Hilang', 'temuan' => 'Temuan'][kelasStatus($row)];
}
