-- Database Schema for KEC Clubs Project
-- Database Name: kec_clubs
-- Run this SQL script in your MySQL/MariaDB to create the required tables

-- Create database if it doesn't exist
CREATE DATABASE IF NOT EXISTS `kec_clubs` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

USE `kec_clubs`;

-- 1. Admin accounts (super-admin + coordinators)
CREATE TABLE IF NOT EXISTS `admins` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `email` VARCHAR(255) NOT NULL UNIQUE,
  `name` VARCHAR(255) NOT NULL,
  `role` ENUM('super_admin', 'sub_admin') NOT NULL DEFAULT 'sub_admin',
  `club` VARCHAR(255) NULL,
  `password_hash` VARCHAR(255) NOT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Seed a super admin (replace the hash if you choose another password)
INSERT INTO `admins` (`email`, `name`, `role`, `club`, `password_hash`)
VALUES (
  'superadmin@kec.edu',
  'Super Admin',
  'super_admin',
  NULL,
  '$2y$10$8Ja9ah0YohI6Pj9hYzS7HOp3qGwTiRx2e4QnrMtKscWhsozD4xN0O' -- bcrypt for "123456"
)
ON DUPLICATE KEY UPDATE `email`=`email`;

-- 2. Clubs managed in the portal
CREATE TABLE IF NOT EXISTS `clubs` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `slug` VARCHAR(64) NOT NULL UNIQUE,
  `name` VARCHAR(255) NOT NULL,
  `description` TEXT,
  `faculty_coordinator` VARCHAR(255),
  `student_coordinator` VARCHAR(255),
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Events with stored form schema (JSON)
CREATE TABLE IF NOT EXISTS `events` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `club_id` INT NOT NULL,
  `title` VARCHAR(255) NOT NULL,
  `description` TEXT,
  `venue` VARCHAR(255),
  `audience` ENUM('students', 'staff', 'both') DEFAULT 'both',
  `event_datetime` DATETIME NOT NULL,
  `registration_due` DATETIME,
  `form_schema` JSON NOT NULL,
  `published` TINYINT(1) NOT NULL DEFAULT 0,
  `created_by` INT,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (`club_id`) REFERENCES `clubs`(`id`),
  FOREIGN KEY (`created_by`) REFERENCES `admins`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Student club enrolments (general membership)
CREATE TABLE IF NOT EXISTS `club_memberships` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `club_id` INT NOT NULL,
  `student_name` VARCHAR(255) NOT NULL,
  `roll_number` VARCHAR(64) NOT NULL,
  `department` VARCHAR(255),
  `class_section` VARCHAR(64),
  `contact_email` VARCHAR(255),
  `contact_phone` VARCHAR(32),
  `joined_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`club_id`) REFERENCES `clubs`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Event form submissions (answers captured per event)
CREATE TABLE IF NOT EXISTS `event_registrations` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `event_id` INT NOT NULL,
  `student_name` VARCHAR(255) NOT NULL,
  `roll_number` VARCHAR(64) NOT NULL,
  `department` VARCHAR(255),
  `class_section` VARCHAR(64),
  `submitted_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `answers` JSON NOT NULL, -- stores dynamic form responses
  FOREIGN KEY (`event_id`) REFERENCES `events`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. Optional lookup for built-in form fields (if you need auditing)
CREATE TABLE IF NOT EXISTS `event_form_fields` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `event_id` INT NOT NULL,
  `label` VARCHAR(255) NOT NULL,
  `field_type` ENUM('text','textarea','number','date','time','datetime','checkbox','radio','select') NOT NULL,
  `required` TINYINT(1) NOT NULL DEFAULT 1,
  `options` JSON NULL,
  `sort_order` INT NOT NULL DEFAULT 0,
  FOREIGN KEY (`event_id`) REFERENCES `events`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
