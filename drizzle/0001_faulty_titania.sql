CREATE TABLE `library_books` (
	`id` varchar(36) NOT NULL,
	`title` varchar(180) NOT NULL,
	`description` text NOT NULL,
	`isConfidential` boolean NOT NULL DEFAULT false,
	`fileKey` varchar(512) NOT NULL,
	`fileSizeBytes` int NOT NULL,
	`publisherDiscordId` varchar(20) NOT NULL,
	`publishedAt` timestamp NOT NULL DEFAULT (now()),
	`deletedAt` timestamp,
	CONSTRAINT `library_books_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `library_sessions` (
	`tokenHash` varchar(64) NOT NULL,
	`discordId` varchar(20) NOT NULL,
	`username` varchar(100) NOT NULL,
	`avatarUrl` varchar(512),
	`csrfToken` varchar(64) NOT NULL,
	`expiresAt` timestamp NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `library_sessions_tokenHash` PRIMARY KEY(`tokenHash`)
);
--> statement-breakpoint
CREATE INDEX `library_books_published_idx` ON `library_books` (`publishedAt`);--> statement-breakpoint
CREATE INDEX `library_books_confidential_idx` ON `library_books` (`isConfidential`);--> statement-breakpoint
CREATE INDEX `library_sessions_discord_idx` ON `library_sessions` (`discordId`);--> statement-breakpoint
CREATE INDEX `library_sessions_expiry_idx` ON `library_sessions` (`expiresAt`);