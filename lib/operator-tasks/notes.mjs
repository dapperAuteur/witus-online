// Notes and questions on operator tasks: BAM writes them on /admin/tasks, Claude sessions read them
// through scripts/sync-user-tasks.mjs (--check included) and answer with scripts/task-notes.mjs.
// Rows live in operator_task_note (db/schema.ts). This file holds the pure parts both sides share:
// validation, thread building, status labels, id-prefix lookup and the terminal report.
//
// Plain JS (like core.mjs) so `npm test` and the scripts run it without a TypeScript loader.
import { scanForSecrets } from "./core.mjs";

/** Kinds BAM can write on the site. Claude's answers are kind "reply". */
export const NOTE_KINDS = /** @type {const} */ (["note", "question"]);

/** Longest note, question or reply, in characters after trimming. */
export const NOTE_MAX = 4000;

/** The literal author of every reply, so the page can label it without an email. */
export const CLAUDE_AUTHOR = "claude";

/**
 * The line printed after the report so a session knows the two commands. The scripts pass the
 * absolute path of task-notes.mjs, because sessions in other repos run the sync by absolute path.
 * @param {string} [script]
 */
export function notesHint(script = "scripts/task-notes.mjs") {
  return `answer: node ${script} --reply <id> --text "..."   acknowledge: node ${script} --seen <id>`;
}

export const NOTES_HINT = notesHint();

// C0 and C1 control characters except tab and newline. A terminal escape sequence in a note would
// otherwise reach the session's terminal when the sync prints it.
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g;

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/;

/** Line endings to \n, control characters removed, outer whitespace trimmed. */
export function cleanNoteText(text) {
  return String(text ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(CONTROL, "")
    .trim();
}

/** "a JWT-looking token", "an AWS access key id". */
function withArticle(name) {
  return `${/^[aeiou]/i.test(name) ? "an" : "a"} ${name}`;
}

/** The refusal for a note that matched a secret pattern. Names the kind of secret, never the value. */
export function secretRefusal(patternName) {
  return `That looks like ${withArticle(patternName)}. Keep keys out of notes.`;
}

/**
 * Check a note, question or reply before it is stored. Returns the cleaned text on success.
 * Replies (written by Claude) also refuse email addresses: answers are plain words.
 * @param {{ kind: unknown, body: unknown }} input
 * @param {{ allowReply?: boolean }} [opts]
 * @returns {{ ok: true, kind: "note" | "question" | "reply", body: string } | { ok: false, error: string, code: string }}
 */
export function validateNote(input, opts = {}) {
  const kinds = opts.allowReply ? ["note", "question", "reply"] : NOTE_KINDS;
  const kind = typeof input.kind === "string" ? input.kind : "";
  if (!kinds.includes(kind)) {
    return { ok: false, error: "Choose Save note or Ask Claude.", code: "bad_request" };
  }
  const empty = kind === "reply" ? "The reply is empty." : "Write a note or a question first.";
  if (typeof input.body !== "string") return { ok: false, error: empty, code: "bad_request" };
  const body = cleanNoteText(input.body);
  if (body.length === 0) return { ok: false, error: empty, code: "bad_request" };
  if (body.length > NOTE_MAX) {
    return {
      ok: false,
      error: `Keep it to ${NOTE_MAX.toLocaleString("en-US")} characters (this one has ${body.length.toLocaleString("en-US")}).`,
      code: "too_long",
    };
  }
  const [hit] = scanForSecrets(body);
  if (hit) return { ok: false, error: secretRefusal(hit.pattern), code: "secret" };
  if (kind === "reply" && EMAIL.test(body)) {
    return { ok: false, error: "Replies must not contain an email address.", code: "email" };
  }
  return { ok: true, kind: /** @type {"note" | "question" | "reply"} */ (kind), body };
}

/**
 * @typedef {{
 *   id: string,
 *   kind: string,
 *   body: string,
 *   isClaude: boolean,
 *   mine: boolean,
 *   replyTo: string | null,
 *   createdAt: string,
 *   seenAt: string | null,
 * }} NoteView
 */

/**
 * Notes and questions in time order, each with its replies under it. A reply whose parent is not
 * in the list stays visible as an entry of its own.
 * @param {NoteView[]} notes
 * @returns {(NoteView & { replies: NoteView[] })[]}
 */
export function buildThread(notes) {
  const sorted = [...notes].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  const ids = new Set(sorted.filter((n) => n.kind !== "reply").map((n) => n.id));
  /** @type {Map<string, NoteView[]>} */
  const replies = new Map();
  for (const n of sorted) {
    if (n.kind === "reply" && n.replyTo && ids.has(n.replyTo)) {
      replies.set(n.replyTo, [...(replies.get(n.replyTo) ?? []), n]);
    }
  }
  return sorted
    .filter((n) => !(n.kind === "reply" && n.replyTo && ids.has(n.replyTo)))
    .map((n) => ({ ...n, replies: replies.get(n.id) ?? [] }));
}

/**
 * What the page says about an entry. Null for a reply.
 * @param {{ kind: string, seenAt: string | null, replies: unknown[] }} entry
 * @returns {{ label: string, tone: "waiting" | "done" } | null}
 */
export function noteStatus(entry) {
  if (entry.kind === "question") {
    if (entry.replies.length > 0) return { label: "Answered", tone: "done" };
    if (entry.seenAt) return { label: "Seen by Claude, no reply", tone: "done" };
    return { label: "Waiting for Claude", tone: "waiting" };
  }
  if (entry.kind === "note") {
    return entry.seenAt ? { label: "Read by Claude", tone: "done" } : { label: "Not read yet", tone: "waiting" };
  }
  return null;
}

/** BAM may delete his own note or question until Claude has replied to it. */
export function canDeleteNote(entry) {
  return entry.mine && entry.kind !== "reply" && entry.replies.length === 0;
}

/**
 * The small badge on a collapsed task row: waiting questions first (amber), else how many notes
 * and questions the task has. Null when it has none.
 * @param {{ waiting: number, total: number } | undefined} counts
 * @returns {{ text: string, tone: "amber" | "slate" } | null}
 */
export function noteBadge(counts) {
  if (!counts) return null;
  if (counts.waiting > 0) {
    return { text: `${counts.waiting} question${counts.waiting === 1 ? "" : "s"} waiting`, tone: "amber" };
  }
  if (counts.total > 0) return { text: `${counts.total} note${counts.total === 1 ? "" : "s"}`, tone: "slate" };
  return null;
}

/** True when `prefix` can name a note id: 8 to 36 hex digits and dashes. */
export function isIdPrefix(prefix) {
  return typeof prefix === "string" && /^[0-9a-f-]{8,36}$/i.test(prefix);
}

/**
 * Pick the one id that starts with `prefix` from `candidates` (the database's matches).
 * @param {string} prefix
 * @param {string[]} candidates
 * @returns {{ ok: true, id: string } | { ok: false, error: string }}
 */
export function resolveIdPrefix(prefix, candidates) {
  if (!isIdPrefix(prefix)) {
    return { ok: false, error: `"${String(prefix).slice(0, 40)}" is not a note id. Give at least its first 8 characters.` };
  }
  const p = prefix.toLowerCase();
  const matches = [...new Set(candidates.map((c) => c.toLowerCase()))].filter((c) => c.startsWith(p));
  if (matches.length === 0) return { ok: false, error: `No note id starts with ${p}.` };
  if (matches.length > 1) {
    return {
      ok: false,
      error: `${p} matches ${matches.length} notes (${matches.map((m) => m.slice(0, 13)).join(", ")}); give more characters.`,
    };
  }
  return { ok: true, id: matches[0] };
}

/** Message shown wherever notes would be when migration 0012 has not reached the database. */
export const NOTES_MISSING = "Notes are not in this database yet (migration 0012).";

/**
 * True when `err`, or an error it wraps, says `table` does not exist. Drizzle wraps driver errors
 * in DrizzleQueryError ("Failed query: ..."), so the Postgres message is on `cause`. The name must
 * match exactly: a missing operator_task_note is not a missing operator_task.
 * @param {unknown} err
 * @param {string} table
 */
export function isMissingRelation(err, table) {
  const re = new RegExp(`relation "?(?:public\\.)?${table}"? does not exist`, "i");
  let e = err;
  for (let depth = 0; e && depth < 5; depth++) {
    if (re.test(e instanceof Error ? e.message : String(e))) return true;
    e = typeof e === "object" && "cause" in e ? e.cause : undefined;
  }
  return false;
}

/** "2026-12-10 14:05 UTC" for a Date or an ISO string. */
export function formatUtc(value) {
  const d = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(d.getTime())) return "unknown time";
  return `${d.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

// ── Replies to a status report by email (POST /api/reports/reply) ──────────────────────────────
// BAM's reply to a status report email is stored as a note with task_key "report:<stamp>" (the
// report's stamp, "2026-12-14-0700") or "report:unknown" when the subject named no report. There is
// no operator_task row for it, so the printer labels it as a report reply instead of a closed task.

export const REPORT_KEY_PREFIX = "report:";

/** The task key for a reply to the report with this stamp ("2026-12-14-0700"), or to an unknown one. */
export function reportReplyKey(stamp) {
  return `${REPORT_KEY_PREFIX}${stamp && /^\d{4}-\d{2}-\d{2}-\d{4}$/.test(stamp) ? stamp : "unknown"}`;
}

/** True for a note that is a reply to a status report. */
export function isReportReplyKey(taskKey) {
  return typeof taskKey === "string" && taskKey.startsWith(REPORT_KEY_PREFIX);
}

/**
 * The report a reply answers: its stamp ("2026-12-14-0700") and label ("2026-12-14 07:00"), or null
 * when the key is "report:unknown" or not a report key.
 * @param {string} taskKey
 * @returns {{ stamp: string, label: string } | null}
 */
export function reportOfKey(taskKey) {
  const m = isReportReplyKey(taskKey) ? /^report:(\d{4}-\d{2}-\d{2})-(\d{2})(\d{2})$/.exec(taskKey) : null;
  return m ? { stamp: `${m[1]}-${m[2]}${m[3]}`, label: `${m[1]} ${m[2]}:${m[3]}` } : null;
}

/**
 * Where a report reply's report lives on BAM's machine (plans/reports/status/, gitignored): the
 * report's markdown when the stamp is known, else the folder.
 * @param {{ repo_path: string, task_key: string }} row
 */
export function reportReplyPath(row) {
  const dir = `${row.repo_path.replace(/\/+$/, "")}/plans/reports/status`;
  const report = reportOfKey(row.task_key);
  return report ? `${dir}/${report.stamp}.md` : `${dir}/`;
}

/**
 * Where the task lives on BAM's machine: its file, or the index row when it has no file.
 * @param {{ repo_path: string, task_file: string | null, task_number: string | null }} row
 */
export function noteTaskPath(row) {
  const dir = `${row.repo_path.replace(/\/+$/, "")}/plans/user-tasks`;
  return row.task_file ? `${dir}/${row.task_file}` : `${dir}/00-descriptions.md${row.task_number ? ` (row #${row.task_number})` : ""}`;
}

/**
 * @typedef {{
 *   id: string,
 *   task_key: string,
 *   app: string,
 *   app_name: string,
 *   task_number: string | null,
 *   task_title: string,
 *   repo_path: string,
 *   task_file: string | null,
 *   kind: string,
 *   body: string,
 *   author: string,
 *   reply_to: string | null,
 *   created_at: Date | string,
 *   seen_at: Date | string | null,
 *   task_open?: boolean,
 * }} NoteRow
 */

/**
 * The terminal report of notes, grouped by app, oldest first inside each app. Shows the short id
 * (first 8 characters) a session passes to task-notes.mjs, the task, its file and the text.
 * @param {NoteRow[]} rows
 * @param {{ heading?: string, empty?: string, script?: string }} [opts] `script`: path of task-notes.mjs for the hint
 * @returns {string}
 */
export function formatNotesReport(rows, opts = {}) {
  const heading = opts.heading ?? "Notes and questions from the site";
  if (rows.length === 0) return opts.empty ?? "No unread notes or questions.";
  /** @type {Map<string, NoteRow[]>} */
  const byApp = new Map();
  for (const r of rows) byApp.set(r.app, [...(byApp.get(r.app) ?? []), r]);
  const time = (/** @type {NoteRow} */ r) => new Date(r.created_at instanceof Date ? r.created_at : String(r.created_at)).getTime();
  const apps = [...byApp.entries()].sort(([, a], [, b]) => a[0].app_name.localeCompare(b[0].app_name));
  const lines = [`${heading} (${rows.length}):`];
  for (const [app, list] of apps) {
    lines.push(`  ${list[0].app_name} (${app})`);
    for (const r of [...list].sort((a, b) => time(a) - time(b))) {
      const kind = r.kind === "reply" && r.reply_to ? `reply to ${r.reply_to.slice(0, 8)}` : r.kind;
      const task = `${r.task_number ? `#${r.task_number} ` : ""}${r.task_title}`;
      const report = isReportReplyKey(r.task_key);
      const of = report ? reportOfKey(r.task_key) : null;
      const closed = report
        ? `  (${of ? `reply to the ${of.label} report` : "reply to a status report"})`
        : r.task_open === false
          ? "  (task closed)"
          : "";
      const seen = r.seen_at ? `; seen ${formatUtc(r.seen_at)}` : "";
      const by = r.author === CLAUDE_AUTHOR ? "; by Claude" : "";
      lines.push(`    ${r.id.slice(0, 8)}  ${kind}  ${task}${closed}`);
      lines.push(`      ${report ? reportReplyPath(r) : noteTaskPath(r)}`);
      lines.push(`      ${formatUtc(r.created_at)}${by}${seen}`);
      for (const line of String(r.body).replace(CONTROL, "").split("\n")) lines.push(`        ${line}`);
    }
  }
  lines.push(notesHint(opts.script));
  return lines.join("\n");
}
