CREATE TABLE `campaigns` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned NOT NULL,
	`created_by_user_id` bigint unsigned,
	`name` varchar(180) NOT NULL,
	`channel` varchar(48) NOT NULL DEFAULT 'email',
	`icp_name` varchar(160),
	`status` varchar(48) NOT NULL DEFAULT 'Active',
	`contacted_count` int unsigned NOT NULL DEFAULT 0,
	`response_rate` varchar(24) NOT NULL DEFAULT '0%',
	`config` json,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `campaigns_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `contact_list_items` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`list_id` bigint unsigned NOT NULL,
	`contact_id` bigint unsigned NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `contact_list_items_id` PRIMARY KEY(`id`),
	CONSTRAINT `contact_list_items_uq` UNIQUE(`list_id`,`contact_id`)
);
--> statement-breakpoint
CREATE TABLE `contact_lists` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned NOT NULL,
	`name` varchar(160) NOT NULL,
	`description` text,
	`created_by_user_id` bigint unsigned,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `contact_lists_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `contacts` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned NOT NULL,
	`branch_id` bigint unsigned,
	`assigned_user_id` bigint unsigned,
	`contact_type` enum('lead','patient','both') NOT NULL DEFAULT 'lead',
	`first_name` varchar(120) NOT NULL DEFAULT '',
	`last_name` varchar(120) NOT NULL DEFAULT '',
	`name_original` varchar(240),
	`name_english` varchar(240),
	`name_source` varchar(48) NOT NULL DEFAULT 'import',
	`name_locked` boolean NOT NULL DEFAULT false,
	`email` varchar(255),
	`phone` varchar(40),
	`phone_e164` varchar(32),
	`whatsapp` varchar(40),
	`company` varchar(200),
	`designation` varchar(160),
	`website` varchar(255),
	`industry` varchar(120),
	`city` varchar(120),
	`country` varchar(100) DEFAULT 'India',
	`status` varchar(64) NOT NULL DEFAULT 'new',
	`pipeline_stage` varchar(80) NOT NULL DEFAULT 'Lead In',
	`deal_value` decimal(12,2) NOT NULL DEFAULT '0.00',
	`source` varchar(80),
	`concern` varchar(200),
	`campaign_id` bigint unsigned,
	`campaign_name` varchar(160),
	`do_not_call` boolean NOT NULL DEFAULT false,
	`brand_audit_report` text,
	`audit_share_token` varchar(96),
	`notes` text,
	`last_ai_call_status` varchar(64),
	`last_ai_call_at` timestamp,
	`last_ai_call_request_id` varchar(128),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `contacts_id` PRIMARY KEY(`id`),
	CONSTRAINT `contacts_audit_share_token_uq` UNIQUE(`audit_share_token`)
);
--> statement-breakpoint
CREATE TABLE `icps` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned NOT NULL,
	`created_by_user_id` bigint unsigned,
	`name` varchar(160) NOT NULL,
	`company_size` varchar(80),
	`roles` json,
	`industries` json,
	`markets` json,
	`filters` json,
	`active` boolean NOT NULL DEFAULT true,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `icps_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `outreach_emails` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned NOT NULL,
	`contact_id` bigint unsigned,
	`user_id` bigint unsigned,
	`recipient_email` varchar(255),
	`to_name` varchar(160),
	`company` varchar(160),
	`subject` varchar(512) NOT NULL,
	`body` text NOT NULL,
	`status` varchar(48) NOT NULL DEFAULT 'draft',
	`message_id` varchar(255),
	`sent_at` timestamp,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `outreach_emails_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `proposals` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned NOT NULL,
	`contact_id` bigint unsigned NOT NULL,
	`title` varchar(255) NOT NULL,
	`investment` int unsigned NOT NULL DEFAULT 0,
	`roi_estimate` int unsigned NOT NULL DEFAULT 0,
	`services` json,
	`body` text,
	`status` varchar(48) NOT NULL DEFAULT 'Draft',
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `proposals_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `touchpoints` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned NOT NULL,
	`contact_id` bigint unsigned NOT NULL,
	`user_id` bigint unsigned,
	`channel` varchar(64) NOT NULL,
	`subject` varchar(512),
	`body` text,
	`status` varchar(48) NOT NULL DEFAULT 'Sent',
	`sent_at` timestamp NOT NULL DEFAULT (now()),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `touchpoints_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `appointments` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned NOT NULL,
	`branch_id` bigint unsigned,
	`contact_id` bigint unsigned,
	`patient_name` varchar(240) NOT NULL,
	`patient_name_original` varchar(240),
	`patient_name_english` varchar(240),
	`patient_name_source` varchar(48) DEFAULT 'import',
	`phone` varchar(40),
	`email` varchar(255),
	`treatment` varchar(200),
	`branch_name` varchar(120),
	`provider` varchar(160),
	`concern` varchar(240),
	`source` varchar(80),
	`call_id` bigint unsigned,
	`external_uri` varchar(255),
	`cal_uid` varchar(128),
	`booking_metadata` json,
	`booking_created_at` timestamp,
	`starts_at` timestamp NOT NULL,
	`duration_min` int unsigned NOT NULL DEFAULT 45,
	`status` varchar(48) NOT NULL DEFAULT 'booked',
	`notes` text,
	`amount` decimal(12,2) NOT NULL DEFAULT '0.00',
	`reminder_sent_at` timestamp,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `appointments_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `clinic_notes` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned NOT NULL,
	`contact_id` bigint unsigned NOT NULL,
	`author_user_id` bigint unsigned,
	`kind` varchar(48) NOT NULL DEFAULT 'note',
	`title` varchar(240),
	`body` text,
	`meta` json,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `clinic_notes_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `clinic_packages` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned NOT NULL,
	`contact_id` bigint unsigned NOT NULL,
	`name` varchar(200) NOT NULL,
	`total_sessions` int unsigned NOT NULL DEFAULT 1,
	`used_sessions` int unsigned NOT NULL DEFAULT 0,
	`amount` decimal(12,2) NOT NULL DEFAULT '0.00',
	`paid_amount` decimal(12,2) NOT NULL DEFAULT '0.00',
	`status` varchar(32) NOT NULL DEFAULT 'active',
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `clinic_packages_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `clinic_playbooks` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned NOT NULL,
	`title` varchar(200) NOT NULL,
	`channel` varchar(48) NOT NULL DEFAULT 'call',
	`stage` varchar(80),
	`body` text,
	`active` boolean NOT NULL DEFAULT true,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `clinic_playbooks_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `clinic_review_sync_state` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned NOT NULL,
	`branch_code` varchar(80) NOT NULL,
	`place_id` varchar(160) NOT NULL,
	`data_id` varchar(160),
	`next_page_token` text,
	`completed` boolean NOT NULL DEFAULT false,
	`pages_fetched` int unsigned NOT NULL DEFAULT 0,
	`reviews_fetched` int unsigned NOT NULL DEFAULT 0,
	`total_reviews` int unsigned,
	`rating` decimal(3,2),
	`last_error` text,
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `clinic_review_sync_state_id` PRIMARY KEY(`id`),
	CONSTRAINT `clinic_review_sync_org_branch_uq` UNIQUE(`organization_id`,`branch_code`)
);
--> statement-breakpoint
CREATE TABLE `clinic_reviews` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned NOT NULL,
	`contact_id` bigint unsigned,
	`author` varchar(160),
	`rating` int unsigned NOT NULL DEFAULT 5,
	`channel` varchar(48) NOT NULL DEFAULT 'Google',
	`body` text,
	`status` varchar(32) NOT NULL DEFAULT 'new',
	`reply` text,
	`branch_name` varchar(120),
	`source_url` varchar(512),
	`external_id` varchar(191),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `clinic_reviews_id` PRIMARY KEY(`id`),
	CONSTRAINT `clinic_reviews_org_ext_uq` UNIQUE(`organization_id`,`external_id`)
);
--> statement-breakpoint
CREATE TABLE `clinic_settings` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned NOT NULL,
	`clinic_name` varchar(200),
	`tagline` varchar(512),
	`contact_info` text,
	`website` varchar(255),
	`phone` varchar(40),
	`branches_config` json,
	`treatments` json,
	`hours` json,
	`ai_notes` text,
	`consent_config` json,
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `clinic_settings_id` PRIMARY KEY(`id`),
	CONSTRAINT `clinic_settings_org_uq` UNIQUE(`organization_id`)
);
--> statement-breakpoint
CREATE TABLE `clinic_tasks` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned NOT NULL,
	`branch_id` bigint unsigned,
	`contact_id` bigint unsigned,
	`assigned_user_id` bigint unsigned,
	`title` varchar(255) NOT NULL,
	`detail` text,
	`priority` varchar(32) NOT NULL DEFAULT 'normal',
	`status` varchar(32) NOT NULL DEFAULT 'open',
	`due_at` timestamp,
	`href` varchar(255),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `clinic_tasks_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `clinic_visits` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned NOT NULL,
	`branch_id` bigint unsigned,
	`contact_id` bigint unsigned,
	`appointment_id` bigint unsigned,
	`patient_name` varchar(240),
	`phone` varchar(40),
	`branch_name` varchar(120),
	`provider` varchar(160),
	`visit_type` varchar(64) NOT NULL DEFAULT 'consultation',
	`visit_date` timestamp NOT NULL,
	`notes` text,
	`outcome` varchar(160),
	`next_steps` text,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `clinic_visits_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `email_replies` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned NOT NULL,
	`contact_id` bigint unsigned,
	`outreach_email_id` bigint unsigned,
	`from_email` varchar(255),
	`from_name` varchar(200),
	`subject` varchar(512),
	`body` text,
	`quoted_body` text,
	`message_id` varchar(191),
	`received_at` timestamp,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `email_replies_id` PRIMARY KEY(`id`),
	CONSTRAINT `email_replies_msg_id_uq` UNIQUE(`message_id`)
);
--> statement-breakpoint
CREATE TABLE `email_reply_state` (
	`organization_id` bigint unsigned NOT NULL,
	`last_polled_at` timestamp,
	CONSTRAINT `email_reply_state_organization_id` PRIMARY KEY(`organization_id`)
);
--> statement-breakpoint
CREATE TABLE `meta_comments` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned NOT NULL,
	`channel` enum('facebook','instagram') NOT NULL,
	`external_id` varchar(191) NOT NULL,
	`post_id` varchar(160),
	`post_url` varchar(512),
	`post_title` varchar(512),
	`media_type` varchar(64),
	`media_thumbnail` varchar(512),
	`sender_id` varchar(160),
	`sender_name` varchar(200),
	`sender_username` varchar(160),
	`sender_avatar` varchar(512),
	`text` text NOT NULL,
	`like_count` int unsigned NOT NULL DEFAULT 0,
	`reply_text` text,
	`replied_at` timestamp,
	`replies` json,
	`hidden` boolean NOT NULL DEFAULT false,
	`status` varchar(32) NOT NULL DEFAULT 'pending',
	`unread` boolean NOT NULL DEFAULT true,
	`parent_id` varchar(160),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `meta_comments_id` PRIMARY KEY(`id`),
	CONSTRAINT `meta_comments_org_ext_uq` UNIQUE(`organization_id`,`external_id`)
);
--> statement-breakpoint
CREATE TABLE `meta_conversations` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned NOT NULL,
	`contact_id` bigint unsigned,
	`channel` enum('facebook','instagram') NOT NULL,
	`external_id` varchar(160) NOT NULL,
	`sender_name` varchar(200),
	`sender_username` varchar(160),
	`sender_avatar` varchar(512),
	`unread_count` int unsigned NOT NULL DEFAULT 0,
	`last_message` text,
	`last_message_at` timestamp NOT NULL DEFAULT (now()),
	`labels` json,
	`assigned_to` varchar(160),
	`window_expires_at` timestamp,
	`ad_id` varchar(120),
	`status` varchar(32) NOT NULL DEFAULT 'active',
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `meta_conversations_id` PRIMARY KEY(`id`),
	CONSTRAINT `meta_conv_org_ch_ext_uq` UNIQUE(`organization_id`,`channel`,`external_id`)
);
--> statement-breakpoint
CREATE TABLE `meta_messages` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned NOT NULL,
	`conversation_id` bigint unsigned NOT NULL,
	`direction` enum('inbound','outbound') NOT NULL,
	`channel` enum('facebook','instagram') NOT NULL,
	`external_id` varchar(191),
	`content` text,
	`media_url` varchar(512),
	`attachments` json,
	`shared_post` json,
	`reactions` json,
	`status` varchar(32) NOT NULL DEFAULT 'sent',
	`error_message` text,
	`sent_at` timestamp NOT NULL DEFAULT (now()),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `meta_messages_id` PRIMARY KEY(`id`),
	CONSTRAINT `meta_msg_ext_uq` UNIQUE(`external_id`)
);
--> statement-breakpoint
CREATE TABLE `webhook_events` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned,
	`platform` varchar(48) NOT NULL,
	`event_type` varchar(80),
	`signature_verified` boolean NOT NULL DEFAULT false,
	`payload` json NOT NULL,
	`status` enum('pending','processed','failed','dead_letter') NOT NULL DEFAULT 'pending',
	`attempts` int unsigned NOT NULL DEFAULT 0,
	`last_error` text,
	`next_retry_at` timestamp,
	`processed_at` timestamp,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `webhook_events_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `whatsapp_conversations` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned NOT NULL,
	`contact_id` bigint unsigned,
	`phone` varchar(40),
	`wa_phone_number` varchar(40),
	`name_original` varchar(240),
	`name_english` varchar(240),
	`name_source` varchar(48) DEFAULT 'import',
	`status` varchar(48) NOT NULL DEFAULT 'Active',
	`state` varchar(48) NOT NULL DEFAULT 'all',
	`language` varchar(32) NOT NULL DEFAULT 'english',
	`unread_count` int unsigned NOT NULL DEFAULT 0,
	`last_message` text,
	`last_message_at` timestamp NOT NULL DEFAULT (now()),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `whatsapp_conversations_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `whatsapp_messages` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned NOT NULL,
	`conversation_id` bigint unsigned,
	`contact_id` bigint unsigned,
	`phone` varchar(40),
	`direction` varchar(24) NOT NULL DEFAULT 'outbound',
	`body` text,
	`template_name` varchar(160),
	`wa_message_id` varchar(191),
	`status` varchar(32) NOT NULL DEFAULT 'sent',
	`error_code` varchar(64),
	`error_message` text,
	`sent_at` timestamp NOT NULL DEFAULT (now()),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `whatsapp_messages_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `bulk_attempts` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned NOT NULL,
	`contact_row_id` bigint unsigned NOT NULL,
	`campaign_id` bigint unsigned NOT NULL,
	`attempt_no` int unsigned NOT NULL DEFAULT 1,
	`request_id` varchar(160),
	`interaction_id` varchar(160),
	`started_at` timestamp NOT NULL DEFAULT (now()),
	`ended_at` timestamp,
	`duration_sec` int unsigned,
	`call_status` varchar(48),
	`outcome` varchar(80),
	`summary` text,
	`sentiment` varchar(48),
	`recording_url` varchar(512),
	`transcript` json,
	`raw_json` json,
	`lead_name` varchar(240),
	`lead_name_original` varchar(240),
	`lead_name_english` varchar(240),
	`lead_name_source` varchar(48) DEFAULT 'call',
	CONSTRAINT `bulk_attempts_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `bulk_campaigns` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned NOT NULL,
	`created_by_user_id` bigint unsigned,
	`name` varchar(200) NOT NULL,
	`enabled` boolean NOT NULL DEFAULT false,
	`status` varchar(48) NOT NULL DEFAULT 'draft',
	`max_attempts` int unsigned NOT NULL DEFAULT 2,
	`retry_delay_min` int unsigned NOT NULL DEFAULT 30,
	`gap_seconds` int unsigned NOT NULL DEFAULT 20,
	`total` int unsigned NOT NULL DEFAULT 0,
	`sarvam_campaign_id` varchar(160),
	`sarvam_settings` json,
	`error_message` text,
	`started_at` timestamp,
	`finished_at` timestamp,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `bulk_campaigns_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `bulk_contacts` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned NOT NULL,
	`campaign_id` bigint unsigned NOT NULL,
	`contact_id` bigint unsigned,
	`name` varchar(240),
	`name_original` varchar(240),
	`name_english` varchar(240),
	`name_source` varchar(48) DEFAULT 'import',
	`company` varchar(200),
	`phone_e164` varchar(32),
	`phone10` varchar(16),
	`email` varchar(255),
	`extra_json` json,
	`status` varchar(48) NOT NULL DEFAULT 'pending',
	`attempts` int unsigned NOT NULL DEFAULT 0,
	`last_attempt_at` timestamp,
	`next_attempt_at` timestamp,
	`last_request_id` varchar(160),
	`booked_datetime_text` varchar(160),
	`last_summary` text,
	`last_sentiment` varchar(48),
	`recording_url` varchar(512),
	`transcript` json,
	CONSTRAINT `bulk_contacts_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `calls` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned NOT NULL,
	`branch_id` bigint unsigned,
	`contact_id` bigint unsigned,
	`user_id` bigint unsigned,
	`provider` varchar(32) NOT NULL DEFAULT 'plivo',
	`direction` varchar(24) NOT NULL DEFAULT 'outbound',
	`conversation_id` varchar(160),
	`call_sid` varchar(160),
	`from_phone` varchar(40),
	`to_phone` varchar(40),
	`lead_name` varchar(240),
	`lead_name_original` varchar(240),
	`lead_name_english` varchar(240),
	`lead_name_source` varchar(48) DEFAULT 'call',
	`company_name` varchar(200),
	`agent_name` varchar(120),
	`booking_type` varchar(64) DEFAULT 'clinic_consultation',
	`status` varchar(48) NOT NULL DEFAULT 'in-progress',
	`outcome` varchar(80),
	`sentiment` varchar(48),
	`started_at` timestamp NOT NULL DEFAULT (now()),
	`duration_secs` int unsigned NOT NULL DEFAULT 0,
	`recording_url` varchar(512),
	`transcript_summary` text,
	`transcript` json,
	`transcription_status` varchar(32) DEFAULT 'pending',
	`transcription_error` text,
	`call_rate` decimal(10,4),
	`call_cost` decimal(10,4),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `calls_id` PRIMARY KEY(`id`),
	CONSTRAINT `calls_conv_id_uq` UNIQUE(`conversation_id`)
);
--> statement-breakpoint
CREATE TABLE `agent_activity` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned NOT NULL,
	`agent_key` varchar(64) NOT NULL,
	`event` varchar(120) NOT NULL,
	`details` json,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `agent_activity_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `agent_settings` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned NOT NULL,
	`agent_key` varchar(64) NOT NULL,
	`config` json NOT NULL,
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `agent_settings_id` PRIMARY KEY(`id`),
	CONSTRAINT `agent_settings_org_key_uq` UNIQUE(`organization_id`,`agent_key`)
);
--> statement-breakpoint
CREATE TABLE `automation_runs` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned NOT NULL,
	`automation_id` bigint unsigned NOT NULL,
	`trigger` varchar(80) NOT NULL,
	`entity_type` varchar(64),
	`entity_id` bigint unsigned,
	`context` json,
	`step_index` int unsigned NOT NULL DEFAULT 0,
	`run_after` timestamp,
	`status` varchar(32) NOT NULL DEFAULT 'running',
	`log` json,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `automation_runs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `automations` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned NOT NULL,
	`name` varchar(180) NOT NULL,
	`trigger` varchar(80) NOT NULL,
	`description` text,
	`active` boolean NOT NULL DEFAULT false,
	`runs` int unsigned NOT NULL DEFAULT 0,
	`conversions` int unsigned NOT NULL DEFAULT 0,
	`steps` json,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `automations_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `sales_brain_chats` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned NOT NULL,
	`contact_id` bigint unsigned NOT NULL,
	`role` enum('user','assistant') NOT NULL,
	`content` text NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `sales_brain_chats_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `visibility_audit_ai_questions` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned NOT NULL,
	`question` varchar(191) NOT NULL,
	`branch_name` varchar(100),
	CONSTRAINT `visibility_audit_ai_questions_id` PRIMARY KEY(`id`),
	CONSTRAINT `vis_ai_q_org_q_uq` UNIQUE(`organization_id`,`question`)
);
--> statement-breakpoint
CREATE TABLE `visibility_audit_ai_results` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned NOT NULL,
	`question_id` bigint unsigned NOT NULL,
	`engine` varchar(48) NOT NULL,
	`answered` boolean NOT NULL DEFAULT true,
	`mentioned` boolean NOT NULL DEFAULT false,
	`position` int,
	`snippet` text,
	`competitors` json,
	`citations` json,
	`checked_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `visibility_audit_ai_results_id` PRIMARY KEY(`id`),
	CONSTRAINT `vis_ai_res_q_engine_uq` UNIQUE(`question_id`,`engine`)
);
--> statement-breakpoint
CREATE TABLE `visibility_audit_keywords` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned NOT NULL,
	`keyword` varchar(191) NOT NULL,
	`category` varchar(80) NOT NULL,
	`target_city` varchar(100) NOT NULL DEFAULT 'Vadodara',
	`branch_name` varchar(100) NOT NULL DEFAULT 'Alkapuri',
	`current_rank` int,
	`previous_rank` int,
	`rank_change` int NOT NULL DEFAULT 0,
	`maps_rank` int,
	`organic_rank` int,
	`maps_rank_prev` int,
	`organic_rank_prev` int,
	`ranked_url` varchar(512),
	`matched_name` varchar(255),
	`matched_address` varchar(512),
	`branch_exact` boolean,
	`rating` decimal(3,1),
	`reviews` int unsigned,
	`source` varchar(48),
	`last_error` text,
	`serp_features` json,
	`top_results` json,
	`history` json,
	`ai_overview_rank` int,
	`ai_overview_mentioned` boolean NOT NULL DEFAULT false,
	`ai_overview_data` json,
	`last_checked_at` timestamp,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `visibility_audit_keywords_id` PRIMARY KEY(`id`),
	CONSTRAINT `vis_keywords_org_kw_uq` UNIQUE(`organization_id`,`keyword`)
);
--> statement-breakpoint
CREATE TABLE `visibility_audit_summary` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned NOT NULL,
	`open_fixes` json,
	`last_audit_at` timestamp,
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `visibility_audit_summary_id` PRIMARY KEY(`id`),
	CONSTRAINT `vis_summary_org_uq` UNIQUE(`organization_id`)
);
--> statement-breakpoint
CREATE TABLE `worker_jobs` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`organization_id` bigint unsigned,
	`queue` varchar(64) NOT NULL DEFAULT 'default',
	`job_type` varchar(80) NOT NULL,
	`payload` json NOT NULL,
	`status` enum('pending','processing','completed','failed') NOT NULL DEFAULT 'pending',
	`attempts` int unsigned NOT NULL DEFAULT 0,
	`max_attempts` int unsigned NOT NULL DEFAULT 3,
	`run_at` timestamp NOT NULL DEFAULT (now()),
	`locked_at` timestamp,
	`last_error` text,
	`completed_at` timestamp,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `worker_jobs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `campaigns` ADD CONSTRAINT `campaigns_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `campaigns` ADD CONSTRAINT `campaigns_created_by_user_id_users_id_fk` FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `contact_list_items` ADD CONSTRAINT `contact_list_items_list_id_contact_lists_id_fk` FOREIGN KEY (`list_id`) REFERENCES `contact_lists`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `contact_list_items` ADD CONSTRAINT `contact_list_items_contact_id_contacts_id_fk` FOREIGN KEY (`contact_id`) REFERENCES `contacts`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `contact_lists` ADD CONSTRAINT `contact_lists_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `contact_lists` ADD CONSTRAINT `contact_lists_created_by_user_id_users_id_fk` FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `contacts` ADD CONSTRAINT `contacts_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `contacts` ADD CONSTRAINT `contacts_branch_id_branches_id_fk` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `contacts` ADD CONSTRAINT `contacts_assigned_user_id_users_id_fk` FOREIGN KEY (`assigned_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `icps` ADD CONSTRAINT `icps_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `icps` ADD CONSTRAINT `icps_created_by_user_id_users_id_fk` FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `outreach_emails` ADD CONSTRAINT `outreach_emails_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `outreach_emails` ADD CONSTRAINT `outreach_emails_contact_id_contacts_id_fk` FOREIGN KEY (`contact_id`) REFERENCES `contacts`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `outreach_emails` ADD CONSTRAINT `outreach_emails_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `proposals` ADD CONSTRAINT `proposals_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `proposals` ADD CONSTRAINT `proposals_contact_id_contacts_id_fk` FOREIGN KEY (`contact_id`) REFERENCES `contacts`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `touchpoints` ADD CONSTRAINT `touchpoints_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `touchpoints` ADD CONSTRAINT `touchpoints_contact_id_contacts_id_fk` FOREIGN KEY (`contact_id`) REFERENCES `contacts`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `touchpoints` ADD CONSTRAINT `touchpoints_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `appointments` ADD CONSTRAINT `appointments_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `appointments` ADD CONSTRAINT `appointments_branch_id_branches_id_fk` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `appointments` ADD CONSTRAINT `appointments_contact_id_contacts_id_fk` FOREIGN KEY (`contact_id`) REFERENCES `contacts`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `clinic_notes` ADD CONSTRAINT `clinic_notes_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `clinic_notes` ADD CONSTRAINT `clinic_notes_contact_id_contacts_id_fk` FOREIGN KEY (`contact_id`) REFERENCES `contacts`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `clinic_notes` ADD CONSTRAINT `clinic_notes_author_user_id_users_id_fk` FOREIGN KEY (`author_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `clinic_packages` ADD CONSTRAINT `clinic_packages_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `clinic_packages` ADD CONSTRAINT `clinic_packages_contact_id_contacts_id_fk` FOREIGN KEY (`contact_id`) REFERENCES `contacts`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `clinic_playbooks` ADD CONSTRAINT `clinic_playbooks_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `clinic_review_sync_state` ADD CONSTRAINT `clinic_review_sync_state_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `clinic_reviews` ADD CONSTRAINT `clinic_reviews_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `clinic_reviews` ADD CONSTRAINT `clinic_reviews_contact_id_contacts_id_fk` FOREIGN KEY (`contact_id`) REFERENCES `contacts`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `clinic_settings` ADD CONSTRAINT `clinic_settings_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `clinic_tasks` ADD CONSTRAINT `clinic_tasks_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `clinic_tasks` ADD CONSTRAINT `clinic_tasks_branch_id_branches_id_fk` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `clinic_tasks` ADD CONSTRAINT `clinic_tasks_contact_id_contacts_id_fk` FOREIGN KEY (`contact_id`) REFERENCES `contacts`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `clinic_tasks` ADD CONSTRAINT `clinic_tasks_assigned_user_id_users_id_fk` FOREIGN KEY (`assigned_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `clinic_visits` ADD CONSTRAINT `clinic_visits_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `clinic_visits` ADD CONSTRAINT `clinic_visits_branch_id_branches_id_fk` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `clinic_visits` ADD CONSTRAINT `clinic_visits_contact_id_contacts_id_fk` FOREIGN KEY (`contact_id`) REFERENCES `contacts`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `clinic_visits` ADD CONSTRAINT `clinic_visits_appointment_id_appointments_id_fk` FOREIGN KEY (`appointment_id`) REFERENCES `appointments`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `email_replies` ADD CONSTRAINT `email_replies_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `email_replies` ADD CONSTRAINT `email_replies_contact_id_contacts_id_fk` FOREIGN KEY (`contact_id`) REFERENCES `contacts`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `email_replies` ADD CONSTRAINT `email_replies_outreach_email_id_outreach_emails_id_fk` FOREIGN KEY (`outreach_email_id`) REFERENCES `outreach_emails`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `email_reply_state` ADD CONSTRAINT `email_reply_state_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `meta_comments` ADD CONSTRAINT `meta_comments_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `meta_conversations` ADD CONSTRAINT `meta_conversations_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `meta_conversations` ADD CONSTRAINT `meta_conversations_contact_id_contacts_id_fk` FOREIGN KEY (`contact_id`) REFERENCES `contacts`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `meta_messages` ADD CONSTRAINT `meta_messages_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `meta_messages` ADD CONSTRAINT `meta_messages_conversation_id_meta_conversations_id_fk` FOREIGN KEY (`conversation_id`) REFERENCES `meta_conversations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `webhook_events` ADD CONSTRAINT `webhook_events_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `whatsapp_conversations` ADD CONSTRAINT `whatsapp_conversations_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `whatsapp_conversations` ADD CONSTRAINT `whatsapp_conversations_contact_id_contacts_id_fk` FOREIGN KEY (`contact_id`) REFERENCES `contacts`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `whatsapp_messages` ADD CONSTRAINT `whatsapp_messages_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `whatsapp_messages` ADD CONSTRAINT `whatsapp_messages_conversation_id_whatsapp_conversations_id_fk` FOREIGN KEY (`conversation_id`) REFERENCES `whatsapp_conversations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `whatsapp_messages` ADD CONSTRAINT `whatsapp_messages_contact_id_contacts_id_fk` FOREIGN KEY (`contact_id`) REFERENCES `contacts`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `bulk_attempts` ADD CONSTRAINT `bulk_attempts_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `bulk_attempts` ADD CONSTRAINT `bulk_attempts_contact_row_id_bulk_contacts_id_fk` FOREIGN KEY (`contact_row_id`) REFERENCES `bulk_contacts`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `bulk_attempts` ADD CONSTRAINT `bulk_attempts_campaign_id_bulk_campaigns_id_fk` FOREIGN KEY (`campaign_id`) REFERENCES `bulk_campaigns`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `bulk_campaigns` ADD CONSTRAINT `bulk_campaigns_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `bulk_campaigns` ADD CONSTRAINT `bulk_campaigns_created_by_user_id_users_id_fk` FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `bulk_contacts` ADD CONSTRAINT `bulk_contacts_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `bulk_contacts` ADD CONSTRAINT `bulk_contacts_campaign_id_bulk_campaigns_id_fk` FOREIGN KEY (`campaign_id`) REFERENCES `bulk_campaigns`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `bulk_contacts` ADD CONSTRAINT `bulk_contacts_contact_id_contacts_id_fk` FOREIGN KEY (`contact_id`) REFERENCES `contacts`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `calls` ADD CONSTRAINT `calls_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `calls` ADD CONSTRAINT `calls_branch_id_branches_id_fk` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `calls` ADD CONSTRAINT `calls_contact_id_contacts_id_fk` FOREIGN KEY (`contact_id`) REFERENCES `contacts`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `calls` ADD CONSTRAINT `calls_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `agent_activity` ADD CONSTRAINT `agent_activity_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `agent_settings` ADD CONSTRAINT `agent_settings_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `automation_runs` ADD CONSTRAINT `automation_runs_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `automation_runs` ADD CONSTRAINT `automation_runs_automation_id_automations_id_fk` FOREIGN KEY (`automation_id`) REFERENCES `automations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `automations` ADD CONSTRAINT `automations_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sales_brain_chats` ADD CONSTRAINT `sales_brain_chats_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sales_brain_chats` ADD CONSTRAINT `sales_brain_chats_contact_id_contacts_id_fk` FOREIGN KEY (`contact_id`) REFERENCES `contacts`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `visibility_audit_ai_questions` ADD CONSTRAINT `fk_vis_ai_q_org` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `visibility_audit_ai_results` ADD CONSTRAINT `fk_vis_ai_res_org` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `visibility_audit_ai_results` ADD CONSTRAINT `fk_vis_ai_res_q` FOREIGN KEY (`question_id`) REFERENCES `visibility_audit_ai_questions`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `visibility_audit_keywords` ADD CONSTRAINT `visibility_audit_keywords_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `visibility_audit_summary` ADD CONSTRAINT `visibility_audit_summary_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `worker_jobs` ADD CONSTRAINT `worker_jobs_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `campaigns_org_idx` ON `campaigns` (`organization_id`);--> statement-breakpoint
CREATE INDEX `contact_lists_org_idx` ON `contact_lists` (`organization_id`);--> statement-breakpoint
CREATE INDEX `contacts_org_branch_idx` ON `contacts` (`organization_id`,`branch_id`);--> statement-breakpoint
CREATE INDEX `contacts_org_phone_idx` ON `contacts` (`organization_id`,`phone_e164`);--> statement-breakpoint
CREATE INDEX `contacts_org_email_idx` ON `contacts` (`organization_id`,`email`);--> statement-breakpoint
CREATE INDEX `contacts_org_stage_idx` ON `contacts` (`organization_id`,`pipeline_stage`);--> statement-breakpoint
CREATE INDEX `icps_org_idx` ON `icps` (`organization_id`);--> statement-breakpoint
CREATE INDEX `outreach_emails_org_status_idx` ON `outreach_emails` (`organization_id`,`status`);--> statement-breakpoint
CREATE INDEX `outreach_emails_contact_idx` ON `outreach_emails` (`contact_id`);--> statement-breakpoint
CREATE INDEX `proposals_org_contact_idx` ON `proposals` (`organization_id`,`contact_id`);--> statement-breakpoint
CREATE INDEX `touchpoints_org_contact_idx` ON `touchpoints` (`organization_id`,`contact_id`);--> statement-breakpoint
CREATE INDEX `appointments_org_starts_idx` ON `appointments` (`organization_id`,`starts_at`);--> statement-breakpoint
CREATE INDEX `appointments_org_contact_idx` ON `appointments` (`organization_id`,`contact_id`);--> statement-breakpoint
CREATE INDEX `appointments_cal_uid_idx` ON `appointments` (`cal_uid`);--> statement-breakpoint
CREATE INDEX `appointments_ext_uri_idx` ON `appointments` (`external_uri`);--> statement-breakpoint
CREATE INDEX `clinic_notes_org_contact_idx` ON `clinic_notes` (`organization_id`,`contact_id`);--> statement-breakpoint
CREATE INDEX `clinic_packages_org_contact_idx` ON `clinic_packages` (`organization_id`,`contact_id`);--> statement-breakpoint
CREATE INDEX `clinic_playbooks_org_active_idx` ON `clinic_playbooks` (`organization_id`,`active`);--> statement-breakpoint
CREATE INDEX `clinic_reviews_org_idx` ON `clinic_reviews` (`organization_id`);--> statement-breakpoint
CREATE INDEX `clinic_tasks_org_status_idx` ON `clinic_tasks` (`organization_id`,`status`);--> statement-breakpoint
CREATE INDEX `clinic_visits_org_date_idx` ON `clinic_visits` (`organization_id`,`visit_date`);--> statement-breakpoint
CREATE INDEX `clinic_visits_contact_idx` ON `clinic_visits` (`contact_id`);--> statement-breakpoint
CREATE INDEX `email_replies_org_idx` ON `email_replies` (`organization_id`,`received_at`);--> statement-breakpoint
CREATE INDEX `meta_comments_org_created_idx` ON `meta_comments` (`organization_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `meta_conv_org_last_msg_idx` ON `meta_conversations` (`organization_id`,`last_message_at`);--> statement-breakpoint
CREATE INDEX `meta_msg_conv_sent_idx` ON `meta_messages` (`conversation_id`,`sent_at`);--> statement-breakpoint
CREATE INDEX `webhook_events_status_retry_idx` ON `webhook_events` (`status`,`next_retry_at`);--> statement-breakpoint
CREATE INDEX `webhook_events_platform_created_idx` ON `webhook_events` (`platform`,`created_at`);--> statement-breakpoint
CREATE INDEX `wa_conv_org_phone_idx` ON `whatsapp_conversations` (`organization_id`,`phone`);--> statement-breakpoint
CREATE INDEX `wa_conv_org_last_msg_idx` ON `whatsapp_conversations` (`organization_id`,`last_message_at`);--> statement-breakpoint
CREATE INDEX `wa_msg_conv_sent_idx` ON `whatsapp_messages` (`conversation_id`,`sent_at`);--> statement-breakpoint
CREATE INDEX `wa_msg_wa_id_idx` ON `whatsapp_messages` (`wa_message_id`);--> statement-breakpoint
CREATE INDEX `bulk_attempts_campaign_idx` ON `bulk_attempts` (`campaign_id`);--> statement-breakpoint
CREATE INDEX `bulk_attempts_req_idx` ON `bulk_attempts` (`request_id`);--> statement-breakpoint
CREATE INDEX `bulk_campaigns_org_status_idx` ON `bulk_campaigns` (`organization_id`,`status`);--> statement-breakpoint
CREATE INDEX `bulk_contacts_campaign_status_idx` ON `bulk_contacts` (`campaign_id`,`status`);--> statement-breakpoint
CREATE INDEX `bulk_contacts_org_phone10_idx` ON `bulk_contacts` (`organization_id`,`phone10`);--> statement-breakpoint
CREATE INDEX `calls_org_started_idx` ON `calls` (`organization_id`,`started_at`);--> statement-breakpoint
CREATE INDEX `calls_org_to_phone_idx` ON `calls` (`organization_id`,`to_phone`);--> statement-breakpoint
CREATE INDEX `agent_activity_org_created_idx` ON `agent_activity` (`organization_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `automation_runs_status_due_idx` ON `automation_runs` (`status`,`run_after`);--> statement-breakpoint
CREATE INDEX `automations_org_idx` ON `automations` (`organization_id`);--> statement-breakpoint
CREATE INDEX `sales_brain_contact_idx` ON `sales_brain_chats` (`contact_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `vis_keywords_org_idx` ON `visibility_audit_keywords` (`organization_id`);--> statement-breakpoint
CREATE INDEX `worker_jobs_poll_idx` ON `worker_jobs` (`queue`,`status`,`run_at`);--> statement-breakpoint
CREATE INDEX `worker_jobs_org_idx` ON `worker_jobs` (`organization_id`,`created_at`);