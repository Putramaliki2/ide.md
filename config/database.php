<?php
$dbHost = getenv('DB_HOST');
$dbName = getenv('DB_NAME');
$dbUser = getenv('DB_USER');
$dbPassword = getenv('DB_PASS');
$dbPort = getenv('DB_PORT') ?: '3306';

foreach ([
    'DB_HOST' => $dbHost,
    'DB_NAME' => $dbName,
    'DB_USER' => $dbUser,
    'DB_PASS' => $dbPassword,
] as $name => $value) {
    if ($value === false || trim($value) === '') {
        throw new RuntimeException('Environment variable ' . $name . ' must be configured.');
    }
}

if (strcasecmp($dbUser, 'root') === 0) {
    throw new RuntimeException('Configure a dedicated non-root database user in DB_USER.');
}

try {
    if (!ctype_digit($dbPort) || (int) $dbPort < 1 || (int) $dbPort > 65535) {
        throw new RuntimeException('DB_PORT must be a valid TCP port.');
    }

    $pdo = new PDO(
        'mysql:host=' . $dbHost . ';port=' . $dbPort . ';dbname=' . $dbName . ';charset=utf8mb4',
        $dbUser,
        $dbPassword,
        [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
        ]
    );
} catch (PDOException $exception) {
    error_log('Database connection failed: ' . $exception->getMessage());
    throw new RuntimeException('Database connection failed. Check server logs and database configuration.', 0, $exception);
}
