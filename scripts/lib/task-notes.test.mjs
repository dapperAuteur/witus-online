// Unit tests for /admin/tasks filters and task notes: the ?tier= mapping, note validation (kind,
// length, secret refusal), the thread and its labels, id-prefix lookup and the terminal report.
// No database, no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { NOTES_FILTER, parseTaskFilter, TIER_SLUGS, TIERS, tierSlug } from "../../lib/operator-tasks/core.mjs";
import {
  buildThread,
  canDeleteNote,
  cleanNoteText,
  formatNotesReport,
  formatUtc,
  isMissingRelation,
  noteBadge,
  noteStatus,
  noteTaskPath,
  NOTE_MAX,
  NOTES_HINT,
  reportOfKey,
  reportReplyKey,
  reportReplyPath,
  resolveIdPrefix,
  secretRefusal,
  validateNote,
} from "../../lib/operator-tasks/notes.mjs";

test("tier slugs line up with TIERS and round-trip through parseTaskFilter", () => {
  assert.equal(TIER_SLUGS.length, TIERS.length);
  TIERS.forEach((label, tier) => {
    const slug = tierSlug(tier);
    assert.equal(typeof slug, "string");
    assert.deepEqual(parseTaskFilter(slug), { kind: "tier", tier, slug, label });
  });
  assert.equal(tierSlug(9), null);
  assert.equal(parseTaskFilter("launch").label, "Launch or deadline");
});

test("parseTaskFilter: notes, case and arrays; anything unknown means All", () => {
  assert.deepEqual(parseTaskFilter(NOTES_FILTER), { kind: "notes" });
  assert.deepEqual(parseTaskFilter(" Security "), { kind: "tier", tier: 0, slug: "security", label: "Security" });
  assert.equal(parseTaskFilter(["broken", "later"]).slug, "broken");
  for (const v of [undefined, null, "", "urgent", "0", 3, ["nope"], {}]) {
    assert.deepEqual(parseTaskFilter(v), { kind: "all" }, String(v));
  }
});

// Credential-shaped strings are assembled at runtime so this file never holds one literally.
const fake = (prefix, n, ch = "a") => prefix + ch.repeat(n);

test("validateNote accepts notes and questions, trims, and keeps inner newlines", () => {
  assert.deepEqual(validateNote({ kind: "note", body: "  first line\r\nsecond  " }), {
    ok: true,
    kind: "note",
    body: "first line\nsecond",
  });
  assert.equal(validateNote({ kind: "question", body: "Is the deploy green?" }).ok, true);
});

test("validateNote refuses a bad kind, empty text and text over the limit", () => {
  assert.equal(validateNote({ kind: "reply", body: "x" }).code, "bad_request");
  assert.equal(validateNote({ kind: "comment", body: "x" }).code, "bad_request");
  assert.equal(validateNote({ kind: undefined, body: "x" }).code, "bad_request");
  assert.equal(validateNote({ kind: "note", body: "   \n " }).code, "bad_request");
  assert.equal(validateNote({ kind: "note", body: null }).code, "bad_request");
  assert.equal(validateNote({ kind: "note", body: "a".repeat(NOTE_MAX) }).ok, true);
  const long = validateNote({ kind: "note", body: "a".repeat(NOTE_MAX + 1) });
  assert.equal(long.ok, false);
  assert.equal(long.code, "too_long");
  assert.match(long.error, /4,000/);
});

test("validateNote refuses secrets by kind and never echoes the value", () => {
  const jwt = `${fake("eyJ", 20)}.${fake("eyJ", 20)}.${fake("", 20, "s")}`;
  const r = validateNote({ kind: "question", body: `Is this the right token?\n${jwt}` });
  assert.equal(r.ok, false);
  assert.equal(r.code, "secret");
  assert.equal(r.error, "That looks like a JWT-looking token. Keep keys out of notes.");
  assert.equal(r.error.includes(jwt), false);
  const pg = `postgresql://owner:${fake("npg_", 12, "Q")}@ep-x.neon.tech/db`;
  const r2 = validateNote({ kind: "note", body: pg });
  assert.equal(r2.code, "secret");
  assert.equal(r2.error.includes("npg_"), false);
  assert.equal(secretRefusal("AWS access key id"), "That looks like an AWS access key id. Keep keys out of notes.");
  // Placeholders are fine.
  assert.equal(validateNote({ kind: "note", body: "Set sk_live_... in the dashboard" }).ok, true);
});

test("validateNote with allowReply takes replies and refuses email addresses in them", () => {
  assert.deepEqual(validateNote({ kind: "reply", body: "Done; the deploy is green." }, { allowReply: true }), {
    ok: true,
    kind: "reply",
    body: "Done; the deploy is green.",
  });
  const r = validateNote({ kind: "reply", body: "Ask someone@example.org" }, { allowReply: true });
  assert.equal(r.code, "email");
});

test("isMissingRelation reads wrapped errors and matches the table name exactly", () => {
  const pg = new Error('relation "operator_task_note" does not exist');
  const wrapped = new Error("Failed query: select ...", { cause: pg });
  assert.equal(isMissingRelation(pg, "operator_task_note"), true);
  assert.equal(isMissingRelation(wrapped, "operator_task_note"), true);
  assert.equal(isMissingRelation(wrapped, "operator_task"), false);
  assert.equal(isMissingRelation(new Error('relation "public.operator_task" does not exist'), "operator_task"), true);
  assert.equal(isMissingRelation(new Error("timeout"), "operator_task_note"), false);
  assert.equal(isMissingRelation(undefined, "operator_task_note"), false);
});

test("cleanNoteText strips terminal control characters but keeps tabs and newlines", () => {
  assert.equal(cleanNoteText("a\u001b[31mred\u0007\tb\nc"), "a[31mred\tb\nc");
});

const note = (over) => ({
  id: "00000000-0000-4000-8000-000000000001",
  kind: "note",
  body: "x",
  isClaude: false,
  mine: true,
  replyTo: null,
  createdAt: "2026-12-10T10:00:00.000Z",
  seenAt: null,
  ...over,
});

test("buildThread puts replies under their parent and keeps orphans visible", () => {
  const q = note({ id: "q1", kind: "question", createdAt: "2026-12-10T09:00:00.000Z" });
  const n = note({ id: "n1", createdAt: "2026-12-10T11:00:00.000Z" });
  const r = note({ id: "r1", kind: "reply", isClaude: true, mine: false, replyTo: "q1", createdAt: "2026-12-10T12:00:00.000Z" });
  const orphan = note({ id: "r2", kind: "reply", isClaude: true, mine: false, replyTo: "gone", createdAt: "2026-12-10T08:00:00.000Z" });
  const thread = buildThread([n, r, q, orphan]);
  assert.deepEqual(
    thread.map((e) => [e.id, e.replies.map((x) => x.id)]),
    [
      ["r2", []],
      ["q1", ["r1"]],
      ["n1", []],
    ],
  );
});

test("noteStatus and canDeleteNote", () => {
  assert.equal(noteStatus({ kind: "question", seenAt: null, replies: [] }).label, "Waiting for Claude");
  assert.equal(noteStatus({ kind: "question", seenAt: "t", replies: [{}] }).label, "Answered");
  assert.equal(noteStatus({ kind: "question", seenAt: "t", replies: [] }).label, "Seen by Claude, no reply");
  assert.equal(noteStatus({ kind: "note", seenAt: null, replies: [] }).label, "Not read yet");
  assert.equal(noteStatus({ kind: "note", seenAt: "t", replies: [] }).label, "Read by Claude");
  assert.equal(noteStatus({ kind: "reply", seenAt: null, replies: [] }), null);
  assert.equal(canDeleteNote({ mine: true, kind: "question", replies: [] }), true);
  assert.equal(canDeleteNote({ mine: true, kind: "question", replies: [{}] }), false);
  assert.equal(canDeleteNote({ mine: false, kind: "note", replies: [] }), false);
  assert.equal(canDeleteNote({ mine: true, kind: "reply", replies: [] }), false);
});

test("noteBadge: waiting questions first, else the count, else nothing", () => {
  assert.deepEqual(noteBadge({ waiting: 1, total: 3 }), { text: "1 question waiting", tone: "amber" });
  assert.deepEqual(noteBadge({ waiting: 2, total: 2 }), { text: "2 questions waiting", tone: "amber" });
  assert.deepEqual(noteBadge({ waiting: 0, total: 1 }), { text: "1 note", tone: "slate" });
  assert.deepEqual(noteBadge({ waiting: 0, total: 2 }), { text: "2 notes", tone: "slate" });
  assert.equal(noteBadge({ waiting: 0, total: 0 }), null);
  assert.equal(noteBadge(undefined), null);
});

test("resolveIdPrefix: unique prefix, ambiguous, unknown, too short", () => {
  const ids = ["3f2a9c10-1111-4000-8000-000000000001", "3f2a9c10-2222-4000-8000-000000000002", "aa11bb22-0000-4000-8000-000000000003"];
  assert.deepEqual(resolveIdPrefix("AA11BB22", ids), { ok: true, id: ids[2] });
  assert.deepEqual(resolveIdPrefix("3f2a9c10-1", ids), { ok: true, id: ids[0] });
  const amb = resolveIdPrefix("3f2a9c10", ids);
  assert.equal(amb.ok, false);
  assert.match(amb.error, /matches 2 notes/);
  assert.match(resolveIdPrefix("deadbeef", ids).error, /No note id starts with deadbeef/);
  assert.match(resolveIdPrefix("3f2a9c1", ids).error, /first 8 characters/);
  assert.match(resolveIdPrefix("3f2a9c1%", ids).error, /not a note id/);
});

const row = (over) => ({
  id: "3f2a9c10-1111-4000-8000-000000000001",
  task_key: "witus-online/141-admin-tasks.md",
  app: "witus-online",
  app_name: "WitUS",
  task_number: "141",
  task_title: "Admin tasks page",
  repo_path: "/repo/witus",
  task_file: "141-admin-tasks.md",
  kind: "question",
  body: "Is the deploy green?\nSecond line",
  author: "owner",
  reply_to: null,
  created_at: new Date("2026-12-10T14:05:30Z"),
  seen_at: null,
  task_open: true,
  ...over,
});

test("formatUtc and noteTaskPath", () => {
  assert.equal(formatUtc(new Date("2026-12-10T14:05:30Z")), "2026-12-10 14:05 UTC");
  assert.equal(formatUtc("2026-12-10T14:05:30Z"), "2026-12-10 14:05 UTC");
  assert.equal(formatUtc("nope"), "unknown time");
  assert.equal(noteTaskPath(row()), "/repo/witus/plans/user-tasks/141-admin-tasks.md");
  assert.equal(noteTaskPath(row({ task_file: null })), "/repo/witus/plans/user-tasks/00-descriptions.md (row #141)");
});

test("formatNotesReport groups by app, oldest first, indents the body and ends with the hint", () => {
  const out = formatNotesReport([
    row({ id: "bbbbbbbb-0000-4000-8000-000000000002", created_at: new Date("2026-12-10T15:00:00Z"), kind: "note", body: "Later" }),
    row(),
    row({ id: "cccccccc-0000-4000-8000-000000000003", app: "flashlearn-ai", app_name: "FlashLearnAI", task_number: null, task_file: null, task_title: "Row only", task_open: false }),
  ]);
  const lines = out.split("\n");
  assert.equal(lines[0], "Notes and questions from the site (3):");
  assert.equal(lines[1], "  FlashLearnAI (flashlearn-ai)");
  assert.equal(lines[2], "    cccccccc  question  Row only  (task closed)");
  assert.equal(lines[3], "      /repo/witus/plans/user-tasks/00-descriptions.md");
  assert.ok(lines.includes("  WitUS (witus-online)"));
  const first = lines.indexOf("    3f2a9c10  question  #141 Admin tasks page");
  const later = lines.indexOf("    bbbbbbbb  note  #141 Admin tasks page");
  assert.ok(first > 0 && later > first, "oldest first within an app");
  assert.equal(lines[first + 1], "      /repo/witus/plans/user-tasks/141-admin-tasks.md");
  assert.equal(lines[first + 2], "      2026-12-10 14:05 UTC");
  assert.equal(lines[first + 3], "        Is the deploy green?");
  assert.equal(lines[first + 4], "        Second line");
  assert.equal(lines.at(-1), NOTES_HINT);
});

test("formatNotesReport: replies, seen times, the empty line, and control characters", () => {
  const out = formatNotesReport(
    [
      row({ kind: "reply", author: "claude", reply_to: "3f2a9c10-1111-4000-8000-000000000001", id: "dddddddd-0000-4000-8000-000000000004", body: "Green.\u001b[2J" }),
      row({ seen_at: new Date("2026-12-10T16:00:00Z") }),
    ],
    { heading: "All notes and questions" },
  );
  assert.match(out, /^All notes and questions \(2\):/);
  assert.match(out, /dddddddd {2}reply to 3f2a9c10/);
  assert.match(out, /2026-12-10 14:05 UTC; by Claude/);
  assert.match(out, /2026-12-10 14:05 UTC; seen 2026-12-10 16:00 UTC/);
  assert.equal(out.includes("\u001b"), false);
  assert.equal(
    formatNotesReport([row()], { script: "/abs/witus/scripts/task-notes.mjs" }).split("\n").at(-1),
    'answer: node /abs/witus/scripts/task-notes.mjs --reply <id> --text "..."   acknowledge: node /abs/witus/scripts/task-notes.mjs --seen <id>',
  );
  assert.equal(formatNotesReport([]), "No unread notes or questions.");
  assert.equal(formatNotesReport([], { empty: "No notes." }), "No notes.");
});

test("report replies: the key, its report and where the report lives", () => {
  assert.equal(reportReplyKey("2026-12-14-0700"), "report:2026-12-14-0700");
  assert.equal(reportReplyKey(null), "report:unknown");
  assert.equal(reportReplyKey("2026-12-14-0700; drop"), "report:unknown");
  assert.deepEqual(reportOfKey("report:2026-12-14-0700"), { stamp: "2026-12-14-0700", label: "2026-12-14 07:00" });
  assert.equal(reportOfKey("report:unknown"), null);
  assert.equal(reportOfKey("witus-online/141-admin-tasks.md"), null);
  assert.equal(reportReplyPath({ repo_path: "/repo/witus/", task_key: "report:2026-12-14-0700" }), "/repo/witus/plans/reports/status/2026-12-14-0700.md");
  assert.equal(reportReplyPath({ repo_path: "/repo/witus", task_key: "report:unknown" }), "/repo/witus/plans/reports/status/");
});

test("formatNotesReport: a report reply prints as one, never as a closed task", () => {
  const reply = (over) =>
    row({
      id: "eeeeeeee-0000-4000-8000-000000000005",
      task_key: "report:2026-12-14-0700",
      task_number: null,
      task_title: "Reply to the status report of 2026-12-14 07:00",
      task_file: null,
      kind: "note",
      body: "Merge the bundle first.",
      author: "email-reply",
      task_open: false,
      ...over,
    });
  const lines = formatNotesReport([reply(), row()]).split("\n");
  const at = lines.indexOf("    eeeeeeee  note  Reply to the status report of 2026-12-14 07:00  (reply to the 2026-12-14 07:00 report)");
  assert.ok(at > 0, lines.join("\n"));
  assert.equal(lines[at + 1], "      /repo/witus/plans/reports/status/2026-12-14-0700.md");
  assert.equal(lines[at + 2], "      2026-12-10 14:05 UTC");
  assert.equal(lines[at + 3], "        Merge the bundle first.");
  assert.equal(lines.some((l) => l.includes("(task closed)")), false);
  // The other note in the same report prints exactly as before.
  assert.ok(lines.includes("    3f2a9c10  question  #141 Admin tasks page"));
  assert.ok(lines.includes("      /repo/witus/plans/user-tasks/141-admin-tasks.md"));

  const unknown = formatNotesReport([reply({ task_key: "report:unknown", task_title: "Reply to a status report", kind: "question" })]).split("\n");
  assert.equal(unknown[2], "    eeeeeeee  question  Reply to a status report  (reply to a status report)");
  assert.equal(unknown[3], "      /repo/witus/plans/reports/status/");
  // An open task row never applies to a report key, but the label wins either way.
  assert.match(formatNotesReport([reply({ task_open: true })]), /\(reply to the 2026-12-14 07:00 report\)/);
});
