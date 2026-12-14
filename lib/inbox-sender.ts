/**
 * Reference sender for the WitUS Inbox signed-webhook contract.
 *
 * Copy this file into your publisher product (or import from this repo) and
 * call `sendToInbox(...)` after your form's user-facing response is rendered.
 * Dependency-free apart from Node's built-in `crypto` module, the runtime
 * `fetch`, and ./inbox-contract.mjs (the Inbox's field rules, no imports).
 *
 * Contract: see docs/webhook-contract.md in claude/witus-inbox.
 *
 * Rules for callers:
 *   1. Sign the exact bytes you send. Don't re-serialize JSON between hashing
 *      and POSTing; whitespace, key order, and number formatting matter.
 *   2. Don't block the user-facing response on this unless the Inbox is the
 *      only record (the waitlist). Otherwise fire-and-forget after your
 *      "thank you" renders (for example, via Next.js `after()`).
 *   3. Log at most `source`, `form_type`, and the HTTP status. Never log the
 *      submission body, the email, the name, the secret, or the signature.
 *   4. Check name and email at the form with ./inbox-contract.mjs. The Inbox
 *      refuses the whole submission (400) over one bad field, and a 4xx is
 *      permanent: sending the same body again fails the same way.
 *
 * App code calls `submitToInbox`, which reads the env, logs any refusal, and
 * never throws. Every send goes through `toInboxContract` first.
 */
import { createHmac } from "node:crypto";
import { isPermanentRefusal, toInboxContract } from "./inbox-contract.mjs";

export interface InboxSubmission {
  form_type: string;
  submitter_email?: string;
  submitter_name?: string;
  priority?: "normal" | "high";
  payload: Record<string, unknown>;
}

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface SendArgs {
  /** Full URL of the receiver, e.g. `https://inbox.your-domain.example/api/ingest`. */
  inboxUrl: string;
  /** Lowercase kebab slug; must match an entry in the receiver's `INGEST_SOURCES`. */
  sourceSlug: string;
  /** Same `hmac_secret` the receiver has configured for this slug. ≥32 chars. */
  hmacSecret: string;
  submission: InboxSubmission;
  /** Tests pass a stub; defaults to the runtime `fetch`. */
  fetchImpl?: FetchLike;
}

export interface SendResult {
  ok: boolean;
  /** HTTP status, or 0 when nothing came back (not configured, network error). */
  status: number;
  /** UUID assigned by the receiver on success. */
  id?: string;
  /** Raw response body when `ok` is false. Never log it: keep logs to source, form type, status. */
  detail?: string;
}

export async function sendToInbox(args: SendArgs): Promise<SendResult> {
  const rawBody = JSON.stringify(toInboxContract(args.submission));
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const signature = createHmac("sha256", args.hmacSecret)
    .update(`${timestamp}.${rawBody}`)
    .digest("hex");

  const doFetch: FetchLike = args.fetchImpl ?? fetch;
  let res: Response;
  try {
    res = await doFetch(args.inboxUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Witus-Source": args.sourceSlug,
        "X-Witus-Timestamp": timestamp,
        "X-Witus-Signature": `sha256=${signature}`,
      },
      body: rawBody,
    });
  } catch {
    return { ok: false, status: 0, detail: "network error" };
  }

  let text = "";
  try {
    text = await res.text();
  } catch {
    /* leave empty */
  }
  let body: { ok?: boolean; id?: string } = {};
  try {
    body = JSON.parse(text);
  } catch {
    /* leave empty */
  }

  if (res.ok && body.ok && body.id) {
    return { ok: true, status: res.status, id: body.id };
  }
  return { ok: false, status: res.status, detail: text };
}

/** Reads INBOX_INGEST_URL, INBOX_SOURCE_SLUG and INBOX_INGEST_SECRET. */
type InboxEnv = Record<string, string | undefined>;

export interface SubmitOptions {
  /** Defaults to `process.env`. */
  env?: InboxEnv;
  fetchImpl?: FetchLike;
  /** Defaults to `console.error`. Receives a message and `{ source?, form_type, http_status }` only. */
  log?: (message: string, fields: Record<string, string | number | undefined>) => void;
}

/**
 * Send one submission to the Inbox with this site's credentials. Never throws. Every outcome
 * other than success is logged with the source, form type and HTTP status only (0 when the env
 * is missing or the network failed), so a refusal is never dropped silently.
 */
export async function submitToInbox(
  submission: InboxSubmission,
  options: SubmitOptions = {},
): Promise<SendResult> {
  const env: InboxEnv = options.env ?? process.env;
  const log = options.log ?? ((message, fields) => console.error(message, fields));
  const inboxUrl = env.INBOX_INGEST_URL;
  const sourceSlug = env.INBOX_SOURCE_SLUG;
  const hmacSecret = env.INBOX_INGEST_SECRET;

  if (!inboxUrl || !sourceSlug || !hmacSecret) {
    log("[inbox-sender] not configured", { form_type: submission.form_type, http_status: 0 });
    return { ok: false, status: 0 };
  }

  let result: SendResult;
  try {
    result = await sendToInbox({ inboxUrl, sourceSlug, hmacSecret, submission, fetchImpl: options.fetchImpl });
  } catch {
    result = { ok: false, status: 0 };
  }
  if (!result.ok) {
    log(isPermanentRefusal(result.status) ? "[inbox-sender] refused" : "[inbox-sender] failed", {
      source: sourceSlug,
      form_type: submission.form_type,
      http_status: result.status,
    });
  }
  return result;
}
