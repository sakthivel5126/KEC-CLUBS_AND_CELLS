<?php
// Shared configuration and helpers for the XAMPP PHP API layer

date_default_timezone_set('Asia/Kolkata');

define('DB_HOST', getenv('DB_HOST') ?: 'localhost');
define('DB_NAME', getenv('DB_NAME') ?: 'kec_clubs');
define('DB_USER', getenv('DB_USER') ?: 'root');
define('DB_PASSWORD', getenv('DB_PASSWORD') !== false ? getenv('DB_PASSWORD') : '');

/**
 * Send a JSON response and exit.
 */
function send_json(int $statusCode, array $payload): void
{
    http_response_code($statusCode);
    header('Content-Type: application/json');
    echo json_encode($payload);
    exit;
}

/**
 * Ensure a PHP session is started.
 */
function ensure_session_started(): void
{
    if (session_status() === PHP_SESSION_NONE) {
        session_start();
    }
}

/**
 * Get a MySQLi connection or abort with HTTP 500 on failure.
 */
function get_db_connection(): mysqli
{
    $mysqli = @new mysqli(DB_HOST, DB_USER, DB_PASSWORD, DB_NAME);

    if ($mysqli->connect_errno) {
        $mysqli_temp = @new mysqli(DB_HOST, DB_USER, DB_PASSWORD);
        if (!$mysqli_temp->connect_errno) {
            $mysqli_temp->query("CREATE DATABASE IF NOT EXISTS `" . DB_NAME . "` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
            $mysqli_temp->close();
            $mysqli = @new mysqli(DB_HOST, DB_USER, DB_PASSWORD, DB_NAME);
        }
    }

    if ($mysqli->connect_errno) {
        send_json(500, [
            'success' => false,
            'message' => 'Database connection failed. Please start MySQL in XAMPP.',
        ]);
    }

    $mysqli->set_charset('utf8mb4');
    return $mysqli;
}

/**
 * Decode JSON payloads (falls back to form data when needed).
 */
function get_request_data(): array
{
    $contentType = $_SERVER['CONTENT_TYPE'] ?? '';
    if (stripos($contentType, 'application/json') !== false) {
        $raw = file_get_contents('php://input');
        $decoded = json_decode($raw, true);
        return is_array($decoded) ? $decoded : [];
    }

    return $_POST;
}

/**
 * Make sure the current request is authenticated and return the admin payload.
 */
function require_admin_session(): array
{
    ensure_session_started();
    if (!isset($_SESSION['admin'])) {
        send_json(401, [
            'success' => false,
            'message' => 'Authentication required',
        ]);
    }

    return $_SESSION['admin'];
}

/**
 * Return the currently signed-in admin payload or null if unauthenticated.
 */
function get_session_admin(): ?array
{
    ensure_session_started();
    return isset($_SESSION['admin']) && is_array($_SESSION['admin']) ? $_SESSION['admin'] : null;
}

/**
 * Resolve a club row by numeric id, slug, or name.
 */
function resolve_club_row(mysqli $mysqli, $clubId = null, ?string $clubSlug = null, ?string $clubName = null): ?array
{
    if ($clubId && (int)$clubId > 0) {
        $stmt = $mysqli->prepare('SELECT * FROM clubs WHERE id = ? LIMIT 1');
        $idInt = (int)$clubId;
        $stmt->bind_param('i', $idInt);
    } elseif ($clubSlug !== null && trim($clubSlug) !== '') {
        $slug = strtolower(trim($clubSlug));
        $stmt = $mysqli->prepare('SELECT * FROM clubs WHERE LOWER(slug) = ? LIMIT 1');
        $stmt->bind_param('s', $slug);
    } elseif ($clubName !== null && trim($clubName) !== '') {
        $name = trim($clubName);
        $stmt = $mysqli->prepare('SELECT * FROM clubs WHERE LOWER(name) = LOWER(?) LIMIT 1');
        $stmt->bind_param('s', $name);
    } else {
        return null;
    }

    if (!$stmt) {
        return null;
    }

    $stmt->execute();
    $res = $stmt->get_result();
    $row = $res->fetch_assoc() ?: null;
    $stmt->close();
    return $row;
}

/**
 * Check if an admin is authorized to manage a given club.
 */
function is_authorized_for_club(array $admin, array $clubRow): bool
{
    if (($admin['role'] ?? '') === 'super_admin') {
        return true;
    }

    $adminClub = strtolower(trim((string)($admin['club'] ?? '')));
    if ($adminClub === '') {
        return false;
    }

    $clubSlug = strtolower(trim((string)($clubRow['slug'] ?? '')));
    $clubName = strtolower(trim((string)($clubRow['name'] ?? '')));

    return $adminClub === $clubSlug || $adminClub === $clubName;
}

/**
 * Normalize HTML datetime-local / date strings into MySQL DATETIME strings.
 */
function normalize_datetime(?string $value): ?string
{
    if (!$value) {
        return null;
    }

    $value = trim($value);
    $formats = [
        'Y-m-d\TH:i',
        'Y-m-d\TH:i:s',
        DateTimeInterface::ATOM,
        'Y-m-d H:i:s',
        'Y-m-d',
    ];

    foreach ($formats as $format) {
        $dt = DateTimeImmutable::createFromFormat($format, $value);
        if ($dt instanceof DateTimeImmutable) {
            if ($format === 'Y-m-d') {
                $dt = $dt->setTime(9, 0, 0);
            }
            return $dt->format('Y-m-d H:i:s');
        }
    }

    try {
        $dt = new DateTimeImmutable($value);
        return $dt->format('Y-m-d H:i:s');
    } catch (Exception $e) {
        return null;
    }
}

function determine_event_status(string $eventDateTime, ?string $registrationDue = null): string
{
    $now = new DateTimeImmutable('now');
    $eventDate = new DateTimeImmutable($eventDateTime);

    $eventDay = $eventDate->setTime(0, 0, 0);
    $today = $now->setTime(0, 0, 0);

    if ($today == $eventDay) {
        return 'ongoing';
    }

    if ($now > $eventDate) {
        return 'finished';
    }

    return 'upcoming';
}

function determine_registration_status(?string $registrationDue, string $eventDateTime): string
{
    $now = new DateTimeImmutable('now');
    $deadline = new DateTimeImmutable($registrationDue ?: $eventDateTime);
    return $now > $deadline ? 'closed' : 'open';
}
