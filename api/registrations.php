<?php
require_once __DIR__ . '/config.php';

$method = $_SERVER['REQUEST_METHOD'];
ensure_session_started();

switch ($method) {
    case 'GET':
        handle_get_registrations();
        break;
    case 'POST':
        handle_create_registration();
        break;
    case 'DELETE':
        handle_delete_registration();
        break;
    case 'OPTIONS':
        header('Allow: GET, POST, DELETE, OPTIONS');
        exit;
    default:
        header('Allow: GET, POST, DELETE, OPTIONS');
        send_json(405, ['success' => false, 'message' => 'Method not allowed']);
}

function handle_get_registrations(): void
{
    $admin = require_admin_session();
    $eventId = isset($_GET['eventId']) ? (int)$_GET['eventId'] : 0;
    if ($eventId <= 0) {
        send_json(400, ['success' => false, 'message' => 'eventId query parameter is required.']);
    }

    $mysqli = get_db_connection();
    $evStmt = $mysqli->prepare('SELECT e.*, c.slug as club_slug, c.name as club_name FROM events e JOIN clubs c ON e.club_id = c.id WHERE e.id = ? LIMIT 1');
    $evStmt->bind_param('i', $eventId);
    $evStmt->execute();
    $event = $evStmt->get_result()->fetch_assoc();
    $evStmt->close();

    if (!$event) {
        $mysqli->close();
        send_json(404, ['success' => false, 'message' => 'Event not found.']);
    }

    if (!is_authorized_for_club($admin, ['slug' => $event['club_slug'], 'name' => $event['club_name']])) {
        $mysqli->close();
        send_json(403, ['success' => false, 'message' => 'Access denied for this event.']);
    }

    $stmt = $mysqli->prepare('SELECT * FROM event_registrations WHERE event_id = ? ORDER BY submitted_at DESC, id DESC');
    $stmt->bind_param('i', $eventId);
    $stmt->execute();
    $res = $stmt->get_result();

    $items = [];
    while ($row = $res->fetch_assoc()) {
        $answers = json_decode((string)$row['answers'], true);
        $items[] = [
            'id' => (int)$row['id'],
            'eventId' => (int)$row['event_id'],
            'studentName' => $row['student_name'],
            'rollNumber' => $row['roll_number'],
            'department' => $row['department'] ?? '',
            'classSection' => $row['class_section'] ?? '',
            'answers' => is_array($answers) ? $answers : [],
            'submittedAt' => $row['submitted_at'],
        ];
    }

    $stmt->close();
    $mysqli->close();

    send_json(200, ['success' => true, 'registrations' => $items]);
}

function handle_create_registration(): void
{
    $data = get_request_data();
    $eventId = isset($data['eventId']) ? (int)$data['eventId'] : 0;
    $studentName = trim((string)($data['studentName'] ?? ''));
    $rollNumber = strtoupper(trim((string)($data['rollNumber'] ?? '')));
    $department = trim((string)($data['department'] ?? ''));
    $classSection = trim((string)($data['classSection'] ?? ''));
    $answers = is_array($data['answers'] ?? null) ? $data['answers'] : [];

    if ($eventId <= 0 || !$studentName || !$rollNumber) {
        send_json(422, ['success' => false, 'message' => 'Event ID, student name, and roll number are required.']);
    }

    $mysqli = get_db_connection();
    $evStmt = $mysqli->prepare('SELECT e.*, c.published as club_published FROM events e JOIN clubs c ON e.club_id = c.id WHERE e.id = ? LIMIT 1');
    $evStmt->bind_param('i', $eventId);
    $evStmt->execute();
    $event = $evStmt->get_result()->fetch_assoc();
    $evStmt->close();

    if (!$event || !$event['published'] || !$event['club_published']) {
        $mysqli->close();
        send_json(404, ['success' => false, 'message' => 'Published event not found.']);
    }

    if (determine_registration_status($event['registration_due'] ?? null, $event['event_datetime']) === 'closed') {
        $mysqli->close();
        send_json(400, ['success' => false, 'message' => 'Registration for this event has closed.']);
    }

    $dupStmt = $mysqli->prepare('SELECT id FROM event_registrations WHERE event_id = ? AND LOWER(roll_number) = LOWER(?) LIMIT 1');
    $dupStmt->bind_param('is', $eventId, $rollNumber);
    $dupStmt->execute();
    $existingReg = $dupStmt->get_result()->fetch_assoc();
    $dupStmt->close();

    if ($existingReg) {
        $mysqli->close();
        send_json(409, ['success' => false, 'message' => 'Roll number ' . $rollNumber . ' is already registered for this event.']);
    }

    $answersJson = json_encode($answers);
    $stmt = $mysqli->prepare('INSERT INTO event_registrations (event_id, student_name, roll_number, department, class_section, answers) VALUES (?, ?, ?, ?, ?, ?)');
    $stmt->bind_param('isssss', $eventId, $studentName, $rollNumber, $department, $classSection, $answersJson);

    if (!$stmt->execute()) {
        $isDup = ($stmt->errno === 1062);
        $stmt->close();
        $mysqli->close();
        if ($isDup) {
            send_json(409, ['success' => false, 'message' => 'Roll number ' . $rollNumber . ' is already registered for this event.']);
        }
        send_json(500, ['success' => false, 'message' => 'Failed to save registration.']);
    }

    $newId = $stmt->insert_id;
    $stmt->close();
    $mysqli->close();

    send_json(201, [
        'success' => true,
        'registration' => [
            'id' => (int)$newId,
            'eventId' => $eventId,
            'studentName' => $studentName,
            'rollNumber' => $rollNumber,
            'department' => $department,
            'classSection' => $classSection,
            'answers' => $answers,
        ],
        'message' => 'Successfully registered for ' . $event['title'] . '!',
    ]);
}

function handle_delete_registration(): void
{
    $admin = require_admin_session();
    $id = isset($_GET['id']) ? (int)$_GET['id'] : 0;
    if ($id <= 0) {
        send_json(400, ['success' => false, 'message' => 'Registration ID is required.']);
    }

    $mysqli = get_db_connection();
    $stmt = $mysqli->prepare('SELECT r.id, c.slug as club_slug, c.name as club_name FROM event_registrations r JOIN events e ON r.event_id = e.id JOIN clubs c ON e.club_id = c.id WHERE r.id = ? LIMIT 1');
    $stmt->bind_param('i', $id);
    $stmt->execute();
    $row = $stmt->get_result()->fetch_assoc();
    $stmt->close();

    if (!$row) {
        $mysqli->close();
        send_json(404, ['success' => false, 'message' => 'Registration not found.']);
    }

    if (!is_authorized_for_club($admin, ['slug' => $row['club_slug'], 'name' => $row['club_name']])) {
        $mysqli->close();
        send_json(403, ['success' => false, 'message' => 'Access denied.']);
    }

    $del = $mysqli->prepare('DELETE FROM event_registrations WHERE id = ? LIMIT 1');
    $del->bind_param('i', $id);
    $del->execute();
    $del->close();
    $mysqli->close();

    send_json(200, ['success' => true, 'message' => 'Registration removed.']);
}
