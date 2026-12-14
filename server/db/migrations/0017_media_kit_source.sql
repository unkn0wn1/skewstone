-- Where a library file came from, so import_kit_media can return the same id on a second call.
-- Null for every upload that is not a kit import. A binned row drops out of the index, so importing again makes a new file.
ALTER TABLE `media` ADD `kit_source` text;
--> statement-breakpoint
CREATE UNIQUE INDEX `media_site_kit_source` ON `media` (`site_id`, `kit_source`) WHERE `kit_source` IS NOT NULL AND `deleted_at` IS NULL;
