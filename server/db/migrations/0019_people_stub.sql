-- Sign-in lives in install.db (ADR 0035 step 6). Before this runs, the opener backs up the site file
-- and install.db and, when install.db is not yet the session authority, copies any person or session
-- it does not have (server/services/install-db.ts). The site file keeps the users stub: id, site_id,
-- email, name, status. Applies to every site file, legacy layout or v2.
DROP TABLE IF EXISTS `sessions`;--> statement-breakpoint
DROP TABLE IF EXISTS `auth_tokens`;--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `password_hash`;--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `totp`;--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `last_login_at`;
