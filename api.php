<?php
/**
 * Fluenzly — Production PHP PDO MySQL REST API (for cPanel / Hostinger / phpMyAdmin)
 * Zero external Composer dependencies required.
 */

declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');

$configPath = __DIR__ . '/config.php';
if (!file_exists($configPath)) {
    http_response_code(500);
    echo json_encode(['error' => 'Missing config.php. Copy config.php.example to config.php with your MySQL credentials.']);
    exit;
}

$config = require $configPath;
$allowedOrigin = $config['allowed_origin'] ?? '*';
header('Access-Control-Allow-Origin: ' . $allowedOrigin);
header('Access-Control-Allow-Methods: GET, POST, PATCH, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

try {
    $dsn = sprintf('mysql:host=%s;dbname=%s;charset=utf8mb4', $config['db_host'], $config['db_name']);
    $pdo = new PDO($dsn, $config['db_user'], $config['db_pass'], [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);
} catch (Throwable $e) {
    http_response_code(500);
    echo json_encode(['error' => 'Database connection failed.']);
    exit;
}

$JWT_SECRET = (string)($config['jwt_secret'] ?? '');

function jsonOut(int $code, array $data): void {
    http_response_code($code);
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

function getBody(): array {
    $raw = file_get_contents('php://input');
    $decoded = json_decode($raw ?: '{}', true);
    return is_array($decoded) ? $decoded : [];
}

function b64UrlEncode(string $data): string {
    return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
}

function b64UrlDecode(string $data): string {
    return base64_decode(strtr($data, '-_', '+/')) ?: '';
}

function signJwt(array $user, string $secret): string {
    $header = b64UrlEncode(json_encode(['alg' => 'HS256', 'typ' => 'JWT']));
    $payload = b64UrlEncode(json_encode([
        'id' => (int)$user['id'],
        'email' => $user['email'],
        'role' => $user['role'],
        'exp' => time() + (7 * 86400),
    ]));
    $sig = b64UrlEncode(hash_hmac('sha256', "$header.$payload", $secret, true));
    return "$header.$payload.$sig";
}

function requireAuth(string $secret): array {
    $auth = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
    if (!preg_match('/^Bearer\s+(.+)$/i', $auth, $m)) {
        jsonOut(401, ['error' => 'Authentication required.']);
    }
    $parts = explode('.', $m[1]);
    if (count($parts) !== 3) {
        jsonOut(401, ['error' => 'Invalid token.']);
    }
    [$h, $p, $s] = $parts;
    $expected = b64UrlEncode(hash_hmac('sha256', "$h.$p", $secret, true));
    if (!hash_equals($expected, $s)) {
        jsonOut(401, ['error' => 'Invalid authentication token.']);
    }
    $payload = json_decode(b64UrlDecode($p), true);
    if (!is_array($payload) || ($payload['exp'] ?? 0) < time()) {
        jsonOut(401, ['error' => 'Session expired. Please sign in again.']);
    }
    return $payload;
}

function requireAdmin(array $user): void {
    if (($user['role'] ?? '') !== 'admin') {
        jsonOut(403, ['error' => 'Admin access required.']);
    }
}

function normalizeHandle(string $raw): string {
    $t = trim($raw);
    if ($t === '') return '';
    return str_starts_with($t, '@') ? $t : '@' . $t;
}

function containsPhoneNumber(string $text): bool {
    $withoutCurrency = preg_replace('/(?:₹|rs\.?|inr)\s*[\d,]+(?:\.\d+)?/i', ' ', $text) ?? $text;
    if (preg_match('/(?:\+?\d{1,3}[\s.-]*)?(?:\(?\d{3,5}\)?[\s.-]*)\d{3,5}[\s.-]*\d{3,5}/', $withoutCurrency)) {
        if (strlen(preg_replace('/\D/', '', $withoutCurrency) ?? '') >= 7) return true;
    }
    $collapsed = preg_replace('/[\s\-._()[\]{}|\/\\\\+]/', '', $withoutCurrency) ?? '';
    if (preg_match('/\d{7,}/', $collapsed)) return true;
    preg_match_all('/\b(zero|one|two|three|four|five|six|seven|eight|nine|oh)\b/i', $withoutCurrency, $matches);
    return count($matches[0] ?? []) >= 7;
}

$method = $_SERVER['REQUEST_METHOD'];
$uriPath = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH) ?: '/';
$route = preg_replace('#^.*/api(?=/|$)#', '', $uriPath);
$route = '/' . ltrim($route, '/');

// ============================================================================
// Routes
// ============================================================================

if ($method === 'GET' && $route === '/health') {
    jsonOut(200, ['status' => 'ok', 'service' => 'Fluenzly PHP MySQL API']);
}

if ($method === 'POST' && $route === '/auth/signup') {
    $b = getBody();
    $name = trim((string)($b['name'] ?? ''));
    $email = strtolower(trim((string)($b['email'] ?? '')));
    $password = (string)($b['password'] ?? '');
    $role = in_array($b['role'] ?? '', ['brand', 'creator', 'influencer'], true) ? $b['role'] : 'creator';
    $handle = !empty($b['instagram_handle']) ? normalizeHandle((string)$b['instagram_handle']) : null;

    if (strlen($name) < 2 || !str_contains($email, '@') || strlen($password) < 6) {
        jsonOut(400, ['error' => 'Valid name, email, and password (min 6 chars) required.']);
    }

    $chk = $pdo->prepare('SELECT id FROM users WHERE email = ?');
    $chk->execute([$email]);
    if ($chk->fetch()) {
        jsonOut(409, ['error' => 'An account with this email already exists.']);
    }

    $hash = password_hash($password, PASSWORD_BCRYPT);
    $sub = 'local:' . bin2hex(random_bytes(12));
    $stmt = $pdo->prepare('INSERT INTO users (google_sub, email, password_hash, name, instagram_handle, role) VALUES (?, ?, ?, ?, ?, ?)');
    $stmt->execute([$sub, $email, $hash, $name, $handle, $role]);
    $uid = (int)$pdo->lastInsertId();

    $uStmt = $pdo->prepare('SELECT id, email, name, picture, instagram_handle, bio, city, role, created_at FROM users WHERE id = ?');
    $uStmt->execute([$uid]);
    $user = $uStmt->fetch();
    jsonOut(201, ['token' => signJwt($user, $JWT_SECRET), 'user' => $user]);
}

if ($method === 'POST' && $route === '/auth/login') {
    $b = getBody();
    $email = strtolower(trim((string)($b['email'] ?? '')));
    $password = (string)($b['password'] ?? '');
    $stmt = $pdo->prepare('SELECT id, email, password_hash, name, picture, instagram_handle, bio, city, role, created_at FROM users WHERE email = ?');
    $stmt->execute([$email]);
    $row = $stmt->fetch();
    if (!$row || empty($row['password_hash']) || !password_verify($password, $row['password_hash'])) {
        jsonOut(401, ['error' => 'Invalid email or password.']);
    }
    unset($row['password_hash']);
    jsonOut(200, ['token' => signJwt($row, $JWT_SECRET), 'user' => $row]);
}

if ($method === 'GET' && $route === '/auth/me') {
    $authUser = requireAuth($JWT_SECRET);
    $stmt = $pdo->prepare('SELECT id, email, name, picture, instagram_handle, bio, city, role, created_at FROM users WHERE id = ?');
    $stmt->execute([$authUser['id']]);
    $user = $stmt->fetch();
    if (!$user) jsonOut(404, ['error' => 'User not found.']);
    jsonOut(200, ['user' => $user]);
}

if ($method === 'GET' && $route === '/creators') {
    requireAuth($JWT_SECRET);
    $search = trim((string)($_GET['search'] ?? ''));
    $niche = (string)($_GET['niche'] ?? 'All');
    $lang = (string)($_GET['language'] ?? 'All');

    $where = [];
    $params = [];
    if ($search !== '') {
        $where[] = '(LOWER(name) LIKE ? OR LOWER(handle) LIKE ?)';
        $term = '%' . strtolower($search) . '%';
        $params[] = $term;
        $params[] = $term;
    }
    if ($niche !== '' && $niche !== 'All') {
        $where[] = 'niche = ?';
        $params[] = $niche;
    }
    if ($lang !== '' && $lang !== 'All') {
        $where[] = 'language = ?';
        $params[] = $lang;
    }
    $sql = 'SELECT id, user_id, name, handle, handle AS instagram_handle, niche, language, city, followers, avg_views, avg_views AS avg_reel_views, rate_reel, rate_reel AS reel_rate, completed_deals, rating, status, created_at FROM creators';
    if ($where) $sql .= ' WHERE ' . implode(' AND ', $where);
    $sql .= ' ORDER BY created_at DESC, id DESC';

    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    jsonOut(200, ['creators' => $stmt->fetchAll()]);
}

if ($method === 'POST' && $route === '/creators') {
    $authUser = requireAuth($JWT_SECRET);
    $b = getBody();
    $name = trim((string)($b['name'] ?? ''));
    $handle = normalizeHandle((string)($b['handle'] ?? $b['instagram_handle'] ?? ''));
    $niche = trim((string)($b['niche'] ?? ''));
    $lang = trim((string)($b['language'] ?? ''));
    $rate = (int)($b['rate_reel'] ?? $b['reel_rate'] ?? 0);

    if ($name === '' || $handle === '' || $niche === '' || $lang === '' || $rate <= 0) {
        jsonOut(400, ['error' => 'Missing required creator fields.']);
    }

    $chk = $pdo->prepare('SELECT id FROM creators WHERE LOWER(handle) = LOWER(?)');
    $chk->execute([$handle]);
    if ($chk->fetch()) jsonOut(409, ['error' => "Creator handle $handle already exists."]);

    $stmt = $pdo->prepare('INSERT INTO creators (user_id, name, handle, niche, language, city, followers, avg_views, rate_reel, upi_id, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, "Pending Review")');
    $stmt->execute([
        $authUser['id'],
        $name,
        $handle,
        $niche,
        $lang,
        trim((string)($b['city'] ?? 'Kolkata')) ?: 'Kolkata',
        max(0, (int)($b['followers'] ?? 0)),
        max(0, (int)($b['avg_views'] ?? $b['avg_reel_views'] ?? 0)),
        $rate,
        !empty($b['upi_id']) ? trim((string)$b['upi_id']) : null,
    ]);
    $id = (int)$pdo->lastInsertId();
    $get = $pdo->prepare('SELECT id, user_id, name, handle, handle AS instagram_handle, niche, language, city, followers, avg_views, avg_views AS avg_reel_views, rate_reel, rate_reel AS reel_rate, completed_deals, rating, status, created_at FROM creators WHERE id = ?');
    $get->execute([$id]);
    jsonOut(201, ['creator' => $get->fetch()]);
}

if ($method === 'PATCH' && preg_match('#^/creators/(\d+)/status$#', $route, $m)) {
    $authUser = requireAuth($JWT_SECRET);
    requireAdmin($authUser);
    $b = getBody();
    $status = (string)($b['status'] ?? '');
    if (!in_array($status, ['Pending Review', 'Vetted', 'Rejected'], true)) {
        jsonOut(400, ['error' => 'Invalid status.']);
    }
    $stmt = $pdo->prepare('UPDATE creators SET status = ? WHERE id = ?');
    $stmt->execute([$status, (int)$m[1]]);
    if ($stmt->rowCount() === 0) jsonOut(404, ['error' => 'Creator not found.']);
    jsonOut(200, ['updated' => true, 'status' => $status]);
}

if ($method === 'GET' && $route === '/brands') {
    requireAuth($JWT_SECRET);
    $rows = $pdo->query('SELECT * FROM brands ORDER BY genuinity_score DESC, id ASC')->fetchAll();
    jsonOut(200, ['brands' => $rows]);
}

if ($method === 'POST' && $route === '/brands') {
    requireAuth($JWT_SECRET);
    $b = getBody();
    $name = trim((string)($b['name'] ?? ''));
    $industry = trim((string)($b['industry'] ?? ''));
    if (strlen($name) < 2 || $industry === '') jsonOut(400, ['error' => 'Brand name and industry required.']);
    $stmt = $pdo->prepare('INSERT INTO brands (name, industry, city) VALUES (?, ?, ?)');
    $stmt->execute([$name, $industry, trim((string)($b['city'] ?? 'Kolkata'))]);
    jsonOut(201, ['brand' => ['id' => (int)$pdo->lastInsertId(), 'name' => $name, 'industry' => $industry]]);
}

if ($method === 'GET' && $route === '/campaigns') {
    $authUser = requireAuth($JWT_SECRET);
    if ($authUser['role'] === 'brand') {
        $stmt = $pdo->prepare('SELECT id, user_id, brand_name, contact_email, niche, niche AS target_niche, creator_budget, management_fee, total_estimate, total_estimate AS total_investment, brief, brief AS brief_notes, status, created_at FROM campaigns WHERE user_id = ? ORDER BY id DESC');
        $stmt->execute([$authUser['id']]);
        jsonOut(200, ['campaigns' => $stmt->fetchAll()]);
    }
    $rows = $pdo->query('SELECT id, user_id, brand_name, contact_email, niche, niche AS target_niche, creator_budget, management_fee, total_estimate, total_estimate AS total_investment, brief, brief AS brief_notes, status, created_at FROM campaigns ORDER BY id DESC')->fetchAll();
    jsonOut(200, ['campaigns' => $rows]);
}

if ($method === 'POST' && $route === '/campaigns') {
    $authUser = requireAuth($JWT_SECRET);
    $b = getBody();
    $brand = trim((string)($b['brand_name'] ?? ''));
    $email = strtolower(trim((string)($b['contact_email'] ?? '')));
    $niche = trim((string)($b['niche'] ?? $b['target_niche'] ?? ''));
    $brief = trim((string)($b['brief'] ?? $b['brief_notes'] ?? ''));
    $budget = (int)($b['creator_budget'] ?? 0);
    if ($brand === '' || !str_contains($email, '@') || $niche === '' || $brief === '' || $budget <= 0) {
        jsonOut(400, ['error' => 'Missing or invalid campaign fields.']);
    }
    $fee = (int)round($budget * 0.20);
    $total = $budget + $fee;
    $stmt = $pdo->prepare('INSERT INTO campaigns (user_id, brand_name, contact_email, niche, creator_budget, management_fee, total_estimate, brief) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    $stmt->execute([$authUser['id'], $brand, $email, $niche, $budget, $fee, $total, $brief]);
    jsonOut(201, ['campaign' => ['id' => (int)$pdo->lastInsertId(), 'brand_name' => $brand, 'creator_budget' => $budget, 'management_fee' => $fee, 'total_estimate' => $total]]);
}

if ($method === 'POST' && preg_match('#^/campaigns/(\d+)/apply$#', $route, $m)) {
    $authUser = requireAuth($JWT_SECRET);
    $u = $pdo->prepare('SELECT name, instagram_handle FROM users WHERE id = ?');
    $u->execute([$authUser['id']]);
    $user = $u->fetch();
    $stmt = $pdo->prepare('INSERT IGNORE INTO campaign_applications (campaign_id, creator_user_id, creator_name, creator_handle) VALUES (?, ?, ?, ?)');
    $stmt->execute([(int)$m[1], $authUser['id'], $user['name'] ?? $authUser['email'], $user['instagram_handle'] ?? null]);
    jsonOut(201, ['applied' => true]);
}

if ($method === 'GET' && $route === '/applications') {
    $authUser = requireAuth($JWT_SECRET);
    $stmt = $pdo->prepare('SELECT * FROM campaign_applications WHERE creator_user_id = ?');
    $stmt->execute([$authUser['id']]);
    jsonOut(200, ['applications' => $stmt->fetchAll()]);
}

if ($method === 'GET' && $route === '/shortlist') {
    $authUser = requireAuth($JWT_SECRET);
    $stmt = $pdo->prepare('SELECT c.id, c.name, c.handle FROM shortlists s JOIN creators c ON c.id = s.creator_id WHERE s.brand_user_id = ?');
    $stmt->execute([$authUser['id']]);
    jsonOut(200, ['shortlist' => $stmt->fetchAll()]);
}

if ($method === 'POST' && $route === '/shortlist/toggle') {
    $authUser = requireAuth($JWT_SECRET);
    $b = getBody();
    $cid = (int)($b['creator_id'] ?? 0);
    if ($cid <= 0) jsonOut(400, ['error' => 'Valid creator_id required.']);
    $chk = $pdo->prepare('SELECT id FROM shortlists WHERE brand_user_id = ? AND creator_id = ?');
    $chk->execute([$authUser['id'], $cid]);
    if ($row = $chk->fetch()) {
        $pdo->prepare('DELETE FROM shortlists WHERE id = ?')->execute([$row['id']]);
        jsonOut(200, ['shortlisted' => false]);
    }
    $pdo->prepare('INSERT INTO shortlists (brand_user_id, creator_id) VALUES (?, ?)')->execute([$authUser['id'], $cid]);
    jsonOut(201, ['shortlisted' => true]);
}

if ($method === 'GET' && $route === '/chat/messages') {
    requireAuth($JWT_SECRET);
    $room = trim((string)($_GET['room_id'] ?? 'kolkata-general')) ?: 'kolkata-general';
    $stmt = $pdo->prepare('SELECT id, room_id, sender_id, sender_name, sender_role, message, created_at FROM chat_messages WHERE room_id = ? ORDER BY id ASC LIMIT 100');
    $stmt->execute([$room]);
    jsonOut(200, ['messages' => $stmt->fetchAll()]);
}

if ($method === 'POST' && $route === '/chat/messages') {
    $authUser = requireAuth($JWT_SECRET);
    $b = getBody();
    $room = trim((string)($b['room_id'] ?? 'kolkata-general')) ?: 'kolkata-general';
    $msg = trim((string)($b['message'] ?? ''));
    if ($msg === '') jsonOut(400, ['error' => 'Message cannot be empty.']);
    if (containsPhoneNumber($msg)) {
        jsonOut(400, ['error' => 'Sharing phone numbers or contact digits in chat is not allowed. Please keep all communication inside Fluenzly.']);
    }
    $u = $pdo->prepare('SELECT name, role FROM users WHERE id = ?');
    $u->execute([$authUser['id']]);
    $user = $u->fetch();
    $stmt = $pdo->prepare('INSERT INTO chat_messages (room_id, sender_id, sender_name, sender_role, message) VALUES (?, ?, ?, ?, ?)');
    $stmt->execute([$room, $authUser['id'], $user['name'] ?? $authUser['email'], $user['role'] ?? $authUser['role'], $msg]);
    jsonOut(201, ['message' => ['id' => (int)$pdo->lastInsertId(), 'room_id' => $room, 'message' => $msg]]);
}

if ($method === 'GET' && $route === '/pitches') {
    requireAuth($JWT_SECRET);
    $rows = $pdo->query('SELECT * FROM pitches ORDER BY id DESC')->fetchAll();
    jsonOut(200, ['pitches' => $rows]);
}

if ($method === 'POST' && $route === '/pitches') {
    $authUser = requireAuth($JWT_SECRET);
    $b = getBody();
    $targetName = trim((string)($b['target_name'] ?? ''));
    $niche = trim((string)($b['niche'] ?? ''));
    $deliv = trim((string)($b['deliverables'] ?? ''));
    $msg = trim((string)($b['pitch_message'] ?? ''));
    $budget = (int)($b['proposed_budget'] ?? 0);
    if ($targetName === '' || $niche === '' || $deliv === '' || $msg === '' || $budget <= 0) {
        jsonOut(400, ['error' => 'All pitch fields are required.']);
    }
    if (containsPhoneNumber($msg) || containsPhoneNumber($deliv)) {
        jsonOut(400, ['error' => 'Sharing phone numbers in a pitch is not allowed.']);
    }
    $u = $pdo->prepare('SELECT name, role FROM users WHERE id = ?');
    $u->execute([$authUser['id']]);
    $user = $u->fetch();
    $stmt = $pdo->prepare('INSERT INTO pitches (sender_user_id, sender_name, sender_role, target_type, target_name, niche, proposed_budget, deliverables, pitch_message) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    $stmt->execute([$authUser['id'], $user['name'] ?? $authUser['email'], $user['role'] ?? $authUser['role'], $b['target_type'] ?? 'creator', $targetName, $niche, $budget, $deliv, $msg]);
    jsonOut(201, ['pitch' => ['id' => (int)$pdo->lastInsertId()]]);
}

if ($method === 'PATCH' && preg_match('#^/pitches/(\d+)/status$#', $route, $m)) {
    requireAuth($JWT_SECRET);
    $b = getBody();
    $status = (string)($b['status'] ?? '');
    if (!in_array($status, ['Pending', 'Accepted', 'Declined'], true)) jsonOut(400, ['error' => 'Invalid status.']);
    $pdo->prepare('UPDATE pitches SET status = ? WHERE id = ?')->execute([$status, (int)$m[1]]);
    jsonOut(200, ['updated' => true, 'status' => $status]);
}

if ($method === 'GET' && $route === '/feed') {
    $authUser = requireAuth($JWT_SECRET);
    $stmt = $pdo->prepare('SELECT p.*, CASE WHEN pl.id IS NOT NULL THEN 1 ELSE 0 END AS liked_by_me FROM feed_posts p LEFT JOIN post_likes pl ON pl.post_id = p.id AND pl.user_id = ? ORDER BY p.id DESC');
    $stmt->execute([$authUser['id']]);
    jsonOut(200, ['posts' => $stmt->fetchAll()]);
}

if ($method === 'POST' && $route === '/feed') {
    $authUser = requireAuth($JWT_SECRET);
    $b = getBody();
    $caption = trim((string)($b['caption'] ?? ''));
    if ($caption === '') jsonOut(400, ['error' => 'Caption is required.']);
    if (containsPhoneNumber($caption)) jsonOut(400, ['error' => 'Phone numbers are not allowed in captions.']);
    $u = $pdo->prepare('SELECT name, role, instagram_handle FROM users WHERE id = ?');
    $u->execute([$authUser['id']]);
    $user = $u->fetch();
    $stmt = $pdo->prepare('INSERT INTO feed_posts (author_user_id, author_name, author_handle, author_role, caption, media_url, niche, aspect_ratio, is_success_story, brand_name, deal_value, roi_metric) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    $stmt->execute([
        $authUser['id'],
        $user['name'] ?? $authUser['email'],
        $user['instagram_handle'] ?? null,
        $user['role'] ?? $authUser['role'],
        $caption,
        !empty($b['media_url']) ? trim((string)$b['media_url']) : null,
        trim((string)($b['niche'] ?? 'Lifestyle')),
        in_array($b['aspect_ratio'] ?? '', ['4:5', '1:1', '16:9'], true) ? $b['aspect_ratio'] : '4:5',
        !empty($b['is_success_story']) ? 1 : 0,
        !empty($b['brand_name']) ? trim((string)$b['brand_name']) : null,
        max(0, (int)($b['deal_value'] ?? 0)),
        !empty($b['roi_metric']) ? trim((string)$b['roi_metric']) : null,
    ]);
    jsonOut(201, ['post' => ['id' => (int)$pdo->lastInsertId()]]);
}

if ($method === 'POST' && preg_match('#^/feed/(\d+)/like$#', $route, $m)) {
    $authUser = requireAuth($JWT_SECRET);
    $pid = (int)$m[1];
    $chk = $pdo->prepare('SELECT id FROM post_likes WHERE post_id = ? AND user_id = ?');
    $chk->execute([$pid, $authUser['id']]);
    if ($row = $chk->fetch()) {
        $pdo->prepare('DELETE FROM post_likes WHERE id = ?')->execute([$row['id']]);
        $pdo->prepare('UPDATE feed_posts SET likes_count = GREATEST(0, likes_count - 1) WHERE id = ?')->execute([$pid]);
        $liked = false;
    } else {
        $pdo->prepare('INSERT INTO post_likes (post_id, user_id) VALUES (?, ?)')->execute([$pid, $authUser['id']]);
        $pdo->prepare('UPDATE feed_posts SET likes_count = likes_count + 1 WHERE id = ?')->execute([$pid]);
        $liked = true;
    }
    $c = $pdo->prepare('SELECT likes_count FROM feed_posts WHERE id = ?');
    $c->execute([$pid]);
    $cnt = $c->fetch()['likes_count'] ?? 0;
    jsonOut(200, ['liked' => $liked, 'likes_count' => (int)$cnt]);
}

if ($method === 'POST' && preg_match('#^/feed/(\d+)/share$#', $route, $m)) {
    requireAuth($JWT_SECRET);
    $pid = (int)$m[1];
    $pdo->prepare('UPDATE feed_posts SET shares_count = shares_count + 1 WHERE id = ?')->execute([$pid]);
    $c = $pdo->prepare('SELECT shares_count FROM feed_posts WHERE id = ?');
    $c->execute([$pid]);
    jsonOut(200, ['shares_count' => (int)($c->fetch()['shares_count'] ?? 0)]);
}

if ($method === 'GET' && $route === '/milestones') {
    $authUser = requireAuth($JWT_SECRET);
    $tiers = $pdo->query('SELECT * FROM milestones ORDER BY min_deals ASC')->fetchAll();
    $totalCreators = (int)($pdo->query('SELECT COUNT(*) AS c FROM creators')->fetch()['c'] ?? 0);
    $vettedCreators = (int)($pdo->query("SELECT COUNT(*) AS c FROM creators WHERE status = 'Vetted'")->fetch()['c'] ?? 0);
    $totalBrands = (int)($pdo->query('SELECT COUNT(*) AS c FROM brands')->fetch()['c'] ?? 0);
    jsonOut(200, [
        'tiers' => $tiers,
        'member_progress' => ['deals' => 0, 'volume_inr' => 0, 'current_tier' => $tiers[0] ?? null, 'next_tier' => $tiers[1] ?? null, 'progress_percent' => 0],
        'realtime_onboarding' => ['total_creators' => $totalCreators, 'vetted_creators' => $vettedCreators, 'total_brands' => $totalBrands, 'founding_25_remaining' => max(0, 25 - $totalCreators)],
    ]);
}

if ($method === 'GET' && $route === '/account/profile') {
    $authUser = requireAuth($JWT_SECRET);
    $u = $pdo->prepare('SELECT id, email, name, picture, instagram_handle, bio, city, role, created_at FROM users WHERE id = ?');
    $u->execute([$authUser['id']]);
    $user = $u->fetch();
    $p = $pdo->prepare('SELECT * FROM feed_posts WHERE author_user_id = ? ORDER BY id DESC');
    $p->execute([$authUser['id']]);
    $posts = $p->fetchAll();
    $ps = $pdo->prepare('SELECT COUNT(*) AS c FROM pitches WHERE sender_user_id = ?');
    $ps->execute([$authUser['id']]);
    $pitchesCount = (int)($ps->fetch()['c'] ?? 0);
    $likes = array_sum(array_map(fn($r) => (int)$r['likes_count'], $posts));
    jsonOut(200, ['user' => $user, 'stats' => ['posts_count' => count($posts), 'total_likes' => $likes, 'pitches_count' => $pitchesCount], 'posts' => $posts]);
}

if ($method === 'PATCH' && $route === '/account/profile') {
    $authUser = requireAuth($JWT_SECRET);
    $b = getBody();
    $name = trim((string)($b['name'] ?? ''));
    if (strlen($name) < 2) jsonOut(400, ['error' => 'Name min 2 characters.']);
    $handle = !empty($b['instagram_handle']) ? normalizeHandle((string)$b['instagram_handle']) : null;
    $pdo->prepare('UPDATE users SET name = ?, instagram_handle = ?, bio = ?, city = ? WHERE id = ?')->execute([$name, $handle, trim((string)($b['bio'] ?? '')), trim((string)($b['city'] ?? 'Kolkata')), $authUser['id']]);
    $u = $pdo->prepare('SELECT id, email, name, picture, instagram_handle, bio, city, role, created_at FROM users WHERE id = ?');
    $u->execute([$authUser['id']]);
    jsonOut(200, ['user' => $u->fetch()]);
}

if ($method === 'GET' && $route === '/my-deals') {
    $authUser = requireAuth($JWT_SECRET);
    $u = $pdo->prepare('SELECT name, role, instagram_handle FROM users WHERE id = ?');
    $u->execute([$authUser['id']]);
    $user = $u->fetch();
    if (!$user) jsonOut(200, ['has_ongoing_deal' => false, 'deals' => []]);

    if ($user['role'] === 'brand') {
        $stmt = $pdo->prepare("SELECT * FROM deals WHERE LOWER(brand_name) = LOWER(?) AND stage IN ('Proposed','Negotiating','Active') ORDER BY id DESC");
        $stmt->execute([$user['name']]);
        $deals = $stmt->fetchAll();
    } else {
        $stmt = $pdo->prepare("SELECT id, brand_name, creator_name, creator_handle, niche, creator_payout_inr, deliverables, stage, created_at FROM deals WHERE (LOWER(creator_name) = LOWER(?) OR LOWER(creator_handle) = LOWER(?)) AND stage IN ('Proposed','Negotiating','Active') ORDER BY id DESC");
        $stmt->execute([$user['name'], $user['instagram_handle'] ?? '']);
        $deals = $stmt->fetchAll();
    }
    jsonOut(200, ['has_ongoing_deal' => count($deals) > 0, 'deals' => $deals]);
}

if ($method === 'GET' && $route === '/deals') {
    $authUser = requireAuth($JWT_SECRET);
    requireAdmin($authUser);
    $deals = $pdo->query('SELECT * FROM deals ORDER BY id DESC')->fetchAll();
    $gmv = array_sum(array_map(fn($d) => (int)$d['deal_budget'], $deals));
    $comm = array_sum(array_map(fn($d) => (int)$d['agency_fee_inr'], $deals));
    jsonOut(200, ['deals' => $deals, 'summary' => ['total_gmv' => $gmv, 'total_commission' => $comm]]);
}

if ($method === 'POST' && $route === '/deals') {
    $authUser = requireAuth($JWT_SECRET);
    requireAdmin($authUser);
    $b = getBody();
    $budget = (int)($b['deal_budget'] ?? 0);
    $cut = min(50, max(5, (int)($b['agency_cut_percent'] ?? 20)));
    $fee = (int)round(($budget * $cut) / 100);
    $payout = $budget - $fee;
    $stmt = $pdo->prepare('INSERT INTO deals (brand_name, creator_name, creator_handle, niche, deal_budget, agency_cut_percent, agency_fee_inr, creator_payout_inr, deliverables) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    $stmt->execute([$b['brand_name'], $b['creator_name'], normalizeHandle((string)$b['creator_handle']), $b['niche'] ?? 'Lifestyle', $budget, $cut, $fee, $payout, $b['deliverables']]);
    jsonOut(201, ['deal' => ['id' => (int)$pdo->lastInsertId()]]);
}

if ($method === 'PATCH' && preg_match('#^/deals/(\d+)/stage$#', $route, $m)) {
    $authUser = requireAuth($JWT_SECRET);
    requireAdmin($authUser);
    $b = getBody();
    $stage = (string)($b['stage'] ?? '');
    if (!in_array($stage, ['Proposed', 'Negotiating', 'Active', 'Completed'], true)) jsonOut(400, ['error' => 'Invalid stage.']);
    $pdo->prepare('UPDATE deals SET stage = ? WHERE id = ?')->execute([$stage, (int)$m[1]]);
    jsonOut(200, ['updated' => true, 'stage' => $stage]);
}

if ($method === 'POST' && $route === '/connect') {
    $b = getBody();
    $brand = trim((string)($b['brand_name'] ?? ''));
    $email = strtolower(trim((string)($b['contact_email'] ?? '')));
    $goal = trim((string)($b['collab_goal'] ?? ''));
    $reach = trim((string)($b['target_reach'] ?? ''));
    $msg = trim((string)($b['message'] ?? ''));
    $budget = (int)($b['budget_inr'] ?? 0);
    if ($brand === '' || !str_contains($email, '@') || $goal === '' || $reach === '' || $msg === '' || $budget <= 0) {
        jsonOut(400, ['error' => 'Please fill all concierge request fields.']);
    }
    $stmt = $pdo->prepare('INSERT INTO brand_requests (brand_name, contact_email, collab_goal, target_reach, budget_inr, niche, message) VALUES (?, ?, ?, ?, ?, ?, ?)');
    $stmt->execute([$brand, $email, $goal, $reach, $budget, trim((string)($b['niche'] ?? 'Lifestyle')), $msg]);
    jsonOut(201, ['request' => ['id' => (int)$pdo->lastInsertId(), 'brand_name' => $brand]]);
}

if ($method === 'GET' && $route === '/connect') {
    $authUser = requireAuth($JWT_SECRET);
    requireAdmin($authUser);
    $rows = $pdo->query('SELECT * FROM brand_requests ORDER BY id DESC')->fetchAll();
    jsonOut(200, ['requests' => $rows]);
}

jsonOut(404, ['error' => "Route not found: $method $route"]);
