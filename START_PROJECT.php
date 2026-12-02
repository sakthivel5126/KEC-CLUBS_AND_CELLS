<?php
require_once __DIR__ . '/api/config.php';

$actions = [];
$mysqli = @new mysqli(DB_HOST, DB_USER, DB_PASSWORD);
$dbConnected = !$mysqli->connect_errno;

if ($dbConnected) {
    $mysqli->query("CREATE DATABASE IF NOT EXISTS `" . DB_NAME . "` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
    $mysqli->select_db(DB_NAME);

    if ($_SERVER['REQUEST_METHOD'] === 'POST') {
        $action = $_POST['action'] ?? '';
        if ($action === 'init_schema' && file_exists(__DIR__ . '/database_schema.sql')) {
            $sql = file_get_contents(__DIR__ . '/database_schema.sql');
            if ($mysqli->multi_query($sql)) {
                do {
                    if ($res = $mysqli->store_result()) {
                        $res->free();
                    }
                } while ($mysqli->next_result());
                $actions[] = 'Database schema and seed clubs imported successfully.';
            } else {
                $actions[] = 'Error importing schema: ' . $mysqli->error;
            }
        } elseif ($action === 'fix_password') {
            $hash = password_hash('123456', PASSWORD_BCRYPT);
            $stmt = $mysqli->prepare("INSERT INTO admins (email, name, role, password_hash) VALUES ('superadmin@kec.edu', 'Super Admin', 'super_admin', ?) ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash)");
            $stmt->bind_param('s', $hash);
            $stmt->execute();
            $stmt->close();
            $actions[] = 'Super Admin password reset to 123456.';
        }
    }
}

$tables = ['admins', 'clubs', 'events', 'club_memberships', 'event_registrations', 'announcements', 'gallery_items', 'coordinator_messages'];
$tableStatus = [];
$adminOk = false;
$clubCount = 0;

if ($dbConnected) {
    foreach ($tables as $t) {
        $res = $mysqli->query("SHOW TABLES LIKE '" . $mysqli->real_escape_string($t) . "'");
        $tableStatus[$t] = ($res && $res->num_rows > 0);
    }
    if (!empty($tableStatus['admins'])) {
        $res = $mysqli->query("SELECT password_hash FROM admins WHERE email = 'superadmin@kec.edu' LIMIT 1");
        if ($res && ($row = $res->fetch_assoc())) {
            $adminOk = password_verify('123456', $row['password_hash']);
        }
    }
    if (!empty($tableStatus['clubs'])) {
        $res = $mysqli->query("SELECT COUNT(*) as cnt FROM clubs");
        if ($res && ($row = $res->fetch_assoc())) {
            $clubCount = (int)$row['cnt'];
        }
    }
}
?>
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>KEC Clubs - Startup Check</title>
  <link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.2/dist/css/bootstrap.min.css" rel="stylesheet">
</head>
<body class="bg-light py-5">
  <div class="container" style="max-width: 780px;">
    <div class="card shadow">
      <div class="card-header bg-primary text-white">
        <h4 class="mb-0">KEC Clubs &amp; Cells — System Startup Check</h4>
      </div>
      <div class="card-body">
        <?php foreach ($actions as $msg): ?>
          <div class="alert alert-info"><?= htmlspecialchars($msg) ?></div>
        <?php endforeach; ?>

        <ul class="list-group mb-4">
          <li class="list-group-item d-flex justify-content-between">
            <span>MySQL Connection</span>
            <span class="badge <?= $dbConnected ? 'bg-success' : 'bg-danger' ?>"><?= $dbConnected ? 'Connected' : 'Failed' ?></span>
          </li>
          <?php foreach ($tableStatus as $t => $exists): ?>
            <li class="list-group-item d-flex justify-content-between">
              <span>Table: <code><?= $t ?></code></span>
              <span class="badge <?= $exists ? 'bg-success' : 'bg-warning text-dark' ?>"><?= $exists ? 'OK' : 'Missing' ?></span>
            </li>
          <?php endforeach; ?>
          <li class="list-group-item d-flex justify-content-between">
            <span>Super Admin Account (<code>superadmin@kec.edu</code> / <code>123456</code>)</span>
            <span class="badge <?= $adminOk ? 'bg-success' : 'bg-warning text-dark' ?>"><?= $adminOk ? 'Valid' : 'Needs Fix' ?></span>
          </li>
          <li class="list-group-item d-flex justify-content-between">
            <span>Seeded Clubs</span>
            <span class="badge bg-info text-dark"><?= $clubCount ?> clubs</span>
          </li>
        </ul>

        <div class="d-flex flex-wrap gap-2">
          <form method="post"><input type="hidden" name="action" value="init_schema"><button class="btn btn-primary">Initialize / Seed Database</button></form>
          <form method="post"><input type="hidden" name="action" value="fix_password"><button class="btn btn-warning">Fix Admin Password</button></form>
          <a href="index.html" class="btn btn-outline-dark">Home Page</a>
          <a href="login.html" class="btn btn-outline-success">Admin Login</a>
        </div>
      </div>
    </div>
  </div>
</body>
</html>
