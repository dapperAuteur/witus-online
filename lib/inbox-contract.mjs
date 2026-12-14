// The WitUS Inbox's rules for a submission's top-level fields, copied from its ingest schema
// (witus-inbox app/api/ingest/route.ts, read on origin/main 2026-12-09):
//
//   form_type:       z.string().min(1).max(120)
//   submitter_email: z.string().email().max(255).optional()
//   submitter_name:  z.string().min(1).max(255).optional()
//   priority:        z.enum(["normal", "high"]).default("normal")
//   payload:         z.record(z.string(), z.unknown())
//
// One bad field and the Inbox answers 400 to the WHOLE submission. A missing name or email is
// fine; an empty name, or an email zod calls malformed, is not. The forms on this site used a
// looser email check (`/^[^\s@]+@[^\s@]+\.[^\s@]+$/`), so an address like `a@b.c`,
// `first!last@example.com` or `user@münchen.de` passed the form and was then refused by the
// Inbox. For the waitlist the Inbox is the only record, so that signup was lost.
//
// Two uses:
//   1. The forms check name and email with these rules, so a visitor hears about a problem on
//      the form instead of the Inbox refusing it later.
//   2. `toInboxContract` shapes every submission right before the send (lib/inbox-sender.ts),
//      so no path sends a blank or overlong name, a malformed email or an unknown priority. It
//      does not invent a form type or a payload: callers pass a constant form type (1 to 120
//      characters) and a plain object, and an empty form type would still be refused (and logged).
//
// Plain JS with no imports, so client components can use the limits without pulling zod into
// the browser bundle, and `npm test` can run it without a TypeScript loader. The email pattern is
// the one the Inbox runs: zod 4.3.6's (zod/v4/core/regexes.js `email`), the version in
// witus-inbox's package-lock.json on 2026-12-09. This repo's lockfile installs zod 4.6.7, whose
// pattern is written differently (`^(?:[A-Za-z0-9_'+\-]+\.)*...`) but accepts exactly the same
// addresses. So scripts/lib/inbox-contract.test.mjs compares behavior, not text: it runs
// isInboxEmail and the installed zod over every short string built from the characters that
// matter and fails on any disagreement. If it fails after a zod upgrade, check which zod the
// Inbox has installed before changing this pattern: the Inbox's version is the one that counts.

export const INBOX_FORM_TYPE_MAX = 120;
export const INBOX_EMAIL_MAX = 255;
export const INBOX_NAME_MAX = 255;
/** @type {readonly ["normal", "high"]} */
export const INBOX_PRIORITIES = ["normal", "high"];

/** The Inbox's `z.string().email()` pattern (zod 4.3.6), character for character. */
export const INBOX_EMAIL_PATTERN =
  /^(?!\.)(?!.*\.\.)([A-Za-z0-9_'+\-\.]*)[A-Za-z0-9_+-]@([A-Za-z0-9][A-Za-z0-9\-]*\.)+[A-Za-z]{2,}$/;

/** What a visitor sees when the address is one the Inbox would refuse. */
export const INBOX_EMAIL_ERROR =
  "We can't accept that email address. Check it for typos, or use a different address.";

/**
 * True when the Inbox would accept `value` as `submitter_email`. Pass a trimmed value: the Inbox
 * does not trim, so a leading or trailing space fails there too.
 *
 * @param {unknown} value
 * @returns {value is string}
 */
export function isInboxEmail(value) {
  return typeof value === "string" && value.length <= INBOX_EMAIL_MAX && INBOX_EMAIL_PATTERN.test(value);
}

/**
 * True for an Inbox answer that will repeat on every retry of the same body: any 4xx except
 * 408 (timeout) and 429 (slow down). A 400 means a field broke the schema; a 401 means the
 * source or secret is wrong. Neither is fixed by sending again. 0 (no answer) and 5xx are
 * temporary.
 *
 * @param {number} status
 */
export function isPermanentRefusal(status) {
  return status >= 400 && status < 500 && status !== 408 && status !== 429;
}

/**
 * Cut `value` to at most `max` UTF-16 code units (what zod's `.max()` counts) without leaving
 * half of a surrogate pair at the end.
 *
 * @param {string} value
 * @param {number} max
 */
export function capLength(value, max) {
  if (value.length <= max) return value;
  let cut = value.slice(0, max);
  const last = cut.charCodeAt(cut.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) cut = cut.slice(0, -1);
  return cut;
}

/**
 * @typedef {{
 *   form_type: string,
 *   submitter_email?: string,
 *   submitter_name?: string,
 *   priority?: "normal" | "high",
 *   payload: Record<string, unknown>,
 * }} InboxSubmission
 */

/**
 * Shape a submission to the Inbox's rules right before it is sent. A blank or whitespace-only
 * name is left out and a long one is cut to the limit; an email the Inbox would refuse is left
 * out (every form on this site checks it first, so this only guards a path that forgot to); a
 * priority other than "normal" or "high" is left out (the Inbox defaults to "normal"); the form
 * type is cut to its limit. The payload is passed through untouched.
 *
 * @param {InboxSubmission} submission
 * @returns {InboxSubmission}
 */
export function toInboxContract(submission) {
  /** @type {InboxSubmission} */
  const shaped = {
    form_type: capLength(String(submission.form_type ?? ""), INBOX_FORM_TYPE_MAX),
    payload: submission.payload ?? {},
  };

  const priority = submission.priority;
  if (priority === "normal" || priority === "high") shaped.priority = priority;

  const email = typeof submission.submitter_email === "string" ? submission.submitter_email.trim() : "";
  if (isInboxEmail(email)) shaped.submitter_email = email;

  const name = typeof submission.submitter_name === "string" ? submission.submitter_name.trim() : "";
  if (name) shaped.submitter_name = capLength(name, INBOX_NAME_MAX);

  return shaped;
}
