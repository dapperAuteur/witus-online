CREATE TABLE "operator_task_note" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"task_key" text NOT NULL,
	"app" text NOT NULL,
	"app_name" text NOT NULL,
	"task_number" text,
	"task_title" text NOT NULL,
	"repo_path" text NOT NULL,
	"task_file" text,
	"kind" text NOT NULL,
	"body" text NOT NULL,
	"author" text NOT NULL,
	"reply_to" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"seen_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX "operator_task_note_task_key_idx" ON "operator_task_note" USING btree ("task_key");--> statement-breakpoint
CREATE INDEX "operator_task_note_created_idx" ON "operator_task_note" USING btree ("created_at");