-- QUICK FIX: Update password to work with login
-- Copy and paste this into phpMyAdmin SQL tab

USE `kec_clubs`;

-- Option 1: Set to bcrypt hash (recommended)
UPDATE `admins` 
SET `password_hash` = '$2y$10$8Ja9ah0YohI6Pj9hYzS7HOp3qGwTiRx2e4QnrMtKscWhsozD4xN0O'
WHERE `email` = 'superadmin@kec.edu';

-- Option 2: If you want to keep it as plain text (less secure)
-- UPDATE `admins` 
-- SET `password_hash` = TRIM('123456')
-- WHERE `email` = 'superadmin@kec.edu';

-- Verify it worked
SELECT `id`, `email`, `name`, `role`, 
       LEFT(`password_hash`, 30) as `hash_preview`,
       CASE 
           WHEN `password_hash` LIKE '$2y$%' OR `password_hash` LIKE '$2a$%' THEN 'Bcrypt Hash'
           ELSE 'Plain Text'
       END as `hash_type`
FROM `admins` 
WHERE `email` = 'superadmin@kec.edu';

