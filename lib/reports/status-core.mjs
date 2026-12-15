// Status reports (plan 44): the pure checks behind POST /api/reports/status. Plain JS with only
// node:crypto imported, so `npm test` (node --test over scripts/lib/*.test.mjs) covers them without a
// TypeScript loader, and the route (app/api/reports/status/route.ts) imports them (allowJs).
//
// The route fails closed like the cron routes: a missing variable is a labelled 503 that names the
// variable and the runbook section, a wrong or missing bearer is a 401. Nothing here ever echoes a
// secret or an address: errors name the variable, never its value.

import { createHmac, timingSafeEqual } from "node:crypto";

/** Where every 503 points. */
export const RUNBOOK = "docs/01-operations.md, Status reports";

/**
 * Vercel refuses a request body over 4.5 MB before the function runs. The route refuses anything
 * over this (a clear 413 instead of Vercel's bare error), and the laptop's send script checks the
 * same number before it posts.
 */
export const MAX_BODY_BYTES = 4_400_000;

/** Decoded size caps per attachment; together with base64 overhead they fit MAX_BODY_BYTES. */
export const MAX_PDF_BYTES = 2_500_000;
export const MAX_EPUB_BYTES = 700_000;

export const SLOTS = /** @type {const} */ (["07:00", "13:00", "19:00", "manual"]);

const EMAIL_RE = /^[^\s<>@,]+@[^\s<>@,]+\.[^\s<>@,]+$/;

/**
 * The variables the route needs, in the order they are checked. Returns the first problem as a
 * 503 answer, or null when all are set. REPORTS_FROM is optional (falls back to EMAIL_FROM).
 * @param {Record<string, string | undefined>} env
 * @returns {{ status: 503, code: string, error: string, variable: string } | null}
 */
export function checkReportsEnv(env) {
  const need = (variable, code, why) => ({
    status: /** @type {const} */ (503),
    code,
    variable,
    error: `${variable} is not set on this deployment, so ${why}. Set it on Vercel (piped, never pasted) and redeploy; see ${RUNBOOK}.`,
  });
  if (!env.REPORTS_SECRET || env.REPORTS_SECRET.length < 16)
    return need("REPORTS_SECRET", "reports_secret_missing", "every report post is refused (it must be at least 16 characters)");
  if (!env.REPORTS_TO || !EMAIL_RE.test(env.REPORTS_TO.trim()))
    return need("REPORTS_TO", "reports_to_missing", "the summary email has no address (it must be one plain address)");
  if (!env.REPORTS_KINDLE_TO || !EMAIL_RE.test(env.REPORTS_KINDLE_TO.trim()))
    return need("REPORTS_KINDLE_TO", "reports_kindle_to_missing", "the EPUB has no Kindle address (it must be one plain address)");
  if (!env.MAILGUN_API_KEY) return need("MAILGUN_API_KEY", "mailgun_missing", "no report can be mailed");
  if (!env.MAILGUN_DOMAIN && !env.REPORTS_MAILGUN_DOMAIN) return need("MAILGUN_DOMAIN", "mailgun_missing", "no report can be mailed");
  if (env.REPORTS_FROM && !FROM_RE.test(env.REPORTS_FROM.trim()))
    return need("REPORTS_FROM", "reports_from_invalid", 'the sender is unusable (it must be "addr@host" or "Name <addr@host>"; unset it to use the default)');
  if (env.REPORTS_REPLY_TO?.trim() && !replyOff(env.REPORTS_REPLY_TO) && !replyBaseOk(env.REPORTS_REPLY_TO))
    return need(
      "REPORTS_REPLY_TO",
      "reports_reply_to_invalid",
      `the summary email's Reply-To is unusable (it must be one plain address with no "+" and at most ${REPLY_BASE_MAX} characters before the "@"; unset it to use the default, or set it to "off" to send without one)`,
    );
  return null;
}

// ── Replies by email (docs/01-operations.md, Status reports, "Replies by email") ────────────────
// Each report's Reply-To is its own address: REPORTS_REPLY_TO with "+<stamp>.<token>" added to the
// local part, where token is the first 16 hex characters of HMAC-SHA256(REPORTS_SECRET,
// "report-reply:" + stamp). POST /api/reports/reply recomputes the token, so only a reply to a report
// this server sent (or a forger holding REPORTS_SECRET) is stored. The stamp is the report's
// "YYYY-MM-DD-HHMM" (a suffix after it is dropped).

/** Hex characters of the HMAC kept in the address. */
export const REPLY_TOKEN_HEX = 16;

/** The added "+YYYY-MM-DD-HHMM.<token>" is 33 characters; the local part stays under 64. */
export const REPLY_BASE_MAX = 63 - 1 - 15 - 1 - REPLY_TOKEN_HEX;

const STAMP_HEAD = /^(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})/;

/**
 * The "YYYY-MM-DD-HHMM" head of a report stamp when it is a real date and time, else null.
 * @param {unknown} stamp
 */
export function replyStamp(stamp) {
  const m = typeof stamp === "string" ? STAMP_HEAD.exec(stamp) : null;
  if (!m) return null;
  const [, y, mo, d, hh, mm] = m.map(Number);
  const day = new Date(Date.UTC(y, mo - 1, d));
  if (day.getUTCFullYear() !== y || day.getUTCMonth() !== mo - 1 || day.getUTCDate() !== d) return null;
  if (hh > 23 || mm > 59) return null;
  return m[0];
}

/** True when REPORTS_REPLY_TO is one plain address with no "+" and a short enough local part. */
function replyBaseOk(value) {
  const v = value.trim();
  return EMAIL_RE.test(v) && !v.includes("+") && v.indexOf("@") <= REPLY_BASE_MAX;
}

/**
 * The reply token for a report stamp: the first 16 hex characters of HMAC-SHA256(secret,
 * "report-reply:" + stamp).
 * @param {string} secret REPORTS_SECRET
 * @param {string} stamp "YYYY-MM-DD-HHMM"
 */
export function replyToken(secret, stamp) {
  return createHmac("sha256", secret).update(`report-reply:${stamp}`).digest("hex").slice(0, REPLY_TOKEN_HEX);
}

/**
 * Constant-time check of a token against the one this secret gives for this stamp.
 * @param {string} secret
 * @param {string} stamp
 * @param {unknown} token
 */
export function replyTokenMatches(secret, stamp, token) {
  if (!secret || typeof token !== "string" || !new RegExp(`^[0-9a-f]{${REPLY_TOKEN_HEX}}$`, "i").test(token)) return false;
  return timingSafeEqual(Buffer.from(token.toLowerCase(), "utf8"), Buffer.from(replyToken(secret, stamp), "utf8"));
}

/**
 * The per-report Reply-To: "reports-reply@mg.witus.online" and stamp "2026-12-14-0700" give
 * "reports-reply+2026-12-14-0700.<token>@mg.witus.online". Null when the base or the stamp is unusable.
 * @param {string} base REPORTS_REPLY_TO
 * @param {string} stamp the report's stamp
 * @param {string} secret REPORTS_SECRET
 */
export function replyAddress(base, stamp, secret) {
  const head = replyStamp(stamp);
  const b = String(base ?? "").trim();
  if (!head || !secret || !replyBaseOk(b)) return null;
  const at = b.indexOf("@");
  return `${b.slice(0, at)}+${head}.${replyToken(secret, head)}${b.slice(at)}`;
}

/**
 * The base of every report's Reply-To when REPORTS_REPLY_TO is unset (BAM, 2026-12-14: "a new env isn't
 * needed"). It is the address the Mailgun receiving route matches ("Replies by email" in the runbook),
 * on the same domain as REPORTS_FROM_DEFAULT; it is not BAM's address, which only ever comes from env.
 * REPORTS_REPLY_TO overrides it, and "off" sends the summary with no Reply-To and no reply line.
 */
export const REPORTS_REPLY_TO_DEFAULT = "reports-reply@mg.witus.online";

/** @param {string | undefined} value */
function replyOff(value) {
  return (value ?? "").trim().toLowerCase() === "off";
}

/**
 * The Reply-To base for this deployment, or null when replies are turned off.
 * @param {Record<string, string | undefined>} env
 */
export function reportsReplyBase(env) {
  if (replyOff(env.REPORTS_REPLY_TO)) return null;
  return env.REPORTS_REPLY_TO?.trim() || REPORTS_REPLY_TO_DEFAULT;
}

/** The last line of the summary email when it carries a Reply-To. */
export const REPLY_LINE = "Reply to this email: your reply reaches the next Claude session.";

/**
 * The summary email's fields (everything but the PDF attachment, which the route adds). The message
 * gets this report's own Reply-To (replyAddress on reportsReplyBase: REPORTS_REPLY_TO, else
 * REPORTS_REPLY_TO_DEFAULT) and both bodies end with REPLY_LINE, so BAM's reply reaches
 * POST /api/reports/reply through the Mailgun receiving route ("Replies by email" in the runbook).
 * With REPORTS_REPLY_TO="off" the message is exactly what it was before replies existed: no
 * Reply-To, no line. The Kindle message never gets a Reply-To.
 * @param {Record<string, string | undefined>} env
 * @param {{ stamp: string, subject: string, summaryText: string, summaryHtml: string }} r
 */
export function summaryMessage(env, r) {
  const base = {
    to: /** @type {string} */ (env.REPORTS_TO).trim(),
    from: reportsFrom(env),
    subject: r.subject,
    text: r.summaryText,
    html: r.summaryHtml,
    domain: reportsMailDomain(env),
    headers: { "X-Witus-Report": "status" },
  };
  const replyBase = reportsReplyBase(env);
  const replyTo = replyBase ? replyAddress(replyBase, r.stamp, env.REPORTS_SECRET ?? "") : null;
  if (!replyTo) return base;
  const line = `<p>${REPLY_LINE}</p>`;
  const html = /<\/body>/i.test(r.summaryHtml)
    ? r.summaryHtml.replace(/<\/body>/i, `${line}\n</body>`)
    : `${r.summaryHtml.replace(/\s+$/, "")}\n${line}\n`;
  return { ...base, text: `${r.summaryText.replace(/\s+$/, "")}\n\n${REPLY_LINE}\n`, html, replyTo };
}

/**
 * The sender of both report messages. BAM approved this address on his Kindle account on
 * 2026-12-13 (task 177), and Amazon drops mail from any other sender, so it is the default for both
 * the summary email and the Kindle message. REPORTS_FROM overrides it only if the approved sender
 * ever changes (approve the new one on Amazon first). This is the WitUS system sender, not a
 * personal address; the recipients come only from env.
 */
export const REPORTS_FROM_DEFAULT = "noreply@mg.witus.online";

const FROM_RE = /^(?:[^\s<>@,]+@[^\s<>@,]+\.[^\s<>@,]+|[^<>]*<[^\s<>@,]+@[^\s<>@,]+\.[^\s<>@,]+>)$/;

/** @param {Record<string, string | undefined>} env */
export function reportsFrom(env) {
  return env.REPORTS_FROM?.trim() || REPORTS_FROM_DEFAULT;
}

/**
 * The Mailgun sending domain for reports: REPORTS_MAILGUN_DOMAIN when set, else MAILGUN_DOMAIN (the
 * domain the DORA alarm already sends through). Set the override only if the configured domain
 * cannot send as the approved sender (docs/01-operations.md, Status reports).
 * @param {Record<string, string | undefined>} env
 */
export function reportsMailDomain(env) {
  return env.REPORTS_MAILGUN_DOMAIN?.trim() || env.MAILGUN_DOMAIN?.trim() || "";
}

/**
 * Constant-time comparison of the Authorization header with `Bearer <secret>`.
 * @param {string | null | undefined} header
 * @param {string} secret
 */
export function bearerMatches(header, secret) {
  if (typeof header !== "string" || !secret) return false;
  const expected = `Bearer ${secret}`;
  if (header.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= header.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

/**
 * The report slot for a time: the scheduled slot (07:00, 13:00, 19:00 America/Indianapolis) whose
 * hour the time falls in or up to two hours after; anything else is "manual".
 * @param {Date} date
 */
export function slotFor(date) {
  const hour = Number(
    new Intl.DateTimeFormat("en-US", { timeZone: "America/Indianapolis", hour: "2-digit", hourCycle: "h23" }).format(date),
  );
  for (const s of [7, 13, 19]) if (hour >= s && hour < s + 3) return `${String(s).padStart(2, "0")}:00`;
  return "manual";
}

const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

/** Decoded byte length of a base64 string (no decoding). */
export function base64Bytes(b64) {
  const s = b64.replace(/\s+/g, "");
  const pad = s.endsWith("==") ? 2 : s.endsWith("=") ? 1 : 0;
  return Math.floor((s.length * 3) / 4) - pad;
}

/** A file name safe for a mail attachment: letters, digits, dot, dash, underscore. */
function safeName(name, ext) {
  const cleaned = String(name ?? "").replace(/[^a-z0-9._-]/gi, "-").slice(0, 120);
  return cleaned.toLowerCase().endsWith(`.${ext}`) ? cleaned : `${cleaned || "status-report"}.${ext}`;
}

/**
 * Validate the JSON body. Returns the cleaned body or a 400/413 answer.
 *
 * Body: { stamp, slot?, subject, summaryHtml, summaryText, pdf: { name, base64 }, epub: { name, base64 },
 *         legs?: ("email" | "kindle")[] }
 * @param {unknown} body
 * @returns {{ ok: true, value: {
 *   stamp: string, slot: string, subject: string, summaryHtml: string, summaryText: string,
 *   pdf: { name: string, base64: string, bytes: number }, epub: { name: string, base64: string, bytes: number },
 *   legs: { email: boolean, kindle: boolean } } }
 *   | { ok: false, status: 400 | 413, code: string, error: string }}
 */
export function parseReportBody(body) {
  const bad = (error, code = "bad_request", status = /** @type {400 | 413} */ (400)) => ({ ok: /** @type {const} */ (false), status, code, error });
  if (!body || typeof body !== "object") return bad("The body must be a JSON object.");
  const b = /** @type {Record<string, any>} */ (body);
  const str = (k, max) => (typeof b[k] === "string" && b[k].trim() !== "" && b[k].length <= max ? b[k] : null);

  const stamp = str("stamp", 40);
  if (!stamp || !/^\d{4}-\d{2}-\d{2}-\d{4}[a-z0-9-]*$/i.test(stamp)) return bad('stamp must look like "2026-12-13-0700".');
  const subject = str("subject", 200);
  if (!subject) return bad("subject is required (1 to 200 characters).");
  if (/[\r\n]/.test(subject)) return bad("subject must be one line.");
  const summaryHtml = str("summaryHtml", 200_000);
  if (!summaryHtml) return bad("summaryHtml is required.");
  const summaryText = str("summaryText", 100_000);
  if (!summaryText) return bad("summaryText is required.");
  const slot = b.slot == null ? null : String(b.slot);
  if (slot != null && !SLOTS.includes(/** @type {any} */ (slot))) return bad(`slot must be one of ${SLOTS.join(", ")}.`);

  const file = (key, ext, max) => {
    const f = b[key];
    if (!f || typeof f !== "object" || typeof f.base64 !== "string" || f.base64.length === 0)
      return { error: `${key} must be { name, base64 }.` };
    const base64 = f.base64.replace(/\s+/g, "");
    if (!BASE64_RE.test(base64)) return { error: `${key}.base64 is not base64.` };
    const bytes = base64Bytes(base64);
    if (bytes > max) return { error: `${key} is ${bytes} bytes; the limit is ${max}.`, tooLarge: true };
    return { value: { name: safeName(f.name, ext), base64, bytes } };
  };
  const pdf = file("pdf", "pdf", MAX_PDF_BYTES);
  if ("error" in pdf) return bad(pdf.error, pdf.tooLarge ? "too_large" : "bad_request", pdf.tooLarge ? 413 : 400);
  const epub = file("epub", "epub", MAX_EPUB_BYTES);
  if ("error" in epub) return bad(epub.error, epub.tooLarge ? "too_large" : "bad_request", epub.tooLarge ? 413 : 400);

  let legs = { email: true, kindle: true };
  if (b.legs != null) {
    if (!Array.isArray(b.legs) || b.legs.length === 0 || b.legs.some((l) => l !== "email" && l !== "kindle"))
      return bad('legs must be a non-empty array of "email" and "kindle".');
    legs = { email: b.legs.includes("email"), kindle: b.legs.includes("kindle") };
  }

  return {
    ok: true,
    value: { stamp, slot: slot ?? "manual", subject: subject.trim(), summaryHtml, summaryText, pdf: pdf.value, epub: epub.value, legs },
  };
}

/** The short body that goes with the EPUB to the Kindle. */
export function kindleText(subject) {
  return `${subject}\n\nThe full status report is attached as an EPUB. The summary and the PDF went to the reports address.`;
}

/**
 * A send result's detail for storage and the response: addresses replaced, one line, capped.
 * @param {string | null | undefined} detail
 */
export function cleanDetail(detail) {
  return String(detail ?? "")
    .replace(/[^\s@<>"'(),;:]+@[^\s@<>"'(),;:]+/g, "<address>")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);
}
