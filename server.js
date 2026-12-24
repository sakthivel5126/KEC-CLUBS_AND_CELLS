const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const ROOT_DIR = __dirname;

// Load simple .env file if present (zero external dependencies)
function loadEnvFile(envPath) {
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}
loadEnvFile(path.join(ROOT_DIR, '.env'));

const PORT = Number(process.env.PORT || 3000);
const NODE_ENV = String(process.env.NODE_ENV || 'development').toLowerCase();
const IS_PROD = NODE_ENV === 'production';
const SESSION_TTL_HOURS = Math.max(1, Number(process.env.SESSION_TTL_HOURS || 24));
const DATA_DIR = process.env.DB_PATH ? path.dirname(path.resolve(process.env.DB_PATH)) : path.join(ROOT_DIR, 'data');
const DB_PATH = process.env.DB_PATH ? path.resolve(process.env.DB_PATH) : path.join(DATA_DIR, 'kec_clubs.sqlite');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyPassword(password, stored) {
  if (!stored || typeof stored !== 'string') return false;
  if (stored.startsWith('scrypt$')) {
    const parts = stored.split('$');
    if (parts.length !== 3) return false;
    const [, salt, hash] = parts;
    if (!salt || !hash) return false;
    try {
      const derived = crypto.scryptSync(String(password), salt, 64);
      const expected = Buffer.from(hash, 'hex');
      return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
    } catch {
      return false;
    }
  }
  return false;
}

function isSafeUrl(val, allowDataImage = false) {
  if (!val) return true;
  const s = String(val).trim();
  if (!s) return true;
  if (/^javascript:/i.test(s) || /^vbscript:/i.test(s)) return false;
  if (/^data:/i.test(s)) {
    return allowDataImage && /^data:image\/(?:png|jpeg|jpg|gif|webp);base64,/i.test(s);
  }
  if (/^https?:\/\//i.test(s)) return true;
  // Allow relative safe paths without traversal
  return !s.includes('..') && !s.startsWith('//');
}

function sanitizeText(val, maxLen = 5000) {
  if (val === null || val === undefined) return '';
  return String(val).replace(/\0/g, '').trim().slice(0, maxLen);
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());
}

function isValidDateString(val) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(val || '').trim());
}

function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS admins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'sub_admin',
      club TEXT NULL,
      password_hash TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS clubs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT,
      email TEXT,
      faculty_coordinator TEXT,
      faculty_phone TEXT,
      faculty_department TEXT,
      faculty_photo TEXT,
      student_coordinator TEXT,
      student_phone TEXT,
      student_department TEXT,
      student_photo TEXT,
      facebook_url TEXT,
      instagram_url TEXT,
      linkedin_url TEXT,
      logo_url TEXT,
      page_url TEXT,
      published INTEGER NOT NULL DEFAULT 1,
      auto_approve_members INTEGER NOT NULL DEFAULT 0,
      max_members INTEGER NOT NULL DEFAULT 200,
      created_at TEXT DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      club_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      description TEXT,
      venue TEXT,
      audience TEXT NOT NULL DEFAULT 'both',
      event_datetime TEXT NOT NULL,
      end_time TEXT,
      registration_due TEXT,
      expected_participants INTEGER NOT NULL DEFAULT 50,
      registration_url TEXT,
      form_schema TEXT NOT NULL,
      published INTEGER NOT NULL DEFAULT 0,
      created_by INTEGER,
      created_at TEXT DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (club_id) REFERENCES clubs(id) ON DELETE CASCADE,
      FOREIGN KEY (created_by) REFERENCES admins(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS club_memberships (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      member_code TEXT,
      club_id INTEGER NOT NULL,
      student_name TEXT NOT NULL,
      roll_number TEXT,
      department TEXT,
      year_of_study TEXT,
      class_section TEXT,
      role TEXT NOT NULL DEFAULT 'Member',
      status TEXT NOT NULL DEFAULT 'Pending',
      contact_email TEXT,
      contact_phone TEXT,
      photo_url TEXT,
      joined_at TEXT DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (club_id) REFERENCES clubs(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS event_registrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id INTEGER NOT NULL,
      student_name TEXT NOT NULL,
      roll_number TEXT NOT NULL,
      department TEXT,
      class_section TEXT,
      submitted_at TEXT DEFAULT (datetime('now', 'localtime')),
      answers TEXT NOT NULL,
      FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      club_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      published INTEGER NOT NULL DEFAULT 1,
      created_by INTEGER,
      created_at TEXT DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (club_id) REFERENCES clubs(id) ON DELETE CASCADE,
      FOREIGN KEY (created_by) REFERENCES admins(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS gallery_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      club_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      description TEXT,
      category TEXT NOT NULL DEFAULT 'events',
      image_data TEXT,
      item_date TEXT NOT NULL,
      published INTEGER NOT NULL DEFAULT 1,
      created_by INTEGER,
      created_at TEXT DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (club_id) REFERENCES clubs(id) ON DELETE CASCADE,
      FOREIGN KEY (created_by) REFERENCES admins(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS coordinator_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      club_id INTEGER NOT NULL,
      subject TEXT NOT NULL,
      body TEXT NOT NULL,
      sent_by INTEGER,
      created_at TEXT DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (club_id) REFERENCES clubs(id) ON DELETE CASCADE,
      FOREIGN KEY (sent_by) REFERENCES admins(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      admin_id INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      created_at TEXT DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (admin_id) REFERENCES admins(id) ON DELETE CASCADE
    );
  `);

  // Ensure duplicate event registration prevention (case-insensitive per event + roll number)
  try {
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_event_registrations_unique ON event_registrations (event_id, LOWER(roll_number));');
  } catch (err) {
    console.warn('Warning: Could not create unique index on event_registrations (existing duplicates may exist):', err.message);
  }

  // Clean up expired sessions on startup
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now());

  // Initialize administrator securely from environment variables
  const envAdminEmail = sanitizeText(process.env.ADMIN_EMAIL, 255).toLowerCase();
  const envAdminPassword = String(process.env.ADMIN_PASSWORD || '');
  const envAdminName = sanitizeText(process.env.ADMIN_NAME || 'Super Admin', 255);

  if (envAdminEmail && envAdminPassword) {
    if (!isValidEmail(envAdminEmail)) {
      console.warn('WARNING: ADMIN_EMAIL is not a valid email address; skipping admin initialization.');
    } else if (envAdminPassword.length < 8) {
      console.warn('WARNING: ADMIN_PASSWORD should be at least 8 characters long.');
    }
    const existingEnvAdmin = db.prepare('SELECT id FROM admins WHERE LOWER(email) = LOWER(?) LIMIT 1').get(envAdminEmail);
    if (!existingEnvAdmin && isValidEmail(envAdminEmail)) {
      db.prepare('INSERT INTO admins (email, name, role, club, password_hash) VALUES (?, ?, ?, ?, ?)')
        .run(envAdminEmail, envAdminName || 'Super Admin', 'super_admin', null, hashPassword(envAdminPassword));
      console.log(`Initialized super admin account from environment: ${envAdminEmail}`);
    }
  } else {
    const adminCount = db.prepare('SELECT COUNT(*) AS cnt FROM admins').get().cnt;
    if (adminCount === 0) {
      console.warn('WARNING: No admin account exists yet. Set ADMIN_EMAIL and ADMIN_PASSWORD in your environment or .env file and restart the server.');
    }
  }

  // Seed initial clubs if empty
  const clubCount = db.prepare('SELECT COUNT(*) AS cnt FROM clubs').get().cnt;
  if (clubCount === 0) {
    const seedClubs = [
      ['csi', 'CSI Club', 'Computer Society of India student chapter fostering coding, hackathons, and technical innovation.', 'csi@kec.edu', 'Dr. S. Kumar', 'Rahul Sharma', 'csilogo.png', 'csi.html'],
      ['rotaract', 'Rotaract Club', 'Dedicated to community service, leadership development, and social impact.', 'rotaract@kec.edu', 'Dr. A. Sharma', 'Priya Patel', 'rotaractlogo.png', 'https://rotaract.kongu.edu/'],
      ['cultural', 'Cultural & Music Club', 'Celebrate creativity through dance, drama, fine arts, and soulful music.', 'cultural@kec.edu', 'Dr. M. Verma', 'Anjali Reddy', 'culturalsclub.jpg', 'https://enthusia.kongu.edu/'],
      ['eec', 'EEC Club', 'Empowering students through entrepreneurship, startups, and innovation.', 'eec@kec.edu', 'Prof. R. Kumar', 'Vikram Singh', 'eeclogo.png', 'https://eecc.kongu.edu/'],
      ['sdc', 'Self Development Club', 'Grow your communication skills, mindset, and personal potential.', 'sdc@kec.edu', 'Dr. K. Nair', 'Rohan Mehta', 'sdclogo.png', 'https://sdc.kongu.edu/History/history.html'],
      ['pasumaivanam', 'Pasumaivanam Club', 'Engage in green initiatives, campus sustainability, and environmental projects.', 'pasumaivanam@kec.edu', 'Dr. P. Raj', 'Sneha Kumar', 'pasumaivanamlogo.jpg', 'pasumaivanam.html'],
      ['kmc', 'KMC Club', 'Innovate, collaborate, and explore knowledge management, wellness, and skills.', 'kmc@kec.edu', 'Dr. S. Gupta', 'Arun Kumar', 'kmslogo.jpg', 'kmc.html'],
      ['iste', 'ISTE Club', 'Indian Society for Technical Education chapter empowering future engineers.', 'iste@kec.edu', 'Dr. R. Venkat', 'Deepa Sharma', 'istelogo.jpg', 'https://kec-iste.vercel.app'],
      ['cug', 'CUG Club', 'Linux, open-source computing, and collaborative developer community at KEC.', 'cug@kec.edu', 'Prof. M. Anand', 'Karthik Raj', 'cuglogo.jpg', 'cug.html'],
      ['csea', 'CSEA Club', 'Computer Science and Engineering Association driving coding events and tech symposiums.', 'csea@kec.edu', 'Dr. S. Balaji', 'Nisha Patel', 'csealogo.jpg', 'csea.html'],
      ['photography', 'Photography Club', 'Capturing campus moments and mastering the art of visual storytelling.', 'photography@kec.edu', 'Dr. A. Mehta', 'Rahul Verma', 'photographylogo.jpg', 'photography.html'],
      ['ccc', 'CCC Club', 'CSE Coding Club building competitive programming and problem-solving excellence.', 'ccc@kec.ac.in', 'Prof. K. Senthil', 'Divya', 'ccc.jpg', 'ccc.html'],
      ['freelancers', 'Freelancers Club', 'Connecting student creators with real-world freelance projects and industry mentorship.', 'freelancers@kec.ac.in', 'Prof. V. Priya', 'Kiran Kumar', 'freelancers.jpg', 'freelancers.html'],
      ['coding', 'CodeVerse Club', 'Where logic meets creativity through coding challenges, web apps, and AI/ML projects.', 'codeverse@kec.edu', 'Prof. R. Arjun', 'Surya Prakash', 'college-logo.jpg', 'coding.html']
    ];

    const insertClub = db.prepare(
      'INSERT INTO clubs (slug, name, description, email, faculty_coordinator, student_coordinator, logo_url, page_url, published) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)'
    );
    for (const c of seedClubs) {
      insertClub.run(...c);
    }

    // Seed sample members, events, announcements, and gallery items so portal is lively right away
    const csi = db.prepare('SELECT id FROM clubs WHERE slug = ?').get('csi');
    const csea = db.prepare('SELECT id FROM clubs WHERE slug = ?').get('csea');
    const photo = db.prepare('SELECT id FROM clubs WHERE slug = ?').get('photography');
    const superAdmin = db.prepare("SELECT id FROM admins WHERE role = 'super_admin' ORDER BY id ASC LIMIT 1").get();
    const seedAuthorId = superAdmin ? superAdmin.id : null;

    if (csi) {
      const insertMem = db.prepare(
        'INSERT INTO club_memberships (member_code, club_id, student_name, department, year_of_study, role, status, contact_email, contact_phone) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      );
      insertMem.run('CSI001', csi.id, 'John Doe', 'CSE', 'III', 'Member', 'Active', 'john.doe@kec.edu', '+91 98765 43210');
      insertMem.run('CSI002', csi.id, 'Jane Smith', 'IT', 'II', 'Core Member', 'Active', 'jane.smith@kec.edu', '+91 98765 43211');
      insertMem.run('CSI003', csi.id, 'Robert Johnson', 'ECE', 'IV', 'Executive', 'Active', 'robert.j@kec.edu', '+91 98765 43212');

      const futureDate1 = new Date(Date.now() + 7 * 86400000);
      const futureDue1 = new Date(Date.now() + 5 * 86400000);
      const futureDate2 = new Date(Date.now() + 14 * 86400000);
      const futureDue2 = new Date(Date.now() + 12 * 86400000);
      const fmtDt = (d) => d.toISOString().slice(0, 19).replace('T', ' ');
      const fmtDate = (d) => d.toISOString().slice(0, 10);

      const defaultSchema = JSON.stringify({
        includeDefaults: true,
        customFields: [
          { id: 'custom_track', label: 'Preferred Track', type: 'select', required: true, options: ['Web Development', 'AI & ML', 'Cloud & DevOps'] },
          { id: 'custom_laptop', label: 'Bringing Laptop?', type: 'radio', required: true, options: ['Yes', 'No'] }
        ]
      });

      const insertEvt = db.prepare(
        'INSERT INTO events (club_id, title, description, venue, audience, event_datetime, end_time, registration_due, expected_participants, form_schema, published, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)'
      );
      insertEvt.run(csi.id, 'Full-Stack Web Workshop', 'Hands-on workshop covering modern HTML, CSS, JavaScript, and backend APIs.', 'CS Lab 1', 'both', fmtDt(futureDate1), '16:00', fmtDt(futureDue1), 80, defaultSchema, seedAuthorId);
      if (csea) {
        insertEvt.run(csea.id, 'KEC CodeSprint Hackathon', '24-hour inter-college coding challenge for problem solvers and builders.', 'IT Park Auditorium', 'kec_only', fmtDt(futureDate2), '18:00', fmtDt(futureDue2), 120, JSON.stringify({ includeDefaults: true, customFields: [{ id: 'team_name', label: 'Team Name', type: 'text', required: true }] }), seedAuthorId);
      }

      const todayStr = fmtDate(new Date());
      const nextMonthStr = fmtDate(new Date(Date.now() + 30 * 86400000));
      const insertAnn = db.prepare(
        'INSERT INTO announcements (club_id, title, content, start_date, end_date, published, created_by) VALUES (?, ?, ?, ?, ?, 1, ?)'
      );
      insertAnn.run(csi.id, 'CSI Membership Drive Open', 'Join the CSI Student Chapter for the upcoming semester to access workshops, hackathons, and mentorship.', todayStr, nextMonthStr, seedAuthorId);
      if (photo) {
        insertAnn.run(photo.id, 'Campus Lens Photo Contest', 'Submit your best campus photography entries before the end of the month for the annual exhibition.', todayStr, nextMonthStr, seedAuthorId);
      }

      const insertGal = db.prepare(
        'INSERT INTO gallery_items (club_id, title, description, category, image_data, item_date, published, created_by) VALUES (?, ?, ?, ?, ?, ?, 1, ?)'
      );
      insertGal.run(csi.id, 'CSI Tech Summit', 'Students collaborating during the annual technical summit at KEC.', 'workshops', 'college-photo.jpg', todayStr, seedAuthorId);
      if (photo) {
        insertGal.run(photo.id, 'Golden Hour Campus Walk', 'Captured during the Photography Club weekend photo walk.', 'events', 'bg.jpg', todayStr, seedAuthorId);
      }
    }
  }
}

initDatabase();

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-XSS-Protection': '1; mode=block'
};

function sendJson(res, status, payload, extraHeaders = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...SECURITY_HEADERS,
    ...extraHeaders
  });
  res.end(JSON.stringify(payload));
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const result = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      try {
        result[k] = decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        result[k] = '';
      }
    }
  }
  return result;
}

function createSession(adminId) {
  const sid = crypto.randomBytes(32).toString('hex');
  const expiresAt = Date.now() + SESSION_TTL_HOURS * 60 * 60 * 1000;
  db.prepare('INSERT INTO sessions (id, admin_id, expires_at) VALUES (?, ?, ?)').run(sid, adminId, expiresAt);
  return sid;
}

function deleteSession(sid) {
  if (!sid) return;
  db.prepare('DELETE FROM sessions WHERE id = ?').run(sid);
}

function getSessionAdmin(req) {
  const cookies = parseCookies(req);
  const sid = cookies.kec_session;
  if (!sid) return null;
  const row = db.prepare(
    `SELECT s.id AS sid, s.expires_at, a.id, a.email, a.name, a.role, a.club
     FROM sessions s
     JOIN admins a ON s.admin_id = a.id
     WHERE s.id = ? LIMIT 1`
  ).get(sid);
  if (!row) return null;
  if (row.expires_at <= Date.now()) {
    deleteSession(sid);
    return null;
  }
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    club: row.club
  };
}

function buildSessionCookie(sid, maxAgeSeconds) {
  const parts = [`kec_session=${sid}`, 'Path=/', 'HttpOnly', 'SameSite=Lax'];
  if (typeof maxAgeSeconds === 'number') parts.push(`Max-Age=${maxAgeSeconds}`);
  if (IS_PROD) parts.push('Secure');
  return parts.join('; ');
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > 10 * 1024 * 1024) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      const ct = (req.headers['content-type'] || '').toLowerCase();
      if (ct.includes('application/json')) {
        try {
          resolve(raw ? JSON.parse(raw) : {});
        } catch {
          resolve({});
        }
      } else if (ct.includes('application/x-www-form-urlencoded')) {
        const params = new URLSearchParams(raw);
        resolve(Object.fromEntries(params.entries()));
      } else {
        try {
          resolve(raw ? JSON.parse(raw) : {});
        } catch {
          resolve({});
        }
      }
    });
    req.on('error', reject);
  });
}

function normalizeDateTime(val) {
  if (!val) return null;
  const s = String(val).trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return `${s} 09:00:00`;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)) return `${s.replace('T', ' ')}:00`;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(s)) return s.slice(0, 19).replace('T', ' ');
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

function determineEventStatus(eventDateTime) {
  const now = new Date();
  const ev = new Date(String(eventDateTime).replace(' ', 'T'));
  if (Number.isNaN(ev.getTime())) return 'upcoming';
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const evDay = new Date(ev.getFullYear(), ev.getMonth(), ev.getDate()).getTime();
  if (today === evDay) return 'ongoing';
  if (now > ev) return 'finished';
  return 'upcoming';
}

function determineRegStatus(regDue, eventDateTime) {
  const now = new Date();
  const deadline = new Date(String(regDue || eventDateTime).replace(' ', 'T'));
  if (!Number.isNaN(deadline.getTime()) && now > deadline) return 'closed';
  return 'open';
}

function resolveClub(clubId, clubSlug, clubName) {
  if (clubId && Number(clubId) > 0) {
    return db.prepare('SELECT * FROM clubs WHERE id = ? LIMIT 1').get(Number(clubId)) || null;
  }
  if (clubSlug && String(clubSlug).trim()) {
    return db.prepare('SELECT * FROM clubs WHERE LOWER(slug) = LOWER(?) LIMIT 1').get(String(clubSlug).trim()) || null;
  }
  if (clubName && String(clubName).trim()) {
    return db.prepare('SELECT * FROM clubs WHERE LOWER(name) = LOWER(?) LIMIT 1').get(String(clubName).trim()) || null;
  }
  return null;
}

function isAuthorizedForClub(admin, club) {
  if (!admin || !club) return false;
  if (admin.role === 'super_admin') return true;
  const ac = String(admin.club || '').trim().toLowerCase();
  if (!ac) return false;
  return ac === String(club.slug || '').toLowerCase() || ac === String(club.name || '').toLowerCase();
}

function formatClub(row) {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description || '',
    email: row.email || '',
    facultyCoordinator: row.faculty_coordinator || '',
    facultyPhone: row.faculty_phone || '',
    facultyDepartment: row.faculty_department || '',
    facultyPhoto: row.faculty_photo || null,
    studentCoordinator: row.student_coordinator || '',
    studentPhone: row.student_phone || '',
    studentDepartment: row.student_department || '',
    studentPhoto: row.student_photo || null,
    facebookUrl: row.facebook_url || '',
    instagramUrl: row.instagram_url || '',
    linkedinUrl: row.linkedin_url || '',
    logoUrl: row.logo_url || 'college-logo.jpg',
    pageUrl: row.page_url || `club.html?slug=${row.slug}`,
    published: Boolean(row.published),
    autoApproveMembers: Boolean(row.auto_approve_members),
    maxMembers: Number(row.max_members || 200),
    createdAt: row.created_at
  };
}

function formatEvent(row) {
  let formSchema = { includeDefaults: true, customFields: [] };
  try {
    if (row.form_schema) formSchema = JSON.parse(row.form_schema);
  } catch {}
  return {
    id: row.id,
    clubId: row.club_id,
    clubName: row.club_name || null,
    clubSlug: row.club_slug || null,
    title: row.title,
    description: row.description || '',
    venue: row.venue || '',
    audience: row.audience || 'both',
    dateTime: row.event_datetime,
    endTime: row.end_time || null,
    registrationDueDate: row.registration_due || null,
    expectedParticipants: Number(row.expected_participants || 50),
    registrationUrl: row.registration_url || null,
    registrationCount: Number(row.registration_count || 0),
    formSchema,
    published: Boolean(row.published),
    eventStatus: determineEventStatus(row.event_datetime),
    registrationStatus: determineRegStatus(row.registration_due, row.event_datetime),
    createdBy: row.created_by || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function formatMember(row) {
  return {
    id: row.id,
    memberCode: row.member_code || `MEM${String(row.id).padStart(3, '0')}`,
    clubId: row.club_id,
    clubSlug: row.club_slug || null,
    clubName: row.club_name || null,
    name: row.student_name,
    rollNumber: row.roll_number || '',
    department: row.department || '',
    year: row.year_of_study || '',
    classSection: row.class_section || '',
    role: row.role || 'Member',
    status: row.status || 'Pending',
    email: row.contact_email || '',
    phone: row.contact_phone || '',
    photoUrl: row.photo_url || null,
    joinDate: String(row.joined_at || '').slice(0, 10),
    submittedAt: row.joined_at || ''
  };
}

async function handleApi(req, res, urlObj) {
  const pathname = urlObj.pathname;
  const method = req.method.toUpperCase();
  const q = urlObj.searchParams;

  if (method === 'OPTIONS') {
    res.writeHead(204, { 'Allow': 'GET, POST, PUT, PATCH, DELETE, OPTIONS' });
    res.end();
    return;
  }

  // /api/admin.php
  if (pathname === '/api/admin.php') {
    if (method === 'GET') {
      const admin = getSessionAdmin(req);
      return sendJson(res, 200, admin ? { success: true, admin } : { success: false, admin: null });
    }
    if (method === 'POST') {
      const data = await readBody(req);
      const email = String(data.email || '').trim().toLowerCase();
      const password = String(data.password || '');
      if (!email || !password) {
        return sendJson(res, 400, { success: false, message: 'Email and password are required.' });
      }
      const row = db.prepare('SELECT * FROM admins WHERE LOWER(email) = LOWER(?) LIMIT 1').get(email);
      if (!row || !verifyPassword(password, row.password_hash)) {
        return sendJson(res, 401, { success: false, message: 'Invalid email or password.' });
      }
      const adminPayload = {
        id: row.id,
        email: row.email,
        name: row.name,
        role: row.role,
        club: row.club
      };
      const sid = createSession(row.id);
      return sendJson(res, 200, { success: true, admin: adminPayload }, {
        'Set-Cookie': buildSessionCookie(sid, SESSION_TTL_HOURS * 3600)
      });
    }
    if (method === 'PUT' || method === 'PATCH') {
      const admin = getSessionAdmin(req);
      if (!admin) return sendJson(res, 401, { success: false, message: 'Authentication required' });
      const data = await readBody(req);
      const row = db.prepare('SELECT * FROM admins WHERE id = ? LIMIT 1').get(admin.id);
      if (!row) return sendJson(res, 404, { success: false, message: 'Admin not found.' });

      const name = data.name !== undefined ? String(data.name).trim() : row.name;
      const email = data.email !== undefined ? String(data.email).trim().toLowerCase() : row.email;
      const newPassword = String(data.newPassword || '');
      const currentPassword = String(data.currentPassword || '');
      if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return sendJson(res, 422, { success: false, message: 'Valid name and email are required.' });
      }
      let nextHash = row.password_hash;
      if (newPassword) {
        if (newPassword.length < 6) {
          return sendJson(res, 422, { success: false, message: 'New password must be at least 6 characters.' });
        }
        if (!verifyPassword(currentPassword, row.password_hash)) {
          return sendJson(res, 401, { success: false, message: 'Current password is incorrect.' });
        }
        nextHash = hashPassword(newPassword);
      }
      try {
        db.prepare('UPDATE admins SET name = ?, email = ?, password_hash = ? WHERE id = ?').run(name, email, nextHash, admin.id);
      } catch (err) {
        return sendJson(res, 409, { success: false, message: 'Email already in use.' });
      }
      admin.name = name;
      admin.email = email;
      return sendJson(res, 200, { success: true, admin, message: 'Account settings updated.' });
    }
    if (method === 'DELETE') {
      const cookies = parseCookies(req);
      if (cookies.kec_session) deleteSession(cookies.kec_session);
      return sendJson(res, 200, { success: true, message: 'Logged out' }, {
        'Set-Cookie': buildSessionCookie('', 0)
      });
    }
    return sendJson(res, 405, { success: false, message: 'Method not allowed.' });
  }

  // /api/admin-users.php
  if (pathname === '/api/admin-users.php') {
    const admin = getSessionAdmin(req);
    if (!admin || admin.role !== 'super_admin') {
      return sendJson(res, 403, { success: false, message: 'Super admin privileges required.' });
    }
    if (method === 'GET') {
      const rows = db.prepare('SELECT id, email, name, role, club, created_at FROM admins ORDER BY role DESC, created_at DESC').all();
      const admins = rows.map(r => ({
        id: r.id,
        email: r.email,
        name: r.name,
        role: r.role,
        club: r.club,
        createdAt: r.created_at
      }));
      return sendJson(res, 200, { success: true, admins });
    }
    if (method === 'POST') {
      const data = await readBody(req);
      const email = String(data.email || '').trim().toLowerCase();
      const name = String(data.name || '').trim();
      const role = data.role === 'super_admin' ? 'super_admin' : 'sub_admin';
      const club = String(data.club || '').trim() || null;
      const password = String(data.password || '');

      if (!email || !name || !password) {
        return sendJson(res, 422, { success: false, message: 'Email, name and password are required.' });
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return sendJson(res, 422, { success: false, message: 'Invalid email address.' });
      }
      if (role === 'sub_admin' && !club) {
        return sendJson(res, 422, { success: false, message: 'Club is required for sub-admin accounts.' });
      }
      try {
        const info = db.prepare('INSERT INTO admins (email, name, role, club, password_hash) VALUES (?, ?, ?, ?, ?)')
          .run(email, name, role, role === 'super_admin' ? null : club, hashPassword(password));
        return sendJson(res, 201, {
          success: true,
          admin: { id: Number(info.lastInsertRowid), email, name, role, club: role === 'super_admin' ? null : club }
        });
      } catch {
        return sendJson(res, 409, { success: false, message: 'An admin with this email already exists.' });
      }
    }
    if (method === 'DELETE') {
      const id = Number(q.get('id') || 0);
      if (id <= 0) return sendJson(res, 400, { success: false, message: 'Admin ID is required.' });
      if (id === admin.id) {
        return sendJson(res, 400, { success: false, message: 'You cannot delete your own account while logged in.' });
      }
      const info = db.prepare('DELETE FROM admins WHERE id = ?').run(id);
      if (info.changes === 0) return sendJson(res, 404, { success: false, message: 'Admin not found.' });
      return sendJson(res, 200, { success: true, message: 'Admin account deleted.' });
    }
    return sendJson(res, 405, { success: false, message: 'Method not allowed.' });
  }

  // /api/clubs.php
  if (pathname === '/api/clubs.php') {
    if (method === 'GET') {
      const sessionAdmin = getSessionAdmin(req);
      if (q.get('id')) {
        const idNum = Number(q.get('id'));
        if (!Number.isInteger(idNum) || idNum <= 0) {
          return sendJson(res, 400, { success: false, message: 'Invalid club ID.' });
        }
        const row = db.prepare('SELECT * FROM clubs WHERE id = ? LIMIT 1').get(idNum);
        if (!row) return sendJson(res, 404, { success: false, message: 'Club not found' });
        if (!row.published && !isAuthorizedForClub(sessionAdmin, row)) {
          return sendJson(res, 404, { success: false, message: 'Club not found' });
        }
        return sendJson(res, 200, { success: true, club: formatClub(row) });
      }
      if (q.get('slug')) {
        const row = db.prepare('SELECT * FROM clubs WHERE LOWER(slug) = LOWER(?) LIMIT 1').get(q.get('slug').trim());
        if (!row) return sendJson(res, 404, { success: false, message: 'Club not found' });
        if (!row.published && !isAuthorizedForClub(sessionAdmin, row)) {
          return sendJson(res, 404, { success: false, message: 'Club not found' });
        }
        return sendJson(res, 200, { success: true, club: formatClub(row) });
      }
      const forcePublished = q.get('published') === '1' || !sessionAdmin;
      let rows;
      if (forcePublished) {
        rows = db.prepare('SELECT * FROM clubs WHERE published = 1 ORDER BY id ASC').all();
      } else if (sessionAdmin.role === 'super_admin') {
        rows = db.prepare('SELECT * FROM clubs ORDER BY id ASC').all();
      } else {
        rows = db.prepare('SELECT * FROM clubs WHERE published = 1 OR LOWER(slug) = LOWER(?) OR LOWER(name) = LOWER(?) ORDER BY id ASC')
          .all(String(sessionAdmin.club || ''), String(sessionAdmin.club || ''));
      }
      return sendJson(res, 200, { success: true, clubs: rows.map(formatClub) });
    }
    const admin = getSessionAdmin(req);
    if (!admin) return sendJson(res, 401, { success: false, message: 'Authentication required' });

    if (method === 'POST') {
      if (admin.role !== 'super_admin') {
        return sendJson(res, 403, { success: false, message: 'Super admin privileges required to create clubs' });
      }
      const data = await readBody(req);
      const slug = String(data.slug || '').trim().toLowerCase();
      const name = String(data.name || '').trim();
      if (!slug || !/^[a-z0-9-]+$/.test(slug) || !name) {
        return sendJson(res, 422, { success: false, message: 'Valid lowercase slug and name are required.' });
      }
      try {
        const info = db.prepare(
          `INSERT INTO clubs (slug, name, description, email, faculty_coordinator, faculty_phone, faculty_department, faculty_photo, student_coordinator, student_phone, student_department, student_photo, facebook_url, instagram_url, linkedin_url, logo_url, page_url, published, auto_approve_members, max_members)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          slug, name, data.description || null, data.email || null,
          data.facultyCoordinator || null, data.facultyPhone || null, data.facultyDepartment || null, data.facultyPhoto || null,
          data.studentCoordinator || null, data.studentPhone || null, data.studentDepartment || null, data.studentPhoto || null,
          data.facebookUrl || null, data.instagramUrl || null, data.linkedinUrl || null,
          data.logoUrl || 'college-logo.jpg', data.pageUrl || `club.html?slug=${slug}`,
          data.published === undefined ? 1 : (data.published ? 1 : 0),
          data.autoApproveMembers ? 1 : 0,
          Number(data.maxMembers || 200)
        );
        const created = db.prepare('SELECT * FROM clubs WHERE id = ?').get(Number(info.lastInsertRowid));
        return sendJson(res, 200, { success: true, club: formatClub(created) });
      } catch {
        return sendJson(res, 409, { success: false, message: 'A club with this slug already exists.' });
      }
    }
    if (method === 'PUT' || method === 'PATCH') {
      const data = await readBody(req);
      const club = resolveClub(q.get('id') || data.id, q.get('slug') || data.slug);
      if (!club) return sendJson(res, 404, { success: false, message: 'Club not found' });
      if (!isAuthorizedForClub(admin, club)) {
        return sendJson(res, 403, { success: false, message: 'You do not have permission to update this club' });
      }
      const map = {
        name: 'name',
        description: 'description',
        email: 'email',
        facultyCoordinator: 'faculty_coordinator',
        facultyPhone: 'faculty_phone',
        facultyDepartment: 'faculty_department',
        facultyPhoto: 'faculty_photo',
        studentCoordinator: 'student_coordinator',
        studentPhone: 'student_phone',
        studentDepartment: 'student_department',
        studentPhoto: 'student_photo',
        facebookUrl: 'facebook_url',
        instagramUrl: 'instagram_url',
        linkedinUrl: 'linkedin_url',
        logoUrl: 'logo_url',
        pageUrl: 'page_url',
        published: 'published',
        autoApproveMembers: 'auto_approve_members',
        maxMembers: 'max_members'
      };
      const sets = [];
      const vals = [];
      for (const [jsKey, col] of Object.entries(map)) {
        if (data[jsKey] !== undefined) {
          sets.push(`${col} = ?`);
          if (jsKey === 'published' || jsKey === 'autoApproveMembers') {
            vals.push(data[jsKey] ? 1 : 0);
          } else if (jsKey === 'maxMembers') {
            vals.push(Math.max(1, Number(data[jsKey]) || 200));
          } else {
            vals.push(data[jsKey] === null || String(data[jsKey]).trim() === '' ? null : String(data[jsKey]).trim());
          }
        }
      }
      if (!sets.length) return sendJson(res, 400, { success: false, message: 'No fields to update' });
      vals.push(club.id);
      db.prepare(`UPDATE clubs SET ${sets.join(', ')} WHERE id = ?`).run(...vals);
      const updated = db.prepare('SELECT * FROM clubs WHERE id = ?').get(club.id);
      return sendJson(res, 200, { success: true, club: formatClub(updated) });
    }
    if (method === 'DELETE') {
      if (admin.role !== 'super_admin') {
        return sendJson(res, 403, { success: false, message: 'Super admin privileges required to delete clubs' });
      }
      const id = Number(q.get('id') || 0);
      if (id <= 0) return sendJson(res, 400, { success: false, message: 'Club ID is required' });
      const info = db.prepare('DELETE FROM clubs WHERE id = ?').run(id);
      if (info.changes === 0) return sendJson(res, 404, { success: false, message: 'Club not found' });
      return sendJson(res, 200, { success: true, message: 'Club deleted' });
    }
    return sendJson(res, 405, { success: false, message: 'Method not allowed' });
  }

  // /api/events.php
  if (pathname === '/api/events.php') {
    if (method === 'GET') {
      const sessionAdmin = getSessionAdmin(req);
      if (q.get('id')) {
        const idNum = Number(q.get('id'));
        if (!Number.isInteger(idNum) || idNum <= 0) {
          return sendJson(res, 400, { success: false, message: 'Invalid event ID.' });
        }
        const row = db.prepare(
          'SELECT e.*, c.name AS club_name, c.slug AS club_slug, c.published AS club_published, (SELECT COUNT(*) FROM event_registrations r WHERE r.event_id = e.id) AS registration_count FROM events e LEFT JOIN clubs c ON e.club_id = c.id WHERE e.id = ? LIMIT 1'
        ).get(idNum);
        if (!row) return sendJson(res, 404, { success: false, message: 'Event not found' });
        const canViewUnpublished = isAuthorizedForClub(sessionAdmin, { slug: row.club_slug, name: row.club_name });
        if ((!row.published || !row.club_published) && !canViewUnpublished) {
          return sendJson(res, 404, { success: false, message: 'Event not found' });
        }
        return sendJson(res, 200, { success: true, event: formatEvent(row) });
      }
      const where = [];
      const params = [];
      const forcePublished = q.get('published') === '1' || !sessionAdmin;
      if (forcePublished) {
        where.push('e.published = 1');
        where.push('c.published = 1');
      } else if (sessionAdmin.role !== 'super_admin') {
        const ac = String(sessionAdmin.club || '');
        where.push('((e.published = 1 AND c.published = 1) OR LOWER(c.slug) = LOWER(?) OR LOWER(c.name) = LOWER(?))');
        params.push(ac, ac);
      }
      if (q.get('clubId')) {
        where.push('e.club_id = ?');
        params.push(Number(q.get('clubId')));
      } else if (q.get('clubSlug')) {
        where.push('LOWER(c.slug) = LOWER(?)');
        params.push(q.get('clubSlug').trim());
      }
      let sql = 'SELECT e.*, c.name AS club_name, c.slug AS club_slug, (SELECT COUNT(*) FROM event_registrations r WHERE r.event_id = e.id) AS registration_count FROM events e LEFT JOIN clubs c ON e.club_id = c.id';
      if (where.length) sql += ' WHERE ' + where.join(' AND ');
      sql += ' ORDER BY e.event_datetime DESC';
      const rows = db.prepare(sql).all(...params);
      return sendJson(res, 200, { success: true, events: rows.map(formatEvent) });
    }

    const admin = getSessionAdmin(req);
    if (!admin) return sendJson(res, 401, { success: false, message: 'Authentication required' });

    if (method === 'POST') {
      const data = await readBody(req);
      const title = String(data.title || '').trim();
      const description = String(data.description || '').trim();
      const eventDateTime = normalizeDateTime(data.eventDateTime);
      const club = resolveClub(data.clubId, data.clubSlug);
      if (!title || !description || !eventDateTime || !club) {
        return sendJson(res, 422, { success: false, message: 'Title, description, eventDateTime, and valid club are required.' });
      }
      if (!isAuthorizedForClub(admin, club)) {
        return sendJson(res, 403, { success: false, message: 'You do not have permission to create events for this club' });
      }
      const regDue = normalizeDateTime(data.registrationDueDate) || eventDateTime;
      const formSchema = JSON.stringify(data.formSchema || { includeDefaults: true, customFields: [] });
      const info = db.prepare(
        `INSERT INTO events (club_id, title, description, venue, audience, event_datetime, end_time, registration_due, expected_participants, registration_url, form_schema, published, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        club.id, title, description, String(data.venue || '').trim(),
        String(data.audience || 'both').trim(), eventDateTime,
        data.endTime ? String(data.endTime).trim() : null,
        regDue, Math.max(1, Number(data.expectedParticipants || 50)),
        data.registrationUrl ? String(data.registrationUrl).trim() : null,
        formSchema, data.published ? 1 : 0, admin.id
      );
      const created = db.prepare(
        'SELECT e.*, c.name AS club_name, c.slug AS club_slug, 0 AS registration_count FROM events e LEFT JOIN clubs c ON e.club_id = c.id WHERE e.id = ?'
      ).get(Number(info.lastInsertRowid));
      return sendJson(res, 200, { success: true, event: formatEvent(created) });
    }

    if (method === 'PUT' || method === 'PATCH') {
      const data = await readBody(req);
      const id = Number(q.get('id') || data.id || 0);
      if (id <= 0) return sendJson(res, 400, { success: false, message: 'Event ID is required for updates' });
      const existing = db.prepare('SELECT e.*, c.name AS club_name, c.slug AS club_slug FROM events e LEFT JOIN clubs c ON e.club_id = c.id WHERE e.id = ?').get(id);
      if (!existing) return sendJson(res, 404, { success: false, message: 'Event not found' });
      if (!isAuthorizedForClub(admin, { slug: existing.club_slug, name: existing.club_name }) && existing.created_by !== admin.id) {
        return sendJson(res, 403, { success: false, message: 'You do not have permission to edit this event' });
      }

      const sets = [];
      const vals = [];
      const map = {
        title: 'title',
        description: 'description',
        venue: 'venue',
        audience: 'audience',
        endTime: 'end_time',
        registrationUrl: 'registration_url'
      };
      for (const [k, col] of Object.entries(map)) {
        if (data[k] !== undefined) {
          sets.push(`${col} = ?`);
          vals.push(data[k] === null ? null : String(data[k]).trim());
        }
      }
      if (data.eventDateTime !== undefined) {
        const dt = normalizeDateTime(data.eventDateTime);
        if (!dt) return sendJson(res, 422, { success: false, message: 'Invalid event date/time format' });
        sets.push('event_datetime = ?');
        vals.push(dt);
      }
      if (data.registrationDueDate !== undefined) {
        sets.push('registration_due = ?');
        vals.push(normalizeDateTime(data.registrationDueDate));
      }
      if (data.expectedParticipants !== undefined) {
        sets.push('expected_participants = ?');
        vals.push(Math.max(1, Number(data.expectedParticipants) || 50));
      }
      if (data.formSchema !== undefined) {
        sets.push('form_schema = ?');
        vals.push(JSON.stringify(data.formSchema));
      }
      if (data.published !== undefined) {
        sets.push('published = ?');
        vals.push(data.published ? 1 : 0);
      }
      if (!sets.length) return sendJson(res, 400, { success: false, message: 'No fields to update' });
      sets.push("updated_at = datetime('now', 'localtime')");
      vals.push(id);
      db.prepare(`UPDATE events SET ${sets.join(', ')} WHERE id = ?`).run(...vals);
      const updated = db.prepare(
        'SELECT e.*, c.name AS club_name, c.slug AS club_slug, (SELECT COUNT(*) FROM event_registrations r WHERE r.event_id = e.id) AS registration_count FROM events e LEFT JOIN clubs c ON e.club_id = c.id WHERE e.id = ?'
      ).get(id);
      return sendJson(res, 200, { success: true, event: formatEvent(updated) });
    }

    if (method === 'DELETE') {
      const id = Number(q.get('id') || 0);
      if (id <= 0) return sendJson(res, 400, { success: false, message: 'Event ID is required' });
      const existing = db.prepare('SELECT e.*, c.name AS club_name, c.slug AS club_slug FROM events e LEFT JOIN clubs c ON e.club_id = c.id WHERE e.id = ?').get(id);
      if (!existing) return sendJson(res, 404, { success: false, message: 'Event not found' });
      if (!isAuthorizedForClub(admin, { slug: existing.club_slug, name: existing.club_name }) && existing.created_by !== admin.id) {
        return sendJson(res, 403, { success: false, message: 'Access denied' });
      }
      db.prepare('DELETE FROM events WHERE id = ?').run(id);
      return sendJson(res, 200, { success: true, message: 'Event deleted' });
    }
    return sendJson(res, 405, { success: false, message: 'Method not allowed' });
  }

  // /api/members.php
  if (pathname === '/api/members.php') {
    if (method === 'GET') {
      const admin = getSessionAdmin(req);
      if (!admin) return sendJson(res, 401, { success: false, message: 'Authentication required' });
      let rows = [];
      if (q.get('clubId') || q.get('clubSlug')) {
        const club = resolveClub(q.get('clubId'), q.get('clubSlug'));
        if (!club) return sendJson(res, 404, { success: false, message: 'Club not found' });
        if (!isAuthorizedForClub(admin, club)) return sendJson(res, 403, { success: false, message: 'Access denied' });
        rows = db.prepare('SELECT m.*, c.slug AS club_slug, c.name AS club_name FROM club_memberships m JOIN clubs c ON m.club_id = c.id WHERE m.club_id = ? ORDER BY m.id DESC').all(club.id);
      } else if (admin.role !== 'super_admin') {
        const club = resolveClub(null, admin.club, admin.club);
        if (!club) return sendJson(res, 200, { success: true, members: [] });
        rows = db.prepare('SELECT m.*, c.slug AS club_slug, c.name AS club_name FROM club_memberships m JOIN clubs c ON m.club_id = c.id WHERE m.club_id = ? ORDER BY m.id DESC').all(club.id);
      } else {
        rows = db.prepare('SELECT m.*, c.slug AS club_slug, c.name AS club_name FROM club_memberships m JOIN clubs c ON m.club_id = c.id ORDER BY m.id DESC').all();
      }
      return sendJson(res, 200, { success: true, members: rows.map(formatMember) });
    }
    if (method === 'POST') {
      const data = await readBody(req);
      const isAdminAdd = Boolean(data.adminAdd);
      let admin = null;
      if (isAdminAdd) {
        admin = getSessionAdmin(req);
        if (!admin) return sendJson(res, 401, { success: false, message: 'Authentication required' });
      }
      const name = String(data.name || data.studentName || '').trim();
      if (!name) return sendJson(res, 422, { success: false, message: 'Student name is required.' });
      const club = resolveClub(data.clubId, data.clubSlug || data.club, data.club);
      if (!club) return sendJson(res, 404, { success: false, message: 'Target club not found.' });
      if (isAdminAdd && !isAuthorizedForClub(admin, club)) {
        return sendJson(res, 403, { success: false, message: 'Access denied for this club.' });
      }
      const status = isAdminAdd
        ? (['Pending', 'Active', 'Inactive'].includes(data.status) ? data.status : 'Active')
        : (club.auto_approve_members ? 'Active' : 'Pending');
      const prefix = (club.slug.replace(/[^a-zA-Z]/g, '').slice(0, 3) || 'CLB').toUpperCase();
      const memberCode = `${prefix}${crypto.randomInt(100, 999)}`;
      const info = db.prepare(
        'INSERT INTO club_memberships (member_code, club_id, student_name, roll_number, department, year_of_study, class_section, role, status, contact_email, contact_phone, photo_url) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(
        memberCode, club.id, name,
        data.rollNumber ? String(data.rollNumber).trim() : null,
        String(data.department || '').trim(),
        String(data.year || data.yearOfStudy || '').trim(),
        data.classSection ? String(data.classSection).trim() : null,
        String(data.role || 'Member').trim() || 'Member',
        status,
        data.email ? String(data.email).trim() : null,
        data.phone ? String(data.phone).trim() : null,
        data.photoUrl ? String(data.photoUrl).trim() : null
      );
      const created = db.prepare('SELECT m.*, c.slug AS club_slug, c.name AS club_name FROM club_memberships m JOIN clubs c ON m.club_id = c.id WHERE m.id = ?').get(Number(info.lastInsertRowid));
      return sendJson(res, 201, {
        success: true,
        member: formatMember(created),
        message: status === 'Active' ? 'Member added.' : 'Registration submitted and pending approval.'
      });
    }
    if (method === 'PUT' || method === 'PATCH') {
      const admin = getSessionAdmin(req);
      if (!admin) return sendJson(res, 401, { success: false, message: 'Authentication required' });
      const data = await readBody(req);
      const id = Number(q.get('id') || data.id || 0);
      if (id <= 0) return sendJson(res, 400, { success: false, message: 'Member ID is required.' });
      const existing = db.prepare('SELECT m.*, c.slug AS club_slug, c.name AS club_name FROM club_memberships m JOIN clubs c ON m.club_id = c.id WHERE m.id = ?').get(id);
      if (!existing) return sendJson(res, 404, { success: false, message: 'Member not found.' });
      if (!isAuthorizedForClub(admin, { slug: existing.club_slug, name: existing.club_name })) {
        return sendJson(res, 403, { success: false, message: 'Access denied.' });
      }
      const nextStatus = ['Pending', 'Active', 'Inactive'].includes(data.status) ? data.status : existing.status;
      db.prepare(
        'UPDATE club_memberships SET student_name = ?, department = ?, year_of_study = ?, role = ?, status = ?, contact_email = ?, contact_phone = ?, photo_url = ? WHERE id = ?'
      ).run(
        data.name !== undefined ? String(data.name).trim() : existing.student_name,
        data.department !== undefined ? String(data.department).trim() : existing.department,
        data.year !== undefined ? String(data.year).trim() : existing.year_of_study,
        data.role !== undefined ? String(data.role).trim() : existing.role,
        nextStatus,
        data.email !== undefined ? (String(data.email).trim() || null) : existing.contact_email,
        data.phone !== undefined ? (String(data.phone).trim() || null) : existing.contact_phone,
        data.photoUrl !== undefined ? (String(data.photoUrl).trim() || null) : existing.photo_url,
        id
      );
      const updated = db.prepare('SELECT m.*, c.slug AS club_slug, c.name AS club_name FROM club_memberships m JOIN clubs c ON m.club_id = c.id WHERE m.id = ?').get(id);
      return sendJson(res, 200, { success: true, member: formatMember(updated) });
    }
    if (method === 'DELETE') {
      const admin = getSessionAdmin(req);
      if (!admin) return sendJson(res, 401, { success: false, message: 'Authentication required' });
      const id = Number(q.get('id') || 0);
      if (id <= 0) return sendJson(res, 400, { success: false, message: 'Member ID is required.' });
      const existing = db.prepare('SELECT m.id, c.slug AS club_slug, c.name AS club_name FROM club_memberships m JOIN clubs c ON m.club_id = c.id WHERE m.id = ?').get(id);
      if (!existing) return sendJson(res, 404, { success: false, message: 'Member not found.' });
      if (!isAuthorizedForClub(admin, { slug: existing.club_slug, name: existing.club_name })) {
        return sendJson(res, 403, { success: false, message: 'Access denied.' });
      }
      db.prepare('DELETE FROM club_memberships WHERE id = ?').run(id);
      return sendJson(res, 200, { success: true, message: 'Member deleted.' });
    }
    return sendJson(res, 405, { success: false, message: 'Method not allowed' });
  }

  // /api/registrations.php
  if (pathname === '/api/registrations.php') {
    if (method === 'GET') {
      const admin = getSessionAdmin(req);
      if (!admin) return sendJson(res, 401, { success: false, message: 'Authentication required' });
      const eventId = Number(q.get('eventId') || 0);
      if (eventId <= 0) return sendJson(res, 400, { success: false, message: 'eventId query parameter is required.' });
      const ev = db.prepare('SELECT e.*, c.slug AS club_slug, c.name AS club_name FROM events e JOIN clubs c ON e.club_id = c.id WHERE e.id = ?').get(eventId);
      if (!ev) return sendJson(res, 404, { success: false, message: 'Event not found.' });
      if (!isAuthorizedForClub(admin, { slug: ev.club_slug, name: ev.club_name })) {
        return sendJson(res, 403, { success: false, message: 'Access denied.' });
      }
      const rows = db.prepare('SELECT * FROM event_registrations WHERE event_id = ? ORDER BY id DESC').all(eventId);
      const registrations = rows.map(r => {
        let answers = {};
        try { answers = JSON.parse(r.answers); } catch {}
        return {
          id: r.id,
          eventId: r.event_id,
          studentName: r.student_name,
          rollNumber: r.roll_number,
          department: r.department || '',
          classSection: r.class_section || '',
          answers,
          submittedAt: r.submitted_at
        };
      });
      return sendJson(res, 200, { success: true, registrations });
    }
    if (method === 'POST') {
      const data = await readBody(req);
      const eventId = Number(data.eventId || 0);
      const studentName = sanitizeText(data.studentName, 200);
      const rollNumber = sanitizeText(data.rollNumber, 64).toUpperCase();
      const department = sanitizeText(data.department, 120);
      const classSection = sanitizeText(data.classSection, 64);
      const answers = (data.answers && typeof data.answers === 'object' && !Array.isArray(data.answers)) ? data.answers : {};
      if (!Number.isInteger(eventId) || eventId <= 0 || !studentName || !rollNumber) {
        return sendJson(res, 422, { success: false, message: 'Event ID, student name, and roll number are required.' });
      }
      const ev = db.prepare('SELECT e.*, c.published AS club_published FROM events e JOIN clubs c ON e.club_id = c.id WHERE e.id = ?').get(eventId);
      if (!ev || !ev.published || !ev.club_published) {
        return sendJson(res, 404, { success: false, message: 'Published event not found.' });
      }
      if (determineRegStatus(ev.registration_due, ev.event_datetime) === 'closed') {
        return sendJson(res, 400, { success: false, message: 'Registration for this event has closed.' });
      }
      const duplicate = db.prepare(
        'SELECT id FROM event_registrations WHERE event_id = ? AND LOWER(roll_number) = LOWER(?) LIMIT 1'
      ).get(eventId, rollNumber);
      if (duplicate) {
        return sendJson(res, 409, { success: false, message: `Roll number ${rollNumber} is already registered for this event.` });
      }
      try {
        const info = db.prepare(
          'INSERT INTO event_registrations (event_id, student_name, roll_number, department, class_section, answers) VALUES (?, ?, ?, ?, ?, ?)'
        ).run(eventId, studentName, rollNumber, department, classSection, JSON.stringify(answers));
        return sendJson(res, 201, {
          success: true,
          registration: { id: Number(info.lastInsertRowid), eventId, studentName, rollNumber, department, classSection, answers },
          message: `Successfully registered for ${ev.title}!`
        });
      } catch (err) {
        if (String(err.message || '').toUpperCase().includes('UNIQUE')) {
          return sendJson(res, 409, { success: false, message: `Roll number ${rollNumber} is already registered for this event.` });
        }
        throw err;
      }
    }
    if (method === 'DELETE') {
      const admin = getSessionAdmin(req);
      if (!admin) return sendJson(res, 401, { success: false, message: 'Authentication required' });
      const id = Number(q.get('id') || 0);
      if (id <= 0) return sendJson(res, 400, { success: false, message: 'Registration ID is required.' });
      const row = db.prepare('SELECT r.id, c.slug AS club_slug, c.name AS club_name FROM event_registrations r JOIN events e ON r.event_id = e.id JOIN clubs c ON e.club_id = c.id WHERE r.id = ?').get(id);
      if (!row) return sendJson(res, 404, { success: false, message: 'Registration not found.' });
      if (!isAuthorizedForClub(admin, { slug: row.club_slug, name: row.club_name })) {
        return sendJson(res, 403, { success: false, message: 'Access denied.' });
      }
      db.prepare('DELETE FROM event_registrations WHERE id = ?').run(id);
      return sendJson(res, 200, { success: true, message: 'Registration removed.' });
    }
    return sendJson(res, 405, { success: false, message: 'Method not allowed' });
  }

  // /api/announcements.php
  if (pathname === '/api/announcements.php') {
    if (method === 'GET') {
      const sessionAdmin = getSessionAdmin(req);
      const where = [];
      const params = [];
      const forcePublished = q.get('published') === '1' || !sessionAdmin;
      if (forcePublished) {
        where.push('a.published = 1');
        where.push('c.published = 1');
      } else if (sessionAdmin.role !== 'super_admin') {
        const ac = String(sessionAdmin.club || '');
        where.push('((a.published = 1 AND c.published = 1) OR LOWER(c.slug) = LOWER(?) OR LOWER(c.name) = LOWER(?))');
        params.push(ac, ac);
      }
      if (q.get('clubId')) { where.push('a.club_id = ?'); params.push(Number(q.get('clubId'))); }
      else if (q.get('clubSlug')) { where.push('LOWER(c.slug) = LOWER(?)'); params.push(q.get('clubSlug').trim()); }
      let sql = 'SELECT a.*, c.slug AS club_slug, c.name AS club_name FROM announcements a JOIN clubs c ON a.club_id = c.id';
      if (where.length) sql += ' WHERE ' + where.join(' AND ');
      sql += ' ORDER BY a.start_date DESC, a.id DESC';
      const rows = db.prepare(sql).all(...params);
      const today = new Date().toISOString().slice(0, 10);
      const announcements = rows.map(r => ({
        id: r.id,
        clubId: r.club_id,
        clubSlug: r.club_slug,
        clubName: r.club_name,
        title: r.title,
        content: r.content,
        startDate: r.start_date,
        endDate: r.end_date,
        status: (r.start_date <= today && r.end_date >= today) ? 'Active' : (r.end_date < today ? 'Expired' : 'Upcoming'),
        published: Boolean(r.published),
        createdAt: r.created_at
      }));
      return sendJson(res, 200, { success: true, announcements });
    }
    const admin = getSessionAdmin(req);
    if (!admin) return sendJson(res, 401, { success: false, message: 'Authentication required' });
    if (method === 'POST') {
      const data = await readBody(req);
      const title = String(data.title || '').trim();
      const content = String(data.content || '').trim();
      const startDate = String(data.startDate || '').trim();
      const endDate = String(data.endDate || '').trim();
      if (!title || !content || !startDate || !endDate) {
        return sendJson(res, 422, { success: false, message: 'Title, content, start date, and end date are required.' });
      }
      const club = resolveClub(data.clubId, data.clubSlug);
      if (!club) return sendJson(res, 404, { success: false, message: 'Club not found.' });
      if (!isAuthorizedForClub(admin, club)) return sendJson(res, 403, { success: false, message: 'Access denied.' });
      const info = db.prepare('INSERT INTO announcements (club_id, title, content, start_date, end_date, published, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(club.id, title, content, startDate, endDate, data.published === undefined ? 1 : (data.published ? 1 : 0), admin.id);
      return sendJson(res, 201, { success: true, id: Number(info.lastInsertRowid), message: 'Announcement created.' });
    }
    if (method === 'PUT' || method === 'PATCH') {
      const data = await readBody(req);
      const id = Number(q.get('id') || data.id || 0);
      const existing = db.prepare('SELECT a.*, c.slug AS club_slug, c.name AS club_name FROM announcements a JOIN clubs c ON a.club_id = c.id WHERE a.id = ?').get(id);
      if (!existing) return sendJson(res, 404, { success: false, message: 'Announcement not found.' });
      if (!isAuthorizedForClub(admin, { slug: existing.club_slug, name: existing.club_name })) return sendJson(res, 403, { success: false, message: 'Access denied.' });
      db.prepare('UPDATE announcements SET title = ?, content = ?, start_date = ?, end_date = ?, published = ? WHERE id = ?').run(
        data.title !== undefined ? String(data.title).trim() : existing.title,
        data.content !== undefined ? String(data.content).trim() : existing.content,
        data.startDate !== undefined ? String(data.startDate).trim() : existing.start_date,
        data.endDate !== undefined ? String(data.endDate).trim() : existing.end_date,
        data.published !== undefined ? (data.published ? 1 : 0) : existing.published,
        id
      );
      return sendJson(res, 200, { success: true, message: 'Announcement updated.' });
    }
    if (method === 'DELETE') {
      const id = Number(q.get('id') || 0);
      const existing = db.prepare('SELECT a.id, c.slug AS club_slug, c.name AS club_name FROM announcements a JOIN clubs c ON a.club_id = c.id WHERE a.id = ?').get(id);
      if (!existing) return sendJson(res, 404, { success: false, message: 'Announcement not found.' });
      if (!isAuthorizedForClub(admin, { slug: existing.club_slug, name: existing.club_name })) return sendJson(res, 403, { success: false, message: 'Access denied.' });
      db.prepare('DELETE FROM announcements WHERE id = ?').run(id);
      return sendJson(res, 200, { success: true, message: 'Announcement deleted.' });
    }
    return sendJson(res, 405, { success: false, message: 'Method not allowed' });
  }

  // /api/gallery.php
  if (pathname === '/api/gallery.php') {
    if (method === 'GET') {
      const sessionAdmin = getSessionAdmin(req);
      const where = [];
      const params = [];
      const forcePublished = q.get('published') === '1' || !sessionAdmin;
      if (forcePublished) {
        where.push('g.published = 1');
        where.push('c.published = 1');
      } else if (sessionAdmin.role !== 'super_admin') {
        const ac = String(sessionAdmin.club || '');
        where.push('((g.published = 1 AND c.published = 1) OR LOWER(c.slug) = LOWER(?) OR LOWER(c.name) = LOWER(?))');
        params.push(ac, ac);
      }
      if (q.get('clubId')) { where.push('g.club_id = ?'); params.push(Number(q.get('clubId'))); }
      else if (q.get('clubSlug')) { where.push('LOWER(c.slug) = LOWER(?)'); params.push(q.get('clubSlug').trim()); }
      let sql = 'SELECT g.*, c.slug AS club_slug, c.name AS club_name FROM gallery_items g JOIN clubs c ON g.club_id = c.id';
      if (where.length) sql += ' WHERE ' + where.join(' AND ');
      sql += ' ORDER BY g.item_date DESC, g.id DESC';
      const rows = db.prepare(sql).all(...params);
      const items = rows.map(r => ({
        id: r.id,
        clubId: r.club_id,
        clubSlug: r.club_slug,
        clubName: r.club_name,
        title: r.title,
        description: r.description || '',
        category: r.category,
        image: r.image_data || null,
        date: r.item_date,
        published: Boolean(r.published),
        createdAt: r.created_at
      }));
      return sendJson(res, 200, { success: true, items });
    }
    const admin = getSessionAdmin(req);
    if (!admin) return sendJson(res, 401, { success: false, message: 'Authentication required' });
    if (method === 'POST') {
      const data = await readBody(req);
      const title = String(data.title || '').trim();
      const date = String(data.date || new Date().toISOString().slice(0, 10)).trim();
      if (!title || !date) return sendJson(res, 422, { success: false, message: 'Title and date are required.' });
      const club = resolveClub(data.clubId, data.clubSlug);
      if (!club) return sendJson(res, 404, { success: false, message: 'Club not found.' });
      if (!isAuthorizedForClub(admin, club)) return sendJson(res, 403, { success: false, message: 'Access denied.' });
      const info = db.prepare('INSERT INTO gallery_items (club_id, title, description, category, image_data, item_date, published, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(club.id, title, String(data.description || '').trim(), String(data.category || 'events').trim(), data.image ? String(data.image).trim() : null, date, data.published === undefined ? 1 : (data.published ? 1 : 0), admin.id);
      return sendJson(res, 201, { success: true, id: Number(info.lastInsertRowid), message: 'Gallery item added.' });
    }
    if (method === 'PUT' || method === 'PATCH') {
      const data = await readBody(req);
      const id = Number(q.get('id') || data.id || 0);
      const existing = db.prepare('SELECT g.*, c.slug AS club_slug, c.name AS club_name FROM gallery_items g JOIN clubs c ON g.club_id = c.id WHERE g.id = ?').get(id);
      if (!existing) return sendJson(res, 404, { success: false, message: 'Gallery item not found.' });
      if (!isAuthorizedForClub(admin, { slug: existing.club_slug, name: existing.club_name })) return sendJson(res, 403, { success: false, message: 'Access denied.' });
      db.prepare('UPDATE gallery_items SET title = ?, description = ?, category = ?, image_data = ?, item_date = ?, published = ? WHERE id = ?').run(
        data.title !== undefined ? String(data.title).trim() : existing.title,
        data.description !== undefined ? String(data.description).trim() : existing.description,
        data.category !== undefined ? String(data.category).trim() : existing.category,
        (data.image !== undefined && String(data.image).trim() !== '') ? String(data.image).trim() : existing.image_data,
        data.date !== undefined ? String(data.date).trim() : existing.item_date,
        data.published !== undefined ? (data.published ? 1 : 0) : existing.published,
        id
      );
      return sendJson(res, 200, { success: true, message: 'Gallery item updated.' });
    }
    if (method === 'DELETE') {
      const id = Number(q.get('id') || 0);
      const existing = db.prepare('SELECT g.id, c.slug AS club_slug, c.name AS club_name FROM gallery_items g JOIN clubs c ON g.club_id = c.id WHERE g.id = ?').get(id);
      if (!existing) return sendJson(res, 404, { success: false, message: 'Gallery item not found.' });
      if (!isAuthorizedForClub(admin, { slug: existing.club_slug, name: existing.club_name })) return sendJson(res, 403, { success: false, message: 'Access denied.' });
      db.prepare('DELETE FROM gallery_items WHERE id = ?').run(id);
      return sendJson(res, 200, { success: true, message: 'Gallery item deleted.' });
    }
    return sendJson(res, 405, { success: false, message: 'Method not allowed' });
  }

  // /api/messages.php
  if (pathname === '/api/messages.php') {
    const admin = getSessionAdmin(req);
    if (!admin) return sendJson(res, 401, { success: false, message: 'Authentication required' });
    if (method === 'GET') {
      const hasClubFilter = Boolean(q.get('clubId') || q.get('clubSlug'));
      if (!hasClubFilter && admin.role === 'super_admin') {
        const rows = db.prepare(
          'SELECT m.*, c.name AS club_name, c.slug AS club_slug, a.name AS sender_name FROM coordinator_messages m JOIN clubs c ON m.club_id = c.id LEFT JOIN admins a ON m.sent_by = a.id ORDER BY m.id DESC'
        ).all();
        return sendJson(res, 200, {
          success: true,
          messages: rows.map(r => ({
            id: r.id,
            clubId: r.club_id,
            clubName: r.club_name,
            clubSlug: r.club_slug,
            subject: r.subject,
            body: r.body,
            senderName: r.sender_name || 'Super Admin',
            timestamp: r.created_at
          }))
        });
      }

      const club = hasClubFilter
        ? resolveClub(q.get('clubId'), q.get('clubSlug'), null)
        : resolveClub(null, admin.club, admin.club);

      if (!club) {
        return sendJson(res, 200, { success: true, club: null, messages: [] });
      }
      if (!isAuthorizedForClub(admin, club)) {
        return sendJson(res, 403, { success: false, message: 'Access denied.' });
      }
      const rows = db.prepare(
        'SELECT m.*, c.name AS club_name, c.slug AS club_slug, a.name AS sender_name FROM coordinator_messages m JOIN clubs c ON m.club_id = c.id LEFT JOIN admins a ON m.sent_by = a.id WHERE m.club_id = ? ORDER BY m.id DESC'
      ).all(club.id);
      return sendJson(res, 200, {
        success: true,
        club: { id: club.id, slug: club.slug, name: club.name },
        messages: rows.map(r => ({
          id: r.id,
          clubId: r.club_id,
          clubName: r.club_name,
          clubSlug: r.club_slug,
          subject: r.subject,
          body: r.body,
          senderName: r.sender_name || 'Super Admin',
          timestamp: r.created_at
        }))
      });
    }
    if (method === 'POST') {
      if (admin.role !== 'super_admin') return sendJson(res, 403, { success: false, message: 'Super admin privileges required.' });
      const data = await readBody(req);
      const subject = sanitizeText(data.subject, 255);
      const body = sanitizeText(data.body, 5000);
      if (!subject || !body) return sendJson(res, 422, { success: false, message: 'Subject and message body are required.' });
      const club = resolveClub(data.clubId, data.clubSlug, data.club);
      if (!club) return sendJson(res, 404, { success: false, message: 'Club not found.' });
      const info = db.prepare('INSERT INTO coordinator_messages (club_id, subject, body, sent_by) VALUES (?, ?, ?, ?)').run(club.id, subject, body, admin.id);
      return sendJson(res, 201, { success: true, id: Number(info.lastInsertRowid), message: 'Message sent to coordinator dashboard.' });
    }
    return sendJson(res, 405, { success: false, message: 'Method not allowed' });
  }

  return sendJson(res, 404, { success: false, message: 'API endpoint not found' });
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp'
};

const BLOCKED_EXTENSIONS = new Set([
  '.sqlite', '.sqlite3', '.sqlite-wal', '.sqlite-shm', '.db',
  '.sql', '.php', '.env', '.zip', '.log', '.bak', '.md'
]);
const BLOCKED_BASENAMES = new Set([
  'server.js', 'package.json', 'package-lock.json', '.env', '.env.example',
  '.gitignore', '.htaccess'
]);

function serveStatic(req, res, urlObj) {
  let reqPath;
  try {
    reqPath = decodeURIComponent(urlObj.pathname);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain', ...SECURITY_HEADERS });
    res.end('Bad Request');
    return;
  }

  if (reqPath === '/') reqPath = '/index.html';
  if (reqPath.includes('\0')) {
    res.writeHead(400, { 'Content-Type': 'text/plain', ...SECURITY_HEADERS });
    res.end('Bad Request');
    return;
  }

  const safePath = path.normalize(reqPath).replace(/^(\.\.[/\\])+/, '').replace(/^[/\\]+/, '');
  const filePath = path.resolve(ROOT_DIR, safePath);
  const rootWithSep = ROOT_DIR.endsWith(path.sep) ? ROOT_DIR : ROOT_DIR + path.sep;

  if (filePath !== ROOT_DIR && !filePath.startsWith(rootWithSep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain', ...SECURITY_HEADERS });
    res.end('Forbidden');
    return;
  }

  const relLower = path.relative(ROOT_DIR, filePath).toLowerCase();
  const baseLower = path.basename(filePath).toLowerCase();
  const ext = path.extname(filePath).toLowerCase();

  // Block hidden files/dirs (.git, .env, etc.), database files, server files, configs, PHP sources, SQL dumps, zips
  const segments = relLower.split(path.sep);
  if (
    segments.some(s => s.startsWith('.') || s === 'data' || s === 'api' || s === 'node_modules') ||
    BLOCKED_BASENAMES.has(baseLower) ||
    BLOCKED_EXTENSIONS.has(ext)
  ) {
    res.writeHead(403, { 'Content-Type': 'text/plain', ...SECURITY_HEADERS });
    res.end('Forbidden');
    return;
  }

  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain', ...SECURITY_HEADERS });
      res.end('Not Found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      ...SECURITY_HEADERS
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (urlObj.pathname.startsWith('/api/')) {
      await handleApi(req, res, urlObj);
      return;
    }
    serveStatic(req, res, urlObj);
  } catch (err) {
    console.error('Server error:', err);
    if (!res.headersSent) {
      sendJson(res, 500, { success: false, message: 'Internal server error' });
    }
  }
});

server.listen(PORT, () => {
  console.log(`KEC Clubs & Cells server running at http://localhost:${PORT}`);
});
