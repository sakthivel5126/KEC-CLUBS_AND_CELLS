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
        send_json(405, [
            'success' => false,
            'message' => 'Method not allowed',
        ]);
}

function handle_get_events(): void
{
    $mysqli = get_db_connection();
    $events = [];

    if (isset($_GET['id'])) {
        $id = (int) $_GET['id'];
        $stmt = $mysqli->prepare('SELECT e.*, c.name as club_name, c.slug as club_slug FROM events e LEFT JOIN clubs c ON e.club_id = c.id WHERE e.id = ? LIMIT 1');
        $stmt->bind_param('i', $id);
    } else {
        $publishedOnly = isset($_GET['published']) && $_GET['published'] === '1';
        if ($publishedOnly) {
            $stmt = $mysqli->prepare('SELECT e.*, c.name as club_name, c.slug as club_slug FROM events e LEFT JOIN clubs c ON e.club_id = c.id WHERE e.published = 1 ORDER BY e.event_datetime DESC');
        } else {
            $stmt = $mysqli->prepare('SELECT e.*, c.name as club_name, c.slug as club_slug FROM events e LEFT JOIN clubs c ON e.club_id = c.id ORDER BY e.event_datetime DESC');
        }
    }

    if (!$stmt) {
        send_json(500, ['success' => false, 'message' => 'Failed to prepare SQL statement']);
    }

    $stmt->execute();
    $result = $stmt->get_result();

    while ($row = $result->fetch_assoc()) {
        $registrationDue = $row['registration_due'] ?? null;
        $row['eventStatus'] = determine_event_status($row['event_datetime'], $registrationDue ?? $row['event_datetime']);
        if ($registrationDue) {
            $row['registrationStatus'] = determine_registration_status($registrationDue);
        } else {
            $row['registrationStatus'] = 'open';
        }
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

    $validated = validate_event_payload($data);
    if (!$validated['success']) {
        send_json(422, $validated);
    }

    $mysqli = get_db_connection();
    
    // Get or resolve club_id from club slug or name
    $clubId = $validated['data']['clubId'] ?? null;
    if (!$clubId && isset($validated['data']['clubSlug'])) {
        $clubSlug = $validated['data']['clubSlug'];
        $clubStmt = $mysqli->prepare('SELECT id FROM clubs WHERE slug = ? LIMIT 1');
        $clubStmt->bind_param('s', $clubSlug);
        $clubStmt->execute();
        $clubResult = $clubStmt->get_result();
        $clubRow = $clubResult->fetch_assoc();
        $clubStmt->close();
        if ($clubRow) {
            $clubId = (int)$clubRow['id'];
        }
    }
    
    if (!$clubId) {
        $mysqli->close();
        send_json(400, ['success' => false, 'message' => 'Invalid club. Club ID or slug is required.']);
    }

    $stmt = $mysqli->prepare('INSERT INTO events (club_id, title, description, venue, audience, event_datetime, registration_due, form_schema, published, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');

    if (!$stmt) {
        $mysqli->close();
        send_json(500, ['success' => false, 'message' => 'Failed to prepare SQL statement', 'error' => $mysqli->error]);
    }

    $title = $validated['data']['title'];
    $description = $validated['data']['description'];
    $venue = $validated['data']['venue'] ?? '';
    $audience = $validated['data']['audience'] ?? 'both';
    $eventDatetime = $validated['data']['eventDateTime'];
    $registrationDue = $validated['data']['registrationDueDate'] ?? null;
    $formSchema = json_encode($validated['data']['formSchema']);
    $published = isset($validated['data']['published']) ? (int)$validated['data']['published'] : 0;
    $createdById = $admin['id'] ?? null;

    $stmt->bind_param(
        'isssssssii',
        $clubId,
        $title,
        $description,
        $venue,
        $audience,
        $eventDatetime,
        $registrationDue,
        $formSchema,
        $published,
        $createdById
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
    $raw = file_get_contents('php://input');
    $data = json_decode($raw, true);

    if (!is_array($data)) {
        $data = [];
    }

    $id = isset($_GET['id']) ? (int) $_GET['id'] : (int) ($data['id'] ?? 0);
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

    // Build dynamic UPDATE query based on provided fields
    $updates = [];
    $params = [];
    $types = '';

    if (isset($validated['data']['title'])) {
        $updates[] = 'title = ?';
        $params[] = $validated['data']['title'];
        $types .= 's';
    }
    if (isset($validated['data']['description'])) {
        $updates[] = 'description = ?';
        $params[] = $validated['data']['description'];
        $types .= 's';
    }
    if (isset($validated['data']['venue'])) {
        $updates[] = 'venue = ?';
        $params[] = $validated['data']['venue'];
        $types .= 's';
    }
    if (isset($validated['data']['audience'])) {
        $updates[] = 'audience = ?';
        $params[] = $validated['data']['audience'];
        $types .= 's';
    }
    if (isset($validated['data']['eventDateTime'])) {
        $updates[] = 'event_datetime = ?';
        $params[] = $validated['data']['eventDateTime'];
        $types .= 's';
    }
    if (isset($validated['data']['registrationDueDate'])) {
        $updates[] = 'registration_due = ?';
        $params[] = $validated['data']['registrationDueDate'];
        $types .= 's';
    }
    if (isset($validated['data']['formSchema'])) {
        $updates[] = 'form_schema = ?';
        $params[] = json_encode($validated['data']['formSchema']);
        $types .= 's';
    }
    if (isset($validated['data']['published'])) {
        $updates[] = 'published = ?';
        $params[] = (int)$validated['data']['published'];
        $types .= 'i';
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

    if (!$stmt) {
        $mysqli->close();
        send_json(500, ['success' => false, 'message' => 'Failed to prepare SQL statement', 'error' => $mysqli->error]);
    }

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
    $id = isset($_GET['id']) ? (int) $_GET['id'] : 0;
    if ($id <= 0) {
        send_json(400, ['success' => false, 'message' => 'Event ID is required for deletion']);
    }

    $mysqli = get_db_connection();
    $event = get_event_row($mysqli, $id);
    if (!$event) {
        send_json(404, ['success' => false, 'message' => 'Event not found']);
    }

    if (!is_authorized_for_event($admin, $event)) {
        send_json(403, ['success' => false, 'message' => 'You do not have permission to delete this event']);
    }

    $stmt = $mysqli->prepare('DELETE FROM events WHERE id = ? LIMIT 1');
    if (!$stmt) {
        send_json(500, ['success' => false, 'message' => 'Failed to prepare SQL statement']);
    }
    $stmt->bind_param('i', $id);
    if (!$stmt->execute()) {
        send_json(500, ['success' => false, 'message' => 'Failed to delete event', 'error' => $stmt->error]);
    }

    $stmt->close();
    $mysqli->close();

    send_json(200, ['success' => true, 'message' => 'Event deleted']);
}

function validate_event_payload(array $payload, bool $isUpdate = false): array
{
    $data = [];
    $errors = [];

    // For updates, fields are optional; for creates, some are required
    if (!$isUpdate) {
        $title = trim($payload['title'] ?? '');
        $description = trim($payload['description'] ?? '');
        $eventDate = normalize_datetime($payload['eventDateTime'] ?? null);
        $formSchema = $payload['formSchema'] ?? null;
        $clubId = isset($payload['clubId']) ? (int)$payload['clubId'] : null;
        $clubSlug = trim($payload['clubSlug'] ?? '');

        if (!$title) {
            $errors[] = 'Title is required';
        } else {
            $data['title'] = $title;
        }

        if (!$description) {
            $errors[] = 'Description is required';
        } else {
            $data['description'] = $description;
        }

        if (!$eventDate) {
            $errors[] = 'Event date/time is required';
        } else {
            $data['eventDateTime'] = $eventDate;
        }

        if (!$formSchema || !is_array($formSchema)) {
            $errors[] = 'Form schema is required and must be a valid array';
        } else {
            $data['formSchema'] = $formSchema;
        }

        if (!$clubId && !$clubSlug) {
            $errors[] = 'Club ID or slug is required';
        } else {
            if ($clubId) {
                $data['clubId'] = $clubId;
            }
            if ($clubSlug) {
                $data['clubSlug'] = $clubSlug;
            }
        }
    } else {
        // For updates, only validate provided fields
        if (isset($payload['title'])) {
            $title = trim($payload['title']);
            if (!$title) {
                $errors[] = 'Title cannot be empty';
            } else {
                $data['title'] = $title;
            }
        }

        if (isset($payload['description'])) {
            $data['description'] = trim($payload['description']);
        }

        if (isset($payload['eventDateTime'])) {
            $eventDate = normalize_datetime($payload['eventDateTime']);
            if (!$eventDate) {
                $errors[] = 'Invalid event date/time format';
            } else {
                $data['eventDateTime'] = $eventDate;
            }
        }

        if (isset($payload['formSchema'])) {
            if (!is_array($payload['formSchema'])) {
                $errors[] = 'Form schema must be a valid array';
            } else {
                $data['formSchema'] = $payload['formSchema'];
            }
        }
    }

    // Optional fields (for both create and update)
    if (isset($payload['venue'])) {
        $data['venue'] = trim($payload['venue']);
    }

    if (isset($payload['audience'])) {
        $audience = strtolower(trim($payload['audience']));
        if (in_array($audience, ['students', 'staff', 'both'])) {
            $data['audience'] = $audience;
        } else {
            $errors[] = 'Audience must be one of: students, staff, both';
        }
    }

    if (isset($payload['registrationDueDate'])) {
        $registrationDue = normalize_datetime($payload['registrationDueDate']);
        $data['registrationDueDate'] = $registrationDue;
    }

    if (isset($payload['published'])) {
        $data['published'] = (bool)$payload['published'];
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

function get_event_row(mysqli $mysqli, int $id): ?array
{
    $stmt = $mysqli->prepare('SELECT e.*, c.name as club_name, c.slug as club_slug FROM events e LEFT JOIN clubs c ON e.club_id = c.id WHERE e.id = ? LIMIT 1');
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

function is_authorized_for_event(array $admin, array $event): bool
{
    if (($admin['role'] ?? '') === 'super_admin') {
        return true;
    }

    $adminId = (int)($admin['id'] ?? 0);
    $eventCreatorId = (int)($event['created_by'] ?? 0);
    if ($adminId && $adminId === $eventCreatorId) {
        return true;
    }

    // Check if admin's club matches event's club
    $adminClub = strtolower(trim($admin['club'] ?? ''));
    $eventClubSlug = strtolower(trim($event['club_slug'] ?? ''));
    $eventClubName = strtolower(trim($event['club_name'] ?? ''));

    if ($adminClub && ($adminClub === $eventClubSlug || $adminClub === $eventClubName)) {
        return true;
    }

    return false;
}

function format_event_row(array $row): array
{
    $formSchema = null;
    if (isset($row['form_schema'])) {
        $decoded = json_decode($row['form_schema'], true);
        if (json_last_error() === JSON_ERROR_NONE) {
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
        'venue' => $row['venue'] ?? null,
        'audience' => $row['audience'] ?? 'both',
        'dateTime' => $row['event_datetime'],
        'registrationDueDate' => $row['registration_due'] ?? null,
        'formSchema' => $formSchema,
        'published' => (bool)($row['published'] ?? false),
        'eventStatus' => $row['eventStatus'] ?? null,
        'registrationStatus' => $row['registrationStatus'] ?? null,
        'createdBy' => isset($row['created_by']) ? (int)$row['created_by'] : null,
        'createdAt' => $row['created_at'],
        'updatedAt' => $row['updated_at'],
    ];
}
