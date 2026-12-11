"use server";

import { revalidatePath, updateTag } from "next/cache";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { isAdminEmail, isAdminRequest } from "@/lib/admin-auth";
import { OPS_GITHUB_TAG } from "@/lib/github/client";
import { getDb } from "@/db";
import { isMissingRelation, NOTES_MISSING, validateNote } from "@/lib/operator-tasks/notes.mjs";
import { addTaskNote, deleteTaskNote, setTaskDone } from "@/lib/operator-tasks/queries";

/** Shared envelope (docs/shared-ui-ux-dx.md); null before the first click. */
export type TaskActionResult =
  | { ok: true; data: { key: string; at: string } }
  | { ok: false; error: string; code: string }
  | null;

async function toggle(formData: FormData, done: boolean): Promise<TaskActionResult> {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email;
  if (!email || !isAdminEmail(email)) return { ok: false, error: "Not authorized.", code: "forbidden" };
  const key = formData.get("key");
  if (typeof key !== "string" || key.length === 0 || key.length > 600) {
    return { ok: false, error: "Missing task.", code: "bad_request" };
  }
  try {
    const changed = await setTaskDone(getDb(), key, email.toLowerCase(), done);
    if (!changed) {
      return {
        ok: false,
        error: done ? "Already marked done, or a sync removed this task." : "Not marked done, or a sync removed this task.",
        code: "not_found",
      };
    }
  } catch (err) {
    return { ok: false, error: `Could not save (${err instanceof Error ? err.name : "unknown error"}).`, code: "db_error" };
  }
  revalidatePath("/admin/tasks");
  return { ok: true, data: { key, at: new Date().toISOString() } };
}

/** "Mark done": records BAM's done with a timestamp and an audit row. The local sync reconciles. */
export async function markTaskDoneAction(_prev: TaskActionResult, formData: FormData): Promise<TaskActionResult> {
  return toggle(formData, true);
}

/** "Undo": clears a done mark made by mistake (also audited). */
export async function undoTaskDoneAction(_prev: TaskActionResult, formData: FormData): Promise<TaskActionResult> {
  return toggle(formData, false);
}

/** Envelope for "Save note", "Ask Claude" and "Delete". */
export type NoteActionResult =
  | { ok: true; data: { id: string; kind: "note" | "question" | "deleted"; at: string } }
  | { ok: false; error: string; code: string }
  | null;

/** The signed-in admin's email (lowercased), or null. Same check as toggle(). */
async function adminEmail(): Promise<string | null> {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email;
  return email && isAdminEmail(email) ? email.toLowerCase() : null;
}

function dbFailure(err: unknown): { ok: false; error: string; code: string } {
  if (isMissingRelation(err, "operator_task_note")) return { ok: false, error: NOTES_MISSING, code: "missing_table" };
  return { ok: false, error: `Could not save (${err instanceof Error ? err.name : "unknown error"}).`, code: "db_error" };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * "Save note" / "Ask Claude" on an open task. The pressed button sets `kind`. The text is plain,
 * 1 to 4,000 characters, and refused (by kind of secret, never echoing it) when it looks like a key.
 * The next `node scripts/sync-user-tasks.mjs` on the laptop prints it for Claude.
 */
export async function addTaskNoteAction(_prev: NoteActionResult, formData: FormData): Promise<NoteActionResult> {
  const email = await adminEmail();
  if (!email) return { ok: false, error: "Not authorized.", code: "forbidden" };
  const key = formData.get("key");
  if (typeof key !== "string" || key.length === 0 || key.length > 600) {
    return { ok: false, error: "Missing task.", code: "bad_request" };
  }
  const checked = validateNote({ kind: formData.get("kind"), body: formData.get("body") });
  if (!checked.ok) return checked;
  if (checked.kind === "reply") return { ok: false, error: "Choose Save note or Ask Claude.", code: "bad_request" };
  try {
    const id = await addTaskNote(getDb(), { key, kind: checked.kind, body: checked.body, author: email });
    if (!id) return { ok: false, error: "This task is no longer open; a sync removed it.", code: "not_found" };
    revalidatePath("/admin/tasks");
    return { ok: true, data: { id, kind: checked.kind, at: new Date().toISOString() } };
  } catch (err) {
    return dbFailure(err);
  }
}

/** "Delete" on BAM's own note or question, only while Claude has not replied to it. */
export async function deleteTaskNoteAction(_prev: NoteActionResult, formData: FormData): Promise<NoteActionResult> {
  const email = await adminEmail();
  if (!email) return { ok: false, error: "Not authorized.", code: "forbidden" };
  const id = formData.get("id");
  if (typeof id !== "string" || !UUID.test(id)) return { ok: false, error: "Missing note.", code: "bad_request" };
  try {
    const outcome = await deleteTaskNote(getDb(), id, email);
    if (outcome === "not_found") return { ok: false, error: "That note is already gone.", code: "not_found" };
    if (outcome === "answered") {
      return { ok: false, error: "Claude has replied to this one, so it stays with its answer.", code: "conflict" };
    }
    if (outcome === "not_yours") return { ok: false, error: "Only your own notes and questions can be deleted.", code: "forbidden" };
    revalidatePath("/admin/tasks");
    return { ok: true, data: { id, kind: "deleted", at: new Date().toISOString() } };
  } catch (err) {
    return dbFailure(err);
  }
}

export type RefreshResult =
  | { ok: true; data: { refreshedAt: string } }
  | { ok: false; error: string; code: string }
  | null;

/** "Refresh now" on the Deploys and Branches tabs: expire the five-minute GitHub cache. */
export async function refreshGithubAction(_prev: RefreshResult, _formData: FormData): Promise<RefreshResult> {
  if (!(await isAdminRequest())) return { ok: false, error: "Not authorized.", code: "forbidden" };
  updateTag(OPS_GITHUB_TAG);
  revalidatePath("/admin/tasks", "layout");
  return { ok: true, data: { refreshedAt: new Date().toISOString() } };
}
