# 🚀 How to Run the Full Project

## Quick Start (3 Steps)

### Step 1: Start XAMPP
1. Open XAMPP Control Panel
2. Start **Apache** (click "Start")
3. Start **MySQL** (click "Start")

### Step 2: Run Startup Check
Open in your browser:
```
http://localhost/DT project/START_PROJECT.php
```

This will:
- ✅ Check database connection
- ✅ Verify all tables exist
- ✅ Check admin account
- ✅ Verify password works
- ✅ Check for clubs data

**If anything fails, the page will show you how to fix it!**

### Step 3: Access Your Application

**Home Page:**
```
http://localhost/DT project/index.html
```

**Admin Login:**
```
http://localhost/DT project/login.html
```
- Email: `superadmin@kec.edu`
- Password: `123456`

**Admin Panel:**
```
http://localhost/DT project/adminpage.html
```

**Events Page:**
```
http://localhost/DT project/events.html
```

---

## What Each Page Does

### 🏠 Home Page (`index.html`)
- Displays all clubs and cells
- Shows published events
- Shows announcements
- Public-facing page (no login required)

### 🔐 Login Page (`login.html`)
- Admin authentication
- Redirects to admin panel after login

### ⚙️ Admin Panel (`adminpage.html`)
- Create and manage events
- Create and manage clubs
- Manage announcements
- View registrations
- **Requires login**

### 📅 Events Page (`events.html`)
- Public view of all events
- Event registration links
- Event details

---

## Initial Setup (First Time Only)

If you haven't set up the database yet:

1. **Import Database Schema:**
   - Open phpMyAdmin: http://localhost/phpmyadmin
   - Select or create `kec_clubs` database
   - Click "Import" tab
   - Choose `database_schema.sql`
   - Click "Go"

2. **Run Startup Check:**
   - Visit: http://localhost/DT project/START_PROJECT.php
   - Click "Fix Admin Password" if needed
   - Click "Add Sample Clubs" to create initial clubs

---

## Troubleshooting

### Database Connection Failed
- Make sure MySQL is running in XAMPP
- Check `api/config.php` has correct database settings
- Verify database `kec_clubs` exists

### Can't Login
- Run: http://localhost/DT project/fix_password.php
- Or use START_PROJECT.php and click "Fix Admin Password"

### No Clubs Showing
- Login to admin panel
- Create clubs from the admin panel
- Or use START_PROJECT.php and click "Add Sample Clubs"

### Pages Not Loading
- Make sure Apache is running in XAMPP
- Check the URL path is correct
- Verify files are in `C:\xampp\htdocs\DT project\`

---

## Project Structure

```
DT project/
├── index.html          # Home page
├── login.html          # Admin login
├── adminpage.html      # Admin panel
├── events.html         # Events page
├── api/               # Backend API
│   ├── config.php     # Database config
│   ├── admin.php      # Authentication
│   ├── clubs.php      # Clubs API
│   └── events.php     # Events API
└── database_schema.sql # Database setup
```

---

## Need Help?

1. Run the startup check: `START_PROJECT.php`
2. Check test page: `test_login.php`
3. Verify database in phpMyAdmin

**Everything should work after running START_PROJECT.php!** 🎉

