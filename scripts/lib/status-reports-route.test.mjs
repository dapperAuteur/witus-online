// Unit tests for POST /api/reports/status's checks (lib/reports/status-core.mjs): the env check
// that fails closed with a labelled 503, the bearer comparison, the body validation and size limits,
// the slot, and the address scrub. Fake values only; no network, no database, no Mailgun.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  base64Bytes,
  bearerMatches,
  checkReportsEnv,
  cleanDetail,
  MAX_EPUB_BYTES,
  MAX_PDF_BYTES,
  parseReportBody,
  REPORTS_FROM_DEFAULT,
  reportsFrom,
  reportsMailDomain,
  RUNBOOK,
  slotFor,
} from "../../lib/reports/status-core.mjs";

const SECRET = "test-secret-not-real-0123456789";
const ENV = {
  REPORTS_SECRET: SECRET,
  REPORTS_TO: "reports@example.test",
  REPORTS_KINDLE_TO: "kindle@example.test",
  MAILGUN_API_KEY: "key-fake",
  MAILGUN_DOMAIN: "mg.example.test",
};

test("env: every missing variable is a labelled 503 naming it and the runbook, never its value", () => {
  assert.equal(checkReportsEnv(ENV), null);
  for (const name of ["REPORTS_SECRET", "REPORTS_TO", "REPORTS_KINDLE_TO", "MAILGUN_API_KEY", "MAILGUN_DOMAIN"]) {
    const r = checkReportsEnv({ ...ENV, [name]: undefined });
    assert.equal(r?.status, 503, name);
    assert.equal(r.variable, name);
    assert.ok(r.error.includes(name) && r.error.includes(RUNBOOK), name);
    for (const v of Object.values(ENV)) assert.ok(!r.error.includes(v), `${name} error leaks a value`);
  }
  assert.equal(checkReportsEnv({ ...ENV, REPORTS_SECRET: "short" })?.code, "reports_secret_missing");
  assert.equal(checkReportsEnv({ ...ENV, REPORTS_TO: "two@example.test, three@example.test" })?.code, "reports_to_missing");
  assert.equal(checkReportsEnv({ ...ENV, REPORTS_FROM: "not an address" })?.code, "reports_from_invalid");
  assert.equal(checkReportsEnv({ ...ENV, MAILGUN_DOMAIN: undefined, REPORTS_MAILGUN_DOMAIN: "mg.example.test" }), null);
});

test("sender: the approved Kindle sender by default, REPORTS_FROM when set; the sending domain", () => {
  assert.equal(reportsFrom(ENV), REPORTS_FROM_DEFAULT);
  assert.equal(reportsFrom({ ...ENV, REPORTS_FROM: "Reports <other@example.test>" }), "Reports <other@example.test>");
  assert.equal(reportsMailDomain(ENV), "mg.example.test");
  assert.equal(reportsMailDomain({ ...ENV, REPORTS_MAILGUN_DOMAIN: "alt.example.test" }), "alt.example.test");
});

test("auth: only the exact bearer passes", () => {
  assert.equal(bearerMatches(`Bearer ${SECRET}`, SECRET), true);
  assert.equal(bearerMatches(null, SECRET), false);
  assert.equal(bearerMatches("", SECRET), false);
  assert.equal(bearerMatches(SECRET, SECRET), false);
  assert.equal(bearerMatches(`Bearer ${SECRET}x`, SECRET), false);
  assert.equal(bearerMatches(`bearer ${SECRET}`, SECRET), false);
  assert.equal(bearerMatches(`Bearer ${SECRET}`, ""), false);
});

const b64 = (s) => Buffer.from(s).toString("base64");
const BODY = {
  stamp: "2026-12-13-1900",
  slot: "19:00",
  subject: "WitUS status, Sunday 2026-12-13, 19:00",
  summaryHtml: "<h1>WitUS status</h1>",
  summaryText: "# WitUS status",
  pdf: { name: "witus-status-2026-12-13-1900.pdf", base64: b64("%PDF-1.4 fake") },
  epub: { name: "witus-status-2026-12-13-1900.epub", base64: b64("PK fake epub") },
};

test("body: a good body passes with both legs; names are made safe", () => {
  const r = parseReportBody(BODY);
  assert.equal(r.ok, true);
  assert.deepEqual(r.value.legs, { email: true, kindle: true });
  assert.equal(r.value.pdf.bytes, "%PDF-1.4 fake".length);
  const odd = parseReportBody({ ...BODY, pdf: { name: '../evil"\r\n', base64: BODY.pdf.base64 } });
  assert.ok(odd.ok && /^[a-z0-9._-]+\.pdf$/i.test(odd.value.pdf.name));
  assert.deepEqual(parseReportBody({ ...BODY, legs: ["kindle"] }).value.legs, { email: false, kindle: true });
});

test("body: bad input is a 400, an oversized file a 413", () => {
  const bad = (b) => parseReportBody(b);
  assert.equal(bad(null).status, 400);
  assert.equal(bad({ ...BODY, stamp: "today" }).status, 400);
  assert.equal(bad({ ...BODY, subject: "two\nlines" }).status, 400);
  assert.equal(bad({ ...BODY, summaryHtml: "" }).status, 400);
  assert.equal(bad({ ...BODY, slot: "08:00" }).status, 400);
  assert.equal(bad({ ...BODY, pdf: { name: "x.pdf", base64: "not base64!" } }).status, 400);
  assert.equal(bad({ ...BODY, epub: undefined }).status, 400);
  assert.equal(bad({ ...BODY, legs: ["fax"] }).status, 400);
  const bigPdf = Buffer.alloc(MAX_PDF_BYTES + 1).toString("base64");
  assert.equal(bad({ ...BODY, pdf: { name: "x.pdf", base64: bigPdf } }).status, 413);
  const bigEpub = Buffer.alloc(MAX_EPUB_BYTES + 1).toString("base64");
  assert.equal(bad({ ...BODY, epub: { name: "x.epub", base64: bigEpub } }).code, "too_large");
});

test("base64Bytes matches the decoded length", () => {
  for (const s of ["", "a", "ab", "abc", "abcd", "hello world"]) assert.equal(base64Bytes(b64(s)), s.length);
});

test("slot: the three America/Indianapolis windows, else manual", () => {
  assert.equal(slotFor(new Date("2026-12-13T12:00:00Z")), "07:00"); // 07:00 EST
  assert.equal(slotFor(new Date("2026-12-13T14:59:00Z")), "07:00"); // 09:59 EST
  assert.equal(slotFor(new Date("2026-12-13T15:00:00Z")), "manual"); // 10:00 EST
  assert.equal(slotFor(new Date("2026-12-13T18:30:00Z")), "13:00");
  assert.equal(slotFor(new Date("2026-07-13T23:00:00Z")), "19:00"); // 19:00 EDT
});

test("cleanDetail never keeps an address", () => {
  assert.equal(cleanDetail("Mailgun 400: 'to' parameter is not valid: someone@example.test"), "Mailgun 400: 'to' parameter is not valid: <address>");
  assert.equal(cleanDetail("<20261213.1@mg.example.test>"), "<<address>>");
  assert.equal(cleanDetail(null), "");
});
