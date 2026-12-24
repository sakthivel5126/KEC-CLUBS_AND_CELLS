<?php
require_once __DIR__ . '/config.php';

$method = $_SERVER['REQUEST_METHOD'];
ensure_session_started();

switch ($method) {
    case 'GET':
        handle_get_gallery();
        break;
    case 'POST':
        handle_create_gallery();
        break;
    case 'PUT':
    case 'PATCH':
        handle_update_gallery();
        break;
    case 'DELETE':
        handle_delete_gallery();
        break;
    case 'OPTIONS':
        header('Allow: GET, POST, PUT, PATCH, DELETE, OPTIONS');
        exit;
    default:
        header('Allow: GET, POST, PUT, PATCH, DELETE, OPTIONS');
        send_json(405, ['success' => false, 'message' => 'Method not allowed']);
}

function handle_get_gallery(): void
{
    $sessionAdmin = get_session_admin();
    $mysqli = get_db_connection();
    $conditions = [];
    $params = [];
    $types = '';

    $forcePublished = (isset($_GET['published']) && $_GET['published'] === '1') || !$sessionAdmin;
    if ($forcePublished) {
        $conditions[] = 'g.published = 1';
        $conditions[] = 'c.published = 1';
    } elseif (($sessionAdmin['role'] ?? '') !== 'super_admin') {
        $adminClub = (string)($sessionAdmin['club'] ?? '');
        $conditions[] = '((g.published = 1 AND c.published = 1) OR LOWER(c.slug) = LOWER(?) OR LOWER(c.name) = LOWER(?))';
        $params[] = $adminClub;
        $params[] = $adminClub;
        $types .= 'ss';
    }
    if (!empty($_GET['clubId'])) {
        $conditions[] = 'g.club_id = ?';
        $params[] = (int)$_GET['clubId'];
        $types .= 'i';
    } elseif (!empty($_GET['clubSlug'])) {
        $conditions[] = 'LOWER(c.slug) = LOWER(?)';
        $params[] = trim((string)$_GET['clubSlug']);
        $types .= 's';
    }

    $sql = 'SELECT g.*, c.slug as club_slug, c.name as club_name FROM gallery_items g JOIN clubs c ON g.club_id = c.id';
    if (!empty($conditions)) {
        $sql .= ' WHERE ' . implode(' AND ', $conditions);
    }
    $sql .= ' ORDER BY g.item_date DESC, g.id DESC';

    $stmt = $mysqli->prepare($sql);
    if ($stmt && !empty($params)) {
        $stmt->bind_param($types, ...$params);
    }
    $stmt->execute();
    $res = $stmt->get_result();

    $items = [];
    while ($row = $res->fetch_assoc()) {
        $items[] = [
            'id' => (int)$row['id'],
            'clubId' => (int)$row['club_id'],
            'clubSlug' => $row['club_slug'],
            'clubName' => $row['club_name'],
            'title' => $row['title'],
            'description' => $row['description'] ?? '',
            'category' => $row['category'],
            'image' => $row['image_data'] ?? null,
            'date' => $row['item_date'],
            'published' => (bool)$row['published'],
            'createdAt' => $row['created_at'],
        ];
    }
    $stmt->close();
    $mysqli->close();

    send_json(200, ['success' => true, 'items' => $items]);
}

function handle_create_gallery(): void
{
    $admin = require_admin_session();
    $data = get_request_data();

    $title = trim((string)($data['title'] ?? ''));
    $description = trim((string)($data['description'] ?? ''));
    $category = trim((string)($data['category'] ?? 'events')) ?: 'events';
    $imageData = trim((string)($data['image'] ?? '')) ?: null;
    $date = trim((string)($data['date'] ?? date('Y-m-d')));
    $published = isset($data['published']) ? ($data['published'] ? 1 : 0) : 1;

    if (!$title || !$date) {
        send_json(422, ['success' => false, 'message' => 'Title and date are required.']);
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
    $stmt = $mysqli->prepare('INSERT INTO gallery_items (club_id, title, description, category, image_data, item_date, published, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    $stmt->bind_param('isssssii', $clubId, $title, $description, $category, $imageData, $date, $published, $createdBy);
    $stmt->execute();
    $newId = $stmt->insert_id;
    $stmt->close();
    $mysqli->close();

    send_json(201, ['success' => true, 'id' => (int)$newId, 'message' => 'Gallery item added.']);
}

function handle_update_gallery(): void
{
    $admin = require_admin_session();
    $data = get_request_data();
    $id = isset($_GET['id']) ? (int)$_GET['id'] : (int)($data['id'] ?? 0);
    if ($id <= 0) {
        send_json(400, ['success' => false, 'message' => 'Gallery item ID is required.']);
    }

    $mysqli = get_db_connection();
    $stmt = $mysqli->prepare('SELECT g.*, c.slug as club_slug, c.name as club_name FROM gallery_items g JOIN clubs c ON g.club_id = c.id WHERE g.id = ? LIMIT 1');
    $stmt->bind_param('i', $id);
    $stmt->execute();
    $existing = $stmt->get_result()->fetch_assoc();
    $stmt->close();

    if (!$existing) {
        $mysqli->close();
        send_json(404, ['success' => false, 'message' => 'Gallery item not found.']);
    }
    if (!is_authorized_for_club($admin, ['slug' => $existing['club_slug'], 'name' => $existing['club_name']])) {
        $mysqli->close();
        send_json(403, ['success' => false, 'message' => 'Access denied.']);
    }

    $title = array_key_exists('title', $data) ? trim((string)$data['title']) : $existing['title'];
    $description = array_key_exists('description', $data) ? trim((string)$data['description']) : $existing['description'];
    $category = array_key_exists('category', $data) ? trim((string)$data['category']) : $existing['category'];
    $imageData = (array_key_exists('image', $data) && trim((string)$data['image']) !== '') ? trim((string)$data['image']) : $existing['image_data'];
    $date = array_key_exists('date', $data) ? trim((string)$data['date']) : $existing['item_date'];
    $published = array_key_exists('published', $data) ? ($data['published'] ? 1 : 0) : (int)$existing['published'];

    $up = $mysqli->prepare('UPDATE gallery_items SET title = ?, description = ?, category = ?, image_data = ?, item_date = ?, published = ? WHERE id = ?');
    $up->bind_param('sssssii', $title, $description, $category, $imageData, $date, $published, $id);
    $up->execute();
    $up->close();
    $mysqli->close();

    send_json(200, ['success' => true, 'message' => 'Gallery item updated.']);
}

function handle_delete_gallery(): void
{
    $admin = require_admin_session();
    $id = isset($_GET['id']) ? (int)$_GET['id'] : 0;
    if ($id <= 0) {
        send_json(400, ['success' => false, 'message' => 'Gallery item ID is required.']);
    }

    $mysqli = get_db_connection();
    $stmt = $mysqli->prepare('SELECT g.id, c.slug as club_slug, c.name as club_name FROM gallery_items g JOIN clubs c ON g.club_id = c.id WHERE g.id = ? LIMIT 1');
    $stmt->bind_param('i', $id);
    $stmt->execute();
    $existing = $stmt->get_result()->fetch_assoc();
    $stmt->close();

    if (!$existing) {
        $mysqli->close();
        send_json(404, ['success' => false, 'message' => 'Gallery item not found.']);
    }
    if (!is_authorized_for_club($admin, ['slug' => $existing['club_slug'], 'name' => $existing['club_name']])) {
        $mysqli->close();
        send_json(403, ['success' => false, 'message' => 'Access denied.']);
    }

    $del = $mysqli->prepare('DELETE FROM gallery_items WHERE id = ? LIMIT 1');
    $del->bind_param('i', $id);
    $del->execute();
    $del->close();
    $mysqli->close();

    send_json(200, ['success' => true, 'message' => 'Gallery item deleted.']);
}
