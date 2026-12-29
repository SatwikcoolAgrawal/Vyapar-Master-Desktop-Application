CREATE TABLE `learnt_requests` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`words` text NOT NULL,
	`request` text NOT NULL,
	`vector` blob,
	`used_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `learnt_requests_words_unique` ON `learnt_requests` (`words`);--> statement-breakpoint
CREATE INDEX `learnt_requests_used_idx` ON `learnt_requests` (`used_at`);--> statement-breakpoint
CREATE TABLE `learnt_names` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`words` text NOT NULL,
	`party_id` integer,
	`product_id` integer,
	FOREIGN KEY (`party_id`) REFERENCES `parties`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "learnt_names_one_check" CHECK(("learnt_names"."party_id" is null) <> ("learnt_names"."product_id" is null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `learnt_names_party_idx` ON `learnt_names` (`words`) WHERE party_id is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `learnt_names_product_idx` ON `learnt_names` (`words`) WHERE product_id is not null;--> statement-breakpoint
CREATE TABLE `learnt_messages` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`template` text NOT NULL,
	`facts` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `learnt_messages_kind_unique` ON `learnt_messages` (`kind`);