DROP INDEX `card_images_active_idx`;--> statement-breakpoint
ALTER TABLE `card_images` ADD `role` text DEFAULT 'picture' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `card_images_active_role_idx` ON `card_images` (`card_id`,`role`) WHERE status = 'active';