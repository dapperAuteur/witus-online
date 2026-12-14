// The WitUS Inbox contract (witus plans/46, 2026-12-09). The Inbox refuses the WHOLE submission
// (400) when submitter_email fails zod 4's email check or submitter_name is empty. These tests
// fail on the old behavior: the loose email regex the forms used, a blank name sent as "",
// a refusal that nobody logged, and env non-null assertions that threw inside after().
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import {
  INBOX_EMAIL_MAX,
  INBOX_EMAIL_PATTERN,
  INBOX_FORM_TYPE_MAX,
  INBOX_NAME_MAX,
  capLength,
  isInboxEmail,
  isPermanentRefusal,
  toInboxContract,
} from "../../lib/inbox-contract.mjs";
import { sendToInbox, submitToInbox } from "../../lib/inbox-sender.ts";

// The Inbox's ingest schema, as written in witus-inbox app/api/ingest/route.ts (origin/main,
// 2026-12-09). Rebuilt here with this repo's zod so the tests check against the real validator.
const IngestPayload = z.object({
  form_type: z.string().min(1).max(120),
  submitter_email: z.string().email().max(255).optional(),
  submitter_name: z.string().min(1).max(255).optional(),
  priority: z.enum(["normal", "high"]).default("normal"),
  payload: z.record(z.string(), z.unknown()),
});
const inboxEmail = z.string().email().max(255);

/** The check every form on this site used before 2026-12-09. */
const OLD_LOOSE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Addresses the old check let through and the Inbox refuses. */
const LOOSE_BUT_REFUSED = [
  "a@b.c", // one-letter top-level domain
  "first!last@example.com", // ! in the local part
  "user@münchen.de", // non-ASCII domain
  "user@exa_mple.com", // underscore in the domain
  ".user@example.com", // leading dot
  "us..er@example.com", // double dot
  "user.@example.com", // dot before the @
  "user@-example.com", // domain label starts with a hyphen
  "user@example.c0m", // digit in the top-level domain
  "user@example.com.", // trailing dot
  `${"a".repeat(250)}@x.com`, // 256 characters
];

const ACCEPTED = [
  "person@example.com",
  "o'brien@example.co.uk",
  "first.last+tag@sub.example.org",
  "x_y-z@ex-ample.io",
  `${"a".repeat(249)}@x.com`, // 255 characters, the limit
];

// The pattern the Inbox runs (zod 4.3.6, witus-inbox package-lock.json on 2026-12-09).
const INBOX_ZOD_4_3_6_EMAIL =
  "^(?!\\.)(?!.*\\.\\.)([A-Za-z0-9_'+\\-\\.]*)[A-Za-z0-9_+-]@([A-Za-z0-9][A-Za-z0-9\\-]*\\.)+[A-Za-z]{2,}$";

test("the email pattern is the Inbox's (zod 4.3.6), and the limits match its schema", () => {
  assert.equal(INBOX_EMAIL_PATTERN.source, INBOX_ZOD_4_3_6_EMAIL);
  assert.equal(INBOX_EMAIL_PATTERN.flags, "");
  assert.equal(INBOX_EMAIL_MAX, 255);
  assert.equal(INBOX_NAME_MAX, 255);
  assert.equal(INBOX_FORM_TYPE_MAX, 120);
});

// This repo's zod (4.6.7 from the lockfile) writes the email pattern differently from the Inbox's
// 4.3.6 but accepts the same addresses, so a text comparison fails while behavior agrees. This test
// compares behavior: every string up to four characters long from an alphabet of the characters
// the two patterns treat differently (dots, quotes, symbols, @, space, newline, non-ASCII), placed
// in the local part, the domain and the top-level domain. It fails if a zod upgrade changes which
// addresses zod accepts; then check the Inbox's installed zod before touching the pattern.
test("isInboxEmail agrees with the installed zod's email check on every short string (fails if zod's behavior drifts)", () => {
  const alphabet = ["a", "Z", "0", "_", "'", "+", "-", ".", "@", "!", " ", "\n", "é"];
  const strings = [""];
  for (let length = 1; length <= 4; length += 1) {
    for (const prefix of strings.filter((s) => s.length === length - 1)) {
      for (const ch of alphabet) strings.push(prefix + ch);
    }
  }
  const shapes = (s) => [s, `${s}@ex.com`, `x${s}y@ex.com`, `x@${s}.com`, `x@ex.${s}`, `x@a${s}b.cd`];
  const disagreements = [];
  for (const s of strings) {
    for (const address of shapes(s)) {
      if (isInboxEmail(address) !== inboxEmail.safeParse(address).success) disagreements.push(address);
    }
  }
  assert.deepEqual(disagreements.slice(0, 10), [], `${disagreements.length} disagreements with zod`);
  assert.ok(strings.length > 30_000, "the corpus was built");
});

test("addresses the old check accepted and the Inbox refuses are now refused at the form", () => {
  for (const address of LOOSE_BUT_REFUSED) {
    assert.equal(OLD_LOOSE_EMAIL.test(address), true, `old check accepted ${address}`);
    assert.equal(inboxEmail.safeParse(address).success, false, `Inbox refuses ${address}`);
    assert.equal(isInboxEmail(address), false, `isInboxEmail refuses ${address}`);
  }
});

test("isInboxEmail agrees with the Inbox's validator on every sample", () => {
  for (const address of [...LOOSE_BUT_REFUSED, ...ACCEPTED, "", " person@example.com", "not-an-email"]) {
    assert.equal(isInboxEmail(address), inboxEmail.safeParse(address).success, address);
  }
  assert.equal(isInboxEmail(undefined), false);
  assert.equal(isInboxEmail(42), false);
});

test("toInboxContract leaves out a blank or whitespace-only name and email instead of sending them", () => {
  for (const blank of ["", " ", "\t\n "]) {
    const shaped = toInboxContract({ form_type: "bvc-feedback", submitter_name: blank, submitter_email: blank, payload: {} });
    assert.equal("submitter_name" in shaped, false, JSON.stringify(blank));
    assert.equal("submitter_email" in shaped, false, JSON.stringify(blank));
    assert.equal(IngestPayload.safeParse(shaped).success, true, JSON.stringify(blank));
  }
  // The old shapes, sent as is, were refused.
  assert.equal(IngestPayload.safeParse({ form_type: "x", submitter_name: "", payload: {} }).success, false);
  assert.equal(IngestPayload.safeParse({ form_type: "x", submitter_email: "a@b.c", payload: {} }).success, false);
});

test("toInboxContract trims and caps, drops a bad priority, and passes the payload through", () => {
  const payload = { note: "  kept as is  ", nested: { a: 1 } };
  const shaped = toInboxContract({
    form_type: "f".repeat(130),
    submitter_name: `  ${"n".repeat(300)}  `,
    submitter_email: "  person@example.com ",
    priority: "urgent", // a value the Inbox refuses
    payload,
  });
  assert.equal(shaped.form_type.length, 120);
  assert.equal(shaped.submitter_name.length, 255);
  assert.equal(shaped.submitter_email, "person@example.com");
  assert.equal("priority" in shaped, false);
  assert.equal(shaped.payload, payload);
  assert.equal(IngestPayload.safeParse(shaped).success, true);

  assert.equal(toInboxContract({ form_type: "x", priority: "high", payload: {} }).priority, "high");
  assert.equal("submitter_email" in toInboxContract({ form_type: "x", submitter_email: "a@b.c", payload: {} }), false);
});

test("capLength never leaves half of a surrogate pair at the end", () => {
  const s = `${"a".repeat(254)}😀`; // 256 code units
  const cut = capLength(s, 255);
  assert.equal(cut.length, 254);
  assert.equal(capLength("short", 255), "short");
});

test("isPermanentRefusal: 4xx is permanent except 408 and 429; 0 and 5xx are temporary", () => {
  for (const status of [400, 401, 403, 404, 413, 422]) assert.equal(isPermanentRefusal(status), true, String(status));
  for (const status of [0, 200, 408, 429, 500, 502, 503]) assert.equal(isPermanentRefusal(status), false, String(status));
});

// ---- the sender ----

const ENV = {
  INBOX_INGEST_URL: "https://inbox.example.test/api/ingest",
  INBOX_SOURCE_SLUG: "witus-online",
  INBOX_INGEST_SECRET: "s".repeat(40),
};

/** A fetch stub that records the request and answers with `status` and `body`. */
function stubFetch(status, body) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  };
  return { calls, fetchImpl };
}

function recordingLog() {
  const lines = [];
  return { lines, log: (message, fields) => lines.push({ message, fields }) };
}

test("sendToInbox signs and sends the shaped body (a blank name never leaves the app)", async () => {
  const { calls, fetchImpl } = stubFetch(200, { ok: true, id: "abc" });
  const result = await sendToInbox({
    inboxUrl: ENV.INBOX_INGEST_URL,
    sourceSlug: ENV.INBOX_SOURCE_SLUG,
    hmacSecret: ENV.INBOX_INGEST_SECRET,
    submission: { form_type: "bvc-feedback", submitter_name: "", submitter_email: " ", payload: { rating: "5" } },
    fetchImpl,
  });
  assert.deepEqual(result, { ok: true, status: 200, id: "abc" });
  const sent = JSON.parse(calls[0].init.body);
  assert.deepEqual(sent, { form_type: "bvc-feedback", payload: { rating: "5" } });
  assert.equal(IngestPayload.safeParse(sent).success, true);
  const ts = calls[0].init.headers["X-Witus-Timestamp"];
  const expected = createHmac("sha256", ENV.INBOX_INGEST_SECRET).update(`${ts}.${calls[0].init.body}`).digest("hex");
  assert.equal(calls[0].init.headers["X-Witus-Signature"], `sha256=${expected}`);
});

test("a refusal is logged with source, form type and status only, never the address or name", async () => {
  const { fetchImpl } = stubFetch(400, { ok: false });
  const { lines, log } = recordingLog();
  const result = await submitToInbox(
    { form_type: "bvc-pilot-signup", submitter_email: "teacher@school.example.org", submitter_name: "Pat Teacher", payload: {} },
    { env: ENV, fetchImpl, log },
  );
  assert.equal(result.ok, false);
  assert.equal(result.status, 400);
  assert.deepEqual(lines, [
    { message: "[inbox-sender] refused", fields: { source: "witus-online", form_type: "bvc-pilot-signup", http_status: 400 } },
  ]);
  const logged = JSON.stringify(lines);
  assert.equal(logged.includes("teacher@school"), false);
  assert.equal(logged.includes("Pat Teacher"), false);
});

test("a 5xx or a network error is logged as a failure with its status; success logs nothing", async () => {
  const five = recordingLog();
  const r5 = await submitToInbox({ form_type: "x", payload: {} }, { env: ENV, fetchImpl: stubFetch(503, {}).fetchImpl, log: five.log });
  assert.equal(r5.status, 503);
  assert.equal(five.lines[0].message, "[inbox-sender] failed");
  assert.equal(five.lines[0].fields.http_status, 503);

  const net = recordingLog();
  const rn = await submitToInbox(
    { form_type: "x", payload: {} },
    {
      env: ENV,
      fetchImpl: async () => {
        throw new TypeError("fetch failed");
      },
      log: net.log,
    },
  );
  assert.deepEqual(rn, { ok: false, status: 0, detail: "network error" });
  assert.equal(net.lines[0].fields.http_status, 0);

  const okLog = recordingLog();
  const ok = await submitToInbox({ form_type: "x", payload: {} }, { env: ENV, fetchImpl: stubFetch(200, { ok: true, id: "1" }).fetchImpl, log: okLog.log });
  assert.equal(ok.ok, true);
  assert.equal(okLog.lines.length, 0);
});

test("a missing env is logged and returns status 0 instead of throwing inside after()", async () => {
  const { calls, fetchImpl } = stubFetch(200, { ok: true, id: "1" });
  const { lines, log } = recordingLog();
  const result = await submitToInbox({ form_type: "bvc-feedback", payload: {} }, { env: {}, fetchImpl, log });
  assert.deepEqual(result, { ok: false, status: 0 });
  assert.equal(calls.length, 0);
  assert.deepEqual(lines, [{ message: "[inbox-sender] not configured", fields: { form_type: "bvc-feedback", http_status: 0 } }]);
});

// ---- the forms ----

const src = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

test("the educator forms check name and email with the Inbox's rules and send through submitToInbox", () => {
  for (const file of ["app/educators/actions.ts", "app/educators/feedback/actions.ts"]) {
    const code = src(file);
    assert.match(code, /isInboxEmail\(email\)/, file);
    assert.match(code, /name\.length > INBOX_NAME_MAX/, file);
    assert.match(code, /submitToInbox\(/, file);
    assert.doesNotMatch(code, /sendToInbox\(/, file);
    assert.doesNotMatch(code, /process\.env\.INBOX_[A-Z_]+!/, `${file}: no non-null env assertions`);
  }
  assert.match(src("app/waitlist/[slug]/actions.ts"), /submitToInbox\(submission\)/);
});

test("no form, action or library file still uses the loose email check", () => {
  const roots = ["app", "components", "lib"];
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(new URL(`../../${dir}`, import.meta.url))) {
      const rel = join(dir, entry);
      const st = statSync(new URL(`../../${rel}`, import.meta.url));
      if (st.isDirectory()) walk(rel);
      else if (/\.(ts|tsx|mjs|js)$/.test(entry)) files.push(rel);
    }
  };
  roots.forEach(walk);
  const loose = /\[\^\\s@\]\+@\[\^\\s@\]\+\\\.\[\^\\s@\]\+/;
  // Comments may quote the old pattern (to explain what changed); code may not use it.
  const code = (text) =>
    text
      .split("\n")
      .filter((line) => !/^\s*(\/\/|\/\*|\*)/.test(line))
      .join("\n");
  const offenders = files.filter((f) => loose.test(code(src(f))));
  assert.deepEqual(offenders, []);
  // The scan itself finds the old pattern in code.
  assert.equal(loose.test(code("  return /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(value);")), true);
});
