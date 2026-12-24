-- Database Schema for KEC Clubs & Cells Project
-- Database Name: kec_clubs
-- Run this SQL script in MySQL/MariaDB or via START_PROJECT.php

CREATE DATABASE IF NOT EXISTS `kec_clubs` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE `kec_clubs`;

-- 1. Admin accounts (super-admin + club coordinators)
CREATE TABLE IF NOT EXISTS `admins` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `email` VARCHAR(255) NOT NULL UNIQUE,
  `name` VARCHAR(255) NOT NULL,
  `role` ENUM('super_admin', 'sub_admin') NOT NULL DEFAULT 'sub_admin',
  `club` VARCHAR(255) NULL,
  `password_hash` VARCHAR(255) NOT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Initial super admin account should be created securely via environment variables
-- (ADMIN_EMAIL / ADMIN_PASSWORD) on first login or using a bcrypt hash generated with:
-- php -r "echo password_hash('YOUR_STRONG_PASSWORD', PASSWORD_BCRYPT) . PHP_EOL;"
-- Do NOT commit hardcoded production credentials or default hashes to version control.

-- 2. Clubs managed in the portal
CREATE TABLE IF NOT EXISTS `clubs` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `slug` VARCHAR(64) NOT NULL UNIQUE,
  `name` VARCHAR(255) NOT NULL,
  `description` TEXT,
  `email` VARCHAR(255) NULL,
  `faculty_coordinator` VARCHAR(255) NULL,
  `faculty_phone` VARCHAR(64) NULL,
  `faculty_department` VARCHAR(255) NULL,
  `faculty_photo` LONGTEXT NULL,
  `student_coordinator` VARCHAR(255) NULL,
  `student_phone` VARCHAR(64) NULL,
  `student_department` VARCHAR(255) NULL,
  `student_photo` LONGTEXT NULL,
  `facebook_url` VARCHAR(255) NULL,
  `instagram_url` VARCHAR(255) NULL,
  `linkedin_url` VARCHAR(255) NULL,
  `logo_url` VARCHAR(255) NULL,
  `page_url` VARCHAR(255) NULL,
  `published` TINYINT(1) NOT NULL DEFAULT 1,
  `auto_approve_members` TINYINT(1) NOT NULL DEFAULT 0,
  `max_members` INT NOT NULL DEFAULT 200,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Seed initial KEC clubs
INSERT INTO `clubs` (`slug`, `name`, `description`, `email`, `faculty_coordinator`, `student_coordinator`, `logo_url`, `page_url`, `published`) VALUES
('csi', 'CSI Club', 'Computer Society of India student chapter fostering coding, hackathons, and technical innovation.', 'csi@kec.edu', 'Dr. S. Kumar', 'Rahul Sharma', 'csilogo.png', 'csi.html', 1),
('rotaract', 'Rotaract Club', 'Dedicated to community service, leadership development, and social impact.', 'rotaract@kec.edu', 'Dr. A. Sharma', 'Priya Patel', 'rotaractlogo.png', 'https://rotaract.kongu.edu/', 1),
('cultural', 'Cultural & Music Club', 'Celebrate creativity through dance, drama, fine arts, and soulful music.', 'cultural@kec.edu', 'Dr. M. Verma', 'Anjali Reddy', 'culturalsclub.jpg', 'https://enthusia.kongu.edu/', 1),
('eec', 'EEC Club', 'Empowering students through entrepreneurship, startups, and innovation.', 'eec@kec.edu', 'Prof. R. Kumar', 'Vikram Singh', 'eeclogo.png', 'https://eecc.kongu.edu/', 1),
('sdc', 'Self Development Club', 'Grow your communication skills, mindset, and personal potential.', 'sdc@kec.edu', 'Dr. K. Nair', 'Rohan Mehta', 'sdclogo.png', 'https://sdc.kongu.edu/History/history.html', 1),
('pasumaivanam', 'Pasumaivanam Club', 'Engage in green initiatives, campus sustainability, and environmental projects.', 'pasumaivanam@kec.edu', 'Dr. P. Raj', 'Sneha Kumar', 'pasumaivanamlogo.jpg', 'pasumaivanam.html', 1),
('kmc', 'KMC Club', 'Innovate, collaborate, and explore knowledge management, wellness, and skills.', 'kmc@kec.edu', 'Dr. S. Gupta', 'Arun Kumar', 'kmslogo.jpg', 'kmc.html', 1),
('iste', 'ISTE Club', 'Indian Society for Technical Education chapter empowering future engineers.', 'iste@kec.edu', 'Dr. R. Venkat', 'Deepa Sharma', 'istelogo.jpg', 'https://kec-iste.vercel.app', 1),
('cug', 'CUG Club', 'Linux, open-source computing, and collaborative developer community at KEC.', 'cug@kec.edu', 'Prof. M. Anand', 'Karthik Raj', 'cuglogo.jpg', 'cug.html', 1),
('csea', 'CSEA Club', 'Computer Science and Engineering Association driving coding events and tech symposiums.', 'csea@kec.edu', 'Dr. S. Balaji', 'Nisha Patel', 'csealogo.jpg', 'csea.html', 1),
('photography', 'Photography Club', 'Capturing campus moments and mastering the art of visual storytelling.', 'photography@kec.edu', 'Dr. A. Mehta', 'Rahul Verma', 'photographylogo.jpg', 'photography.html', 1),
('ccc', 'CCC Club', 'CSE Coding Club building competitive programming and problem-solving excellence.', 'ccc@kec.ac.in', 'Prof. K. Senthil', 'Divya', 'ccc.jpg', 'ccc.html', 1),
('freelancers', 'Freelancers Club', 'Connecting student creators with real-world freelance projects and industry mentorship.', 'freelancers@kec.ac.in', 'Prof. V. Priya', 'Kiran Kumar', 'freelancers.jpg', 'freelancers.html', 1),
('coding', 'CodeVerse Club', 'Where logic meets creativity through coding challenges, web apps, and AI/ML projects.', 'codeverse@kec.edu', 'Prof. R. Arjun', 'Surya Prakash', 'college-logo.jpg', 'coding.html', 1)
ON DUPLICATE KEY UPDATE `name` = VALUES(`name`);

-- 3. Events with stored form schema (JSON)
CREATE TABLE IF NOT EXISTS `events` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `club_id` INT NOT NULL,
  `title` VARCHAR(255) NOT NULL,
  `description` TEXT,
  `venue` VARCHAR(255),
  `audience` VARCHAR(32) NOT NULL DEFAULT 'both',
  `event_datetime` DATETIME NOT NULL,
  `end_time` VARCHAR(16) NULL,
  `registration_due` DATETIME NULL,
  `expected_participants` INT NOT NULL DEFAULT 50,
  `registration_url` VARCHAR(512) NULL,
  `form_schema` JSON NOT NULL,
  `published` TINYINT(1) NOT NULL DEFAULT 0,
  `created_by` INT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (`club_id`) REFERENCES `clubs`(`id`) ON DELETE CASCADE,
  FOREIGN KEY (`created_by`) REFERENCES `admins`(`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Student club enrolments (general membership + pending applications)
CREATE TABLE IF NOT EXISTS `club_memberships` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `member_code` VARCHAR(32) NULL,
  `club_id` INT NOT NULL,
  `student_name` VARCHAR(255) NOT NULL,
  `roll_number` VARCHAR(64) NULL,
  `department` VARCHAR(255) NULL,
  `year_of_study` VARCHAR(16) NULL,
  `class_section` VARCHAR(64) NULL,
  `role` VARCHAR(64) NOT NULL DEFAULT 'Member',
  `status` ENUM('Pending', 'Active', 'Inactive') NOT NULL DEFAULT 'Pending',
  `contact_email` VARCHAR(255) NULL,
  `contact_phone` VARCHAR(32) NULL,
  `photo_url` LONGTEXT NULL,
  `joined_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`club_id`) REFERENCES `clubs`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Event form submissions (answers captured per event)
CREATE TABLE IF NOT EXISTS `event_registrations` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `event_id` INT NOT NULL,
  `student_name` VARCHAR(255) NOT NULL,
  `roll_number` VARCHAR(64) NOT NULL,
  `department` VARCHAR(255) NULL,
  `class_section` VARCHAR(64) NULL,
  `submitted_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `answers` JSON NOT NULL,
  UNIQUE KEY `uniq_event_roll` (`event_id`, `roll_number`),
  FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. Announcements per club
CREATE TABLE IF NOT EXISTS `announcements` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `club_id` INT NOT NULL,
  `title` VARCHAR(255) NOT NULL,
  `content` TEXT NOT NULL,
  `start_date` DATE NOT NULL,
  `end_date` DATE NOT NULL,
  `published` TINYINT(1) NOT NULL DEFAULT 1,
  `created_by` INT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`club_id`) REFERENCES `clubs`(`id`) ON DELETE CASCADE,
  FOREIGN KEY (`created_by`) REFERENCES `admins`(`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7. Gallery items per club
CREATE TABLE IF NOT EXISTS `gallery_items` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `club_id` INT NOT NULL,
  `title` VARCHAR(255) NOT NULL,
  `description` TEXT NULL,
  `category` VARCHAR(64) NOT NULL DEFAULT 'events',
  `image_data` LONGTEXT NULL,
  `item_date` DATE NOT NULL,
  `published` TINYINT(1) NOT NULL DEFAULT 1,
  `created_by` INT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`club_id`) REFERENCES `clubs`(`id`) ON DELETE CASCADE,
  FOREIGN KEY (`created_by`) REFERENCES `admins`(`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 8. Super Admin -> Coordinator messages
CREATE TABLE IF NOT EXISTS `coordinator_messages` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `club_id` INT NOT NULL,
  `subject` VARCHAR(255) NOT NULL,
  `body` TEXT NOT NULL,
  `sent_by` INT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`club_id`) REFERENCES `clubs`(`id`) ON DELETE CASCADE,
  FOREIGN KEY (`sent_by`) REFERENCES `admins`(`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
