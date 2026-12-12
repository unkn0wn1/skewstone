-- Generalize agent_changes → changes (ADR 0029): one site-scoped change log for content and snapshot undos.
-- token_id and session_id are optional provenance; kind discriminates content vs snapshot; snapshot holds prior state.
CREATE TABLE `changes` (
	`id` text PRIMARY KEY NOT NULL,
	`site_id` text NOT NULL,
	`token_id` text,
	`session_id` text,
	`owner_user_id` text NOT NULL,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`reason` text NOT NULL,
	`status` text NOT NULL,
	`targets` text NOT NULL,
	`snapshot` text,
	`decision` text,
	`undo_of` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`applied_at` text,
	`published_at` text,
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`token_id`) REFERENCES `agent_tokens`(`id`) ON UPDATE no action ON DELETE no action
);--> statement-breakpoint
INSERT INTO `changes` (`id`, `site_id`, `token_id`, `session_id`, `owner_user_id`, `kind`, `title`, `reason`, `status`, `targets`, `snapshot`, `decision`, `undo_of`, `created_at`, `updated_at`, `applied_at`, `published_at`)
SELECT `id`, `site_id`, `token_id`, NULL, `owner_user_id`, 'content', `title`, `reason`, `status`, `targets`, NULL, `decision`, `undo_of`, `created_at`, `updated_at`, `applied_at`, `published_at`
FROM `agent_changes`;--> statement-breakpoint
DROP TABLE `agent_changes`;--> statement-breakpoint
CREATE INDEX `changes_site_created` ON `changes` (`site_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `changes_token_status` ON `changes` (`token_id`,`status`);--> statement-breakpoint
CREATE INDEX `changes_site_kind` ON `changes` (`site_id`,`kind`);
