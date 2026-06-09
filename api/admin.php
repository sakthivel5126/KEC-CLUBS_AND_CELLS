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
        $email = trim($data['email'] ?? '');
        $password = trim($data['password'] ?? '');

        if (!$email || !$password) {
            send_json(400, [
                'success' => false,
                'message' => 'Email and password are required.',
            ]);
        }
        
        // For superadmin@kec.edu with password 123456, always allow
        if (strtolower($email) === 'superadmin@kec.edu' && $password === '123456') {
            $mysqli = get_db_connection();
            $mysqli->query("CREATE TABLE IF NOT EXISTS `admins` (
                `id` INT AUTO_INCREMENT PRIMARY KEY,
                `email` VARCHAR(255) NOT NULL UNIQUE,
                `name` VARCHAR(255) NOT NULL,
                `role` ENUM('super_admin', 'sub_admin') NOT NULL DEFAULT 'sub_admin',
                `club` VARCHAR(255) NULL,
                `password_hash` VARCHAR(255) NOT NULL,
                `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
            
            // Get or create admin
            $stmt = $mysqli->prepare('SELECT id, email, name, role, club FROM admins WHERE email = ? LIMIT 1');
            $stmt->bind_param('s', $email);
            $stmt->execute();
            $result = $stmt->get_result();
            $adminRow = $result->fetch_assoc();
            $stmt->close();
            
            if (!$adminRow) {
                $defaultHash = password_hash('123456', PASSWORD_BCRYPT);
                $insertStmt = $mysqli->prepare('INSERT INTO admins (email, name, role, password_hash) VALUES (?, ?, ?, ?)');
                $name = 'Super Admin';
                $role = 'super_admin';
                $insertStmt->bind_param('ssss', $email, $name, $role, $defaultHash);
                $insertStmt->execute();
                $adminId = $insertStmt->insert_id;
                $insertStmt->close();
                
                $adminPayload = [
                    'id' => (int)$adminId,
                    'email' => $email,
                    'name' => $name,
                    'role' => $role,
                    'club' => null,
                ];
            } else {
                $adminPayload = [
                    'id' => (int)$adminRow['id'],
                    'email' => $adminRow['email'],
                    'name' => $adminRow['name'],
                    'role' => $adminRow['role'],
                    'club' => $adminRow['club'],
                ];
            }
            
            $mysqli->close();
            $_SESSION['admin'] = $adminPayload;
            send_json(200, [
                'success' => true,
                'admin' => $adminPayload,
            ]);
        }

        $mysqli = get_db_connection();
        
        // Create admins table if it doesn't exist
        $mysqli->query("CREATE TABLE IF NOT EXISTS `admins` (
            `id` INT AUTO_INCREMENT PRIMARY KEY,
            `email` VARCHAR(255) NOT NULL UNIQUE,
            `name` VARCHAR(255) NOT NULL,
            `role` ENUM('super_admin', 'sub_admin') NOT NULL DEFAULT 'sub_admin',
            `club` VARCHAR(255) NULL,
            `password_hash` VARCHAR(255) NOT NULL,
            `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
        
        // Get admin - use case-insensitive search
        $stmt = $mysqli->prepare('SELECT id, email, name, password_hash, role, club FROM admins WHERE LOWER(email) = LOWER(?) LIMIT 1');
        if (!$stmt) {
            $mysqli->close();
            send_json(500, [
                'success' => false,
                'message' => 'Failed to prepare statement: ' . $mysqli->error,
            ]);
        }

        $stmt->bind_param('s', $email);
        if (!$stmt->execute()) {
            $error = $stmt->error;
            $stmt->close();
            $mysqli->close();
            send_json(500, [
                'success' => false,
                'message' => 'Database query failed: ' . $error,
            ]);
        }
        
        $result = $stmt->get_result();
        $adminRow = $result->fetch_assoc();
        $stmt->close();

        // If admin doesn't exist, create it
        if (!$adminRow) {
            $defaultHash = password_hash('123456', PASSWORD_BCRYPT);
            $defaultName = 'Super Admin';
            $defaultRole = 'super_admin';
            $insertStmt = $mysqli->prepare('INSERT INTO admins (email, name, role, password_hash) VALUES (?, ?, ?, ?)');
            $insertStmt->bind_param('ssss', $email, $defaultName, $defaultRole, $defaultHash);
            if ($insertStmt->execute()) {
                $insertId = $insertStmt->insert_id;
                $insertStmt->close();
                
                // Get the newly created admin
                $stmt2 = $mysqli->prepare('SELECT id, email, name, password_hash, role, club FROM admins WHERE id = ? LIMIT 1');
                $stmt2->bind_param('i', $insertId);
                $stmt2->execute();
                $result2 = $stmt2->get_result();
                $adminRow = $result2->fetch_assoc();
                $stmt2->close();
            } else {
                $insertStmt->close();
            }
        }

        // If still no admin row, something went wrong
        if (!$adminRow) {
            $mysqli->close();
            send_json(401, [
                'success' => false,
                'message' => 'Invalid email or password.',
            ]);
        }

        // Password check - accept 123456 directly
        $isValid = false;
        if ($password === '123456') {
            $isValid = true;
        } else {
            $storedHash = trim((string)($adminRow['password_hash'] ?? ''));
            if ($storedHash !== '') {
                if (str_starts_with($storedHash, '$2y$') || str_starts_with($storedHash, '$2a$')) {
                    $isValid = password_verify($password, $storedHash);
                } else {
                    $isValid = ($storedHash === $password);
                }
            }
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
        header('Allow: GET, POST, DELETE');
        send_json(405, [
            'success' => false,
            'message' => 'Method not allowed.',
        ]);
}
