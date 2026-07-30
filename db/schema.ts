import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

export const projects = sqliteTable("projects", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().default("demo-user"),
  name: text("name").notNull(),
  category: text("category").notNull(),
  status: text("status").notNull().default("draft"),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const referenceVideos = sqliteTable("reference_videos", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  fileKey: text("file_key").notNull(),
  duration: real("duration").notNull(),
  width: integer("width").notNull(),
  height: integer("height").notNull(),
  fps: real("fps").notNull(),
  aspectRatio: text("aspect_ratio").notNull(),
  audioEnabled: integer("audio_enabled", { mode: "boolean" }).notNull().default(true),
  thumbnailKey: text("thumbnail_key"),
  analysisStatus: text("analysis_status").notNull().default("queued"),
});

export const shots = sqliteTable("shots", {
  id: text("id").primaryKey(),
  videoId: text("video_id").notNull().references(() => referenceVideos.id, { onDelete: "cascade" }),
  shotIndex: integer("shot_index").notNull(),
  startTime: real("start_time").notNull(),
  endTime: real("end_time").notNull(),
  duration: real("duration").notNull(),
  analysisJson: text("analysis_json").notNull().default("{}"),
  confidence: real("confidence").notNull().default(0),
  locked: integer("locked", { mode: "boolean" }).notNull().default(false),
});

export const styleDna = sqliteTable("style_dna", {
  projectId: text("project_id").primaryKey().references(() => projects.id, { onDelete: "cascade" }),
  dnaJson: text("dna_json").notNull(),
  confidence: real("confidence").notNull(),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const promptVersions = sqliteTable("prompt_versions", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  globalPrompt: text("global_prompt").notNull(),
  shotPromptsJson: text("shot_prompts_json").notNull(),
  negativePrompt: text("negative_prompt").notNull(),
  language: text("language").notNull().default("zh-CN"),
  version: integer("version").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const generationTasks = sqliteTable("generation_tasks", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  model: text("model").notNull().default("motiondna-mock"),
  status: text("status").notNull().default("queued"),
  progress: integer("progress").notNull().default(0),
  promptVersionId: text("prompt_version_id"),
  outputKey: text("output_key"),
  errorMessage: text("error_message"),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  completedAt: text("completed_at"),
});
