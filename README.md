# KEC Clubs and Cells Management System

A full-stack web portal for discovering, managing, and coordinating the student clubs, cells, events, announcements, galleries, and memberships of **Kongu Engineering College (KEC)**.

---

## Project Overview

The KEC Clubs and Cells Management System centralizes student club activities into a single responsive web platform. Students can browse published clubs, view upcoming events, submit dynamic event registrations, read announcements, and apply for club membership. Club coordinators and super administrators manage club profiles, events, registrations, memberships, announcements, galleries, and internal coordinator messages through a role-based dashboard.

## Problem Statement

Managing dozens of college clubs and cells through scattered spreadsheets, messaging groups, and static webpages leads to:
- Duplicate or inconsistent event registrations.
- Lack of visibility into upcoming events and official announcements.
- Manual membership approval and tracking workflows.
- Uncontrolled access to draft/unpublished club information or student details.
- Difficulty for administrators to communicate directly with club coordinators.

## Objectives

1. Provide a unified, mobile-friendly public portal for all KEC clubs and cells.
2. Streamline event publishing and student registration with duplicate prevention.
3. Offer a secure, role-based administration dashboard for Super Admins and Club Coordinators.
4. Protect sensitive student data, unpublished content, and administrative endpoints.
5. Ensure reliable database persistence using SQLite (Node.js) and provide a compatible PHP/MySQL alternative backend.

## Features

### Public Portal
- **Homepage** (`index.html`): Overview of published clubs, upcoming events preview, latest announcements ticker/preview, and filterable gallery with modal preview.
- **Individual Club Pages** (`club.html?slug=<club>` plus dedicated club pages such as `csi.html`, `csea.html`, `cug.html`, `photography.html`, `ccc.html`, `freelancers.html`, `kmc.html`, `pasumaivanam.html`, `coding.html`): Club details, coordinators, events, announcements, gallery, and membership application form.
- **Events Listing & Registration** (`events.html`): Search and filter events by club/status, view event details, and submit custom dynamic registration forms with **duplicate roll-number prevention**.
- **Announcements** (`announcements.html`): Searchable and filterable list of published club announcements (Active, Upcoming, Expired).

### Administration Dashboard (`login.html` → `adminpage.html`)
- **Secure Authentication**: Environment-variable-based Super Admin initialization, scrypt/bcrypt password hashing, `HttpOnly` cookie sessions persisted in SQLite (with expiration).
- **Role-Based Access Control (RBAC)**:
  - **Super Admin**: Manage all clubs, create/delete clubs, manage coordinator accounts, send messages to coordinators, oversee all events/members/registrations/announcements/galleries.
  - **Club Coordinator (`sub_admin`)**: Scoped exclusively to their assigned club for editing club details, managing events, reviewing registrations, approving/rejecting memberships, posting announcements/gallery items, and receiving messages from the Super Admin.
- **Event Management**: Create, edit, publish/unpublish, delete events, customize dynamic registration forms, and view/export registered students.
- **Membership Management**: Review pending membership applications, approve/set status, add/edit/remove club members.
- **Coordinator Messaging**: Super Admin sends messages to specific clubs; coordinators automatically receive messages for their assigned club (resolved by either slug or name).

### Security Hardening
- No hardcoded production administrator credentials (configured via `ADMIN_EMAIL` and `ADMIN_PASSWORD`).
- Strict `scrypt` (Node.js) / `bcrypt` (PHP) password verification with no plaintext fallback.
- Server-side authorization enforced on every protected API endpoint.
- Unpublished clubs, events, announcements, and gallery items are hidden from unauthenticated users and unauthorized coordinators.
- Duplicate event registrations blocked at both the application layer (`HTTP 409 Conflict`) and database layer (`UNIQUE` index on event ID + case-insensitive roll number).
- Parameterized SQL queries across both Node.js (`node:sqlite`) and PHP (`mysqli`) backends to prevent SQL injection.
- HTML escaping in dynamic frontend rendering to mitigate XSS.
- Static server blocks direct access to database files (`data/`, `*.sqlite*`, `*.db`), server source (`server.js`), configs (`.env*`, `package.json`), SQL schemas, PHP sources, zips, and hidden files (`.git`).
- Security response headers: `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-XSS-Protection: 1; mode=block`.

---

## Technology Stack

| Layer | Technology |
| --- | --- |
| **Frontend** | HTML5, CSS3, JavaScript (ES6+), Bootstrap 5.3, Bootstrap Icons |
| **Primary Backend** | Node.js (built-in `http`, `crypto`, `node:sqlite` — requires Node.js **>= 22.5.0**) |
| **Primary Database** | SQLite (WAL mode, foreign keys enabled, persisted under `data/kec_clubs.sqlite`) |
| **Alternative Backend** | PHP 8+ & MySQL/MariaDB (`api/*.php`, `database_schema.sql`) |

---

## System Architecture

```mermaid
flowchart LR
    Browser["Browser (HTML / CSS / JS / Bootstrap)"]
    Server["Node.js HTTP Server (server.js)"]
    SQLite[("SQLite DB (data/kec_clubs.sqlite)")]
    PHP["Alternative: PHP API (api/*.php)"]
    MySQL[("MySQL DB (kec_clubs)")]

    Browser -- "Static Assets & /api/*.php" --> Server
    Server -- "Parameterized Queries & Sessions" --> SQLite
    Browser -. "Optional XAMPP Deployment" .-> PHP
    PHP -. "Prepared Statements" .-> MySQL
```

---

## Project Folder Structure

```text
KEC-CLUBS_AND_CELLS/
├── api/                     # PHP/MySQL alternative backend endpoints
│   ├── config.php           # DB config (env-aware) & shared auth/validation helpers
│   ├── admin.php            # Login, session check, profile update, logout
│   ├── admin-users.php      # Super admin account management
│   ├── clubs.php            # Clubs CRUD (published filtering enforced)
│   ├── events.php           # Events CRUD (published filtering enforced)
│   ├── registrations.php    # Event registrations (duplicate prevention)
│   ├── members.php          # Club memberships & approvals
│   ├── announcements.php    # Announcements CRUD
│   ├── gallery.php          # Gallery CRUD
│   └── messages.php         # Coordinator messaging
├── index.html               # Public homepage
├── club.html                # Dynamic club portal page (?slug=...)
├── events.html              # Public events listing & registration modal
├── announcements.html       # Public announcements page
├── login.html               # Admin & coordinator login page
├── adminpage.html           # Super Admin & Club Coordinator dashboard
├── *.html                   # Dedicated club pages (csi, csea, cug, photography, etc.)
├── server.js                # Primary Node.js + SQLite server
├── auth.js                  # Frontend auth/session helper
├── admin.js                 # Admin dashboard client logic
├── events.js                # Public events & dynamic registration logic
├── registration .js         # Club membership form submission logic
├── script .js               # Homepage utility scripts
├── style.css                # Shared styles
├── database_schema.sql      # MySQL schema for alternative PHP backend
├── .env.example             # Environment variable template
├── .gitignore               # Ignores .env, data/, *.sqlite*, node_modules/
└── package.json             # Project manifest (`npm start`)
```

---

## Installation Instructions (Recommended: Node.js + SQLite)

### Prerequisites
- **Node.js** `>= 22.5.0` (uses the built-in `node:sqlite` module — no `npm install` of external packages required).

### Setup Steps
1. **Clone the repository:**
   ```bash
   git clone https://github.com/sakthivel5126/KEC-CLUBS_AND_CELLS.git
   cd KEC-CLUBS_AND_CELLS
   ```

2. **Create your environment file:**
   ```bash
   cp .env.example .env
   ```
   Edit `.env` and set a strong administrator email and password:
   ```env
   PORT=3000
   NODE_ENV=development
   SESSION_TTL_HOURS=24
   ADMIN_NAME=Super Admin
   ADMIN_EMAIL=admin@kec.edu
   ADMIN_PASSWORD=YourStrongPasswordHere!
   ```
   > **Note:** On first startup with an empty database, `server.js` automatically creates the Super Admin account from `ADMIN_EMAIL` and `ADMIN_PASSWORD`. Never commit `.env` to Git.

3. **Start the server:**
   ```bash
   npm start
   ```

4. **Open the application:**
   - Public Portal: `http://localhost:3000`
   - Events: `http://localhost:3000/events.html`
   - Announcements: `http://localhost:3000/announcements.html`
   - Admin Login: `http://localhost:3000/login.html`

---

## Database Setup

### SQLite (Primary — Automatic)
No manual setup is needed. When `npm start` runs, `server.js` automatically creates `data/kec_clubs.sqlite` (or the path specified by `DB_PATH`), enables foreign keys and WAL mode, creates all required tables and indexes (including the unique case-insensitive index on `event_registrations(event_id, LOWER(roll_number))`), and seeds the initial KEC clubs and sample data.

### MySQL (Alternative PHP Backend)
1. Start Apache and MySQL (e.g., via XAMPP).
2. Import `database_schema.sql` into MySQL (via phpMyAdmin or CLI):
   ```bash
   mysql -u root -p < database_schema.sql
   ```
3. Configure database credentials via environment variables (`DB_HOST`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`) or update your local Apache/PHP environment.
4. Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in your environment so the first login can initialize the Super Admin account, or insert a bcrypt-hashed password generated with:
   ```bash
   php -r "echo password_hash('YOUR_STRONG_PASSWORD', PASSWORD_BCRYPT) . PHP_EOL;"
   ```

---

## Screenshots

<img width="1914" height="1029" alt="Homepage Screenshot" src="https://github.com/user-attachments/assets/60ec4a4d-f505-49a1-9244-639251e94cf7" />

<img width="1511" height="758" alt="Clubs Section Screenshot" src="https://github.com/user-attachments/assets/b27d472a-66ba-4b01-a986-e9817f01a4dd" />

<img width="1913" height="1035" alt="Events Page Screenshot" src="https://github.com/user-attachments/assets/e3fa3d09-03ad-4eb7-8bba-db4452df7c76" />

<img width="1140" height="811" alt="Registration Form Screenshot" src="https://github.com/user-attachments/assets/4772527a-3e49-47a1-9ce5-26686b874238" />

<img width="1906" height="1038" alt="Admin Dashboard Screenshot" src="https://github.com/user-attachments/assets/89906cca-a3be-4035-831d-cb7b19fc3518" />

<img width="1853" height="955" alt="Coordinator Dashboard Screenshot" src="https://github.com/user-attachments/assets/7fd2b5a7-cbd1-48c9-8d3e-47d4bb828e53" />

<img width="1828" height="690" alt="Gallery and Announcements Screenshot" src="https://github.com/user-attachments/assets/f011175c-979f-405c-a242-735bedd92fe9" />

---

## Testing Results

### Automated Checks Executed
- **JavaScript Syntax Verification (`node --check`)**: **7 / 7 passed** (`admin.js`, `auth.js`, `events-firebase.js`, `events.js`, `registration .js`, `script .js`, `server.js`).
- **Local HTML Resource & Link Scan**: **0 broken local references** across all HTML pages after fixing `csi.html` (`admin-login.html` → `login.html`), broken Windows local image paths in `csea.html` and `cug.html`, invalid parent-path images in `photography.html`, and 40 relative footer links in `login.html`.
- **Automated API & Integration Test Suite (Node.js + SQLite)**: **11 / 11 passed**
  1. Homepage loads with security headers (`nosniff`, `SAMEORIGIN`).
  2. Direct static access blocked for sensitive files (`server.js`, `package.json`, `.env.example`, `.gitignore`, `database_schema.sql`, `data/kec_clubs.sqlite`, `api/config.php`).
  3. Hardcoded default admin credentials (`superadmin@kec.edu` / `123456`) rejected (`401`).
  4. Environment-initialized Super Admin login succeeds (`200`, `HttpOnly` session cookie).
  5. Unauthenticated access blocked on protected endpoints (`401` / `403`).
  6. Unpublished clubs, events, announcements, and gallery items hidden from unauthenticated users (both list and single-item lookups).
  7. Duplicate event registrations prevented case-insensitively (`409 Conflict`) and invalid inputs rejected (`422`).
  8. Coordinator RBAC enforced and automatic club message resolution working without explicit query params.
  9. Club membership submission (`Pending`) and coordinator approval (`Active`).
  10. Database records **and** active sessions persist across server restarts.
  11. Logout invalidates the session on the server and clears the cookie.

### Known Limitations & Unverified Components
- **PHP / MySQL Backend**: PHP and MySQL were not installed in the verification environment, so the updated `api/*.php` endpoints and `database_schema.sql` were reviewed statically and kept in parity with `server.js`, but were **not runtime-tested** against a live MySQL instance.
- **Node.js `node:sqlite` Warning**: Node.js v24 prints an `ExperimentalWarning` for built-in SQLite; this does not affect functionality.
- **Legacy Helper Files**: `test_login.php`, `fix_password.php`, `fix_admin_password.sql`, and `QUICK_FIX.sql` remain in the repo for historical reference and should **not** be deployed to production.

---

## Future Enhancements

- Add automated email notifications for event registrations and membership approvals.
- Add CSV/Excel export for event registrations and club member directories.
- Add CSRF token protection alongside `SameSite=Lax` cookies.
- Rename files containing spaces (`registration .js`, `script .js`) with updated HTML references in a coordinated refactor.
- Add CI workflow (GitHub Actions) to run syntax and API integration tests on every push.
- Migrate legacy `events-firebase.js` or remove unused archive files (`*.zip`).
