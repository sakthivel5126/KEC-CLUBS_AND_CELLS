<?php
require_once __DIR__ . '/api/config.php';

$message = '';
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $mysqli = get_db_connection();
    $hash = password_hash('123456', PASSWORD_BCRYPT);
    $stmt = $mysqli->prepare("INSERT INTO admins (email, name, role, password_hash) VALUES ('superadmin@kec.edu', 'Super Admin', 'super_admin', ?) ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash)");
    $stmt->bind_param('s', $hash);
    $stmt->execute();
    $stmt->close();
    $mysqli->close();
    $message = 'Password for superadmin@kec.edu has been reset to 123456.';
}
?>
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Fix Admin Password</title>
  <link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.2/dist/css/bootstrap.min.css" rel="stylesheet">
</head>
<body class="bg-light py-5">
  <div class="container" style="max-width: 520px;">
    <div class="card shadow">
      <div class="card-body">
        <h4>Reset Super Admin Password</h4>
        <?php if ($message): ?><div class="alert alert-success"><?= htmlspecialchars($message) ?></div><?php endif; ?>
        <p class="text-muted">Sets <code>superadmin@kec.edu</code> password to <code>123456</code>.</p>
        <form method="post">
          <button type="submit" class="btn btn-primary">Fix Admin Password</button>
          <a href="login.html" class="btn btn-outline-secondary">Go to Login</a>
        </form>
      </div>
    </div>
  </div>
</body>
</html>
