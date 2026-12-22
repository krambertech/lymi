DROP INDEX `card_localizations_language_idx`;--> statement-breakpoint
CREATE INDEX `cards_tray_idx` ON `cards` (`deck_id`,`created_at`) WHERE archived_at is null and meaning is not null;