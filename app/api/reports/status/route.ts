// POST /api/reports/status: the status-report sender (plan 44, docs/01-operations.md "Status reports").
// The laptop's report run (scripts/status-report/send.sh) posts the summary (HTML and text) and the
// rendered PDF and EPUB here with `Authorization: Bearer <REPORTS_SECRET>`. This route writes one
// status_reports row and sends two Mailgun messages: the summary with the PDF attached to REPORTS_TO,
// and a short body with the EPUB attached to REPORTS_KINDLE_TO. The addresses exist only in Vercel
// env; nothing here logs or returns them. The summary carries its own Reply-To (on REPORTS_REPLY_TO,
// or the built-in reports-reply@mg.witus.online), and BAM's reply comes back through POST /api/reports/reply as a note for the next session.
//
// Fails closed like the cron routes: a missing variable is a labelled 503 naming it and the runbook
// section, a wrong or missing bearer is a 401, a body over the limit is a 413. Answers:
//   200 { ok: true, id, sent: { email, kindle } }   both requested legs accepted by Mailgun
//   502 { ok: false, id, sent, error, code }          the row was written, a send failed (resend later)
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { statusReports } from "@/db/schema";
import { sendMail } from "@/lib/mailgun";
import {
  bearerMatches,
  checkReportsEnv,
  cleanDetail,
  kindleText,
  MAX_BODY_BYTES,
  parseReportBody,
  reportsFrom,
  reportsMailDomain,
  slotFor,
  summaryMessage,
} from "@/lib/reports/status-core.mjs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const fail = (status: number, code: string, error: string) => NextResponse.json({ ok: false, error, code }, { status });

export async function POST(req: Request) {
  const env = process.env;
  const missing = checkReportsEnv(env);
  if (missing) return fail(missing.status, missing.code, missing.error);
  if (!bearerMatches(req.headers.get("authorization"), env.REPORTS_SECRET as string)) {
    return fail(401, "unauthorized", "Unauthorized.");
  }

  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > MAX_BODY_BYTES) {
    return fail(413, "too_large", `The body is ${declared} bytes; the limit is ${MAX_BODY_BYTES}. Shorten the report or check the PDF size.`);
  }
  let raw: string;
  try {
    raw = await req.text();
  } catch {
    return fail(400, "bad_request", "The body could not be read.");
  }
  if (raw.length > MAX_BODY_BYTES) return fail(413, "too_large", `The body is over ${MAX_BODY_BYTES} bytes.`);
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return fail(400, "bad_json", "The body is not JSON.");
  }
  const parsed = parseReportBody(json);
  if (!parsed.ok) return fail(parsed.status, parsed.code, parsed.error);
  const r = parsed.value;
  const slot = r.slot === "manual" ? slotFor(new Date()) : r.slot;
  // Both messages come from the sender BAM approved on his Kindle account (task 177).
  const from = reportsFrom(env);
  const domain = reportsMailDomain(env);

  const sent = { email: false, kindle: false };
  const detail: { email: string | null; kindle: string | null } = { email: null, kindle: null };

  if (r.legs.email) {
    // summaryMessage adds the Reply-To and its last line unless REPORTS_REPLY_TO is "off".
    const res = await sendMail({
      ...summaryMessage(env, r),
      attachments: [{ filename: r.pdf.name, data: Buffer.from(r.pdf.base64, "base64"), contentType: "application/pdf" }],
    });
    sent.email = res.ok;
    detail.email = cleanDetail(res.detail ?? (res.ok ? "sent" : "Mailgun error"));
  } else detail.email = "not requested";

  if (r.legs.kindle) {
    const res = await sendMail({
      to: (env.REPORTS_KINDLE_TO as string).trim(),
      from,
      subject: r.subject,
      text: kindleText(r.subject),
      domain,
      headers: { "X-Witus-Report": "status-kindle" },
      attachments: [{ filename: r.epub.name, data: Buffer.from(r.epub.base64, "base64"), contentType: "application/epub+zip" }],
    });
    sent.kindle = res.ok;
    detail.kindle = cleanDetail(res.detail ?? (res.ok ? "sent" : "Mailgun error"));
  } else detail.kindle = "not requested";

  let id: string | null = null;
  try {
    const [row] = await getDb()
      .insert(statusReports)
      .values({
        stamp: r.stamp,
        slot,
        subject: r.subject,
        summaryHtml: r.summaryHtml,
        summaryText: r.summaryText,
        pdfName: r.pdf.name,
        pdfBytes: r.pdf.bytes,
        epubName: r.epub.name,
        epubBytes: r.epub.bytes,
        emailSent: sent.email,
        emailDetail: detail.email,
        kindleSent: sent.kindle,
        kindleDetail: detail.kindle,
      })
      .returning({ id: statusReports.id });
    id = row?.id ?? null;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const code = /relation .*status_reports.* does not exist/i.test(msg) ? "no_table" : "db_error";
    const error =
      code === "no_table"
        ? "The status_reports table is not in this database yet (migration 0013 runs on merge). The mail went out; the history row was not written."
        : `The history row was not written (${err instanceof Error ? err.name : "unknown error"}). The mail result is in "sent".`;
    return NextResponse.json({ ok: false, id: null, sent, error, code }, { status: code === "no_table" ? 503 : 500 });
  }

  const wanted = (!r.legs.email || sent.email) && (!r.legs.kindle || sent.kindle);
  if (!wanted) {
    const failed = [r.legs.email && !sent.email ? `email: ${detail.email}` : null, r.legs.kindle && !sent.kindle ? `kindle: ${detail.kindle}` : null]
      .filter(Boolean)
      .join("; ");
    return NextResponse.json({ ok: false, id, sent, error: `A send failed (${failed}). Resend with the same stamp.`, code: "send_failed" }, { status: 502 });
  }
  return NextResponse.json({ ok: true, id, sent });
}
