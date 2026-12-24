<?php
require_once __DIR__ . '/config.php';

$method = $_SERVER['REQUEST_METHOD'];
ensure_session_started();

switch ($method) {
    case 'GET':
        handle_get_announcements();
        break;
    case 'POST':
        handle_create_announcement();
        break;
    case 'PUT':
    case 'PATCH':
        handle_update_announcement();
        break;
    case 'DELETE':
        handle_delete_announcement();
        break;
    case 'OPTIONS':
        header('Allow: GET, POST, PUT, PATCH, DELETE, OPTIONS');
        exit;
    default:
        header('Allow: GET, POST, PUT, PATCH, DELETE, OPTIONS');
        send_json(405, ['success' => false, 'message' => 'Method not allowed']);
}

function handle_get_announcements(): void
{
    $sessionAdmin = get_session_admin();
    $mysqli = get_db_connection();
    $conditions = [];
    $params = [];
    $types = '';

    $forcePublished = (isset($_GET['published']) && $_GET['published'] === '1') || !$sessionAdmin;
    if ($forcePublished) {
        $conditions[] = 'a.published = 1';
        $conditions[] = 'c.published = 1';
    } elseif (($sessionAdmin['role'] ?? '') !== 'super_admin') {
        $adminClub = (string)($sessionAdmin['club'] ?? '');
        $conditions[] = '((a.published = 1 AND c.published = 1) OR LOWER(c.slug) = LOWER(?) OR LOWER(c.name) = LOWER(?))';
        $params[] = $adminClub;
        $params[] = $adminClub;
        $types .= 'ss';
    }
    if (!empty($_GET['clubId'])) {
        $conditions[] = 'a.club_id = ?';
        $params[] = (int)$_GET['clubId'];
        $types .= 'i';
    } elseif (!empty($_GET['clubSlug'])) {
        $conditions[] = 'LOWER(c.slug) = LOWER(?)';
        $params[] = trim((string)$_GET['clubSlug']);
        $types .= 's';
    }

    $sql = 'SELECT a.*, c.slug as club_slug, c.name as club_name FROM announcements a JOIN clubs c ON a.club_id = c.id';
    if (!empty($conditions)) {
        $sql .= ' WHERE ' . implode(' AND ', $conditions);
    }
    $sql .= ' ORDER BY a.start_date DESC, a.id DESC';

    $stmt = $mysqli->prepare($sql);
    if ($stmt && !empty($params)) {
        $stmt->bind_param($types, ...$params);
    }
    $stmt->execute();
    $res = $stmt->get_result();

    $today = date('Y-m-d');
    $list = [];
    while ($row = $res->fetch_assoc()) {
        $status = ($row['start_date'] <= $today && $row['end_date'] >= $today) ? 'Active' : ($row['end_date'] < $today ? 'Expired' : 'Upcoming');
        $list[] = [
            'id' => (int)$row['id'],
            'clubId' => (int)$row['club_id'],
            'clubSlug' => $row['club_slug'],
            'clubName' => $row['club_name'],
            'title' => $row['title'],
            'content' => $row['content'],
            'startDate' => $row['start_date'],
            'endDate' => $row['end_date'],
            'status' => $status,
            'published' => (bool)$row['published'],
            'createdAt' => $row['created_at'],
        ];
    }
    $stmt->close();
    $mysqli->close();

    send_json(200, ['success' => true, 'announcements' => $list]);
}

function handle_create_announcement(): void
{
    $admin = require_admin_session();
    $data = get_request_data();

    $title = trim((string)($data['title'] ?? ''));
    $content = trim((string)($data['content'] ?? ''));
    $startDate = trim((string)($data['startDate'] ?? ''));
    $endDate = trim((string)($data['endDate'] ?? ''));
    $published = isset($data['published']) ? ($data['published'] ? 1 : 0) : 1;

    if (!$title || !$content || !$startDate || !$endDate) {
        send_json(422, ['success' => false, 'message' => 'Title, content, start date, and end date are required.']);
    }

    $mysqli = get_db_connection();
    $club = resolve_club_row($mysqli, $data['clubId'] ?? null, $data['clubSlug'] ?? null);
    if (!$club) {
        $mysqli->close();
        send_json(404, ['success' => false, 'message' => 'Club not found.']);
    }
    if (!is_authorized_for_club($admin, $club)) {
        $mysqli->close();
        send_json(403, ['success' => false, 'message' => 'Access denied for this club.']);
    }

    $clubId = (int)$club['id'];
    $createdBy = (int)$admin['id'];
    $stmt = $mysqli->prepare('INSERT INTO announcements (club_id, title, content, start_date, end_date, published, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)');
    $stmt->bind_param('issssii', $clubId, $title, $content, $startDate, $endDate, $published, $createdBy);
    $stmt->execute();
    $newId = $stmt->insert_id;
    $stmt->close();
    $mysqli->close();

    send_json(201, ['success' => true, 'id' => (int)$newId, 'message' => 'Announcement created.']);
}

function handle_update_announcement(): void
{
    $admin = require_admin_session();
    $data = get_request_data();
    $id = isset($_GET['id']) ? (int)$_GET['id'] : (int)($data['id'] ?? 0);
    if ($id <= 0) {
        send_json(400, ['success' => false, 'message' => 'Announcement ID is required.']);
    }

    $mysqli = get_db_connection();
    $stmt = $mysqli->prepare('SELECT a.*, c.slug as club_slug, c.name as club_name FROM announcements a JOIN clubs c ON a.club_id = c.id WHERE a.id = ? LIMIT 1');
    $stmt->bind_param('i', $id);
    $stmt->execute();
    $existing = $stmt->get_result()->fetch_assoc();
    $stmt->close();

    if (!$existing) {
        $mysqli->close();
        send_json(404, ['success' => false, 'message' => 'Announcement not found.']);
    }
    if (!is_authorized_for_club($admin, ['slug' => $existing['club_slug'], 'name' => $existing['club_name']])) {
        $mysqli->close();
        send_json(403, ['success' => false, 'message' => 'Access denied.']);
    }

    $title = array_key_exists('title', $data) ? trim((string)$data['title']) : $existing['title'];
    $content = array_key_exists('content', $data) ? trim((string)$data['content']) : $existing['content'];
    $startDate = array_key_exists('startDate', $data) ? trim((string)$data['startDate']) : $existing['start_date'];
    $endDate = array_key_exists('endDate', $data) ? trim((string)$data['endDate']) : $existing['end_date'];
    $published = array_key_exists('published', $data) ? ($data['published'] ? 1 : 0) : (int)$existing['published'];

    $up = $mysqli->prepare('UPDATE announcements SET title = ?, content = ?, start_date = ?, end_date = ?, published = ? WHERE id = ?');
    $up->bind_param('ssssii', $title, $content, $startDate, $endDate, $published, $id);
    $up->execute();
    $up->close();
    $mysqli->close();

    send_json(200, ['success' => true, 'message' => 'Announcement updated.']);
}

function handle_delete_announcement(): void
{
    $admin = require_admin_session();
    $id = isset($_GET['id']) ? (int)$_GET['id'] : 0;
    if ($id <= 0) {
        send_json(400, ['success' => false, 'message' => 'Announcement ID is required.']);
    }

    $mysqli = get_db_connection();
    $stmt = $mysqli->prepare('SELECT a.id, c.slug as club_slug, c.name as club_name FROM announcements a JOIN clubs c ON a.club_id = c.id WHERE a.id = ? LIMIT 1');
    $stmt->bind_param('i', $id);
    $stmt->execute();
    $existing = $stmt->get_result()->fetch_assoc();
    $stmt->close();

    if (!$existing) {
        $mysqli->close();
        send_json(404, ['success' => false, 'message' => 'Announcement not found.']);
    }
    if (!is_authorized_for_club($admin, ['slug' => $existing['club_slug'], 'name' => $existing['club_name']])) {
        $mysqli->close();
        send_json(403, ['success' => false, 'message' => 'Access denied.']);
    }

    $del = $mysqli->prepare('DELETE FROM announcements WHERE id = ? LIMIT 1');
    $del->bind_param('i', $id);
    $del->execute();
    $del->close();
    $mysqli->close();

    send_json(200, ['success' => true, 'message' => 'Announcement deleted.']);
}
