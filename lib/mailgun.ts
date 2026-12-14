import "server-only";

export interface SendArgs {
  to: string;
  from: string;
  subject: string;
  text: string;
  /** Optional extra RFC 5322 / Mailgun custom headers (e.g. X-Witus-Form). */
  headers?: Record<string, string>;
  /** Optional reply-to override (e.g. educator's email). */
  replyTo?: string;
  /** Optional Mailgun sending domain; defaults to MAILGUN_DOMAIN. Same API key. */
  domain?: string;
  /** Optional HTML body; `text` is still sent as the plain-text part. */
  html?: string;
  /**
   * Optional files. With any attachment the request is sent as multipart/form-data (Mailgun's
   * `attachment` field, one per file); without, it stays url-encoded as before. Mailgun's limit is
   * 25 MB per message.
   */
  attachments?: MailAttachment[];
}

export interface MailAttachment {
  filename: string;
  data: Uint8Array;
  contentType: string;
}

export interface SendResult {
  ok: boolean;
  /** Provider message id when ok; human-readable error when not. */
  detail?: string;
}

/**
 * Thin Mailgun wrapper. No SDK; POSTs to api.mailgun.net with Basic auth.
 *
 * Dev-mode contract: if MAILGUN_API_KEY or MAILGUN_DOMAIN is missing we log
 * the payload to the server console and return ok: true so local forms
 * finish their submit flow without needing the real service.
 */
export async function sendMail(args: SendArgs): Promise<SendResult> {
  const apiKey = process.env.MAILGUN_API_KEY;
  const domain = args.domain || process.env.MAILGUN_DOMAIN;

  if (!apiKey || !domain) {
    console.warn(
      "[mailgun] MAILGUN_API_KEY or MAILGUN_DOMAIN missing. Logging payload instead of sending (dev mode)."
    );
    console.log("[mailgun:dev]", {
      to: args.to,
      from: args.from,
      subject: args.subject,
      replyTo: args.replyTo,
      headers: args.headers,
      text: args.text,
      html: args.html ? `(${args.html.length} characters of HTML)` : undefined,
      attachments: args.attachments?.map((a) => `${a.filename} (${a.data.byteLength} bytes)`),
    });
    return { ok: true, detail: "dev-log" };
  }

  const fields: [string, string][] = [
    ["from", args.from],
    ["to", args.to],
    ["subject", args.subject],
    ["text", args.text],
  ];
  if (args.html) fields.push(["html", args.html]);
  if (args.replyTo) fields.push(["h:Reply-To", args.replyTo]);
  if (args.headers) {
    for (const [key, value] of Object.entries(args.headers)) {
      fields.push([`h:${key}`, value]);
    }
  }

  const auth = Buffer.from(`api:${apiKey}`).toString("base64");
  const headers: Record<string, string> = { Authorization: `Basic ${auth}` };
  let body: URLSearchParams | FormData;
  if (args.attachments?.length) {
    // multipart/form-data: fetch sets the Content-Type with its boundary itself.
    const form = new FormData();
    for (const [key, value] of fields) form.append(key, value);
    for (const a of args.attachments) {
      // Copy into a fresh ArrayBuffer so the Blob never shares a pooled Buffer's memory.
      const bytes = new Uint8Array(a.data.byteLength);
      bytes.set(a.data);
      form.append("attachment", new Blob([bytes.buffer], { type: a.contentType }), a.filename);
    }
    body = form;
  } else {
    const params = new URLSearchParams();
    for (const [key, value] of fields) params.set(key, value);
    body = params;
    headers["Content-Type"] = "application/x-www-form-urlencoded";
  }

  try {
    const res = await fetch(`https://api.mailgun.net/v3/${domain}/messages`, {
      method: "POST",
      headers,
      body,
      cache: "no-store",
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return {
        ok: false,
        detail: `Mailgun ${res.status}: ${text.slice(0, 200)}`,
      };
    }
    const data = (await res.json()) as { id?: string; message?: string };
    return { ok: true, detail: data.id ?? data.message };
  } catch (err) {
    return { ok: false, detail: `Mailgun fetch failed: ${String(err)}` };
  }
}

/** BAM's catch-all destination for BVC form submissions. */
export const BVC_SUBMISSIONS_EMAIL = "bvc.witus.submissions@witus.online";

/**
 * Default From header so Mailgun routes via a witus.online sender.
 * MAILGUN_DOMAIN should be the subdomain you configured in Mailgun (often
 * literally witus.online per BAM's setup).
 */
export function bvcFromAddress(): string {
  const domain = process.env.MAILGUN_DOMAIN ?? "witus.online";
  return `WitUS Forms <forms@${domain}>`;
}
