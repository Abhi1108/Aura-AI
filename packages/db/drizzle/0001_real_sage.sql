CREATE TABLE `ai_response_cache` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned NOT NULL,
	`cache_key` varchar(128) NOT NULL,
	`provider` varchar(48) NOT NULL,
	`model` varchar(80) NOT NULL,
	`response_text` text NOT NULL,
	`tokens_saved` int unsigned NOT NULL DEFAULT 0,
	`expires_at` timestamp NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `ai_response_cache_id` PRIMARY KEY(`id`),
	CONSTRAINT `ai_cache_org_key_uq` UNIQUE(`organization_id`,`cache_key`)
);
--> statement-breakpoint
CREATE TABLE `contact_consents` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned NOT NULL,
	`email` varchar(255),
	`phone_e164` varchar(32),
	`email_opt_in` boolean NOT NULL DEFAULT true,
	`whatsapp_opt_in` boolean NOT NULL DEFAULT true,
	`voice_opt_in` boolean NOT NULL DEFAULT true,
	`dnd` boolean NOT NULL DEFAULT false,
	`unsubscribe_token` varchar(96) NOT NULL,
	`source` varchar(64) NOT NULL DEFAULT 'system',
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `contact_consents_id` PRIMARY KEY(`id`),
	CONSTRAINT `contact_consents_unsub_token_uq` UNIQUE(`unsubscribe_token`)
);
--> statement-breakpoint
CREATE TABLE `org_quotas` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned NOT NULL,
	`monthly_token_limit` bigint unsigned NOT NULL DEFAULT 2000000,
	`monthly_voice_minute_limit` int unsigned NOT NULL DEFAULT 1000,
	`monthly_message_limit` int unsigned NOT NULL DEFAULT 10000,
	`soft_alert_percent` int unsigned NOT NULL DEFAULT 80,
	`hard_stop_enabled` boolean NOT NULL DEFAULT false,
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `org_quotas_id` PRIMARY KEY(`id`),
	CONSTRAINT `org_quotas_org_uq` UNIQUE(`organization_id`)
);
--> statement-breakpoint
CREATE TABLE `organization_integrations` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned NOT NULL,
	`provider` varchar(64) NOT NULL,
	`encrypted_config` text NOT NULL,
	`is_enabled` boolean NOT NULL DEFAULT true,
	`updated_by_user_id` bigint unsigned,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `organization_integrations_id` PRIMARY KEY(`id`),
	CONSTRAINT `org_integrations_org_provider_uq` UNIQUE(`organization_id`,`provider`)
);
--> statement-breakpoint
CREATE TABLE `usage_ledger` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned NOT NULL,
	`user_id` bigint unsigned,
	`channel` varchar(48) NOT NULL,
	`provider` varchar(48) NOT NULL,
	`model` varchar(80),
	`prompt_tokens` int unsigned NOT NULL DEFAULT 0,
	`completion_tokens` int unsigned NOT NULL DEFAULT 0,
	`total_tokens` int unsigned NOT NULL DEFAULT 0,
	`voice_seconds` int unsigned NOT NULL DEFAULT 0,
	`estimated_cost_usd` decimal(10,6) NOT NULL DEFAULT '0.000000',
	`metadata` json,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `usage_ledger_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `user_invites` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned NOT NULL,
	`branch_id` bigint unsigned,
	`email` varchar(255) NOT NULL,
	`first_name` varchar(120) NOT NULL DEFAULT '',
	`last_name` varchar(120) NOT NULL DEFAULT '',
	`role` enum('admin','leader','executive') NOT NULL DEFAULT 'executive',
	`token_hash` varchar(128) NOT NULL,
	`invited_by_user_id` bigint unsigned,
	`expires_at` timestamp NOT NULL,
	`accepted_at` timestamp,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `user_invites_id` PRIMARY KEY(`id`),
	CONSTRAINT `user_invites_token_hash_uq` UNIQUE(`token_hash`)
);
--> statement-breakpoint
ALTER TABLE `ai_response_cache` ADD CONSTRAINT `ai_response_cache_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `contact_consents` ADD CONSTRAINT `contact_consents_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `org_quotas` ADD CONSTRAINT `org_quotas_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `organization_integrations` ADD CONSTRAINT `organization_integrations_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `organization_integrations` ADD CONSTRAINT `organization_integrations_updated_by_user_id_users_id_fk` FOREIGN KEY (`updated_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `usage_ledger` ADD CONSTRAINT `usage_ledger_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `usage_ledger` ADD CONSTRAINT `usage_ledger_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `user_invites` ADD CONSTRAINT `user_invites_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `user_invites` ADD CONSTRAINT `user_invites_branch_id_branches_id_fk` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `user_invites` ADD CONSTRAINT `user_invites_invited_by_user_id_users_id_fk` FOREIGN KEY (`invited_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `ai_cache_expires_idx` ON `ai_response_cache` (`expires_at`);--> statement-breakpoint
CREATE INDEX `contact_consents_org_email_idx` ON `contact_consents` (`organization_id`,`email`);--> statement-breakpoint
CREATE INDEX `contact_consents_org_phone_idx` ON `contact_consents` (`organization_id`,`phone_e164`);--> statement-breakpoint
CREATE INDEX `usage_ledger_org_created_idx` ON `usage_ledger` (`organization_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `usage_ledger_user_created_idx` ON `usage_ledger` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `user_invites_org_email_idx` ON `user_invites` (`organization_id`,`email`);