CREATE TABLE "status_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"stamp" text NOT NULL,
	"slot" text NOT NULL,
	"subject" text NOT NULL,
	"summary_html" text NOT NULL,
	"summary_text" text NOT NULL,
	"pdf_name" text,
	"pdf_bytes" integer,
	"epub_name" text,
	"epub_bytes" integer,
	"email_sent" boolean DEFAULT false NOT NULL,
	"email_detail" text,
	"kindle_sent" boolean DEFAULT false NOT NULL,
	"kindle_detail" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "status_reports_created_idx" ON "status_reports" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "status_reports_stamp_idx" ON "status_reports" USING btree ("stamp");