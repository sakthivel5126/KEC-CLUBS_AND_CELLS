# Setup Checklist - KEC Clubs Project

## ✅ Completed
- [x] Database connection configured (`api/config.php`)
- [x] API endpoints updated for new schema
- [x] Events API updated (uses club_id, form_schema, etc.)
- [x] Clubs API created
- [x] Admin authentication improved
- [x] Project moved to htdocs

## ⚠️ Required Steps Before Running

### 1. Create Database Tables
**Action:** Import `database_schema.sql` in phpMyAdmin
- Open: http://localhost/phpmyadmin
- Select `kec_clubs` database
- Click "Import" tab
- Choose `database_schema.sql` file
- Click "Go"

**OR** manually run the SQL from `database_schema.sql` in the SQL tab

### 2. Fix Admin Password
**Action:** Update password hash for superadmin
- Option A: Visit http://localhost/DT project/fix_password.php and click the button
- Option B: Run this SQL in phpMyAdmin:
```sql
UPDATE `admins` 
SET `password_hash` = '$2y$10$8Ja9ah0YohI6Pj9hYzS7HOp3qGwTiRx2e4QnrMtKscWhsozD4xN0O'
WHERE `email` = 'superadmin@kec.edu';
```

### 3. Create Some Clubs (Required for Events)
**Action:** Add at least one club to the database
- Option A: Use the admin panel (after login) to create clubs
- Option B: Run this SQL to add sample clubs:
```sql
INSERT INTO `clubs` (`slug`, `name`, `description`) VALUES
('csi', 'Computer Society of India', 'CSI Club Description'),
('csea', 'Computer Science Engineering Association', 'CSEA Club Description'),
('coding', 'Coding Club', 'Coding Club Description');
```

### 4. Verify Setup
**Action:** Test the connection
- Visit: http://localhost/DT project/test_login.php
- Should show: Database connected, Admin found, Password VALID

## 🚀 Ready to Run!

After completing the above steps:

1. **Start XAMPP:**
   - Make sure Apache and MySQL are running

2. **Access the application:**
   - Login: http://localhost/DT project/login.html
   - Admin Panel: http://localhost/DT project/adminpage.html
   - Home: http://localhost/DT project/index.html

3. **Login Credentials:**
   - Email: `superadmin@kec.edu`
   - Password: `123456`

## 📝 Notes
- All API endpoints are in the `api/` folder
- Database name: `kec_clubs`
- Make sure MySQL is running in XAMPP
- Project should be in `C:\xampp\htdocs\DT project\` or configured virtual host

