#!/usr/bin/env node
/**
 * Read and answer BAM's notes and questions from witus.online /admin/tasks.
 *
 * On an open task, BAM can save a note or ask Claude a question (table operator_task_note,
 * migration 0012). scripts/sync-user-tasks.mjs prints the unread ones at every session start and
 * end; this script is how a session lists them in full, answers them, and marks them seen.
 *
 * Usage (from the witus repo root; .env.local must provide the site's database URL, the same one
 * scripts/sync-user-tasks.mjs uses):
 *   node scripts/task-notes.mjs                          list unread notes and questions
 *   node scripts/task-notes.mjs --all                    everything: seen notes and Claude's replies too
 *   node scripts/task-notes.mjs --app <slug>             one app only (with or without --all)
 *   node scripts/task-notes.mjs --reply <id> --text "..."
 *                                                        answer a question (or a note); marks it seen
 *   echo "..." | node scripts/task-notes.mjs --reply <id>
 *                                                        the same, with the reply text on stdin
 *   node scripts/task-notes.mjs --seen <id> [<id>...]    acknowledge notes once you have acted on them
 *
 * Ids: the full id or a unique prefix of 8 or more characters (the lists print the first 8). An
 * unknown or ambiguous prefix exits 1 and changes nothing.
 *
 * Rules (CLAUDE.md, "Sync and check at session start and end"): answer only the questions for the
 * repo you are working in, in plain words. A reply that matches a secret pattern or holds an email
 * address is refused (lib/operator-tasks/notes.mjs, validateNote). BAM reads replies under his
 * question on /admin/tasks. This script never prints the database URL.
 */
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { neon } from "@neondatabase/serverless";
import { config as loadEnv } from "dotenv";
import { formatNotesReport, isMissingRelation, resolveIdPrefix, validateNote } from "../lib/operator-tasks/notes.mjs";
import { findNoteIds, markNotesSeen, readSiteNotes, replyToNote } from "./lib/user-tasks-db.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const USAGE =
  'Usage: node scripts/task-notes.mjs [--all] [--app <slug>] | --reply <id> [--text "..."] | --seen <id> [<id>...]';

/** @param {string} message */
function fail(message) {
  console.error(message);
  process.exit(1);
}

/** @type {{ values: { all?: boolean, app?: string, reply?: string, text?: string, seen?: boolean, help?: boolean }, positionals: string[] }} */
let parsed;
try {
  parsed = parseArgs({
    options: {
      all: { type: "boolean" },
      app: { type: "string" },
      reply: { type: "string" },
      text: { type: "string" },
      seen: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
    allowPositionals: true,
  });
} catch (err) {
  fail(`${err instanceof Error ? err.message : String(err)}\n${USAGE}`);
}
const opts = parsed.values;

if (opts.help) {
  console.log(USAGE);
  process.exit(0);
}
if (opts.reply !== undefined && opts.seen) fail(`Use --reply or --seen, not both.\n${USAGE}`);
if (parsed.positionals.length > 0 && !opts.seen) fail(`Unexpected argument: ${parsed.positionals[0]}\n${USAGE}`);
if (opts.seen && parsed.positionals.length === 0) fail(`--seen needs at least one note id.\n${USAGE}`);
if (opts.text !== undefined && opts.reply === undefined) fail(`--text goes with --reply <id>.\n${USAGE}`);

/** The reply text from --text, or stdin when it is piped. */
async function replyText() {
  if (opts.text !== undefined) return opts.text;
  if (process.stdin.isTTY) fail('Give the reply with --text "..." or pipe it on stdin.');
  let data = "";
  for await (const chunk of process.stdin) data += chunk;
  return data;
}

// Validate the reply before touching the database, so a refused reply needs no connection.
let reply = "";
if (opts.reply !== undefined) {
  const checked = validateNote({ kind: "reply", body: await replyText() }, { allowReply: true });
  if (!checked.ok) fail(`Reply refused: ${checked.error}`);
  reply = checked.body;
}

// ── Database ────────────────────────────────────────────────────────────────────────────────────
// The witus repo's own .env.local first (as in sync-user-tasks.mjs): run from another repo, that
// repo's .env.local may name its own database, and dotenv never overrides a value already set.
loadEnv({ path: join(ROOT, ".env.local"), quiet: true });
loadEnv({ path: ".env.local", quiet: true });
loadEnv({ quiet: true });

const dbUrl =
  process.env.STORAGE_DATABASE_URL_UNPOOLED ??
  process.env.DATABASE_URL_UNPOOLED ??
  process.env.STORAGE_DATABASE_URL ??
  process.env.DATABASE_URL;
if (!dbUrl) fail("No database URL found (STORAGE_DATABASE_URL / DATABASE_URL, or their _UNPOOLED variants) in .env.local.");
const sql = neon(/** @type {string} */ (dbUrl));

/** One full id for a prefix, or exit 1 with the reason. */
async function resolve(prefix) {
  const r = resolveIdPrefix(prefix, await findNoteIds(sql, prefix));
  if (!r.ok) fail(r.error);
  return r.id;
}

try {
  if (opts.reply !== undefined) {
    const id = await resolve(opts.reply);
    const row = await replyToNote(sql, id, reply);
    if (!row) fail(`${id.slice(0, 8)} is a reply, not a note or question; answer the question it replies to.`);
    console.log(`Replied to ${id.slice(0, 8)} (reply ${String(row.id).slice(0, 8)}); it is marked seen. BAM reads it on /admin/tasks.`);
  } else if (opts.seen) {
    const ids = [];
    for (const p of parsed.positionals) ids.push(await resolve(p));
    const changed = new Set(await markNotesSeen(sql, ids));
    for (const id of ids) {
      console.log(`${id.slice(0, 8)}  ${changed.has(id) ? "marked seen" : "already seen (or a reply); unchanged"}`);
    }
  } else {
    const rows = await readSiteNotes(sql, { all: Boolean(opts.all), app: opts.app ?? null });
    console.log(
      formatNotesReport(rows, {
        heading: opts.all ? "All notes and questions from the site" : "Notes and questions from the site",
        empty: opts.all ? "No notes or questions." : "No unread notes or questions.",
        script: fileURLToPath(import.meta.url),
      }),
    );
  }
} catch (err) {
  if (isMissingRelation(err, "operator_task_note")) {
    fail("The operator_task_note table is not in this database yet. It arrives with migration 0012 (docs/01-operations.md, App database migrations).");
  }
  const msg = err instanceof Error ? err.message : String(err);
  fail(`Database error (${err instanceof Error ? err.name : "unknown"}): ${msg.split("\n")[0]}`);
}
