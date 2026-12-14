// Replies to a status report by email (docs/01-operations.md, Status reports, "Replies by email").
// The summary email carries Reply-To REPORTS_REPLY_TO (reports-reply@mg.witus.online). A Mailgun
// receiving route forwards every message to that address to POST /api/reports/reply, which checks it
// here and stores it as a note in operator_task_note, so the next session-start check
// (scripts/sync-user-tasks.mjs --check) prints it under "Notes and questions from the site".
//
// Plain JS like status-core.mjs, so `npm test` runs it without a TypeScript loader. The database is
// a tagged-template `sql` passed in (drizzle in the route, a fake in the tests), the same shape
// scripts/lib/user-tasks-db.mjs takes.
//
// Privacy: nothing here logs or returns an address, a name or the reply's text. The note's author is
// the literal "email-reply", and addresses inside the text are replaced with "<address>".
import { createHmac, timingSafeEqual } from "node:crypto";
import { scanForSecrets } from "../operator-tasks/core.mjs";
import {
  cleanNoteText,
  isMissingRelation,
  NOTE_MAX,
  NOTES_MISSING,
  reportOfKey,
  reportReplyKey,
  secretRefusal,
  validateNote,
} from "../operator-tasks/notes.mjs";

/** Where every 503 points. */
export const REPLY_RUNBOOK = "docs/01-operations.md, Status reports, Replies by email";

/** The literal author of every emailed reply: never an address. */
export const REPLY_AUTHOR = "email-reply";

/** The note's app, app name and repo: the replies belong to this repo's report run. */
export const REPLY_APP = "witus-online";
export const REPLY_APP_NAME = "WitUS";
export const REPLY_REPO_PATH = "/Users/bam/Code_NOiCloud/ai-builds/gemini/witus";

/**
 * Mailgun retries a failed forward for about 8 hours, with the original timestamp, so the window is
 * loose: a day back, five minutes ahead (clock skew).
 */
export const MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const MAX_FUTURE_MS = 5 * 60 * 1000;

/** How long a same-text reply to the same report counts as a Mailgun retry, not a new note. */
export const DUPLICATE_WINDOW = "24 hours";

const EMAIL_RE = /^[^\s<>@,]+@[^\s<>@,]+\.[^\s<>@,]+$/;
const ANY_EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;

/**
 * The variables the reply route needs. Returns the first problem as a 503 answer, or null.
 * REPORTS_TO is the one address allowed to write; without it every reply would have to be refused.
 * @param {Record<string, string | undefined>} env
 * @returns {{ status: 503, code: string, error: string, variable: string } | null}
 */
export function checkReplyEnv(env) {
  const need = (variable, code, why) => ({
    status: /** @type {const} */ (503),
    code,
    variable,
    error: `${variable} is not set on this deployment, so ${why}. Set it on Vercel (piped, never pasted) and redeploy; see ${REPLY_RUNBOOK}.`,
  });
  if (!env.MAILGUN_WEBHOOK_SIGNING_KEY?.trim())
    return need("MAILGUN_WEBHOOK_SIGNING_KEY", "signing_key_missing", "no reply can be checked as coming from Mailgun");
  if (!env.REPORTS_TO || !EMAIL_RE.test(env.REPORTS_TO.trim()))
    return need("REPORTS_TO", "reports_to_missing", "no reply can be matched to the reports address (it must be one plain address)");
  return null;
}

/**
 * Mailgun's signature on a forwarded message: hex HMAC-SHA256 of `timestamp + token` with the HTTP
 * webhook signing key, compared in constant time; then the timestamp must be at most a day old and
 * at most five minutes ahead.
 * @param {{ timestamp?: unknown, token?: unknown, signature?: unknown }} fields
 * @param {string} key
 * @param {number} nowMs
 * @returns {{ ok: true } | { ok: false, code: "missing_signature" | "bad_signature" | "stale_signature" }}
 */
export function verifyMailgunSignature(fields, key, nowMs) {
  const { timestamp, token, signature } = fields;
  if (typeof timestamp !== "string" || typeof token !== "string" || typeof signature !== "string" || !timestamp || !token || !signature || !key)
    return { ok: false, code: "missing_signature" };
  if (!/^\d{1,12}$/.test(timestamp) || !/^[0-9a-f]{64}$/i.test(signature)) return { ok: false, code: "bad_signature" };
  const expected = createHmac("sha256", key).update(timestamp + token).digest();
  const given = Buffer.from(signature, "hex");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return { ok: false, code: "bad_signature" };
  const age = nowMs - Number(timestamp) * 1000;
  if (age > MAX_AGE_MS || age < -MAX_FUTURE_MS) return { ok: false, code: "stale_signature" };
  return { ok: true };
}

/**
 * The bare address in "addr@host" or "Name <addr@host>", lowercased; null when there is none.
 * @param {unknown} value
 */
export function bareAddress(value) {
  if (typeof value !== "string") return null;
  const angle = /<([^<>]*)>\s*$/.exec(value);
  const addr = (angle ? angle[1] : value).trim().toLowerCase();
  return EMAIL_RE.test(addr) ? addr : null;
}

/**
 * True when the envelope sender or the From header is the reports address (case-insensitive).
 * @param {{ sender?: unknown, from?: unknown }} fields
 * @param {string} reportsTo
 */
export function senderAllowed(fields, reportsTo) {
  const allowed = bareAddress(reportsTo);
  if (!allowed) return false;
  return bareAddress(fields.sender) === allowed || bareAddress(fields.from) === allowed;
}

/**
 * The report a reply answers, from its subject. The report subject reads
 * "WitUS status, Monday 2026-12-14, 07:00" (the summary's first line; .claude/skills/status-report),
 * or "WitUS status report 2026-12-14-0700" when the summary had no heading. Any "Re:", "Fwd:" and
 * the like in front are ignored. Null when the subject names no dated, timed report.
 * @param {unknown} subject
 * @returns {{ stamp: string, label: string } | null}
 */
export function parseReportStamp(subject) {
  if (typeof subject !== "string") return null;
  const s = subject.replace(/\s+/g, " ");
  const m =
    /WitUS status, [A-Za-z]+,? (\d{4}-\d{2}-\d{2}), (\d{2}):(\d{2})\b/i.exec(s) ??
    /WitUS status report (\d{4}-\d{2}-\d{2})-(\d{2})(\d{2})\b/i.exec(s);
  if (!m) return null;
  const [, date, hh, mm] = m;
  const [y, mo, d] = date.split("-").map(Number);
  const day = new Date(Date.UTC(y, mo - 1, d));
  if (day.getUTCFullYear() !== y || day.getUTCMonth() !== mo - 1 || day.getUTCDate() !== d) return null;
  if (Number(hh) > 23 || Number(mm) > 59) return null;
  return reportOfKey(reportReplyKey(`${date}-${hh}${mm}`));
}

/** "question" when the text asks something (has a "?"), else "note". */
export function replyKind(text) {
  return String(text ?? "").includes("?") ? "question" : "note";
}

/**
 * The note text: control characters out, a secret refused, addresses replaced, cut to NOTE_MAX with
 * a marker instead of refused. The secret scan reads the whole text, before the address scrub (a
 * connection string's password sits right before an "@") and before the cut (a key past the limit
 * is still refused rather than half kept).
 * @param {unknown} raw
 * @returns {{ ok: true, body: string, kind: "note" | "question", truncated: boolean }
 *   | { ok: false, code: "empty" } | { ok: false, code: "secret", pattern: string }}
 */
export function prepareReplyBody(raw) {
  const cleaned = cleanNoteText(raw);
  if (!cleaned) return { ok: false, code: "empty" };
  const [hit] = scanForSecrets(cleaned);
  if (hit) return { ok: false, code: "secret", pattern: hit.pattern };
  const text = cleaned.replace(ANY_EMAIL, "<address>");
  const kind = replyKind(text);
  let body = text;
  let truncated = false;
  if (body.length > NOTE_MAX) {
    const marker = `\n[cut: the reply had ${text.length.toLocaleString("en-US")} characters; the first part is kept]`;
    body = `${body.slice(0, NOTE_MAX - marker.length).replace(/\s+$/, "")}${marker}`;
    truncated = true;
  }
  // The same check the site's notes pass. After the steps above it only refuses what they missed.
  const checked = validateNote({ kind, body });
  if (!checked.ok) {
    return checked.code === "secret"
      ? { ok: false, code: "secret", pattern: scanForSecrets(body)[0]?.pattern ?? "secret" }
      : { ok: false, code: "empty" };
  }
  return { ok: true, body: checked.body, kind: /** @type {"note" | "question"} */ (checked.kind), truncated };
}

/**
 * The operator_task_note values for a reply.
 * @param {{ subject: unknown, body: string, kind: "note" | "question" }} input
 */
export function replyNote(input) {
  const report = parseReportStamp(input.subject);
  return {
    task_key: reportReplyKey(report?.stamp ?? null),
    app: REPLY_APP,
    app_name: REPLY_APP_NAME,
    task_number: null,
    task_title: report ? `Reply to the status report of ${report.label}` : "Reply to a status report",
    repo_path: REPLY_REPO_PATH,
    task_file: null,
    kind: input.kind,
    body: input.body,
    author: REPLY_AUTHOR,
  };
}

/**
 * Store the note unless the same text for the same report arrived in the last 24 hours (Mailgun
 * retries a forward it thinks failed). One statement, because the Neon HTTP driver has no
 * interactive transactions. Returns the id and whether this call inserted it.
 * @param {(strings: TemplateStringsArray, ...values: unknown[]) => Promise<any[]>} sql
 * @param {ReturnType<typeof replyNote>} n
 * @returns {Promise<{ id: string, inserted: boolean } | null>}
 */
export async function storeReplyNote(sql, n) {
  const rows = await sql`
    WITH existing AS (
      SELECT id FROM operator_task_note
      WHERE task_key = ${n.task_key}::text AND body = ${n.body}::text
        AND created_at > now() - ${DUPLICATE_WINDOW}::interval
      ORDER BY created_at DESC
      LIMIT 1
    ), inserted AS (
      INSERT INTO operator_task_note (task_key, app, app_name, task_number, task_title, repo_path, task_file,
        kind, body, author)
      SELECT ${n.task_key}::text, ${n.app}::text, ${n.app_name}::text, NULL, ${n.task_title}::text,
        ${n.repo_path}::text, NULL, ${n.kind}::text, ${n.body}::text, ${n.author}::text
      WHERE NOT EXISTS (SELECT 1 FROM existing)
      RETURNING id
    )
    SELECT id::text AS id, true AS inserted FROM inserted
    UNION ALL
    SELECT id::text AS id, false AS inserted FROM existing
  `;
  const row = rows[0];
  return row ? { id: String(row.id), inserted: row.inserted === true || row.inserted === "t" } : null;
}

/**
 * The whole request after the form is read: env, signature, sender, text, store. Returns the HTTP
 * status and JSON body. A refused sender, an empty reply and a secret are 200s with stored: false,
 * so Mailgun does not retry them; a missing variable or table is a 503 and a database error a 500,
 * which Mailgun retries for about 8 hours.
 * @param {{
 *   fields: Record<string, string> | null,
 *   env: Record<string, string | undefined>,
 *   nowMs: number,
 *   sql: (strings: TemplateStringsArray, ...values: unknown[]) => Promise<any[]>,
 *   log?: (line: string) => void,
 * }} input
 * @returns {Promise<{ status: number, body: Record<string, unknown> }>}
 */
export async function handleReportReply({ fields, env, nowMs, sql, log = () => {} }) {
  const missing = checkReplyEnv(env);
  if (missing) return { status: 503, body: { ok: false, error: missing.error, code: missing.code } };

  const f = fields ?? {};
  const sig = verifyMailgunSignature(f, /** @type {string} */ (env.MAILGUN_WEBHOOK_SIGNING_KEY).trim(), nowMs);
  if (!sig.ok) {
    log(`[reports-reply] refused: ${sig.code}`);
    return { status: 401, body: { ok: false, error: "Unauthorized.", code: sig.code } };
  }

  if (!senderAllowed(f, /** @type {string} */ (env.REPORTS_TO))) {
    log("[reports-reply] ignored: sender not allowed");
    return { status: 200, body: { ok: true, stored: false } };
  }

  const raw = f["stripped-text"]?.trim() ? f["stripped-text"] : f["body-plain"];
  const prepared = prepareReplyBody(raw);
  if (!prepared.ok) {
    if (prepared.code === "secret") {
      log(`[reports-reply] refused: ${secretRefusal(prepared.pattern)}`);
      return { status: 200, body: { ok: true, stored: false, code: "secret" } };
    }
    log("[reports-reply] ignored: the reply has no text");
    return { status: 200, body: { ok: true, stored: false, code: "empty" } };
  }

  const note = replyNote({ subject: f.subject, body: prepared.body, kind: prepared.kind });
  let saved;
  try {
    saved = await storeReplyNote(sql, note);
  } catch (err) {
    if (isMissingRelation(err, "operator_task_note")) {
      log("[reports-reply] not stored: operator_task_note is missing (migration 0012)");
      return { status: 503, body: { ok: false, error: `${NOTES_MISSING} The reply was not stored; Mailgun retries it.`, code: "no_table" } };
    }
    const name = err instanceof Error ? err.name : "unknown error";
    log(`[reports-reply] not stored: database error (${name})`);
    return { status: 500, body: { ok: false, error: `The reply was not stored (${name}); Mailgun retries it.`, code: "db_error" } };
  }
  if (!saved) {
    log("[reports-reply] not stored: the insert returned no row");
    return { status: 500, body: { ok: false, error: "The reply was not stored; Mailgun retries it.", code: "db_error" } };
  }
  log(
    `[reports-reply] ${saved.inserted ? "stored" : "already stored"} ${note.kind} ${saved.id} for ${note.task_key}${prepared.truncated ? " (cut to the note limit)" : ""}`,
  );
  return { status: 200, body: saved.inserted ? { ok: true, stored: true, id: saved.id } : { ok: true, stored: true, id: saved.id, duplicate: true } };
}
