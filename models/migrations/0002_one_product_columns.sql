PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_entries` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`type` text NOT NULL,
	`party_id` integer NOT NULL,
	`bill_no` text DEFAULT '' NOT NULL,
	`bill_year` text DEFAULT '' NOT NULL,
	`supply_state` text DEFAULT '' NOT NULL,
	`issued` text DEFAULT '{}' NOT NULL,
	`interstate` integer DEFAULT false NOT NULL,
	`loading_charge_paise` integer DEFAULT 0 NOT NULL,
	`tax_paise` integer DEFAULT 0 NOT NULL,
	`total_paise` integer NOT NULL,
	`order_date` text NOT NULL,
	`due_date` text,
	`dispatch_date` text,
	`delivery_location` text DEFAULT '' NOT NULL,
	`contact_name` text DEFAULT '' NOT NULL,
	`contact_phone` text DEFAULT '' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`party_id`) REFERENCES `parties`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "entries_type_check" CHECK("__new_entries"."type" in ('sale', 'purchase'))
);
--> statement-breakpoint
INSERT INTO `__new_entries`("id", "type", "party_id", "bill_no", "bill_year", "supply_state", "issued", "interstate", "loading_charge_paise", "tax_paise", "total_paise", "order_date", "due_date", "dispatch_date", "delivery_location", "contact_name", "contact_phone", "notes", "created_at") SELECT "id", "type", "party_id", "bill_no", "bill_year", "supply_state", "issued", "interstate", "loading_charge_paise", "tax_paise", "total_paise", "order_date", "due_date", "dispatch_date", "delivery_location", "contact_name", "contact_phone", "notes", "created_at" FROM `entries`;--> statement-breakpoint
DELETE FROM `sqlite_sequence` WHERE `name` = '__new_entries';--> statement-breakpoint
INSERT INTO `sqlite_sequence` (`name`, `seq`) SELECT '__new_entries', `seq` FROM `sqlite_sequence` WHERE `name` = 'entries';--> statement-breakpoint
DROP TABLE `entries`;--> statement-breakpoint
ALTER TABLE `__new_entries` RENAME TO `entries`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `entries_order_date_idx` ON `entries` (`order_date`);--> statement-breakpoint
CREATE INDEX `entries_party_idx` ON `entries` (`party_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `entries_sale_bill_no_idx` ON `entries` (`bill_year`,`bill_no`) WHERE type = 'sale' and bill_no <> '';