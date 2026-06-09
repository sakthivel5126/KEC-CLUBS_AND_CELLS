-- Fix admin password: Update plain text password to bcrypt hash
-- This will update the password for superadmin@kec.edu to use bcrypt hash for "123456"

USE `kec_clubs`;

-- Update password to bcrypt hash for "123456"
-- The hash: $2y$10$8Ja9ah0YohI6Pj9hYzS7HOp3qGwTiRx2e4QnrMtKscWhsozD4xN0O is for password "123456"
UPDATE `admins` 
SET `password_hash` = '$2y$10$8Ja9ah0YohI6Pj9hYzS7HOp3qGwTiRx2e4QnrMtKscWhsozD4xN0O'
WHERE `email` = 'superadmin@kec.edu';

-- Verify the update
SELECT `id`, `email`, `name`, `role`, LEFT(`password_hash`, 20) as `password_hash_preview` 
FROM `admins` 
WHERE `email` = 'superadmin@kec.edu';

