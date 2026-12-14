import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { statusReports } from "@/db/schema";
import { isAdminRequest } from "@/lib/admin-auth";

/**
 * The stored summary HTML of one status report, as it was emailed (plan 44, /admin/reports).
 *
 * GATING: app/admin/layout.tsx gates the admin PAGES, but a layout does not run for a route
 * handler, so this repeats the owner check (lib/admin-auth.ts). A caller who is not the owner gets
 * 404, like a missing report.
 *
 * The HTML was rendered on the laptop from markdown Claude wrote, and markdown passes raw HTML
 * through, so the response carries a sandboxing CSP: no scripts, no requests, its own origin. It is
 * shown, never trusted.
 */
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function notFound(): Response {
  return new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" } });
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  if (!(await isAdminRequest())) return notFound();
  const { id } = await params;
  if (!UUID_RE.test(id)) return notFound();
  let row: { subject: string; summaryHtml: string } | undefined;
  try {
    [row] = await getDb()
      .select({ subject: statusReports.subject, summaryHtml: statusReports.summaryHtml })
      .from(statusReports)
      .where(eq(statusReports.id, id))
      .limit(1);
  } catch {
    return notFound();
  }
  if (!row) return notFound();
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(row.subject)}</title>
<style>body{font:16px/1.5 -apple-system,"Helvetica Neue",Arial,sans-serif;max-width:42rem;margin:0 auto;padding:1.5rem 1rem;color:#111827;background:#fff}
a{color:#0f766e}table{border-collapse:collapse}td,th{border:1px solid #e5e7eb;padding:4px 8px;vertical-align:top}</style></head><body>${row.summaryHtml}</body></html>`;
  return new Response(page, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:",
      "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}
