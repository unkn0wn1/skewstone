-- A future publish or unpublish. kind is plain text so a later listing rebuild can add a value.
CREATE TABLE `schedules` (
  `id` text PRIMARY KEY NOT NULL,
  `site_id` text NOT NULL,
  `kind` text NOT NULL,
  `page_id` text NOT NULL,
  `run_at` text NOT NULL,
  `status` text NOT NULL,
  `job_id` text,
  `created_by` text NOT NULL,
  `token_id` text,
  `note` text,
  `override_reason` text,
  `redirect_to` text,
  `draft_revision` integer NOT NULL,
  `result` text,
  `created_at` text NOT NULL,
  `finished_at` text,
  FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`)
);
--> statement-breakpoint
CREATE INDEX `schedules_site_status_run_at` ON `schedules` (`site_id`, `status`, `run_at`);
--> statement-breakpoint
CREATE UNIQUE INDEX `schedules_one_pending` ON `schedules` (`site_id`, `page_id`, `kind`) WHERE `status` = 'scheduled';
