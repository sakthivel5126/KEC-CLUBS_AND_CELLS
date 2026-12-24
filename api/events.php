<?php
require_once __DIR__ . '/config.php';

$method = $_SERVER['REQUEST_METHOD'];

switch ($method) {
    case 'GET':
        handle_get_events();
        break;

    case 'POST':
        handle_create_event();
        break;

    case 'PUT':
    case 'PATCH':
        handle_update_event();
        break;

    case 'DELETE':
        handle_delete_event();
        break;

    case 'OPTIONS':
        header('Allow: GET, POST, PUT, PATCH, DELETE, OPTIONS');
        exit;

    default:
        header('Allow: GET, POST, PUT, PATCH, DELETE, OPTIONS');
        send_json(405, ['success' => false, 'message' => 'Method not allowed']);
}

function handle_get_events(): void
{
    $sessionAdmin = get_session_admin();
    $mysqli = get_db_connection();
    $events = [];

    if (isset($_GET['id'])) {
        $id = (int)$_GET['id'];
        $stmt = $mysqli->prepare('SELECT e.*, c.name as club_name, c.slug as club_slug, c.published as club_published, (SELECT COUNT(*) FROM event_registrations r WHERE r.event_id = e.id) as registration_count FROM events e LEFT JOIN clubs c ON e.club_id = c.id WHERE e.id = ? LIMIT 1');
        $stmt->bind_param('i', $id);
    } else {
        $conditions = [];
        $params = [];
        $types = '';

        $forcePublished = (isset($_GET['published']) && $_GET['published'] === '1') || !$sessionAdmin;
        if ($forcePublished) {
            $conditions[] = 'e.published = 1';
            $conditions[] = 'c.published = 1';
        } elseif (($sessionAdmin['role'] ?? '') !== 'super_admin') {
            $adminClub = (string)($sessionAdmin['club'] ?? '');
            $conditions[] = '((e.published = 1 AND c.published = 1) OR LOWER(c.slug) = LOWER(?) OR LOWER(c.name) = LOWER(?))';
            $params[] = $adminClub;
            $params[] = $adminClub;
            $types .= 'ss';
        }
        if (isset($_GET['clubId']) && (int)$_GET['clubId'] > 0) {
            $conditions[] = 'e.club_id = ?';
            $params[] = (int)$_GET['clubId'];
            $types .= 'i';
        } elseif (!empty($_GET['clubSlug'])) {
            $conditions[] = 'LOWER(c.slug) = LOWER(?)';
            $params[] = trim((string)$_GET['clubSlug']);
            $types .= 's';
        }

        $sql = 'SELECT e.*, c.name as club_name, c.slug as club_slug, (SELECT COUNT(*) FROM event_registrations r WHERE r.event_id = e.id) as registration_count FROM events e LEFT JOIN clubs c ON e.club_id = c.id';
        if (!empty($conditions)) {
            $sql .= ' WHERE ' . implode(' AND ', $conditions);
        }
        $sql .= ' ORDER BY e.event_datetime DESC';

        $stmt = $mysqli->prepare($sql);
        if ($stmt && !empty($params)) {
            $stmt->bind_param($types, ...$params);
        }
    }

    if (!$stmt) {
        $mysqli->close();
        send_json(500, ['success' => false, 'message' => 'Failed to prepare SQL statement']);
    }

    $stmt->execute();
    $result = $stmt->get_result();

    while ($row = $result->fetch_assoc()) {
        if (isset($_GET['id']) && (empty($row['published']) || empty($row['club_published']))) {
            if (!$sessionAdmin || !is_authorized_for_club($sessionAdmin, ['slug' => $row['club_slug'] ?? '', 'name' => $row['club_name'] ?? ''])) {
                continue;
            }
        }
        $registrationDue = $row['registration_due'] ?? null;
        $row['eventStatus'] = determine_event_status($row['event_datetime'], $registrationDue);
        $row['registrationStatus'] = determine_registration_status($registrationDue, $row['event_datetime']);
        $events[] = format_event_row($row);
    }

    $stmt->close();
    $mysqli->close();

    if (isset($_GET['id'])) {
        if (empty($events)) {
            send_json(404, ['success' => false, 'message' => 'Event not found']);
        }
        send_json(200, ['success' => true, 'event' => $events[0]]);
    }

    send_json(200, ['success' => true, 'events' => $events]);
}

function handle_create_event(): void
{
    $admin = require_admin_session();
    $data = get_request_data();

    $validated = validate_event_payload($data, false);
    if (!$validated['success']) {
        send_json(422, $validated);
    }

    $mysqli = get_db_connection();
    $club = resolve_club_row($mysqli, $validated['data']['clubId'] ?? null, $validated['data']['clubSlug'] ?? null);
    if (!$club) {
        $mysqli->close();
        send_json(400, ['success' => false, 'message' => 'Invalid club. Club ID or slug is required.']);
    }

    if (!is_authorized_for_club($admin, $club)) {
        $mysqli->close();
        send_json(403, ['success' => false, 'message' => 'You do not have permission to create events for this club']);
    }

    $clubId = (int)$club['id'];
    $stmt = $mysqli->prepare('INSERT INTO events (club_id, title, description, venue, audience, event_datetime, end_time, registration_due, expected_participants, registration_url, form_schema, published, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    if (!$stmt) {
        $mysqli->close();
        send_json(500, ['success' => false, 'message' => 'Failed to prepare SQL statement']);
    }

    $d = $validated['data'];
    $title = $d['title'];
    $description = $d['description'];
    $venue = $d['venue'] ?? '';
    $audience = $d['audience'] ?? 'both';
    $eventDatetime = $d['eventDateTime'];
    $endTime = $d['endTime'] ?? null;
    $registrationDue = $d['registrationDueDate'] ?? $eventDatetime;
    $expectedParticipants = $d['expectedParticipants'] ?? 50;
    $registrationUrl = $d['registrationUrl'] ?? null;
    $formSchema = json_encode($d['formSchema']);
    $published = isset($d['published']) ? (int)$d['published'] : 0;
    $createdById = (int)($admin['id'] ?? 0) ?: null;

    $stmt->bind_param(
        'isssssssisssi',
        $clubId, $title, $description, $venue, $audience,
        $eventDatetime, $endTime, $registrationDue, $expectedParticipants,
        $registrationUrl, $formSchema, $published, $createdById
    );

    if (!$stmt->execute()) {
        $error = $stmt->error;
        $stmt->close();
        $mysqli->close();
        send_json(500, ['success' => false, 'message' => 'Failed to insert event', 'error' => $error]);
    }

    $newId = $stmt->insert_id;
    $stmt->close();
    $mysqli->close();

    $_GET['id'] = $newId;
    handle_get_events();
}

function handle_update_event(): void
{
    $admin = require_admin_session();
    $data = get_request_data();

    $id = isset($_GET['id']) ? (int)$_GET['id'] : (int)($data['id'] ?? 0);
    if ($id <= 0) {
        send_json(400, ['success' => false, 'message' => 'Event ID is required for updates']);
    }

    $mysqli = get_db_connection();
    $event = get_event_row($mysqli, $id);
    if (!$event) {
        $mysqli->close();
        send_json(404, ['success' => false, 'message' => 'Event not found']);
    }

    if (!is_authorized_for_event($admin, $event)) {
        $mysqli->close();
        send_json(403, ['success' => false, 'message' => 'You do not have permission to edit this event']);
    }

    $validated = validate_event_payload($data, true);
    if (!$validated['success']) {
        $mysqli->close();
        send_json(422, $validated);
    }

    $d = $validated['data'];
    $updates = [];
    $params = [];
    $types = '';

    $fields = [
        'title' => ['col' => 'title', 'type' => 's'],
        'description' => ['col' => 'description', 'type' => 's'],
        'venue' => ['col' => 'venue', 'type' => 's'],
        'audience' => ['col' => 'audience', 'type' => 's'],
        'eventDateTime' => ['col' => 'event_datetime', 'type' => 's'],
        'endTime' => ['col' => 'end_time', 'type' => 's'],
        'registrationDueDate' => ['col' => 'registration_due', 'type' => 's'],
        'expectedParticipants' => ['col' => 'expected_participants', 'type' => 'i'],
        'registrationUrl' => ['col' => 'registration_url', 'type' => 's'],
        'published' => ['col' => 'published', 'type' => 'i'],
    ];

    foreach ($fields as $key => $meta) {
        if (array_key_exists($key, $d)) {
            $updates[] = "{$meta['col']} = ?";
            $params[] = $key === 'published' ? (int)$d[$key] : $d[$key];
            $types .= $meta['type'];
        }
    }

    if (array_key_exists('formSchema', $d)) {
        $updates[] = 'form_schema = ?';
        $params[] = json_encode($d['formSchema']);
        $types .= 's';
    }

    if (empty($updates)) {
        $mysqli->close();
        send_json(400, ['success' => false, 'message' => 'No fields to update']);
    }

    $updates[] = 'updated_at = NOW()';
    $params[] = $id;
    $types .= 'i';

    $sql = 'UPDATE events SET ' . implode(', ', $updates) . ' WHERE id = ?';
    $stmt = $mysqli->prepare($sql);
    $stmt->bind_param($types, ...$params);

    if (!$stmt->execute()) {
        $error = $stmt->error;
        $stmt->close();
        $mysqli->close();
        send_json(500, ['success' => false, 'message' => 'Failed to update event', 'error' => $error]);
    }

    $stmt->close();
    $mysqli->close();

    $_GET['id'] = $id;
    handle_get_events();
}

function handle_delete_event(): void
{
    $admin = require_admin_session();
    $id = isset($_GET['id']) ? (int)$_GET['id'] : 0;
    if ($id <= 0) {
        send_json(400, ['success' => false, 'message' => 'Event ID is required for deletion']);
    }

    $mysqli = get_db_connection();
    $event = get_event_row($mysqli, $id);
    if (!$event) {
        $mysqli->close();
        send_json(404, ['success' => false, 'message' => 'Event not found']);
    }

    if (!is_authorized_for_event($admin, $event)) {
        $mysqli->close();
        send_json(403, ['success' => false, 'message' => 'You do not have permission to delete this event']);
    }

    $stmt = $mysqli->prepare('DELETE FROM events WHERE id = ? LIMIT 1');
    $stmt->bind_param('i', $id);
    if (!$stmt->execute()) {
        $stmt->close();
        $mysqli->close();
        send_json(500, ['success' => false, 'message' => 'Failed to delete event']);
    }

    $stmt->close();
    $mysqli->close();

    send_json(200, ['success' => true, 'message' => 'Event deleted']);
}

function validate_event_payload(array $payload, bool $isUpdate = false): array
{
    $data = [];
    $errors = [];

    if (!$isUpdate) {
        $title = trim((string)($payload['title'] ?? ''));
        $description = trim((string)($payload['description'] ?? ''));
        $eventDate = normalize_datetime($payload['eventDateTime'] ?? null);
        $formSchema = $payload['formSchema'] ?? ['includeDefaults' => true, 'customFields' => []];
        $clubId = isset($payload['clubId']) ? (int)$payload['clubId'] : null;
        $clubSlug = trim((string)($payload['clubSlug'] ?? ''));

        if (!$title) $errors[] = 'Title is required';
        else $data['title'] = $title;

        if (!$description) $errors[] = 'Description is required';
        else $data['description'] = $description;

        if (!$eventDate) $errors[] = 'Event date/time is required';
        else $data['eventDateTime'] = $eventDate;

        if (!is_array($formSchema)) $errors[] = 'Form schema must be a valid object';
        else $data['formSchema'] = $formSchema;

        if (!$clubId && !$clubSlug) {
            $errors[] = 'Club ID or slug is required';
        } else {
            if ($clubId) $data['clubId'] = $clubId;
            if ($clubSlug) $data['clubSlug'] = $clubSlug;
        }
    } else {
        if (array_key_exists('title', $payload)) {
            $title = trim((string)$payload['title']);
            if (!$title) $errors[] = 'Title cannot be empty';
            else $data['title'] = $title;
        }
        if (array_key_exists('description', $payload)) {
            $data['description'] = trim((string)$payload['description']);
        }
        if (array_key_exists('eventDateTime', $payload)) {
            $eventDate = normalize_datetime($payload['eventDateTime']);
            if (!$eventDate) $errors[] = 'Invalid event date/time format';
            else $data['eventDateTime'] = $eventDate;
        }
        if (array_key_exists('formSchema', $payload)) {
            if (!is_array($payload['formSchema'])) $errors[] = 'Form schema must be valid';
            else $data['formSchema'] = $payload['formSchema'];
        }
    }

    if (array_key_exists('venue', $payload)) {
        $data['venue'] = trim((string)$payload['venue']);
    }
    if (array_key_exists('endTime', $payload)) {
        $data['endTime'] = trim((string)$payload['endTime']) ?: null;
    }
    if (array_key_exists('expectedParticipants', $payload)) {
        $data['expectedParticipants'] = max(1, (int)$payload['expectedParticipants']);
    }
    if (array_key_exists('registrationUrl', $payload)) {
        $data['registrationUrl'] = trim((string)$payload['registrationUrl']) ?: null;
    }
    if (array_key_exists('audience', $payload)) {
        $audience = strtolower(trim((string)$payload['audience']));
        if (in_array($audience, ['students', 'staff', 'both', 'kec_only', 'outside_only'], true)) {
            $data['audience'] = $audience;
        } else {
            $errors[] = 'Invalid audience value';
        }
    }
    if (array_key_exists('registrationDueDate', $payload)) {
        $data['registrationDueDate'] = normalize_datetime($payload['registrationDueDate']);
    }
    if (array_key_exists('published', $payload)) {
        $data['published'] = (bool)$payload['published'];
    }

    if (!empty($errors)) {
        return ['success' => false, 'message' => implode('. ', $errors)];
    }

    return ['success' => true, 'data' => $data];
}

function get_event_row(mysqli $mysqli, int $id): ?array
{
    $stmt = $mysqli->prepare('SELECT e.*, c.name as club_name, c.slug as club_slug FROM events e LEFT JOIN clubs c ON e.club_id = c.id WHERE e.id = ? LIMIT 1');
    if (!$stmt) return null;
    $stmt->bind_param('i', $id);
    $stmt->execute();
    $row = $stmt->get_result()->fetch_assoc() ?: null;
    $stmt->close();
    return $row;
}

function is_authorized_for_event(array $admin, array $event): bool
{
    if (($admin['role'] ?? '') === 'super_admin') {
        return true;
    }

    $adminId = (int)($admin['id'] ?? 0);
    if ($adminId && $adminId === (int)($event['created_by'] ?? 0)) {
        return true;
    }

    $adminClub = strtolower(trim((string)($admin['club'] ?? '')));
    $eventClubSlug = strtolower(trim((string)($event['club_slug'] ?? '')));
    $eventClubName = strtolower(trim((string)($event['club_name'] ?? '')));

    return $adminClub !== '' && ($adminClub === $eventClubSlug || $adminClub === $eventClubName);
}

function format_event_row(array $row): array
{
    $formSchema = ['includeDefaults' => true, 'customFields' => []];
    if (!empty($row['form_schema'])) {
        $decoded = json_decode($row['form_schema'], true);
        if (json_last_error() === JSON_ERROR_NONE && is_array($decoded)) {
            $formSchema = $decoded;
        }
    }

    return [
        'id' => (int)$row['id'],
        'clubId' => (int)$row['club_id'],
        'clubName' => $row['club_name'] ?? null,
        'clubSlug' => $row['club_slug'] ?? null,
        'title' => $row['title'],
        'description' => $row['description'],
        'venue' => $row['venue'] ?? '',
        'audience' => $row['audience'] ?? 'both',
        'dateTime' => $row['event_datetime'],
        'endTime' => $row['end_time'] ?? null,
        'registrationDueDate' => $row['registration_due'] ?? null,
        'expectedParticipants' => (int)($row['expected_participants'] ?? 50),
        'registrationUrl' => $row['registration_url'] ?? null,
        'registrationCount' => (int)($row['registration_count'] ?? 0),
        'formSchema' => $formSchema,
        'published' => (bool)($row['published'] ?? false),
        'eventStatus' => $row['eventStatus'] ?? null,
        'registrationStatus' => $row['registrationStatus'] ?? null,
        'createdBy' => isset($row['created_by']) ? (int)$row['created_by'] : null,
        'createdAt' => $row['created_at'],
        'updatedAt' => $row['updated_at'],
    ];
}
