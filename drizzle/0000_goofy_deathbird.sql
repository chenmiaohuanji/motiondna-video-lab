CREATE TABLE `generation_tasks` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`model` text DEFAULT 'motiondna-mock' NOT NULL,
	`status` text DEFAULT 'queued' NOT NULL,
	`progress` integer DEFAULT 0 NOT NULL,
	`prompt_version_id` text,
	`output_key` text,
	`error_message` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`completed_at` text,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `projects` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text DEFAULT 'demo-user' NOT NULL,
	`name` text NOT NULL,
	`category` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE `prompt_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`global_prompt` text NOT NULL,
	`shot_prompts_json` text NOT NULL,
	`negative_prompt` text NOT NULL,
	`language` text DEFAULT 'zh-CN' NOT NULL,
	`version` integer NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `reference_videos` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`file_key` text NOT NULL,
	`duration` real NOT NULL,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`fps` real NOT NULL,
	`aspect_ratio` text NOT NULL,
	`audio_enabled` integer DEFAULT true NOT NULL,
	`thumbnail_key` text,
	`analysis_status` text DEFAULT 'queued' NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `shots` (
	`id` text PRIMARY KEY NOT NULL,
	`video_id` text NOT NULL,
	`shot_index` integer NOT NULL,
	`start_time` real NOT NULL,
	`end_time` real NOT NULL,
	`duration` real NOT NULL,
	`analysis_json` text DEFAULT '{}' NOT NULL,
	`confidence` real DEFAULT 0 NOT NULL,
	`locked` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`video_id`) REFERENCES `reference_videos`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `style_dna` (
	`project_id` text PRIMARY KEY NOT NULL,
	`dna_json` text NOT NULL,
	`confidence` real NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
