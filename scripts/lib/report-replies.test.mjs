// Unit tests for replies to a status report by email: POST /api/reports/reply's checks
// (lib/reports/reply-core.mjs: Mailgun's signature, the allowed sender, the report stamp from the
// subject, the note text and its kind, the insert and its retry guard) and the summary email's
// Reply-To (lib/reports/status-core.mjs summaryMessage). Fake values only; the database is a fake
// tagged-template `sql` that keeps rows in memory. No network, no Mailgun, no real database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  bareAddress,
  checkReplyEnv,
  handleReportReply,
  MAX_AGE_MS,
  MAX_FUTURE_MS,
  parseReportStamp,
  prepareReplyBody,
  REPLY_AUTHOR,
  REPLY_RUNBOOK,
  replyKind,
  replyNote,
  senderAllowed,
  verifyMailgunSignature,
} from "../../lib/reports/reply-core.mjs";
import { NOTE_MAX } from "../../lib/operator-tasks/notes.mjs";
import { checkReportsEnv, REPLY_LINE, REPORTS_FROM_DEFAULT, summaryMessage } from "../../lib/reports/status-core.mjs";

const KEY = "fake-signing-key-not-real-0123456789";
const BAM = "reports@example.test";
const ENV = { MAILGUN_WEBHOOK_SIGNING_KEY: KEY, REPORTS_TO: BAM };
const NOW = Date.UTC(2026, 11, 14, 13, 0, 0);
const SUBJECT = "Re: WitUS status, Monday 2026-12-14, 07:00";

/** A form the way Mailgun signs it: hex HMAC-SHA256 of timestamp + token. */
function signed(over = {}, { key = KEY, at = NOW } = {}) {
  const timestamp = String(Math.floor(at / 1000));
  const token = "a".repeat(50);
  const signature = createHmac("sha256", key).update(timestamp + token).digest("hex");
  return {
    timestamp,
    token,
    signature,
    sender: BAM,
    from: `BAM <${BAM}>`,
    recipient: "reports-reply@mg.example.test",
    subject: SUBJECT,
    "stripped-text": "Looks fine.",
    "body-plain": "Looks fine.\n\nOn Mon, Dec 14, 2026, WitUS <noreply@mg.example.test> wrote:\n> quoted report",
    "Message-Id": "<fake-1@mail.example.test>",
    ...over,
  };
}

/**
 * An in-memory operator_task_note that answers storeReplyNote's one statement: the values come in
 * the order the statement binds them (key, body, window, then the insert's columns).
 */
function fakeDb({ fail } = {}) {
  const rows = [];
  const calls = [];
  const sql = async (strings, ...values) => {
    calls.push({ text: strings.join("?"), values });
    if (fail) throw fail;
    const [key, body, , iKey, app, appName, title, repoPath, kind, iBody, author] = values;
    const hit = rows.find((r) => r.task_key === key && r.body === body);
    if (hit) return [{ id: hit.id, inserted: false }];
    const id = `00000000-0000-4000-8000-${String(rows.length + 1).padStart(12, "0")}`;
    rows.push({ id, task_key: iKey, app, app_name: appName, task_title: title, repo_path: repoPath, kind, body: iBody, author });
    return [{ id, inserted: true }];
  };
  return { sql, rows, calls };
}

async function post(fields, { env = ENV, db = fakeDb(), now = NOW } = {}) {
  const logs = [];
  const res = await handleReportReply({ fields, env, nowMs: now, sql: db.sql, log: (l) => logs.push(l) });
  return { ...res, logs, db };
}

/** No log line may hold an address or the reply's words. */
function assertQuietLogs(logs, ...words) {
  for (const line of logs) {
    assert.ok(!line.includes("@"), `log line holds an address: ${line}`);
    for (const w of words) assert.ok(!line.includes(w), `log line holds "${w}": ${line}`);
  }
}

// ── Environment ────────────────────────────────────────────────────────────────────────────────

test("env: a missing signing key or reports address is a labelled 503 naming it, never its value", () => {
  assert.equal(checkReplyEnv(ENV), null);
  const noKey = checkReplyEnv({ ...ENV, MAILGUN_WEBHOOK_SIGNING_KEY: undefined });
  assert.equal(noKey.status, 503);
  assert.equal(noKey.variable, "MAILGUN_WEBHOOK_SIGNING_KEY");
  assert.ok(noKey.error.includes("MAILGUN_WEBHOOK_SIGNING_KEY") && noKey.error.includes(REPLY_RUNBOOK));
  assert.equal(checkReplyEnv({ ...ENV, MAILGUN_WEBHOOK_SIGNING_KEY: "  " })?.code, "signing_key_missing");
  assert.equal(checkReplyEnv({ ...ENV, REPORTS_TO: undefined })?.variable, "REPORTS_TO");
  assert.equal(checkReplyEnv({ ...ENV, REPORTS_TO: "a@example.test, b@example.test" })?.code, "reports_to_missing");
  for (const r of [noKey, checkReplyEnv({ ...ENV, REPORTS_TO: "" })]) {
    for (const v of Object.values(ENV)) assert.ok(!r.error.includes(v), "error leaks a value");
  }
});

test("route: the 503 comes before anything else, even with no form", async () => {
  const r = await post(null, { env: { REPORTS_TO: BAM } });
  assert.equal(r.status, 503);
  assert.equal(r.body.code, "signing_key_missing");
  assert.equal(r.db.calls.length, 0);
});

// ── Signature ──────────────────────────────────────────────────────────────────────────────────

test("signature: Mailgun's HMAC passes; a wrong key, a changed token or a bad shape fails", () => {
  const f = signed();
  assert.deepEqual(verifyMailgunSignature(f, KEY, NOW), { ok: true });
  assert.deepEqual(verifyMailgunSignature({ ...f, signature: f.signature.toUpperCase() }, KEY, NOW), { ok: true });
  assert.equal(verifyMailgunSignature(f, "another-key", NOW).code, "bad_signature");
  assert.equal(verifyMailgunSignature({ ...f, token: `${f.token}b` }, KEY, NOW).code, "bad_signature");
  assert.equal(verifyMailgunSignature({ ...f, signature: "00".repeat(32) }, KEY, NOW).code, "bad_signature");
  assert.equal(verifyMailgunSignature({ ...f, signature: "zz" }, KEY, NOW).code, "bad_signature");
  assert.equal(verifyMailgunSignature({ ...f, timestamp: "12ab" }, KEY, NOW).code, "bad_signature");
});

test("signature: a missing field or key is missing_signature", () => {
  const f = signed();
  for (const name of ["timestamp", "token", "signature"]) {
    assert.equal(verifyMailgunSignature({ ...f, [name]: undefined }, KEY, NOW).code, "missing_signature", name);
    assert.equal(verifyMailgunSignature({ ...f, [name]: "" }, KEY, NOW).code, "missing_signature", name);
  }
  assert.equal(verifyMailgunSignature(f, "", NOW).code, "missing_signature");
  assert.equal(verifyMailgunSignature({}, KEY, NOW).code, "missing_signature");
});

test("signature: a day old passes (Mailgun retries for hours), older or far ahead is stale", () => {
  const at = (ms) => verifyMailgunSignature(signed({}, { at: ms }), KEY, NOW);
  assert.equal(at(NOW - 8 * 60 * 60 * 1000).ok, true);
  assert.equal(at(NOW - MAX_AGE_MS + 1000).ok, true);
  assert.equal(at(NOW - MAX_AGE_MS - 1000).code, "stale_signature");
  assert.equal(at(NOW + MAX_FUTURE_MS - 1000).ok, true);
  assert.equal(at(NOW + MAX_FUTURE_MS + 1000).code, "stale_signature");
});

test("route: a bad, missing or stale signature is a 401 and stores nothing", async () => {
  for (const fields of [null, {}, { ...signed(), signature: "ab".repeat(32) }, signed({}, { at: NOW - 2 * MAX_AGE_MS })]) {
    const r = await post(fields);
    assert.equal(r.status, 401);
    assert.equal(r.body.ok, false);
    assert.equal(r.db.calls.length, 0);
    assertQuietLogs(r.logs);
  }
  assert.equal((await post(signed({}, { key: "wrong" }))).body.code, "bad_signature");
});

// ── Sender ─────────────────────────────────────────────────────────────────────────────────────

test("sender: the bare address from the envelope or From, case-insensitive", () => {
  assert.equal(bareAddress("BAM <Reports@Example.TEST>"), "reports@example.test");
  assert.equal(bareAddress(' "Anthony, M." <reports@example.test> '), "reports@example.test");
  assert.equal(bareAddress("reports@example.test"), "reports@example.test");
  assert.equal(bareAddress("not an address"), null);
  assert.equal(bareAddress(undefined), null);
  assert.equal(senderAllowed({ sender: "REPORTS@example.test" }, BAM), true);
  assert.equal(senderAllowed({ sender: "bounce+x@other.test", from: `Me <${BAM}>` }, BAM), true);
  assert.equal(senderAllowed({ sender: BAM, from: "someone@other.test" }, BAM), true);
  assert.equal(senderAllowed({ sender: "someone@other.test", from: "Someone <someone@other.test>" }, BAM), false);
  assert.equal(senderAllowed({ sender: `x${BAM}`, from: `${BAM}.evil.test` }, BAM), false);
  assert.equal(senderAllowed({}, BAM), false);
  assert.equal(senderAllowed({ sender: BAM }, "not an address"), false);
});

test("route: another sender is a 200 stored:false (no retry), logged without the address", async () => {
  const r = await post(signed({ sender: "someone@other.test", from: "Someone <someone@other.test>" }));
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { ok: true, stored: false });
  assert.deepEqual(r.logs, ["[reports-reply] ignored: sender not allowed"]);
  assert.equal(r.db.calls.length, 0);
});

// ── Subject, kind, text ────────────────────────────────────────────────────────────────────────

test("stamp: parsed from the report subject behind any Re: or Fwd:, else none", () => {
  const want = { stamp: "2026-12-14-0700", label: "2026-12-14 07:00" };
  assert.deepEqual(parseReportStamp("Re: WitUS status, Monday 2026-12-14, 07:00"), want);
  assert.deepEqual(parseReportStamp("RE: Fwd: WitUS status, Monday 2026-12-14, 07:00"), want);
  assert.deepEqual(parseReportStamp("WitUS status, Monday 2026-12-14, 07:00"), want);
  assert.deepEqual(parseReportStamp("Re:  WitUS status,  Monday\t2026-12-14, 07:00"), want);
  assert.deepEqual(parseReportStamp("Re: WitUS status report 2026-12-14-1900"), { stamp: "2026-12-14-1900", label: "2026-12-14 19:00" });
  assert.equal(parseReportStamp("Re: WitUS status, Sunday 2026-12-13, sample"), null);
  assert.equal(parseReportStamp("Re: WitUS status, Monday 2026-02-30, 07:00"), null);
  assert.equal(parseReportStamp("Re: WitUS status, Monday 2026-12-14, 25:00"), null);
  assert.equal(parseReportStamp("Re: lunch on 2026-12-14, 07:00?"), null);
  assert.equal(parseReportStamp(""), null);
  assert.equal(parseReportStamp(undefined), null);
});

test("note: the key, title and fixed fields; author is never an address", () => {
  const n = replyNote({ subject: SUBJECT, body: "ok", kind: "note" });
  assert.deepEqual(n, {
    task_key: "report:2026-12-14-0700",
    app: "witus-online",
    app_name: "WitUS",
    task_number: null,
    task_title: "Reply to the status report of 2026-12-14 07:00",
    repo_path: "/Users/bam/Code_NOiCloud/ai-builds/gemini/witus",
    task_file: null,
    kind: "note",
    body: "ok",
    author: REPLY_AUTHOR,
  });
  assert.equal(REPLY_AUTHOR, "email-reply");
  const unknown = replyNote({ subject: "Re: something else", body: "ok", kind: "question" });
  assert.equal(unknown.task_key, "report:unknown");
  assert.equal(unknown.task_title, "Reply to a status report");
});

test("kind: a question mark makes a question, else a note", () => {
  assert.equal(replyKind("Is the deploy green?"), "question");
  assert.equal(replyKind("Merge it. Why not?\nThanks"), "question");
  assert.equal(replyKind("Merge it."), "note");
  assert.equal(replyKind(""), "note");
});

test("text: cleaned, addresses replaced, kind read from it", () => {
  const r = prepareReplyBody("  Ship it?\r\nCopy reports@example.test on it.\u0007  ");
  assert.deepEqual(r, { ok: true, body: "Ship it?\nCopy <address> on it.", kind: "question", truncated: false });
  assert.deepEqual(prepareReplyBody("   \n "), { ok: false, code: "empty" });
  assert.deepEqual(prepareReplyBody(undefined), { ok: false, code: "empty" });
});

test("text: over the limit is cut to NOTE_MAX with a marker, not refused", () => {
  const long = `${"word ".repeat(1200)}end`;
  const r = prepareReplyBody(long);
  assert.equal(r.ok, true);
  assert.equal(r.truncated, true);
  assert.ok(r.body.length <= NOTE_MAX, `${r.body.length} > ${NOTE_MAX}`);
  assert.match(r.body, /\n\[cut: the reply had 6,003 characters; the first part is kept\]$/);
  assert.ok(r.body.startsWith("word word"));
  const exact = prepareReplyBody("a".repeat(NOTE_MAX));
  assert.equal(exact.truncated, false);
  assert.equal(exact.body.length, NOTE_MAX);
});

// Credential-shaped strings are assembled at runtime so this file never holds one literally.
const fake = (prefix, n, ch = "a") => prefix + ch.repeat(n);

test("text: a secret is refused by pattern name, even past the limit or inside a connection string", () => {
  const jwt = `${fake("eyJ", 20)}.${fake("eyJ", 20)}.${fake("", 20, "s")}`;
  assert.deepEqual(prepareReplyBody(`Is this right?\n${jwt}`), { ok: false, code: "secret", pattern: "JWT-looking token" });
  assert.equal(prepareReplyBody(`${"x".repeat(NOTE_MAX + 100)}\n${jwt}`).code, "secret");
  const pg = `postgresql://owner:${fake("npg_", 12, "Q")}@ep-x.neon.tech/db`;
  assert.deepEqual(prepareReplyBody(`use ${pg}`), { ok: false, code: "secret", pattern: "connection string with a password" });
});

test("route: a secret is a 200 stored:false with code secret; the log names the pattern only", async () => {
  const jwt = `${fake("eyJ", 20)}.${fake("eyJ", 20)}.${fake("", 20, "s")}`;
  const r = await post(signed({ "stripped-text": `token: ${jwt}` }));
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { ok: true, stored: false, code: "secret" });
  assert.deepEqual(r.logs, ["[reports-reply] refused: That looks like a JWT-looking token. Keep keys out of notes."]);
  assert.equal(r.db.calls.length, 0);
  assertQuietLogs(r.logs, jwt.slice(0, 10));
});

test("route: an empty reply is a 200 stored:false with code empty", async () => {
  const r = await post(signed({ "stripped-text": "  ", "body-plain": "" }));
  assert.deepEqual(r.body, { ok: true, stored: false, code: "empty" });
  assert.equal(r.db.calls.length, 0);
});

// ── Store ──────────────────────────────────────────────────────────────────────────────────────

test("route: a good reply is stored as a note for the next session", async () => {
  const r = await post(signed({ "stripped-text": "Merge the bundle first. Is task 12 still open?" }));
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { ok: true, stored: true, id: "00000000-0000-4000-8000-000000000001" });
  assert.equal(r.db.rows.length, 1);
  assert.deepEqual(r.db.rows[0], {
    id: "00000000-0000-4000-8000-000000000001",
    task_key: "report:2026-12-14-0700",
    app: "witus-online",
    app_name: "WitUS",
    task_title: "Reply to the status report of 2026-12-14 07:00",
    repo_path: "/Users/bam/Code_NOiCloud/ai-builds/gemini/witus",
    kind: "question",
    body: "Merge the bundle first. Is task 12 still open?",
    author: "email-reply",
  });
  assert.match(r.db.calls[0].text, /INSERT INTO operator_task_note/);
  for (const v of r.db.calls[0].values) assert.ok(!String(v).includes("@"), "a bound value holds an address");
  assert.deepEqual(r.logs, ["[reports-reply] stored question 00000000-0000-4000-8000-000000000001 for report:2026-12-14-0700"]);
  assertQuietLogs(r.logs, "bundle", "task 12");
});

test("route: stripped-text first, body-plain when it is missing or blank", async () => {
  const a = await post(signed({ "stripped-text": undefined, "body-plain": "From the plain body." }));
  assert.equal(a.db.rows[0].body, "From the plain body.");
  const b = await post(signed({ "stripped-text": " \n", "body-plain": "Plain again." }));
  assert.equal(b.db.rows[0].body, "Plain again.");
  const c = await post(signed());
  assert.equal(c.db.rows[0].body, "Looks fine.");
});

test("route: a subject without a report stamp is stored under report:unknown", async () => {
  const r = await post(signed({ subject: "Re: a question" }));
  assert.equal(r.db.rows[0].task_key, "report:unknown");
  assert.equal(r.db.rows[0].task_title, "Reply to a status report");
});

test("route: a Mailgun retry of the same reply is not stored twice", async () => {
  const db = fakeDb();
  const first = await post(signed(), { db });
  const again = await post(signed(), { db });
  assert.deepEqual(first.body, { ok: true, stored: true, id: "00000000-0000-4000-8000-000000000001" });
  assert.deepEqual(again.body, { ok: true, stored: true, id: "00000000-0000-4000-8000-000000000001", duplicate: true });
  assert.equal(db.rows.length, 1);
  assert.match(again.logs[0], /^\[reports-reply\] already stored note /);
  assert.match(db.calls[0].text, /created_at > now\(\) - \?::interval/);
  assert.equal(db.calls[0].values[2], "24 hours");
  const other = await post(signed({ "stripped-text": "A different reply." }), { db });
  assert.equal(other.body.duplicate, undefined);
  assert.equal(db.rows.length, 2);
});

test("route: a missing table is a 503 (Mailgun retries), another database error a 500", async () => {
  const missing = new Error("Failed query: insert ...");
  missing.cause = new Error('relation "operator_task_note" does not exist');
  const a = await post(signed(), { db: fakeDb({ fail: missing }) });
  assert.equal(a.status, 503);
  assert.equal(a.body.code, "no_table");
  assert.match(a.body.error, /migration 0012/);
  const b = await post(signed(), { db: fakeDb({ fail: new TypeError("fetch failed") }) });
  assert.equal(b.status, 500);
  assert.equal(b.body.code, "db_error");
  assertQuietLogs([...a.logs, ...b.logs], "Looks fine");
});

// ── The summary email's Reply-To ───────────────────────────────────────────────────────────────

const REPORT_ENV = {
  REPORTS_SECRET: "test-secret-not-real-0123456789",
  REPORTS_TO: "reports@example.test",
  REPORTS_KINDLE_TO: "kindle@example.test",
  MAILGUN_API_KEY: "key-fake",
  MAILGUN_DOMAIN: "mg.example.test",
};
const REPORT = { subject: "WitUS status, Monday 2026-12-14, 07:00", summaryText: "# WitUS status\n\nAll green.\n", summaryHtml: "<h1>WitUS status</h1>\n<p>All green.</p>\n" };

test("summary email: without REPORTS_REPLY_TO, exactly the message from before (no Reply-To, no line)", () => {
  assert.deepEqual(summaryMessage(REPORT_ENV, REPORT), {
    to: "reports@example.test",
    from: REPORTS_FROM_DEFAULT,
    subject: REPORT.subject,
    text: REPORT.summaryText,
    html: REPORT.summaryHtml,
    domain: "mg.example.test",
    headers: { "X-Witus-Report": "status" },
  });
  assert.equal("replyTo" in summaryMessage({ ...REPORT_ENV, REPORTS_REPLY_TO: "  " }, REPORT), false);
});

test("summary email: with REPORTS_REPLY_TO, the Reply-To and one last line in both bodies", () => {
  const m = summaryMessage({ ...REPORT_ENV, REPORTS_REPLY_TO: " reports-reply@mg.example.test " }, REPORT);
  assert.equal(m.replyTo, "reports-reply@mg.example.test");
  assert.equal(REPLY_LINE, "Reply to this email: your reply reaches the next Claude session.");
  assert.equal(m.text, `# WitUS status\n\nAll green.\n\n${REPLY_LINE}\n`);
  assert.equal(m.html, `<h1>WitUS status</h1>\n<p>All green.</p>\n<p>${REPLY_LINE}</p>\n`);
  assert.equal(m.to, "reports@example.test");
  assert.deepEqual(m.headers, { "X-Witus-Report": "status" });
  const doc = summaryMessage({ ...REPORT_ENV, REPORTS_REPLY_TO: "r@mg.example.test" }, { ...REPORT, summaryHtml: "<html><body><p>x</p></body></html>" });
  assert.equal(doc.html, `<html><body><p>x</p><p>${REPLY_LINE}</p>\n</body></html>`);
});

test("env: REPORTS_REPLY_TO is optional, but when set it must be one plain address", () => {
  assert.equal(checkReportsEnv(REPORT_ENV), null);
  assert.equal(checkReportsEnv({ ...REPORT_ENV, REPORTS_REPLY_TO: "reports-reply@mg.example.test" }), null);
  const bad = checkReportsEnv({ ...REPORT_ENV, REPORTS_REPLY_TO: "a@example.test, b@example.test" });
  assert.equal(bad?.status, 503);
  assert.equal(bad.code, "reports_reply_to_invalid");
  assert.ok(bad.error.includes("REPORTS_REPLY_TO") && !bad.error.includes("a@example.test"));
});
