<?php
require_once __DIR__ . '/config.php';

$method = $_SERVER['REQUEST_METHOD'];
ensure_session_started();

switch ($method) {
    case 'GET':
        if (isset($_SESSION['admin'])) {
            send_json(200, [
                'success' => true,
                'admin' => $_SESSION['admin'],
            ]);
        }
        send_json(200, ['success' => false, 'admin' => null]);

    case 'POST':
        $data = get_request_data();
        $email = strtolower(trim((string)($data['email'] ?? '')));
        $password = (string)($data['password'] ?? '');

        if (!$email || !$password) {
            send_json(400, [
                'success' => false,
                'message' => 'Email and password are required.',
            ]);
        }

        $mysqli = get_db_connection();

        // Ensure default superadmin exists if admins table was newly created empty
        $stmt = $mysqli->prepare('SELECT id, email, name, password_hash, role, club FROM admins WHERE LOWER(email) = LOWER(?) LIMIT 1');
        if (!$stmt) {
            $mysqli->close();
            send_json(500, [
                'success' => false,
                'message' => 'Failed to prepare statement.',
            ]);
        }

        $stmt->bind_param('s', $email);
        $stmt->execute();
        $result = $stmt->get_result();
        $adminRow = $result->fetch_assoc();
        $stmt->close();

        $envAdminEmail = strtolower(trim((string)(getenv('ADMIN_EMAIL') ?: '')));
        $envAdminPassword = (string)(getenv('ADMIN_PASSWORD') ?: '');
        $envAdminName = trim((string)(getenv('ADMIN_NAME') ?: 'Super Admin'));

        if (!$adminRow && $envAdminEmail !== '' && $envAdminPassword !== '' && $email === $envAdminEmail && hash_equals($envAdminPassword, $password)) {
            $defaultHash = password_hash($envAdminPassword, PASSWORD_BCRYPT);
            $name = $envAdminName !== '' ? $envAdminName : 'Super Admin';
            $role = 'super_admin';
            $insertStmt = $mysqli->prepare('INSERT INTO admins (email, name, role, password_hash) VALUES (?, ?, ?, ?)');
            if ($insertStmt) {
                $insertStmt->bind_param('ssss', $email, $name, $role, $defaultHash);
                if ($insertStmt->execute()) {
                    $adminRow = [
                        'id' => $insertStmt->insert_id,
                        'email' => $email,
                        'name' => $name,
                        'role' => $role,
                        'club' => null,
                        'password_hash' => $defaultHash,
                    ];
                }
                $insertStmt->close();
            }
        }

        if (!$adminRow) {
            $mysqli->close();
            send_json(401, [
                'success' => false,
                'message' => 'Invalid email or password.',
            ]);
        }

        $storedHash = trim((string)($adminRow['password_hash'] ?? ''));
        $isValid = false;
        if ($storedHash !== '' && (str_starts_with($storedHash, '$2y$') || str_starts_with($storedHash, '$2a$'))) {
            $isValid = password_verify($password, $storedHash);
        }

        if (!$isValid) {
            $mysqli->close();
            send_json(401, [
                'success' => false,
                'message' => 'Invalid email or password.',
            ]);
        }

        $adminPayload = [
            'id' => (int)$adminRow['id'],
            'email' => $adminRow['email'],
            'name' => $adminRow['name'],
            'role' => $adminRow['role'],
            'club' => $adminRow['club'],
        ];

        $mysqli->close();
        $_SESSION['admin'] = $adminPayload;
        send_json(200, [
            'success' => true,
            'admin' => $adminPayload,
        ]);

    case 'PUT':
    case 'PATCH':
        $sessionAdmin = require_admin_session();
        $data = get_request_data();
        $adminId = (int)$sessionAdmin['id'];

        $mysqli = get_db_connection();
        $stmt = $mysqli->prepare('SELECT id, email, name, password_hash, role, club FROM admins WHERE id = ? LIMIT 1');
        $stmt->bind_param('i', $adminId);
        $stmt->execute();
        $adminRow = $stmt->get_result()->fetch_assoc();
        $stmt->close();

        if (!$adminRow) {
            $mysqli->close();
            send_json(404, ['success' => false, 'message' => 'Admin account not found.']);
        }

        $name = isset($data['name']) ? trim((string)$data['name']) : $adminRow['name'];
        $email = isset($data['email']) ? strtolower(trim((string)$data['email'])) : $adminRow['email'];
        $currentPassword = (string)($data['currentPassword'] ?? '');
        $newPassword = (string)($data['newPassword'] ?? '');

        if (!$name || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            $mysqli->close();
            send_json(422, ['success' => false, 'message' => 'Valid name and email are required.']);
        }

        $newHash = $adminRow['password_hash'];
        if ($newPassword !== '') {
            if (strlen($newPassword) < 6) {
                $mysqli->close();
                send_json(422, ['success' => false, 'message' => 'New password must be at least 6 characters.']);
            }
            $storedHash = trim((string)$adminRow['password_hash']);
            $currentOk = (str_starts_with($storedHash, '$2y$') || str_starts_with($storedHash, '$2a$'))
                ? password_verify($currentPassword, $storedHash)
                : false;
            if (!$currentOk) {
                $mysqli->close();
                send_json(401, ['success' => false, 'message' => 'Current password is incorrect.']);
            }
            $newHash = password_hash($newPassword, PASSWORD_BCRYPT);
        }

        $updateStmt = $mysqli->prepare('UPDATE admins SET name = ?, email = ?, password_hash = ? WHERE id = ?');
        $updateStmt->bind_param('sssi', $name, $email, $newHash, $adminId);
        if (!$updateStmt->execute()) {
            $code = $updateStmt->errno === 1062 ? 409 : 500;
            $updateStmt->close();
            $mysqli->close();
            send_json($code, ['success' => false, 'message' => 'Failed to update account settings.']);
        }
        $updateStmt->close();
        $mysqli->close();

        $_SESSION['admin']['name'] = $name;
        $_SESSION['admin']['email'] = $email;

        send_json(200, [
            'success' => true,
            'admin' => $_SESSION['admin'],
            'message' => 'Account settings updated.',
        ]);

    case 'DELETE':
        if (isset($_SESSION['admin'])) {
            unset($_SESSION['admin']);
        }
        session_destroy();
        send_json(200, [
            'success' => true,
            'message' => 'Logged out',
        ]);

    default:
        header('Allow: GET, POST, PUT, PATCH, DELETE');
        send_json(405, [
            'success' => false,
            'message' => 'Method not allowed.',
        ]);
}
