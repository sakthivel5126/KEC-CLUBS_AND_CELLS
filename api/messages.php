<?php
require_once __DIR__ . '/config.php';

$method = $_SERVER['REQUEST_METHOD'];
ensure_session_started();
$admin = require_admin_session();

switch ($method) {
    case 'GET':
        handle_get_messages($admin);
        break;
    case 'POST':
        handle_send_message($admin);
        break;
    default:
        header('Allow: GET, POST');
        send_json(405, ['success' => false, 'message' => 'Method not allowed']);
}

function handle_get_messages(array $admin): void
{
    $mysqli = get_db_connection();
    $hasClubFilter = !empty($_GET['clubId']) || !empty($_GET['clubSlug']);

    if (!$hasClubFilter && ($admin['role'] ?? '') === 'super_admin') {
        $stmt = $mysqli->prepare('SELECT m.*, c.name as club_name, c.slug as club_slug, a.name as sender_name FROM coordinator_messages m JOIN clubs c ON m.club_id = c.id LEFT JOIN admins a ON m.sent_by = a.id ORDER BY m.created_at DESC, m.id DESC');
        $stmt->execute();
        $res = $stmt->get_result();
        $messages = [];
        while ($row = $res->fetch_assoc()) {
            $messages[] = [
                'id' => (int)$row['id'],
                'clubId' => (int)$row['club_id'],
                'clubName' => $row['club_name'] ?? null,
                'clubSlug' => $row['club_slug'] ?? null,
                'subject' => $row['subject'],
                'body' => $row['body'],
                'senderName' => $row['sender_name'] ?? 'Super Admin',
                'timestamp' => $row['created_at'],
            ];
        }
        $stmt->close();
        $mysqli->close();
        send_json(200, ['success' => true, 'messages' => $messages]);
    }

    $club = $hasClubFilter
        ? resolve_club_row($mysqli, $_GET['clubId'] ?? null, $_GET['clubSlug'] ?? null, null)
        : resolve_club_row($mysqli, null, $admin['club'] ?? null, $admin['club'] ?? null);
    if (!$club) {
        $mysqli->close();
        send_json(200, ['success' => true, 'club' => null, 'messages' => []]);
    }
    if (!is_authorized_for_club($admin, $club)) {
        $mysqli->close();
        send_json(403, ['success' => false, 'message' => 'Access denied.']);
    }

    $cid = (int)$club['id'];
    $stmt = $mysqli->prepare('SELECT m.*, c.name as club_name, c.slug as club_slug, a.name as sender_name FROM coordinator_messages m JOIN clubs c ON m.club_id = c.id LEFT JOIN admins a ON m.sent_by = a.id WHERE m.club_id = ? ORDER BY m.created_at DESC, m.id DESC');
    $stmt->bind_param('i', $cid);
    $stmt->execute();
    $res = $stmt->get_result();

    $messages = [];
    while ($row = $res->fetch_assoc()) {
        $messages[] = [
            'id' => (int)$row['id'],
            'clubId' => (int)$row['club_id'],
            'clubName' => $row['club_name'] ?? null,
            'clubSlug' => $row['club_slug'] ?? null,
            'subject' => $row['subject'],
            'body' => $row['body'],
            'senderName' => $row['sender_name'] ?? 'Super Admin',
            'timestamp' => $row['created_at'],
        ];
    }
    $stmt->close();
    $mysqli->close();

    send_json(200, ['success' => true, 'club' => ['id' => (int)$club['id'], 'slug' => $club['slug'], 'name' => $club['name']], 'messages' => $messages]);
}

function handle_send_message(array $admin): void
{
    if (($admin['role'] ?? '') !== 'super_admin') {
        send_json(403, ['success' => false, 'message' => 'Super admin privileges required.']);
    }

    $data = get_request_data();
    $subject = trim((string)($data['subject'] ?? ''));
    $body = trim((string)($data['body'] ?? ''));

    if (!$subject || !$body) {
        send_json(422, ['success' => false, 'message' => 'Subject and message body are required.']);
    }

    $mysqli = get_db_connection();
    $club = resolve_club_row($mysqli, $data['clubId'] ?? null, $data['clubSlug'] ?? null);
    if (!$club) {
        $mysqli->close();
        send_json(404, ['success' => false, 'message' => 'Club not found.']);
    }

    $cid = (int)$club['id'];
    $senderId = (int)$admin['id'];
    $stmt = $mysqli->prepare('INSERT INTO coordinator_messages (club_id, subject, body, sent_by) VALUES (?, ?, ?, ?)');
    $stmt->bind_param('issi', $cid, $subject, $body, $senderId);
    $stmt->execute();
    $newId = $stmt->insert_id;
    $stmt->close();
    $mysqli->close();

    send_json(201, ['success' => true, 'id' => (int)$newId, 'message' => 'Message sent to coordinator dashboard.']);
}
