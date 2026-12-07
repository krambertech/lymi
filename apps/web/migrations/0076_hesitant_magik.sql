ALTER TABLE `user_settings` ADD `recall_level` real DEFAULT 0.9 NOT NULL;--> statement-breakpoint
ALTER TABLE `user_settings` ADD `recall_level_chosen_at` integer;