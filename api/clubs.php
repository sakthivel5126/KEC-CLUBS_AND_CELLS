<?php
require_once __DIR__ . '/config.php';

$method = $_SERVER['REQUEST_METHOD'];
ensure_session_started();

switch ($method) {
    case 'GET':
        handle_get_clubs();
        break;

    case 'POST':
        handle_create_club();
        break;

    case 'PUT':
    case 'PATCH':
        handle_update_club();
        break;

    case 'DELETE':
        handle_delete_club();
        break;

    case 'OPTIONS':
        header('Allow: GET, POST, PUT, PATCH, DELETE, OPTIONS');
        exit;

    default:
        header('Allow: GET, POST, PUT, PATCH, DELETE, OPTIONS');
        send_json(405, [
            'success' => false,
            'message' => 'Method not allowed',
        ]);
}

function handle_get_clubs(): void
{
    $mysqli = get_db_connection();
    $clubs = [];

    if (isset($_GET['id'])) {
        $id = (int) $_GET['id'];
        $stmt = $mysqli->prepare('SELECT * FROM clubs WHERE id = ? LIMIT 1');
        $stmt->bind_param('i', $id);
    } elseif (isset($_GET['slug'])) {
        $slug = trim($_GET['slug']);
        $stmt = $mysqli->prepare('SELECT * FROM clubs WHERE slug = ? LIMIT 1');
        $stmt->bind_param('s', $slug);
    } else {
        $stmt = $mysqli->prepare('SELECT * FROM clubs ORDER BY name ASC');
    }

    if (!$stmt) {
        $mysqli->close();
        send_json(500, ['success' => false, 'message' => 'Failed to prepare SQL statement']);
    }

    $stmt->execute();
    $result = $stmt->get_result();

    while ($row = $result->fetch_assoc()) {
        $clubs[] = format_club_row($row);
    }

    $stmt->close();
    $mysqli->close();

    if (isset($_GET['id']) || isset($_GET['slug'])) {
        if (empty($clubs)) {
            send_json(404, ['success' => false, 'message' => 'Club not found']);
        }
        send_json(200, ['success' => true, 'club' => $clubs[0]]);
    }

    send_json(200, ['success' => true, 'clubs' => $clubs]);
}

function handle_create_club(): void
{
    $admin = require_admin_session();
    
    // Only super admin can create clubs
    if (($admin['role'] ?? '') !== 'super_admin') {
        send_json(403, [
            'success' => false,
            'message' => 'Super admin privileges required to create clubs',
        ]);
    }

    $data = get_request_data();
    $validated = validate_club_payload($data);
    
    if (!$validated['success']) {
        send_json(422, $validated);
    }

    $mysqli = get_db_connection();
    $stmt = $mysqli->prepare('INSERT INTO clubs (slug, name, description, faculty_coordinator, student_coordinator) VALUES (?, ?, ?, ?, ?)');

    if (!$stmt) {
        $mysqli->close();
        send_json(500, ['success' => false, 'message' => 'Failed to prepare SQL statement', 'error' => $mysqli->error]);
    }

    $slug = $validated['data']['slug'];
    $name = $validated['data']['name'];
    $description = $validated['data']['description'] ?? null;
    $facultyCoordinator = $validated['data']['facultyCoordinator'] ?? null;
    $studentCoordinator = $validated['data']['studentCoordinator'] ?? null;

    $stmt->bind_param('sssss', $slug, $name, $description, $facultyCoordinator, $studentCoordinator);

    if (!$stmt->execute()) {
        $code = $stmt->errno === 1062 ? 409 : 500;
        $message = $stmt->errno === 1062 ? 'A club with this slug already exists.' : 'Failed to create club.';
        $error = $stmt->error;
        $stmt->close();
        $mysqli->close();
        send_json($code, [
            'success' => false,
            'message' => $message,
            'error' => $error,
        ]);
    }

    $newId = $stmt->insert_id;
    $stmt->close();
    $mysqli->close();

    $_GET['id'] = $newId;
    handle_get_clubs();
}

function handle_update_club(): void
{
    $admin = require_admin_session();
    
    // Only super admin can update clubs
    if (($admin['role'] ?? '') !== 'super_admin') {
        send_json(403, [
            'success' => false,
            'message' => 'Super admin privileges required to update clubs',
        ]);
    }

    $data = get_request_data();
    $id = isset($_GET['id']) ? (int) $_GET['id'] : (int) ($data['id'] ?? 0);
    
    if ($id <= 0) {
        send_json(400, ['success' => false, 'message' => 'Club ID is required for updates']);
    }

    $mysqli = get_db_connection();
    $club = get_club_row($mysqli, $id);
    
    if (!$club) {
        $mysqli->close();
        send_json(404, ['success' => false, 'message' => 'Club not found']);
    }

    $validated = validate_club_payload($data, true);
    if (!$validated['success']) {
        $mysqli->close();
        send_json(422, $validated);
    }

    // Build dynamic UPDATE query
    $updates = [];
    $params = [];
    $types = '';

    if (isset($validated['data']['name'])) {
        $updates[] = 'name = ?';
        $params[] = $validated['data']['name'];
        $types .= 's';
    }
    if (isset($validated['data']['description'])) {
        $updates[] = 'description = ?';
        $params[] = $validated['data']['description'];
        $types .= 's';
    }
    if (isset($validated['data']['facultyCoordinator'])) {
        $updates[] = 'faculty_coordinator = ?';
        $params[] = $validated['data']['facultyCoordinator'];
        $types .= 's';
    }
    if (isset($validated['data']['studentCoordinator'])) {
        $updates[] = 'student_coordinator = ?';
        $params[] = $validated['data']['studentCoordinator'];
        $types .= 's';
    }

    if (empty($updates)) {
        $mysqli->close();
        send_json(400, ['success' => false, 'message' => 'No fields to update']);
    }

    $params[] = $id;
    $types .= 'i';

    $sql = 'UPDATE clubs SET ' . implode(', ', $updates) . ' WHERE id = ?';
    $stmt = $mysqli->prepare($sql);

    if (!$stmt) {
        $mysqli->close();
        send_json(500, ['success' => false, 'message' => 'Failed to prepare SQL statement', 'error' => $mysqli->error]);
    }

    $stmt->bind_param($types, ...$params);

    if (!$stmt->execute()) {
        $error = $stmt->error;
        $stmt->close();
        $mysqli->close();
        send_json(500, ['success' => false, 'message' => 'Failed to update club', 'error' => $error]);
    }

    $stmt->close();
    $mysqli->close();

    $_GET['id'] = $id;
    handle_get_clubs();
}

function handle_delete_club(): void
{
    $admin = require_admin_session();
    
    // Only super admin can delete clubs
    if (($admin['role'] ?? '') !== 'super_admin') {
        send_json(403, [
            'success' => false,
            'message' => 'Super admin privileges required to delete clubs',
        ]);
    }

    $id = isset($_GET['id']) ? (int) $_GET['id'] : 0;
    if ($id <= 0) {
        send_json(400, ['success' => false, 'message' => 'Club ID is required for deletion']);
    }

    $mysqli = get_db_connection();
    
    // Check if club has events
    $checkStmt = $mysqli->prepare('SELECT COUNT(*) as count FROM events WHERE club_id = ?');
    $checkStmt->bind_param('i', $id);
    $checkStmt->execute();
    $result = $checkStmt->get_result();
    $row = $result->fetch_assoc();
    $checkStmt->close();

    if ($row['count'] > 0) {
        $mysqli->close();
        send_json(400, [
            'success' => false,
            'message' => 'Cannot delete club with existing events. Please delete or reassign events first.',
        ]);
    }

    $stmt = $mysqli->prepare('DELETE FROM clubs WHERE id = ? LIMIT 1');
    if (!$stmt) {
        $mysqli->close();
        send_json(500, ['success' => false, 'message' => 'Failed to prepare SQL statement']);
    }
    
    $stmt->bind_param('i', $id);
    if (!$stmt->execute()) {
        $error = $stmt->error;
        $stmt->close();
        $mysqli->close();
        send_json(500, ['success' => false, 'message' => 'Failed to delete club', 'error' => $error]);
    }

    $deleted = $stmt->affected_rows > 0;
    $stmt->close();
    $mysqli->close();

    if (!$deleted) {
        send_json(404, ['success' => false, 'message' => 'Club not found']);
    }

    send_json(200, ['success' => true, 'message' => 'Club deleted']);
}

function validate_club_payload(array $payload, bool $isUpdate = false): array
{
    $data = [];
    $errors = [];

    if (!$isUpdate) {
        $slug = trim($payload['slug'] ?? '');
        $name = trim($payload['name'] ?? '');

        if (!$slug) {
            $errors[] = 'Slug is required';
        } elseif (!preg_match('/^[a-z0-9-]+$/', $slug)) {
            $errors[] = 'Slug must contain only lowercase letters, numbers, and hyphens';
        } else {
            $data['slug'] = $slug;
        }

        if (!$name) {
            $errors[] = 'Name is required';
        } else {
            $data['name'] = $name;
        }
    } else {
        if (isset($payload['name'])) {
            $name = trim($payload['name']);
            if (!$name) {
                $errors[] = 'Name cannot be empty';
            } else {
                $data['name'] = $name;
            }
        }
    }

    if (isset($payload['description'])) {
        $data['description'] = trim($payload['description']) ?: null;
    }

    if (isset($payload['facultyCoordinator'])) {
        $data['facultyCoordinator'] = trim($payload['facultyCoordinator']) ?: null;
    }

    if (isset($payload['studentCoordinator'])) {
        $data['studentCoordinator'] = trim($payload['studentCoordinator']) ?: null;
    }

    if (!empty($errors)) {
        return [
            'success' => false,
            'message' => implode('. ', $errors),
        ];
    }

    return [
        'success' => true,
        'data' => $data,
    ];
}

function get_club_row(mysqli $mysqli, int $id): ?array
{
    $stmt = $mysqli->prepare('SELECT * FROM clubs WHERE id = ? LIMIT 1');
    if (!$stmt) {
        return null;
    }

    $stmt->bind_param('i', $id);
    $stmt->execute();
    $result = $stmt->get_result();
    $row = $result->fetch_assoc() ?: null;
    $stmt->close();

    return $row;
}

function format_club_row(array $row): array
{
    return [
        'id' => (int)$row['id'],
        'slug' => $row['slug'],
        'name' => $row['name'],
        'description' => $row['description'],
        'facultyCoordinator' => $row['faculty_coordinator'],
        'studentCoordinator' => $row['student_coordinator'],
        'createdAt' => $row['created_at'],
    ];
}

