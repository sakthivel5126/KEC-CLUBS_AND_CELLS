# How to Run the Full Project — KEC Clubs & Cells

You can run the full project either with **Node.js (Recommended — Zero Setup)** or with **XAMPP (Apache + MySQL + PHP)**.

---

## Option 1: Run Immediately with Node.js (Built-in SQLite)

Requires Node.js v22.5+ (already installed on this system). Zero `npm install` needed!

1. Start the server:
   ```powershell
   npm start
   ```
   *(or `node server.js`)*

2. Open in your browser:
   - **Home Page:** http://localhost:3000/index.html
   - **Events & Dynamic Registration:** http://localhost:3000/events.html
   - **Announcements:** http://localhost:3000/announcements.html
   - **Club Portal (any club slug):** http://localhost:3000/club.html?slug=csi
   - **Admin Login:** http://localhost:3000/login.html
   - **Admin Panel:** http://localhost:3000/adminpage.html

3. **Default Super Admin Credentials:**
   - **Email:** `superadmin@kec.edu`
   - **Password:** `123456`

All data is persisted automatically in `data/kec_clubs.sqlite` with 14 seeded clubs, sample events, announcements, and gallery items.

---

## Option 2: Run with XAMPP (Apache + MySQL + PHP)

1. Copy/place the project folder into `C:\xampp\htdocs\DT project\`
2. Start **Apache** and **MySQL** in XAMPP Control Panel.
3. Import `database_schema.sql` in phpMyAdmin (`http://localhost/phpmyadmin`), or visit:
   ```
   http://localhost/DT project/START_PROJECT.php
   ```
   and click **Initialize / Seed Database**.
4. Open `http://localhost/DT project/index.html` or `http://localhost/DT project/login.html`.

---

## Project Structure

```
DT project/
├── index.html              # Public home page (clubs, events, announcements, gallery, ticker)
├── events.html / events.js # Public events listing + dynamic form registration modal
├── announcements.html      # Public announcements page with search & club filter
├── club.html               # Dynamic club portal page (?slug=...) + membership join form
├── login.html / auth.js    # Admin & coordinator authentication
├── adminpage.html / admin.js # Super Admin & Club Coordinator dashboard
├── registration .js        # Shared club membership registration handler
├── coding.html, csi.html, ccc.html, freelancers.html, ... # Dedicated club pages
├── server.js               # Built-in Node.js + SQLite full-stack server
├── database_schema.sql     # Complete MySQL schema & seed data
├── START_PROJECT.php       # XAMPP startup check & database initializer
├── fix_password.php        # XAMPP superadmin password reset utility
├── test_login.php          # XAMPP auth diagnostic page
└── api/                    # PHP REST API endpoints
    ├── config.php
    ├── admin.php
    ├── admin-users.php
    ├── clubs.php
    ├── events.php
    ├── members.php
    ├── registrations.php
    ├── announcements.php
    ├── gallery.php
    └── messages.php
```
