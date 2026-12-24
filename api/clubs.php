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
    $sessionAdmin = get_session_admin();
    $mysqli = get_db_connection();
    $clubs = [];

    if (isset($_GET['id'])) {
        $id = (int)$_GET['id'];
        $stmt = $mysqli->prepare('SELECT * FROM clubs WHERE id = ? LIMIT 1');
        $stmt->bind_param('i', $id);
    } elseif (isset($_GET['slug'])) {
        $slug = strtolower(trim((string)$_GET['slug']));
        $stmt = $mysqli->prepare('SELECT * FROM clubs WHERE LOWER(slug) = ? LIMIT 1');
        $stmt->bind_param('s', $slug);
    } else {
        $publishedOnly = (isset($_GET['published']) && $_GET['published'] === '1') || !$sessionAdmin;
        if ($publishedOnly) {
            $stmt = $mysqli->prepare('SELECT * FROM clubs WHERE published = 1 ORDER BY id ASC');
        } elseif (($sessionAdmin['role'] ?? '') === 'super_admin') {
            $stmt = $mysqli->prepare('SELECT * FROM clubs ORDER BY id ASC');
        } else {
            $adminClub = (string)($sessionAdmin['club'] ?? '');
            $stmt = $mysqli->prepare('SELECT * FROM clubs WHERE published = 1 OR LOWER(slug) = LOWER(?) OR LOWER(name) = LOWER(?) ORDER BY id ASC');
            $stmt->bind_param('ss', $adminClub, $adminClub);
        }
    }

    if (!$stmt) {
        $mysqli->close();
        send_json(500, ['success' => false, 'message' => 'Failed to prepare SQL statement']);
    }

    $stmt->execute();
    $result = $stmt->get_result();

    while ($row = $result->fetch_assoc()) {
        if ((isset($_GET['id']) || isset($_GET['slug'])) && empty($row['published'])) {
            if (!$sessionAdmin || !is_authorized_for_club($sessionAdmin, $row)) {
                continue;
            }
        }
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
    if (($admin['role'] ?? '') !== 'super_admin') {
        send_json(403, [
            'success' => false,
            'message' => 'Super admin privileges required to create clubs',
        ]);
    }

    $data = get_request_data();
    $validated = validate_club_payload($data, false);
    if (!$validated['success']) {
        send_json(422, $validated);
    }

    $d = $validated['data'];
    $mysqli = get_db_connection();
    $stmt = $mysqli->prepare(
        'INSERT INTO clubs (slug, name, description, email, faculty_coordinator, faculty_phone, faculty_department, faculty_photo, student_coordinator, student_phone, student_department, student_photo, facebook_url, instagram_url, linkedin_url, logo_url, page_url, published, auto_approve_members, max_members)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );

    if (!$stmt) {
        $mysqli->close();
        send_json(500, ['success' => false, 'message' => 'Failed to prepare SQL statement']);
    }

    $slug = $d['slug'];
    $name = $d['name'];
    $description = $d['description'] ?? null;
    $email = $d['email'] ?? null;
    $facName = $d['facultyCoordinator'] ?? null;
    $facPhone = $d['facultyPhone'] ?? null;
    $facDept = $d['facultyDepartment'] ?? null;
    $facPhoto = $d['facultyPhoto'] ?? null;
    $stuName = $d['studentCoordinator'] ?? null;
    $stuPhone = $d['studentPhone'] ?? null;
    $stuDept = $d['studentDepartment'] ?? null;
    $stuPhoto = $d['studentPhoto'] ?? null;
    $fb = $d['facebookUrl'] ?? null;
    $ig = $d['instagramUrl'] ?? null;
    $li = $d['linkedinUrl'] ?? null;
    $logo = $d['logoUrl'] ?? 'college-logo.jpg';
    $page = $d['pageUrl'] ?? ('club.html?slug=' . $slug);
    $published = isset($d['published']) ? (int)$d['published'] : 1;
    $autoApprove = isset($d['autoApproveMembers']) ? (int)$d['autoApproveMembers'] : 0;
    $maxMembers = isset($d['maxMembers']) ? (int)$d['maxMembers'] : 200;

    $stmt->bind_param(
        'sssssssssssssssssiii',
        $slug, $name, $description, $email,
        $facName, $facPhone, $facDept, $facPhoto,
        $stuName, $stuPhone, $stuDept, $stuPhoto,
        $fb, $ig, $li, $logo, $page,
        $published, $autoApprove, $maxMembers
    );

    if (!$stmt->execute()) {
        $code = $stmt->errno === 1062 ? 409 : 500;
        $message = $stmt->errno === 1062 ? 'A club with this slug already exists.' : 'Failed to create club.';
        $stmt->close();
        $mysqli->close();
        send_json($code, ['success' => false, 'message' => $message]);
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
    $data = get_request_data();

    $mysqli = get_db_connection();
    $club = resolve_club_row($mysqli, $_GET['id'] ?? ($data['id'] ?? null), $_GET['slug'] ?? ($data['slug'] ?? null));
    if (!$club) {
        $mysqli->close();
        send_json(404, ['success' => false, 'message' => 'Club not found']);
    }

    if (!is_authorized_for_club($admin, $club)) {
        $mysqli->close();
        send_json(403, ['success' => false, 'message' => 'You do not have permission to update this club']);
    }

    $validated = validate_club_payload($data, true);
    if (!$validated['success']) {
        $mysqli->close();
        send_json(422, $validated);
    }

    $columnMap = [
        'name' => ['col' => 'name', 'type' => 's'],
        'description' => ['col' => 'description', 'type' => 's'],
        'email' => ['col' => 'email', 'type' => 's'],
        'facultyCoordinator' => ['col' => 'faculty_coordinator', 'type' => 's'],
        'facultyPhone' => ['col' => 'faculty_phone', 'type' => 's'],
        'facultyDepartment' => ['col' => 'faculty_department', 'type' => 's'],
        'facultyPhoto' => ['col' => 'faculty_photo', 'type' => 's'],
        'studentCoordinator' => ['col' => 'student_coordinator', 'type' => 's'],
        'studentPhone' => ['col' => 'student_phone', 'type' => 's'],
        'studentDepartment' => ['col' => 'student_department', 'type' => 's'],
        'studentPhoto' => ['col' => 'student_photo', 'type' => 's'],
        'facebookUrl' => ['col' => 'facebook_url', 'type' => 's'],
        'instagramUrl' => ['col' => 'instagram_url', 'type' => 's'],
        'linkedinUrl' => ['col' => 'linkedin_url', 'type' => 's'],
        'logoUrl' => ['col' => 'logo_url', 'type' => 's'],
        'pageUrl' => ['col' => 'page_url', 'type' => 's'],
        'published' => ['col' => 'published', 'type' => 'i'],
        'autoApproveMembers' => ['col' => 'auto_approve_members', 'type' => 'i'],
        'maxMembers' => ['col' => 'max_members', 'type' => 'i'],
    ];

    $updates = [];
    $params = [];
    $types = '';
    foreach ($columnMap as $key => $meta) {
        if (array_key_exists($key, $validated['data'])) {
            $updates[] = "{$meta['col']} = ?";
            $params[] = $validated['data'][$key];
            $types .= $meta['type'];
        }
    }

    if (empty($updates)) {
        $mysqli->close();
        send_json(400, ['success' => false, 'message' => 'No fields to update']);
    }

    $id = (int)$club['id'];
    $params[] = $id;
    $types .= 'i';

    $sql = 'UPDATE clubs SET ' . implode(', ', $updates) . ' WHERE id = ?';
    $stmt = $mysqli->prepare($sql);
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
    unset($_GET['slug']);
    handle_get_clubs();
}

function handle_delete_club(): void
{
    $admin = require_admin_session();
    if (($admin['role'] ?? '') !== 'super_admin') {
        send_json(403, ['success' => false, 'message' => 'Super admin privileges required to delete clubs']);
    }

    $id = isset($_GET['id']) ? (int)$_GET['id'] : 0;
    if ($id <= 0) {
        send_json(400, ['success' => false, 'message' => 'Club ID is required for deletion']);
    }

    $mysqli = get_db_connection();
    $stmt = $mysqli->prepare('DELETE FROM clubs WHERE id = ? LIMIT 1');
    $stmt->bind_param('i', $id);
    if (!$stmt->execute()) {
        $stmt->close();
        $mysqli->close();
        send_json(500, ['success' => false, 'message' => 'Failed to delete club']);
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
        $slug = strtolower(trim((string)($payload['slug'] ?? '')));
        $name = trim((string)($payload['name'] ?? ''));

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
    } elseif (array_key_exists('name', $payload)) {
        $name = trim((string)$payload['name']);
        if (!$name) {
            $errors[] = 'Name cannot be empty';
        } else {
            $data['name'] = $name;
        }
    }

    $nullableStrings = [
        'description', 'email', 'facultyCoordinator', 'facultyPhone', 'facultyDepartment',
        'facultyPhoto', 'studentCoordinator', 'studentPhone', 'studentDepartment',
        'studentPhoto', 'facebookUrl', 'instagramUrl', 'linkedinUrl', 'logoUrl', 'pageUrl'
    ];
    foreach ($nullableStrings as $key) {
        if (array_key_exists($key, $payload)) {
            $val = $payload[$key];
            $data[$key] = ($val === null || trim((string)$val) === '') ? null : trim((string)$val);
        }
    }

    if (array_key_exists('published', $payload)) {
        $data['published'] = $payload['published'] ? 1 : 0;
    }
    if (array_key_exists('autoApproveMembers', $payload)) {
        $data['autoApproveMembers'] = $payload['autoApproveMembers'] ? 1 : 0;
    }
    if (array_key_exists('maxMembers', $payload)) {
        $data['maxMembers'] = max(1, (int)$payload['maxMembers']);
    }

    if (!empty($errors)) {
        return ['success' => false, 'message' => implode('. ', $errors)];
    }

    return ['success' => true, 'data' => $data];
}

function format_club_row(array $row): array
{
    return [
        'id' => (int)$row['id'],
        'slug' => $row['slug'],
        'name' => $row['name'],
        'description' => $row['description'] ?? '',
        'email' => $row['email'] ?? '',
        'facultyCoordinator' => $row['faculty_coordinator'] ?? '',
        'facultyPhone' => $row['faculty_phone'] ?? '',
        'facultyDepartment' => $row['faculty_department'] ?? '',
        'facultyPhoto' => $row['faculty_photo'] ?? null,
        'studentCoordinator' => $row['student_coordinator'] ?? '',
        'studentPhone' => $row['student_phone'] ?? '',
        'studentDepartment' => $row['student_department'] ?? '',
        'studentPhoto' => $row['student_photo'] ?? null,
        'facebookUrl' => $row['facebook_url'] ?? '',
        'instagramUrl' => $row['instagram_url'] ?? '',
        'linkedinUrl' => $row['linkedin_url'] ?? '',
        'logoUrl' => $row['logo_url'] ?? 'college-logo.jpg',
        'pageUrl' => $row['page_url'] ?? ('club.html?slug=' . $row['slug']),
        'published' => (bool)($row['published'] ?? true),
        'autoApproveMembers' => (bool)($row['auto_approve_members'] ?? false),
        'maxMembers' => (int)($row['max_members'] ?? 200),
        'createdAt' => $row['created_at'],
    ];
}
