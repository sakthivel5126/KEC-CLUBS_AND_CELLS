<?php
require_once __DIR__ . '/config.php';

$method = $_SERVER['REQUEST_METHOD'];
ensure_session_started();
$sessionAdmin = $_SESSION['admin'] ?? null;

if (!$sessionAdmin || ($sessionAdmin['role'] ?? '') !== 'super_admin') {
    send_json(403, [
        'success' => false,
        'message' => 'Super admin privileges required.'
    ]);
}

switch ($method) {
    case 'GET':
        handle_list_admins();
        break;

    case 'POST':
        handle_create_admin();
        break;

    case 'DELETE':
        handle_delete_admin();
        break;

    case 'OPTIONS':
        header('Allow: GET, POST, DELETE, OPTIONS');
        exit;

    default:
        header('Allow: GET, POST, DELETE, OPTIONS');
        send_json(405, [
            'success' => false,
            'message' => 'Method not allowed.'
        ]);
}

function handle_list_admins(): void
{
    $mysqli = get_db_connection();

    $stmt = $mysqli->prepare('SELECT id, email, name, role, club, created_at FROM admins ORDER BY role DESC, created_at DESC');
    if (!$stmt) {
        send_json(500, [
            'success' => false,
            'message' => 'Failed to prepare statement.'
        ]);
    }

    $stmt->execute();
    $result = $stmt->get_result();
    $admins = [];

    while ($row = $result->fetch_assoc()) {
        $admins[] = [
            'id' => (int)$row['id'],
            'email' => $row['email'],
            'name' => $row['name'],
            'role' => $row['role'],
            'club' => $row['club'],
            'createdAt' => $row['created_at'],
        ];
    }

    $stmt->close();
    $mysqli->close();

    send_json(200, [
        'success' => true,
        'admins' => $admins
    ]);
}

function handle_create_admin(): void
{
    $payload = get_request_data();

    $email = strtolower(trim($payload['email'] ?? ''));
    $name = trim($payload['name'] ?? '');
    $role = $payload['role'] ?? 'sub_admin';
    $club = trim($payload['club'] ?? '') ?: null;
    $password = (string)($payload['password'] ?? '');

    if (!$email || !$name || !$password) {
        send_json(422, [
            'success' => false,
            'message' => 'Email, name and password are required.'
        ]);
    }

    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
        send_json(422, [
            'success' => false,
            'message' => 'Invalid email address.'
        ]);
    }

    $role = $role === 'super_admin' ? 'super_admin' : 'sub_admin';
    if ($role === 'sub_admin' && !$club) {
        send_json(422, [
            'success' => false,
            'message' => 'Club is required for sub-admin accounts.'
        ]);
    }

    $passwordHash = password_hash($password, PASSWORD_BCRYPT);
    if ($passwordHash === false) {
        send_json(500, [
            'success' => false,
            'message' => 'Failed to hash password.'
        ]);
    }

    $mysqli = get_db_connection();

    $stmt = $mysqli->prepare('INSERT INTO admins (email, name, role, club, password_hash, created_at) VALUES (?, ?, ?, ?, ?, NOW())');
    if (!$stmt) {
        send_json(500, [
            'success' => false,
            'message' => 'Failed to prepare statement.'
        ]);
    }

    $stmt->bind_param('sssss', $email, $name, $role, $club, $passwordHash);

    if (!$stmt->execute()) {
        $code = $stmt->errno === 1062 ? 409 : 500;
        $message = $stmt->errno === 1062 ? 'An admin with this email already exists.' : 'Failed to create admin.';
        send_json($code, [
            'success' => false,
            'message' => $message,
            'error' => $stmt->error
        ]);
    }

    $newId = $stmt->insert_id;
    $stmt->close();
    $mysqli->close();

    send_json(201, [
        'success' => true,
        'admin' => [
            'id' => (int)$newId,
            'email' => $email,
            'name' => $name,
            'role' => $role,
            'club' => $club,
        ]
    ]);
}

function handle_delete_admin(): void
{
    $id = isset($_GET['id']) ? (int)$_GET['id'] : 0;
    if ($id <= 0) {
        send_json(400, [
            'success' => false,
            'message' => 'Admin ID is required.'
        ]);
    }

    $payload = get_request_data();
    $force = !empty($payload['force']);

    if (!$force) {
        $currentAdminId = $_SESSION['admin']['id'] ?? 0;
        if ($id === $currentAdminId) {
            send_json(400, [
                'success' => false,
                'message' => 'You cannot delete your own account while logged in.'
            ]);
        }
    }

    $mysqli = get_db_connection();
    $stmt = $mysqli->prepare('DELETE FROM admins WHERE id = ? LIMIT 1');
    if (!$stmt) {
        send_json(500, [
            'success' => false,
            'message' => 'Failed to prepare delete statement.'
        ]);
    }

    $stmt->bind_param('i', $id);
    if (!$stmt->execute()) {
        send_json(500, [
            'success' => false,
            'message' => 'Failed to delete admin.',
            'error' => $stmt->error
        ]);
    }

    $deleted = $stmt->affected_rows > 0;
    $stmt->close();
    $mysqli->close();

    if (!$deleted) {
        send_json(404, [
            'success' => false,
            'message' => 'Admin not found.'
        ]);
    }

    send_json(200, [
        'success' => true,
        'message' => 'Admin account deleted.'
    ]);
}
