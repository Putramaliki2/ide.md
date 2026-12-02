<?php
declare(strict_types=1);

require_once __DIR__ . '/../../config/helpers.php';

start_secure_session();
header('X-Frame-Options: DENY');
header('Referrer-Policy: same-origin');

try {
    require __DIR__ . '/../../config/database.php';
    api_dispatch($pdo);
} catch (ApiException $exception) {
    api_json_response(['error' => $exception->getMessage()], $exception->httpStatus);
} catch (PDOException $exception) {
    error_log('Lost & Found API database error: ' . $exception->getMessage());
    api_json_response(['error' => 'A database operation failed.'], 500);
} catch (Throwable $exception) {
    error_log('Lost & Found API error: ' . $exception->getMessage());
    api_json_response(['error' => 'An unexpected server error occurred.'], 500);
}

function api_dispatch(PDO $pdo): never
{
    $method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
    $path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
    if (!is_string($path)) {
        api_error(400, 'Invalid request path.');
    }
    $path = rtrim($path, '/') ?: '/';

    if ($method === 'GET' && $path === '/api/me') {
        $user = api_current_user($pdo);
        api_json_response([
            'authenticated' => $user !== null,
            'user' => $user === null ? null : [
                'id' => $user['user_id'],
                'email' => $user['email'],
                'role' => $user['role'],
            ],
            'csrf_token' => api_csrf_token(),
        ]);
    }

    if ($method === 'POST' && in_array($path, ['/api/register', '/api/login', '/api/logout'], true)) {
        api_require_csrf();
        $body = api_request_json();
        if ($path === '/api/register') {
            api_register($pdo, $body);
        }
        if ($path === '/api/login') {
            api_login($pdo, $body);
        }
        api_logout();
    }

    if ($method === 'GET' && $path === '/api/items') {
        api_list_items($pdo);
    }
    if ($method === 'POST' && $path === '/api/items') {
        api_require_csrf();
        api_create_item($pdo, api_require_user($pdo), api_request_json());
    }
    if ($method === 'DELETE' && preg_match('~^/api/items/([0-9a-f-]{36})$~iD', $path, $match)) {
        api_require_csrf();
        api_delete_item($pdo, api_require_user($pdo), strtolower($match[1]));
    }

    if ($method === 'GET' && $path === '/api/claims') {
        api_list_claims($pdo, api_require_user($pdo));
    }
    if ($method === 'POST' && $path === '/api/claims') {
        api_require_csrf();
        api_create_claim($pdo, api_require_user($pdo), api_request_json());
    }

    if ($method === 'GET' && $path === '/api/admin/items') {
        api_require_admin($pdo);
        $rows = $pdo->query('SELECT * FROM lostfound_items ORDER BY created_at DESC, id')->fetchAll();
        api_json_response(['items' => $rows]);
    }
    if ($method === 'GET' && $path === '/api/admin/claims') {
        api_require_admin($pdo);
        $rows = $pdo->query(
            'SELECT c.*, i.type AS item_type
             FROM lostfound_claims c
             JOIN lostfound_items i ON i.id = c.item_id
             ORDER BY c.created_at DESC, c.id'
        )->fetchAll();
        api_json_response(['claims' => $rows]);
    }
    if ($method === 'POST' && $path === '/api/admin/review-report') {
        api_require_csrf();
        api_require_admin($pdo);
        api_review_report($pdo, api_request_json());
    }
    if ($method === 'POST' && $path === '/api/admin/review-claim') {
        api_require_csrf();
        api_require_admin($pdo);
        api_review_claim($pdo, api_request_json());
    }

    api_error(404, 'API endpoint not found.');
}

function api_register(PDO $pdo, array $body): never
{
    $email = strtolower(api_required_string($body, 'email', 254));
    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
        api_error(422, 'A valid email address is required.');
    }
    $password = $body['password'] ?? null;
    if (!is_string($password) || strlen($password) < 8 || strlen($password) > 72) {
        api_error(422, 'Password must be between 8 and 72 bytes.');
    }

    $userId = api_uuid();
    try {
        $statement = $pdo->prepare(
            'INSERT INTO profiles (user_id, email, password_hash, role)
             VALUES (:user_id, :email, :password_hash, \'user\')'
        );
        $statement->execute([
            'user_id' => $userId,
            'email' => $email,
            'password_hash' => password_hash($password, PASSWORD_DEFAULT),
        ]);
    } catch (PDOException $exception) {
        if ($exception->getCode() === '23000') {
            api_error(409, 'An account with this email already exists.');
        }
        throw $exception;
    }

    session_regenerate_id(true);
    $_SESSION['user_id'] = $userId;
    $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
    api_json_response([
        'user' => ['id' => $userId, 'email' => $email, 'role' => 'user'],
        'csrf_token' => $_SESSION['csrf_token'],
    ], 201);
}

function api_login(PDO $pdo, array $body): never
{
    $email = strtolower(api_required_string($body, 'email', 254));
    $password = $body['password'] ?? null;
    if (!is_string($password)) {
        api_error(422, 'Email and password are required.');
    }
    if (strlen($password) > 72) {
        api_error(422, 'Password must not exceed 72 bytes.');
    }
    $statement = $pdo->prepare('SELECT user_id, email, password_hash, role FROM profiles WHERE email = :email');
    $statement->execute(['email' => $email]);
    $user = $statement->fetch();
    if (!$user || !password_verify($password, $user['password_hash'])) {
        api_error(401, 'Email or password is incorrect.');
    }
    if (password_needs_rehash($user['password_hash'], PASSWORD_DEFAULT)) {
        $update = $pdo->prepare('UPDATE profiles SET password_hash = :password_hash WHERE user_id = :user_id');
        $update->execute([
            'password_hash' => password_hash($password, PASSWORD_DEFAULT),
            'user_id' => $user['user_id'],
        ]);
    }

    session_regenerate_id(true);
    $_SESSION['user_id'] = $user['user_id'];
    $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
    api_json_response([
        'user' => ['id' => $user['user_id'], 'email' => $user['email'], 'role' => $user['role']],
        'csrf_token' => $_SESSION['csrf_token'],
    ]);
}

function api_logout(): never
{
    $_SESSION = [];
    session_regenerate_id(true);
    $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
    api_json_response(['logged_out' => true, 'csrf_token' => $_SESSION['csrf_token']]);
}

function api_list_items(PDO $pdo): never
{
    $user = api_current_user($pdo);
    $viewerId = $user['user_id'] ?? null;
    $statement = $pdo->prepare(
        'SELECT i.id, i.type, i.name, i.category, i.location, i.date, i.description, i.status,
                i.photo, i.created_at,
                EXISTS(SELECT 1 FROM lostfound_claims c WHERE c.item_id = i.id AND c.status = \'pending\')
                    AS has_pending_claim,
                (i.user_id = :owner_viewer_id) AS is_owner,
                CASE WHEN i.user_id = :contact_viewer_id THEN i.contact ELSE NULL END AS contact
         FROM lostfound_items i
         WHERE i.review_status = \'verified\'
         ORDER BY i.date DESC, i.created_at DESC, i.id'
    );
    $statement->execute([
        'owner_viewer_id' => $viewerId,
        'contact_viewer_id' => $viewerId,
    ]);

    $ownItems = [];
    if ($user !== null) {
        $own = $pdo->prepare(
            'SELECT id, type, name, category, location, date, description, contact, status,
                    review_status, created_at
             FROM lostfound_items WHERE user_id = :user_id ORDER BY created_at DESC, id'
        );
        $own->execute(['user_id' => $user['user_id']]);
        $ownItems = $own->fetchAll();
    }
    api_json_response(['items' => $statement->fetchAll(), 'own_items' => $ownItems]);
}

function api_create_item(PDO $pdo, array $user, array $body): never
{
    $type = $body['type'] ?? null;
    if (!is_string($type) || !in_array($type, ['lost', 'found'], true)) {
        api_error(422, 'Type must be lost or found.');
    }
    $name = api_required_string($body, 'name', 80);
    $category = api_required_string($body, 'category', 40);
    if (!in_array($category, KATEGORI, true)) {
        api_error(422, 'Category is not supported.');
    }
    $location = api_required_string($body, 'location', 100);
    $date = api_validate_date($body['date'] ?? null);
    $description = $body['description'] ?? '';
    if (!is_string($description) || api_text_length($description) > 300) {
        api_error(422, 'Description must be at most 300 characters.');
    }
    $contact = api_required_string($body, 'contact', 80);
    $photo = $body['photo'] ?? null;
    if ($photo !== null && $photo !== '') {
        if (!is_string($photo) || strlen($photo) > 600000
            || !preg_match('~^data:image/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$~D', $photo)) {
            api_error(422, 'Photo must be a supported image under 450 KB.');
        }
    } else {
        $photo = null;
    }

    $id = api_uuid();
    $statement = $pdo->prepare(
        'INSERT INTO lostfound_items
            (id, user_id, type, name, category, location, date, description, contact, photo)
         VALUES
            (:id, :user_id, :type, :name, :category, :location, :date, :description, :contact, :photo)'
    );
    $statement->execute([
        'id' => $id,
        'user_id' => $user['user_id'],
        'type' => $type,
        'name' => $name,
        'category' => $category,
        'location' => $location,
        'date' => $date,
        'description' => $description,
        'contact' => $contact,
        'photo' => $photo,
    ]);
    api_json_response(['id' => $id, 'review_status' => 'pending'], 201);
}

function api_delete_item(PDO $pdo, array $user, string $id): never
{
    $statement = $pdo->prepare('SELECT user_id FROM lostfound_items WHERE id = :id');
    $statement->execute(['id' => $id]);
    $ownerId = $statement->fetchColumn();
    if ($ownerId === false) {
        api_error(404, 'Report not found.');
    }
    if ($ownerId !== $user['user_id'] && $user['role'] !== 'admin') {
        api_error(403, 'You may only delete your own reports.');
    }
    $delete = $pdo->prepare('DELETE FROM lostfound_items WHERE id = :id');
    $delete->execute(['id' => $id]);
    api_json_response(['deleted' => true]);
}

function api_list_claims(PDO $pdo, array $user): never
{
    $statement = $pdo->prepare(
        'SELECT c.id, c.item_id, c.claimant_id, c.name, c.contact, c.item_name, c.status, c.created_at,
                (c.claimant_id = :claimant_user_id) AS is_claimant,
                i.type AS item_type
         FROM lostfound_claims c
         JOIN lostfound_items i ON i.id = c.item_id
         WHERE c.claimant_id = :claimant_filter_id OR i.user_id = :owner_user_id
         ORDER BY c.created_at DESC, c.id'
    );
    $statement->execute([
        'claimant_user_id' => $user['user_id'],
        'claimant_filter_id' => $user['user_id'],
        'owner_user_id' => $user['user_id'],
    ]);
    api_json_response(['claims' => $statement->fetchAll()]);
}

function api_create_claim(PDO $pdo, array $user, array $body): never
{
    $itemId = $body['item_id'] ?? null;
    if (!is_string($itemId) || !preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iD', $itemId)) {
        api_error(422, 'A valid item_id is required.');
    }
    $name = api_required_string($body, 'name', 60);
    $contact = api_required_string($body, 'contact', 80);

    $pdo->beginTransaction();
    try {
        $itemQuery = $pdo->prepare(
            'SELECT id, user_id, name FROM lostfound_items
             WHERE id = :id AND review_status = \'verified\' AND status = \'open\'
             FOR UPDATE'
        );
        $itemQuery->execute(['id' => strtolower($itemId)]);
        $item = $itemQuery->fetch();
        if (!$item) {
            api_error(409, 'This report is not available for claims.');
        }
        if ($item['user_id'] === $user['user_id']) {
            api_error(403, 'You cannot claim your own report.');
        }

        $claimId = api_uuid();
        $insert = $pdo->prepare(
            'INSERT INTO lostfound_claims (id, item_id, claimant_id, name, contact, item_name)
             VALUES (:id, :item_id, :claimant_id, :name, :contact, :item_name)'
        );
        $insert->execute([
            'id' => $claimId,
            'item_id' => $item['id'],
            'claimant_id' => $user['user_id'],
            'name' => $name,
            'contact' => $contact,
            'item_name' => $item['name'],
        ]);
        $pdo->commit();
    } catch (PDOException $exception) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        if ($exception->getCode() === '23000') {
            api_error(409, 'This report already has a pending claim.');
        }
        throw $exception;
    } catch (Throwable $exception) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $exception;
    }
    api_json_response(['id' => $claimId, 'status' => 'pending'], 201);
}

function api_review_report(PDO $pdo, array $body): never
{
    $reportId = api_valid_uuid($body['report_id'] ?? null, 'report_id');
    $decision = $body['decision'] ?? null;
    if (!is_string($decision) || !in_array($decision, ['verified', 'rejected'], true)) {
        api_error(422, 'Decision must be verified or rejected.');
    }

    $pdo->beginTransaction();
    try {
        $query = $pdo->prepare('SELECT id FROM lostfound_items WHERE id = :id FOR UPDATE');
        $query->execute(['id' => $reportId]);
        if ($query->fetchColumn() === false) {
            api_error(404, 'Report not found.');
        }
        $update = $pdo->prepare('UPDATE lostfound_items SET review_status = :decision WHERE id = :id');
        $update->execute(['decision' => $decision, 'id' => $reportId]);
        if ($decision === 'rejected') {
            $rejectClaims = $pdo->prepare(
                'UPDATE lostfound_claims SET status = \'rejected\'
                 WHERE item_id = :item_id AND status = \'pending\''
            );
            $rejectClaims->execute(['item_id' => $reportId]);
        }
        $pdo->commit();
    } catch (Throwable $exception) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $exception;
    }
    api_json_response(['review_status' => $decision]);
}

function api_review_claim(PDO $pdo, array $body): never
{
    $claimId = api_valid_uuid($body['claim_id'] ?? null, 'claim_id');
    $decision = $body['decision'] ?? null;
    if (!is_string($decision) || !in_array($decision, ['approved', 'rejected'], true)) {
        api_error(422, 'Decision must be approved or rejected.');
    }

    $pdo->beginTransaction();
    try {
        $lookup = $pdo->prepare('SELECT item_id FROM lostfound_claims WHERE id = :id');
        $lookup->execute(['id' => $claimId]);
        $itemId = $lookup->fetchColumn();
        if ($itemId === false) {
            api_error(404, 'Claim not found.');
        }
        $itemLock = $pdo->prepare('SELECT id FROM lostfound_items WHERE id = :id FOR UPDATE');
        $itemLock->execute(['id' => $itemId]);
        if ($itemLock->fetchColumn() === false) {
            api_error(404, 'Report not found.');
        }
        $claimQuery = $pdo->prepare(
            'SELECT id, item_id FROM lostfound_claims
             WHERE id = :id AND item_id = :item_id AND status = \'pending\' FOR UPDATE'
        );
        $claimQuery->execute(['id' => $claimId, 'item_id' => $itemId]);
        $claim = $claimQuery->fetch();
        if (!$claim) {
            api_error(409, 'Claim is no longer pending.');
        }
        if ($decision === 'approved') {
            $itemQuery = $pdo->prepare(
                'SELECT status, review_status FROM lostfound_items WHERE id = :id'
            );
            $itemQuery->execute(['id' => $claim['item_id']]);
            $item = $itemQuery->fetch();
            if (!$item || $item['status'] !== 'open' || $item['review_status'] !== 'verified') {
                api_error(409, 'The report is no longer available.');
            }
            $finishItem = $pdo->prepare('UPDATE lostfound_items SET status = \'done\' WHERE id = :id');
            $finishItem->execute(['id' => $claim['item_id']]);
        }
        $updateClaim = $pdo->prepare('UPDATE lostfound_claims SET status = :status WHERE id = :id');
        $updateClaim->execute(['status' => $decision, 'id' => $claimId]);
        $pdo->commit();
    } catch (Throwable $exception) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $exception;
    }
    api_json_response(['status' => $decision]);
}

function api_valid_uuid(mixed $value, string $field): string
{
    if (!is_string($value)
        || !preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iD', $value)) {
        api_error(422, ucfirst($field) . ' must be a valid UUID.');
    }
    return strtolower($value);
}
