CREATE TABLE `entry_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`entry_id` integer NOT NULL,
	`product_id` integer NOT NULL,
	`quantity` real NOT NULL,
	`unit_price_paise` integer NOT NULL,
	`hsn` text DEFAULT '' NOT NULL,
	`gst_rate_bp` integer DEFAULT 0 NOT NULL,
	`amount_paise` integer NOT NULL,
	`taxable_paise` integer NOT NULL,
	`tax_paise` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`entry_id`) REFERENCES `entries`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "entry_items_quantity_check" CHECK("entry_items"."quantity" > 0)
);
--> statement-breakpoint
CREATE INDEX `entry_items_entry_idx` ON `entry_items` (`entry_id`);--> statement-breakpoint
CREATE INDEX `entry_items_product_idx` ON `entry_items` (`product_id`);--> statement-breakpoint
ALTER TABLE `parties` ADD `gstin` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `parties` ADD `state` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `products` ADD `hsn` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `products` ADD `gst_rate_bp` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `entries` ADD `bill_no` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `entries` ADD `bill_year` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `entries` ADD `supply_state` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `entries` ADD `issued` text DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE `entries` ADD `interstate` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `entries` ADD `tax_paise` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `entries_sale_bill_no_idx` ON `entries` (`bill_year`,`bill_no`) WHERE type = 'sale' and bill_no <> '';
--> statement-breakpoint
INSERT INTO `entry_items` (`entry_id`, `product_id`, `quantity`, `unit_price_paise`, `amount_paise`, `taxable_paise`) SELECT `id`, `product_id`, `quantity`, `unit_price_paise`, `total_paise` - `loading_charge_paise`, `total_paise` FROM `entries`;
--> statement-breakpoint
UPDATE `entries` SET `bill_year` = printf('%02d-%02d', (substr(`order_date`, 1, 4) - (substr(`order_date`, 6, 2) < '04')) % 100, (substr(`order_date`, 1, 4) - (substr(`order_date`, 6, 2) < '04') + 1) % 100), `issued` = json_object(
	'partyName', (SELECT `name` FROM `parties` WHERE `parties`.`id` = `entries`.`party_id`),
	'partyAddress', (SELECT `address` FROM `parties` WHERE `parties`.`id` = `entries`.`party_id`),
	'partyGstin', '',
	'businessName', coalesce((SELECT `value` FROM `settings` WHERE `key` = 'businessName'), ''),
	'businessAddress', coalesce((SELECT `value` FROM `settings` WHERE `key` = 'businessAddress'), ''),
	'businessPhone', coalesce((SELECT `value` FROM `settings` WHERE `key` = 'businessPhone'), ''),
	'businessGstin', '',
	'businessState', '',
	'gstScheme', 'regular'
);
