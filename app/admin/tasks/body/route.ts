import { NextResponse, type NextRequest } from "next/server";
import { getServerSession } from "next-auth";
import { marked } from "marked";
import { getDb } from "@/db";
import { authOptions } from "@/lib/auth";
import { isAdminEmail } from "@/lib/admin-auth";
import { loadTaskBody, loadTaskNotes } from "@/lib/operator-tasks/queries";
import type { NotesPayload } from "../task-notes";

// One task's rendered markdown, full index cells and notes thread, fetched when a row on
// /admin/tasks is opened (and again after a note is added or deleted). The whole queue is several
// megabytes of markdown, too much to put in one phone page. A layout does not run for a route
// handler, so this repeats the owner check (lib/admin-auth.ts, same as isAdminRequest); the
// session email also tells the thread which notes are the viewer's own.

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };

export async function GET(request: NextRequest) {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email;
  if (!email || !isAdminEmail(email)) {
    return NextResponse.json({ ok: false, error: "Not authorized.", code: "forbidden" }, { status: 403, headers: NO_STORE });
  }
  const key = request.nextUrl.searchParams.get("key");
  if (!key || key.length > 600) {
    return NextResponse.json({ ok: false, error: "Missing task.", code: "bad_request" }, { status: 400, headers: NO_STORE });
  }
  const db = getDb();
  // A notes failure never hides the task: "missing" before migration 0012 reaches this database,
  // "error" for anything else (the thread says so and the body still shows).
  const notesRead: Promise<NotesPayload> = loadTaskNotes(db, key, email).then(
    (items) => (items ? { state: "ok", items } : { state: "missing" }),
    () => ({ state: "error" }),
  );
  const [row, notes] = await Promise.all([loadTaskBody(db, key), notesRead]);
  if (!row) {
    return NextResponse.json({ ok: false, error: "This task is no longer synced.", code: "not_found" }, { status: 404, headers: NO_STORE });
  }
  // Task files are written by BAM and Claude on BAM's machine, uploaded by the local sync script
  // (which refuses files that match secret patterns), and served only to ADMIN_EMAIL, so raw
  // markdown to HTML without a sanitizer is acceptable here, as on /admin/library. Notes are NOT
  // rendered as markdown: they go out as plain text and the page shows them as text.
  const html = row.body ? await marked.parse(row.body) : null;
  const inline = (md: string) => (md ? (marked.parseInline(md, { async: false }) as string) : "");
  const cells = { scope: inline(row.scope), blocks: inline(row.blocks), status: inline(row.status) };
  return NextResponse.json(
    { ok: true, data: { html, cells, withheld: row.bodyWithheld, file: row.file, repoPath: row.repoPath, notes } },
    { headers: NO_STORE },
  );
}
