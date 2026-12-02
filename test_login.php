<?php
require_once __DIR__ . '/api/config.php';

$mysqli = get_db_connection();
$stmt = $mysqli->prepare("SELECT id, email, name, role, password_hash FROM admins WHERE email = 'superadmin@kec.edu' LIMIT 1");
$stmt->execute();
$admin = $stmt->get_result()->fetch_assoc();
$stmt->close();
$mysqli->close();

$valid = $admin && password_verify('123456', $admin['password_hash']);
?>
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Test Login Diagnostic</title>
  <link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.2/dist/css/bootstrap.min.css" rel="stylesheet">
</head>
<body class="bg-light py-5">
  <div class="container" style="max-width: 560px;">
    <div class="card shadow">
      <div class="card-body">
        <h4>Login Diagnostic</h4>
        <p><strong>Database:</strong> Connected</p>
        <p><strong>Admin found:</strong> <?= $admin ? htmlspecialchars($admin['email']) : 'No' ?></p>
        <p><strong>Password VALID (123456):</strong> <span class="badge <?= $valid ? 'bg-success' : 'bg-danger' ?>"><?= $valid ? 'YES' : 'NO' ?></span></p>
        <a href="login.html" class="btn btn-primary">Go to Login</a>
        <a href="START_PROJECT.php" class="btn btn-outline-secondary">Startup Check</a>
      </div>
    </div>
  </div>
</body>
</html>
