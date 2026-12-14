// POST /api/reports/reply: BAM's reply to a status report email, forwarded by Mailgun (docs/01-operations.md,
// Status reports, "Replies by email"). Each summary email carries its own Reply-To,
// "reports-reply+<stamp>.<token>@mg.witus.online"; a Mailgun receiving route matches that recipient
// pattern and forwards the parsed message here as form data. The checks and the insert live in
// lib/reports/reply-core.mjs (tested by npm test); this file reads the form and hands the database to it.
//
// proxy.ts does not cover /api/reports, so this route authenticates itself: Mailgun's signature with
// MAILGUN_WEBHOOK_SIGNING_KEY, then the recipient's token (an HMAC of the stamp keyed with
// REPORTS_SECRET), then the sender must be REPORTS_TO. Answers:
//   200 { ok: true, stored: true, id }          stored as a note (duplicate: true when a retry)
//   200 { ok: true, stored: false, code? }       ignored on purpose (bad_token, sender, empty, secret); no retry
//   401 bad, missing or stale signature
//   503 a variable or the operator_task_note table is missing; 500 a database error (Mailgun retries)
import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { handleReportReply } from "@/lib/reports/reply-core.mjs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 30;

/** The form's text fields, first value of each name. Attachments (File entries) are skipped. */
function textFields(form: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of form.entries()) {
    if (typeof value === "string" && !(name in out)) out[name] = value;
  }
  return out;
}

/** The tagged-template shape reply-core.mjs takes, over the app's drizzle connection. */
async function run(strings: TemplateStringsArray, ...values: unknown[]): Promise<Record<string, unknown>[]> {
  const result = await getDb().execute(sql(strings, ...values));
  return result.rows as Record<string, unknown>[];
}

export async function POST(req: Request) {
  let fields: Record<string, string> | null = null;
  try {
    fields = textFields(await req.formData());
  } catch {
    // Not a form (or no body): there is no signature to check, so the handler answers 401, or 503
    // first when a variable is missing.
    fields = null;
  }
  const result = await handleReportReply({
    fields,
    env: process.env,
    nowMs: Date.now(),
    sql: run,
    log: (line) => console.log(line),
  });
  return NextResponse.json(result.body, { status: result.status });
}
