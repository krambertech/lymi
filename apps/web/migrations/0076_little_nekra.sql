CREATE TABLE `learner_schedulers` (
	`user_id` text PRIMARY KEY NOT NULL,
	`weights` text,
	`adopted_at` integer,
	`candidates` text,
	`imported_at` integer,
	`queued_at` integer,
	`fitted_at` integer,
	`fitted_reviews` integer DEFAULT 0 NOT NULL,
	`retry_at_reviews` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `learner_schedulers_queued_idx` ON `learner_schedulers` (`queued_at`);--> statement-breakpoint
ALTER TABLE `user_settings` ADD `tuned_schedule` integer DEFAULT true NOT NULL;