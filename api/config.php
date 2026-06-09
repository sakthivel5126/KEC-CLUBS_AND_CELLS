<?php
// Shared configuration and helpers for the XAMPP PHP API layer

date_default_timezone_set('Asia/Kolkata');

define('DB_HOST', 'localhost');
define('DB_NAME', 'kec_clubs'); // <-- change if your database uses another name
define('DB_USER', 'root');
define('DB_PASSWORD', ''); // <-- set MySQL password if you configured one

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
    // Simple connection - try with database first
    $mysqli = @new mysqli(DB_HOST, DB_USER, DB_PASSWORD, DB_NAME);
    
    // If database doesn't exist, create it
    if ($mysqli->connect_errno) {
        // Try connecting without database
        $mysqli_temp = @new mysqli(DB_HOST, DB_USER, DB_PASSWORD);
        if (!$mysqli_temp->connect_errno) {
            $mysqli_temp->query("CREATE DATABASE IF NOT EXISTS `" . DB_NAME . "` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
            $mysqli_temp->close();
            // Try again with database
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
 * Normalize HTML datetime-local values into MySQL DATETIME strings.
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
    ];

    foreach ($formats as $format) {
        $dt = DateTimeImmutable::createFromFormat($format, $value);
        if ($dt instanceof DateTimeImmutable) {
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

function determine_event_status(string $eventDateTime, string $registrationDue): string
{
    $now = new DateTimeImmutable('now');
    $eventDate = new DateTimeImmutable($eventDateTime);
    $regDue = new DateTimeImmutable($registrationDue);

    if ($now > $regDue) {
        return 'finished';
    }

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

function determine_registration_status(string $registrationDue): string
{
    $now = new DateTimeImmutable('now');
    $regDue = new DateTimeImmutable($registrationDue);
    return $now > $regDue ? 'closed' : 'open';
}
