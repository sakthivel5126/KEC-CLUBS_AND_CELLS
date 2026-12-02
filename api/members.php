<?php
require_once __DIR__ . '/config.php';

$method = $_SERVER['REQUEST_METHOD'];
ensure_session_started();

switch ($method) {
    case 'GET':
        handle_get_members();
        break;
    case 'POST':
        handle_create_member();
        break;
    case 'PUT':
    case 'PATCH':
        handle_update_member();
        break;
    case 'DELETE':
        handle_delete_member();
        break;
    case 'OPTIONS':
        header('Allow: GET, POST, PUT, PATCH, DELETE, OPTIONS');
        exit;
    default:
        header('Allow: GET, POST, PUT, PATCH, DELETE, OPTIONS');
        send_json(405, ['success' => false, 'message' => 'Method not allowed']);
}

function handle_get_members(): void
{
    $admin = require_admin_session();
    $mysqli = get_db_connection();

    $club = null;
    if (!empty($_GET['clubId']) || !empty($_GET['clubSlug'])) {
        $club = resolve_club_row($mysqli, $_GET['clubId'] ?? null, $_GET['clubSlug'] ?? null);
        if (!$club) {
            $mysqli->close();
            send_json(404, ['success' => false, 'message' => 'Club not found']);
        }
        if (!is_authorized_for_club($admin, $club)) {
            $mysqli->close();
            send_json(403, ['success' => false, 'message' => 'Access denied for this club']);
        }
        $stmt = $mysqli->prepare('SELECT m.*, c.slug as club_slug, c.name as club_name FROM club_memberships m JOIN clubs c ON m.club_id = c.id WHERE m.club_id = ? ORDER BY m.joined_at DESC, m.id DESC');
        $cid = (int)$club['id'];
        $stmt->bind_param('i', $cid);
    } else {
        if (($admin['role'] ?? '') !== 'super_admin') {
            $club = resolve_club_row($mysqli, null, $admin['club'] ?? null, $admin['club'] ?? null);
            if (!$club) {
                $mysqli->close();
                send_json(200, ['success' => true, 'members' => []]);
            }
            $stmt = $mysqli->prepare('SELECT m.*, c.slug as club_slug, c.name as club_name FROM club_memberships m JOIN clubs c ON m.club_id = c.id WHERE m.club_id = ? ORDER BY m.joined_at DESC, m.id DESC');
            $cid = (int)$club['id'];
            $stmt->bind_param('i', $cid);
        } else {
            $stmt = $mysqli->prepare('SELECT m.*, c.slug as club_slug, c.name as club_name FROM club_memberships m JOIN clubs c ON m.club_id = c.id ORDER BY m.joined_at DESC, m.id DESC');
        }
    }

    $stmt->execute();
    $res = $stmt->get_result();
    $members = [];
    while ($row = $res->fetch_assoc()) {
        $members[] = format_member_row($row);
    }
    $stmt->close();
    $mysqli->close();

    send_json(200, ['success' => true, 'members' => $members]);
}

function handle_create_member(): void
{
    $data = get_request_data();
    $isAdminAction = !empty($data['adminAdd']);

    if ($isAdminAction) {
        $admin = require_admin_session();
    }

    $name = trim((string)($data['name'] ?? $data['studentName'] ?? ''));
    $department = trim((string)($data['department'] ?? ''));
    $year = trim((string)($data['year'] ?? $data['yearOfStudy'] ?? ''));
    $rollNumber = trim((string)($data['rollNumber'] ?? '')) ?: null;
    $classSection = trim((string)($data['classSection'] ?? '')) ?: null;
    $role = trim((string)($data['role'] ?? 'Member')) ?: 'Member';
    $email = trim((string)($data['email'] ?? $data['contactEmail'] ?? '')) ?: null;
    $phone = trim((string)($data['phone'] ?? $data['contactPhone'] ?? '')) ?: null;
    $photoUrl = trim((string)($data['photoUrl'] ?? '')) ?: null;

    if (!$name) {
        send_json(422, ['success' => false, 'message' => 'Student name is required.']);
    }

    $mysqli = get_db_connection();
    $club = resolve_club_row(
        $mysqli,
        $data['clubId'] ?? null,
        $data['clubSlug'] ?? ($data['club'] ?? null),
        $data['club'] ?? null
    );
    if (!$club) {
        $mysqli->close();
        send_json(404, ['success' => false, 'message' => 'Target club not found.']);
    }

    if ($isAdminAction) {
        if (!is_authorized_for_club($admin, $club)) {
            $mysqli->close();
            send_json(403, ['success' => false, 'message' => 'Access denied for this club.']);
        }
        $status = in_array($data['status'] ?? 'Active', ['Pending', 'Active', 'Inactive'], true) ? $data['status'] : 'Active';
    } else {
        $status = !empty($club['auto_approve_members']) ? 'Active' : 'Pending';
    }

    $clubId = (int)$club['id'];
    $prefix = strtoupper(substr(preg_replace('/[^a-zA-Z]/', '', $club['slug']), 0, 3) ?: 'CLB');
    $memberCode = $prefix . str_pad((string)random_int(100, 9999), 3, '0', STR_PAD_LEFT);

    $stmt = $mysqli->prepare(
        'INSERT INTO club_memberships (member_code, club_id, student_name, roll_number, department, year_of_study, class_section, role, status, contact_email, contact_phone, photo_url)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    $stmt->bind_param('sissssssssss', $memberCode, $clubId, $name, $rollNumber, $department, $year, $classSection, $role, $status, $email, $phone, $photoUrl);

    if (!$stmt->execute()) {
        $stmt->close();
        $mysqli->close();
        send_json(500, ['success' => false, 'message' => 'Failed to save membership.']);
    }

    $newId = $stmt->insert_id;
    $stmt->close();

    $fetch = $mysqli->prepare('SELECT m.*, c.slug as club_slug, c.name as club_name FROM club_memberships m JOIN clubs c ON m.club_id = c.id WHERE m.id = ? LIMIT 1');
    $fetch->bind_param('i', $newId);
    $fetch->execute();
    $row = $fetch->get_result()->fetch_assoc();
    $fetch->close();
    $mysqli->close();

    send_json(201, [
        'success' => true,
        'member' => format_member_row($row),
        'message' => $status === 'Active' ? 'Member added.' : 'Registration submitted and pending approval.',
    ]);
}

function handle_update_member(): void
{
    $admin = require_admin_session();
    $data = get_request_data();
    $id = isset($_GET['id']) ? (int)$_GET['id'] : (int)($data['id'] ?? 0);
    if ($id <= 0) {
        send_json(400, ['success' => false, 'message' => 'Member ID is required.']);
    }

    $mysqli = get_db_connection();
    $stmt = $mysqli->prepare('SELECT m.*, c.slug as club_slug, c.name as club_name FROM club_memberships m JOIN clubs c ON m.club_id = c.id WHERE m.id = ? LIMIT 1');
    $stmt->bind_param('i', $id);
    $stmt->execute();
    $existing = $stmt->get_result()->fetch_assoc();
    $stmt->close();

    if (!$existing) {
        $mysqli->close();
        send_json(404, ['success' => false, 'message' => 'Member not found.']);
    }

    if (!is_authorized_for_club($admin, ['slug' => $existing['club_slug'], 'name' => $existing['club_name']])) {
        $mysqli->close();
        send_json(403, ['success' => false, 'message' => 'Access denied.']);
    }

    $name = array_key_exists('name', $data) ? trim((string)$data['name']) : $existing['student_name'];
    $dept = array_key_exists('department', $data) ? trim((string)$data['department']) : $existing['department'];
    $year = array_key_exists('year', $data) ? trim((string)$data['year']) : $existing['year_of_study'];
    $role = array_key_exists('role', $data) ? trim((string)$data['role']) : $existing['role'];
    $status = array_key_exists('status', $data) ? trim((string)$data['status']) : $existing['status'];
    $email = array_key_exists('email', $data) ? (trim((string)$data['email']) ?: null) : $existing['contact_email'];
    $phone = array_key_exists('phone', $data) ? (trim((string)$data['phone']) ?: null) : $existing['contact_phone'];
    $photo = array_key_exists('photoUrl', $data) ? (trim((string)$data['photoUrl']) ?: null) : $existing['photo_url'];

    if (!in_array($status, ['Pending', 'Active', 'Inactive'], true)) {
        $status = $existing['status'];
    }

    $up = $mysqli->prepare('UPDATE club_memberships SET student_name = ?, department = ?, year_of_study = ?, role = ?, status = ?, contact_email = ?, contact_phone = ?, photo_url = ? WHERE id = ?');
    $up->bind_param('ssssssssi', $name, $dept, $year, $role, $status, $email, $phone, $photo, $id);
    $up->execute();
    $up->close();

    $refetch = $mysqli->prepare('SELECT m.*, c.slug as club_slug, c.name as club_name FROM club_memberships m JOIN clubs c ON m.club_id = c.id WHERE m.id = ? LIMIT 1');
    $refetch->bind_param('i', $id);
    $refetch->execute();
    $row = $refetch->get_result()->fetch_assoc();
    $refetch->close();
    $mysqli->close();

    send_json(200, ['success' => true, 'member' => format_member_row($row)]);
}

function handle_delete_member(): void
{
    $admin = require_admin_session();
    $id = isset($_GET['id']) ? (int)$_GET['id'] : 0;
    if ($id <= 0) {
        send_json(400, ['success' => false, 'message' => 'Member ID is required.']);
    }

    $mysqli = get_db_connection();
    $stmt = $mysqli->prepare('SELECT m.id, c.slug as club_slug, c.name as club_name FROM club_memberships m JOIN clubs c ON m.club_id = c.id WHERE m.id = ? LIMIT 1');
    $stmt->bind_param('i', $id);
    $stmt->execute();
    $existing = $stmt->get_result()->fetch_assoc();
    $stmt->close();

    if (!$existing) {
        $mysqli->close();
        send_json(404, ['success' => false, 'message' => 'Member not found.']);
    }

    if (!is_authorized_for_club($admin, ['slug' => $existing['club_slug'], 'name' => $existing['club_name']])) {
        $mysqli->close();
        send_json(403, ['success' => false, 'message' => 'Access denied.']);
    }

    $del = $mysqli->prepare('DELETE FROM club_memberships WHERE id = ? LIMIT 1');
    $del->bind_param('i', $id);
    $del->execute();
    $del->close();
    $mysqli->close();

    send_json(200, ['success' => true, 'message' => 'Member deleted.']);
}

function format_member_row(array $row): array
{
    return [
        'id' => (int)$row['id'],
        'memberCode' => $row['member_code'] ?: ('MEM' . str_pad((string)$row['id'], 3, '0', STR_PAD_LEFT)),
        'clubId' => (int)$row['club_id'],
        'clubSlug' => $row['club_slug'] ?? null,
        'clubName' => $row['club_name'] ?? null,
        'name' => $row['student_name'],
        'rollNumber' => $row['roll_number'] ?? '',
        'department' => $row['department'] ?? '',
        'year' => $row['year_of_study'] ?? '',
        'classSection' => $row['class_section'] ?? '',
        'role' => $row['role'] ?? 'Member',
        'status' => $row['status'] ?? 'Pending',
        'email' => $row['contact_email'] ?? '',
        'phone' => $row['contact_phone'] ?? '',
        'photoUrl' => $row['photo_url'] ?? null,
        'joinDate' => substr((string)($row['joined_at'] ?? ''), 0, 10),
        'submittedAt' => $row['joined_at'] ?? '',
    ];
}
