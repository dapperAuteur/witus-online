import { pgTable, pgEnum, text, timestamp, primaryKey, integer, bigint, uuid, unique, boolean, numeric, jsonb, index } from "drizzle-orm/pg-core";
import type { AdapterAccount } from "next-auth/adapters";

/** NextAuth tables. Standard @auth/drizzle-adapter shape. Mirrors witus-inbox. */
export const users = pgTable("user", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  name: text("name"),
  email: text("email").notNull().unique(),
  emailVerified: timestamp("emailVerified", { mode: "date", withTimezone: true }),
  image: text("image"),
});

export const accounts = pgTable(
  "account",
  {
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").$type<AdapterAccount["type"]>().notNull(),
    provider: text("provider").notNull(),
    providerAccountId: text("providerAccountId").notNull(),
    refresh_token: text("refresh_token"),
    access_token: text("access_token"),
    expires_at: integer("expires_at"),
    token_type: text("token_type"),
    scope: text("scope"),
    id_token: text("id_token"),
    session_state: text("session_state"),
  },
  (account) => [
    primaryKey({ columns: [account.provider, account.providerAccountId] }),
  ]
);

export const sessions = pgTable("session", {
  sessionToken: text("sessionToken").primaryKey(),
  userId: text("userId")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expires: timestamp("expires", { mode: "date", withTimezone: true }).notNull(),
});

export const verificationTokens = pgTable(
  "verificationToken",
  {
    identifier: text("identifier").notNull(),
    token: text("token").notNull(),
    expires: timestamp("expires", { mode: "date", withTimezone: true }).notNull(),
  },
  (vt) => [primaryKey({ columns: [vt.identifier, vt.token] })]
);

export const podcastShow = pgEnum("podcast_show", ["wfc", "aamsaz"]);

export const episodeStatus = pgEnum("episode_status", ["draft", "published"]);

export const episodes = pgTable(
  "episode",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    show: podcastShow("show").notNull(),
    // Nullable: Disctopia's <itunes:episode> isn't unique across sub-series
    // within one podcast (BVC, NASM, All-the-Spoilers all number from 1).
    // Manually-created episodes still set a number via the create form.
    episodeNumber: integer("episode_number"),
    title: text("title").notNull(),
    showNotes: text("show_notes").notNull(),
    showNotesExcerpt: text("show_notes_excerpt").notNull(),
    artworkUrl: text("artwork_url").notNull(),
    disctopiaUrl: text("disctopia_url").notNull(),
    status: episodeStatus("status").notNull().default("draft"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    // Set by the RSS importer; null for manually-created episodes. Unique
    // across all rows when not null — RSS <guid> is the only reliable
    // per-episode identifier from Disctopia.
    disctopiaGuid: text("disctopia_guid"),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique("episode_disctopia_guid_unique").on(t.disctopiaGuid),
  ]
);

// Invitations gate sign-in. Auth flow: signIn callback allows session.user.email
// when it === ADMIN_EMAIL OR when an active (non-revoked, non-expired)
// invitation matches. acceptedAt is stamped on first successful sign-in so the
// admin UI can distinguish pending vs. accepted invites.
export const invitations = pgTable("invitation", {
  id: uuid("id").defaultRandom().primaryKey(),
  email: text("email").notNull(),
  invitedBy: text("invited_by")
    .notNull()
    .references(() => users.id, { onDelete: "restrict" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// Private library — long-form internal ebooks (interview prep, commercial
// playbook) readable only by the ADMIN_EMAIL account at /admin/library.
// Content lives in the DB, never in this (public) repo; it is upserted from
// local markdown via `node scripts/sync-library.mjs <files...>`.
export const libraryDocuments = pgTable("library_document", {
  id: uuid("id").defaultRandom().primaryKey(),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  description: text("description"),
  content: text("content").notNull(),
  // The sibling PDF of the markdown source, base64 encoded, so the owner can
  // download the typeset copy instead of only reading the rendered markdown.
  // Base64 in `text` rather than `bytea` on purpose: the runtime client is the
  // Neon HTTP driver (db/index.ts), which hands binary columns back as a
  // driver-formatted string rather than a Buffer, and drizzle has no bytea
  // column type, so a `customType` would have to re-parse that format on every
  // read. Base64 round-trips losslessly through both the driver and the plain
  // `sql` tagged template the sync script uses. Cost is roughly 33% extra
  // storage on files under a megabyte. NULL when no sibling PDF was found.
  pdf: text("pdf"),
  // Size of the DECODED pdf in bytes, so the UI can show a file size without
  // pulling the payload. Set together with `pdf`; NULL exactly when it is NULL.
  pdfBytes: integer("pdf_bytes"),
  // The sibling EPUB (`npm run library:epub`), for BAM's e-reader. Stored the
  // same way as `pdf` (base64 in text, for the same reason) and served by the
  // same download route with `?format=epub`. NULL when no sibling EPUB exists.
  epub: text("epub"),
  // Size of the DECODED epub in bytes; NULL exactly when `epub` is NULL.
  epubBytes: integer("epub_bytes"),
  sortOrder: integer("sort_order").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// ---------------------------------------------------------------------------
// Ecosystem cost registry (admin/costs). Every third-party service the ecosystem pays for or
// could pay for: plan, fee, how it bills, where to log in. Rows marked usageSource = "manual" are
// BAM's own entries; "vercel", "vercel_store" and "neon" rows are refreshed by lib/costs/collect.ts
// (daily cron + the Refresh button). Never a secret in here: tokens live in env.
// ---------------------------------------------------------------------------
export const services = pgTable("service", {
  slug: text("slug").primaryKey(),
  name: text("name").notNull(),
  vendor: text("vendor").notNull(),
  category: text("category").notNull().default("infrastructure"),
  /** Plan name as the vendor shows it ("Pro", "Free", "Launch"). Unverified until lastVerifiedAt is set. */
  plan: text("plan"),
  /** "vercel" (on the Vercel invoice), "direct", "appsumo", "none" */
  billedVia: text("billed_via").notNull().default("direct"),
  baseFeeMonthly: numeric("base_fee_monthly", { precision: 10, scale: 2 }),
  currency: text("currency").notNull().default("USD"),
  accountUrl: text("account_url"),
  /** "vercel" | "vercel_store" | "neon" | "manual" */
  usageSource: text("usage_source").notNull().default("manual"),
  /** Vendor-side id the collector keys on (Vercel store id, Neon project id). */
  externalId: text("external_id"),
  /** Which ecosystem apps use it, comma-separated product slugs. */
  usedBy: text("used_by"),
  notes: text("notes"),
  active: boolean("active").notNull().default(true),
  lastVerifiedAt: timestamp("last_verified_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const serviceSnapshots = pgTable("service_snapshot", {
  id: uuid("id").primaryKey().defaultRandom(),
  serviceSlug: text("service_slug")
    .notNull()
    .references(() => services.slug, { onDelete: "cascade" }),
  periodStart: timestamp("period_start", { withTimezone: true }).notNull(),
  periodEnd: timestamp("period_end", { withTimezone: true }).notNull(),
  /** Usage-based cost in the period, as the vendor reports it (before credits). */
  usageCost: numeric("usage_cost", { precision: 12, scale: 4 }).notNull().default("0"),
  /** Flat fee in the period (licenses, seats), if the vendor reports it separately. */
  baseFee: numeric("base_fee", { precision: 10, scale: 2 }),
  /** Per-line breakdown: [{ line, quantity, unit, cost }] */
  lines: jsonb("lines").$type<{ line: string; quantity: number; unit: string; cost: number; project?: string }[]>(),
  /** Anything else worth keeping (credit remaining, branch counts, plan ids). */
  detail: jsonb("detail").$type<Record<string, unknown>>(),
  source: text("source").notNull(),
  collectedAt: timestamp("collected_at", { withTimezone: true }).notNull().defaultNow(),
});

// ---------------------------------------------------------------------------
// Claude Code usage snapshots (admin/usage). One row per run of `scripts/usage-report.mjs --push`,
// taken on BAM's machine from the local Claude Code transcripts: de-duplicated token totals, the
// API-equivalent list price, and the mistake ledger total. Money columns are US dollars of API list
// price; the page shows them as credits, 1 credit = 1 US dollar. The subscription does not bill per
// token, so these are API-equivalent figures, not what the plan charges. Nothing from a transcript is
// stored here beyond token counts, timestamps, model ids and the ledger rows BAM wrote.
// ---------------------------------------------------------------------------
export const claudeUsageSnapshots = pgTable("claude_usage_snapshots", {
  id: uuid("id").primaryKey().defaultRandom(),
  takenAt: timestamp("taken_at", { withTimezone: true }).notNull().defaultNow(),
  /** Hostname of the machine whose transcripts were read. */
  machine: text("machine").notNull(),
  coverageStart: timestamp("coverage_start", { withTimezone: true }),
  coverageEnd: timestamp("coverage_end", { withTimezone: true }),
  /** Distinct API responses after de-duplication by message id. */
  responses: integer("responses").notNull().default(0),
  // Token counts reach the billions (cache reads), so bigint, read back as a JS number.
  inputTokens: bigint("input_tokens", { mode: "number" }).notNull().default(0),
  cacheWrite5mTokens: bigint("cache_write_5m_tokens", { mode: "number" }).notNull().default(0),
  cacheWrite1hTokens: bigint("cache_write_1h_tokens", { mode: "number" }).notNull().default(0),
  cacheReadTokens: bigint("cache_read_tokens", { mode: "number" }).notNull().default(0),
  outputTokens: bigint("output_tokens", { mode: "number" }).notNull().default(0),
  /** API-equivalent list price of everything in the coverage range, US dollars. */
  listPriceUsd: numeric("list_price_usd", { precision: 12, scale: 4 }).notNull().default("0"),
  /** Same, for the counted mistake-ledger rows only. */
  mistakePriceUsd: numeric("mistake_price_usd", { precision: 12, scale: 4 }).notNull().default("0"),
  /** mistake_price_usd / list_price_usd, a fraction (0.0189 = 1.89 percent). */
  mistakeShare: numeric("mistake_share", { precision: 9, scale: 6 }).notNull().default("0"),
  /** By-month, by-model and by-project tables, the ledger rows, the unpriced models, the price table source. */
  detail: jsonb("detail").$type<Record<string, unknown>>(),
});

// ---------------------------------------------------------------------------
// Claude Code usage archive: one row per API response, written by `scripts/usage-report.mjs --push`
// (or `--archive-only`) with INSERT ... ON CONFLICT DO NOTHING, so a push is idempotent. This is the
// durable copy of the per-response data: Claude Code deletes local transcripts after
// cleanupPeriodDays, and a snapshot above only keeps the month totals. With the archive, a later
// run (`--with-archive`) can merge the responses whose transcripts are gone back into its totals and
// into the mistake-ledger windows. Same privacy line as the snapshots: token counts, timestamps,
// model ids and file names only; no transcript text.
// ---------------------------------------------------------------------------
export const claudeUsageResponses = pgTable(
  "claude_usage_responses",
  {
    /**
     * The API message id (msg_...), the de-duplication key of the report. A transcript line with no
     * message id is keyed by the script as "<absolute file path>#<line uuid>", and that synthetic key
     * is stored as-is; it is stable for the same machine.
     */
    messageId: text("message_id").primaryKey(),
    /** Timestamp of the response, from the transcript line (UTC). */
    ts: timestamp("ts", { withTimezone: true }).notNull(),
    /** Hostname of the machine whose transcript held the response. */
    machine: text("machine").notNull(),
    /** Project dir name under ~/.claude/projects (the directory the session was started in). */
    project: text("project").notNull(),
    /**
     * The transcript file's path relative to the projects dir ("<project>/<session id>.jsonl" or
     * "<project>/<session id>/subagents/<agent>.jsonl"), so a ledger row keyed by session file still
     * resolves after the file is deleted.
     */
    session: text("session").notNull(),
    /** True for a subagent transcript. */
    isSub: boolean("is_sub").notNull(),
    model: text("model").notNull(),
    inputTokens: bigint("input_tokens", { mode: "number" }).notNull(),
    cacheWrite5mTokens: bigint("cache_write_5m_tokens", { mode: "number" }).notNull(),
    cacheWrite1hTokens: bigint("cache_write_1h_tokens", { mode: "number" }).notNull(),
    cacheReadTokens: bigint("cache_read_tokens", { mode: "number" }).notNull(),
    outputTokens: bigint("output_tokens", { mode: "number" }).notNull(),
    /** When the row was archived (the push that first inserted it). */
    archivedAt: timestamp("archived_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("claude_usage_responses_ts_idx").on(t.ts),
    index("claude_usage_responses_session_ts_idx").on(t.session, t.ts),
  ]
);

// ---------------------------------------------------------------------------
// Operator tasks (admin/tasks). The things only BAM can do outside the editor live in each
// ecosystem repo's gitignored plans/user-tasks/ folder (Operator-task rule, CLAUDE.md), so the site
// cannot read them. `node scripts/sync-user-tasks.mjs` on BAM's machine parses every repo's
// 00-descriptions.md index, attaches each open task's markdown, and replaces that repo's rows here.
// A task file that matches a secret pattern is never uploaded (the row keeps its index text and
// `body_withheld` says why). "Mark done" on the page sets done_at/done_by and writes an
// operator_task_event row; the next local sync lists those rows so Claude moves the file to
// completed/, and a row disappears once its file is no longer open locally.
// ---------------------------------------------------------------------------
export const operatorTasks = pgTable(
  "operator_task",
  {
    /** "<app slug>/<file name>", or "<app slug>/#<number>" for an index row with no file. */
    key: text("key").primaryKey(),
    /** lib/roadmap/registry.ts slug of the repo the task lives in (repo folder name if none). */
    app: text("app").notNull(),
    appName: text("app_name").notNull(),
    /** Absolute path of the repo on BAM's machine, so the reconcile step knows where to move the file. */
    repoPath: text("repo_path").notNull(),
    /** The index's `#` cell as written ("07", "141"). */
    number: text("number"),
    numberInt: integer("number_int"),
    /** File name inside plans/user-tasks/, null when the index row has no open file. */
    file: text("file"),
    title: text("title").notNull(),
    scope: text("scope").notNull().default(""),
    blocks: text("blocks").notNull().default(""),
    status: text("status").notNull().default(""),
    /** The task file's markdown. Null when there is no file or it was withheld. */
    body: text("body"),
    /** Why the body was not uploaded ("secret pattern: JWT-looking token, line 12"). */
    bodyWithheld: text("body_withheld"),
    /** True for an open task file that its repo's index does not list. */
    unindexed: boolean("unindexed").notNull().default(false),
    /** The task file's modification time on BAM's machine. */
    sourceUpdatedAt: timestamp("source_updated_at", { withTimezone: true }),
    syncedAt: timestamp("synced_at", { withTimezone: true }).notNull().defaultNow(),
    /** Set by "Mark done" on the site; the sync never overwrites it. */
    doneAt: timestamp("done_at", { withTimezone: true }),
    doneBy: text("done_by"),
  },
  (t) => [index("operator_task_app_idx").on(t.app)]
);

/** Audit trail: one row per "Mark done" / "Undo" click on /admin/tasks. Never deleted by the sync. */
export const operatorTaskEvents = pgTable(
  "operator_task_event",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    taskKey: text("task_key").notNull(),
    app: text("app").notNull(),
    title: text("title").notNull(),
    /** "done" | "undo" */
    action: text("action").notNull(),
    actor: text("actor").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("operator_task_event_created_idx").on(t.createdAt)]
);

// ---------------------------------------------------------------------------
// Notes and questions on operator tasks. BAM writes a note or asks Claude a question from an open
// task on /admin/tasks; `node scripts/sync-user-tasks.mjs` (with or without --check) prints the
// unread ones at every session start and end, and `node scripts/task-notes.mjs` answers a question
// (a "reply" row by 'claude') or marks a note seen. There is NO foreign key to operator_task: the
// sync deletes a task's row when the task closes, and its notes must survive that. So each row
// keeps a snapshot of the task (app, number, title, repo path, file) from when it was written.
// ---------------------------------------------------------------------------
export const operatorTaskNotes = pgTable(
  "operator_task_note",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** operator_task.key at write time ("<app slug>/<file name>"). Not a foreign key, on purpose. */
    taskKey: text("task_key").notNull(),
    app: text("app").notNull(),
    appName: text("app_name").notNull(),
    taskNumber: text("task_number"),
    taskTitle: text("task_title").notNull(),
    repoPath: text("repo_path").notNull(),
    taskFile: text("task_file"),
    /** "note" | "question" (BAM, on the site) | "reply" (Claude, from scripts/task-notes.mjs) */
    kind: text("kind").notNull(),
    /** Plain text, 1 to 4,000 characters; refused when it matches a secret pattern. */
    body: text("body").notNull(),
    /** BAM's email for a note or question; the literal 'claude' for a reply. */
    author: text("author").notNull(),
    /** A reply's parent note id. */
    replyTo: uuid("reply_to"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** Set when a session acknowledges a note (--seen) or answers a question (--reply). */
    seenAt: timestamp("seen_at", { withTimezone: true }),
  },
  (t) => [
    index("operator_task_note_task_key_idx").on(t.taskKey),
    index("operator_task_note_created_idx").on(t.createdAt),
  ]
);

// ---------------------------------------------------------------------------
// DORA failed-deploy alarm (/admin/dora, docs/02-dora-metrics.md). The hourly check
// (.github/workflows/dora-alarm.yml -> /api/cron/dora-alarm) emails BAM once per failure that has
// stayed red for more than 60 minutes. One row per (app, sha, kind) is both the "never send twice"
// record and the audit trail of every send; the Deploys tab's banner reads the unresolved rows.
// ---------------------------------------------------------------------------
export const doraAlarms = pgTable(
  "dora_alarms",
  {
    /** lib/roadmap/registry.ts slug. */
    app: text("app").notNull(),
    /** The commit whose deployment or post-deploy workflow failed first in the episode. */
    sha: text("sha").notNull(),
    /** "deploy" or "workflow:<workflow name>". */
    kind: text("kind").notNull(),
    failedAt: timestamp("failed_at", { withTimezone: true }).notNull(),
    /** When the email went out; null when the send failed (the next check retries). */
    sentAt: timestamp("sent_at", { withTimezone: true }),
    /** Set by a later check that finds the app green again. */
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    /** What failed and the link, as the email said it (no addresses, no secrets). */
    detail: text("detail"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.app, t.sha, t.kind] }), index("dora_alarms_unresolved_idx").on(t.resolvedAt)]
);

// ---------------------------------------------------------------------------
// Status reports (plan 44, /admin/reports). Three times a day a headless Claude Code session on
// BAM's Mac writes a report from computed facts (scripts/status-report/facts.mjs), renders a PDF and
// an EPUB, and POSTs them to /api/reports/status. That route mails the summary with the PDF to
// REPORTS_TO and the EPUB to REPORTS_KINDLE_TO, and writes one row here per send. The addresses live
// only in Vercel env, never in this table. The PDF and EPUB are NOT stored (they stay on the laptop
// in plans/reports/status/, and a resend posts them again); only their names and sizes are kept.
// ---------------------------------------------------------------------------
export const statusReports = pgTable(
  "status_reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** The laptop's report stamp, "YYYY-MM-DD-HHmm" America/Indianapolis. A resend reuses it. */
    stamp: text("stamp").notNull(),
    /** "07:00", "13:00", "19:00" or "manual". */
    slot: text("slot").notNull(),
    subject: text("subject").notNull(),
    /** The phone-length summary as sent (HTML and plain text). */
    summaryHtml: text("summary_html").notNull(),
    summaryText: text("summary_text").notNull(),
    pdfName: text("pdf_name"),
    pdfBytes: integer("pdf_bytes"),
    epubName: text("epub_name"),
    epubBytes: integer("epub_bytes"),
    /** True when Mailgun accepted the summary email (with the PDF). */
    emailSent: boolean("email_sent").notNull().default(false),
    /** Mailgun message id, or the error (no addresses, no secrets). */
    emailDetail: text("email_detail"),
    /** True when Mailgun accepted the Kindle email (with the EPUB). */
    kindleSent: boolean("kindle_sent").notNull().default(false),
    kindleDetail: text("kindle_detail"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("status_reports_created_idx").on(t.createdAt), index("status_reports_stamp_idx").on(t.stamp)]
);
