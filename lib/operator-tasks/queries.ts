import "server-only";
import { asc, desc, eq, max, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { operatorTaskNotes, operatorTasks } from "@/db/schema";
import { CLAUDE_AUTHOR, isMissingRelation, type NoteView } from "@/lib/operator-tasks/notes.mjs";

// Reads and writes for /admin/tasks. Rows are written by scripts/sync-user-tasks.mjs on BAM's
// machine; the site only reads them and records "Mark done" / "Undo" (with an audit row each).

export type TaskListRow = {
  key: string;
  app: string;
  appName: string;
  repoPath: string;
  number: string | null;
  numberInt: number | null;
  file: string | null;
  title: string;
  scope: string;
  blocks: string;
  status: string;
  bodyWithheld: string | null;
  hasBody: boolean;
  unindexed: boolean;
  sourceUpdatedAt: Date | null;
  doneAt: Date | null;
  doneBy: string | null;
};

/** Per task key: questions still waiting for Claude, and all notes plus questions (replies not counted). */
export type NoteCounts = Record<string, { waiting: number; total: number }>;

export type TaskListResult =
  | { ok: true; rows: TaskListRow[]; lastSync: Date | null; noteCounts: NoteCounts; notesAvailable: boolean }
  | { ok: false; code: "missing-table" | "error"; message: string };

function isMissingTable(err: unknown): boolean {
  return isMissingRelation(err, "operator_task") || isMissingRelation(err, "operator_task_event");
}

// ---------------------------------------------------------------------------------------------
// Notes and questions (operator_task_note, migration 0012). Every reader returns null instead of
// throwing when the table is missing, so /admin/tasks still renders before the migration lands.
// ---------------------------------------------------------------------------------------------

const noteColumns = {
  id: operatorTaskNotes.id,
  taskKey: operatorTaskNotes.taskKey,
  appName: operatorTaskNotes.appName,
  taskNumber: operatorTaskNotes.taskNumber,
  taskTitle: operatorTaskNotes.taskTitle,
  kind: operatorTaskNotes.kind,
  body: operatorTaskNotes.body,
  author: operatorTaskNotes.author,
  replyTo: operatorTaskNotes.replyTo,
  createdAt: operatorTaskNotes.createdAt,
  seenAt: operatorTaskNotes.seenAt,
};

type NoteRecord = {
  id: string;
  kind: string;
  body: string;
  author: string;
  replyTo: string | null;
  createdAt: Date;
  seenAt: Date | null;
};

/** A row as the page sees it: no email, only whether the viewer wrote it or Claude did. */
function toNoteView(r: NoteRecord, viewer: string): NoteView {
  return {
    id: r.id,
    kind: r.kind,
    body: r.body,
    isClaude: r.author === CLAUDE_AUTHOR,
    mine: r.author.toLowerCase() === viewer.toLowerCase(),
    replyTo: r.replyTo,
    createdAt: r.createdAt.toISOString(),
    seenAt: r.seenAt ? r.seenAt.toISOString() : null,
  };
}

/** One task's notes, questions and replies, oldest first. Null when migration 0012 is not applied. */
export async function loadTaskNotes(db: Db, key: string, viewer: string): Promise<NoteView[] | null> {
  try {
    const rows = await db
      .select(noteColumns)
      .from(operatorTaskNotes)
      .where(eq(operatorTaskNotes.taskKey, key))
      .orderBy(asc(operatorTaskNotes.createdAt));
    return rows.map((r) => toNoteView(r, viewer));
  } catch (err) {
    if (isMissingRelation(err, "operator_task_note")) return null;
    throw err;
  }
}

export type ClosedTaskNotes = {
  taskKey: string;
  appName: string;
  taskNumber: string | null;
  taskTitle: string;
  notes: NoteView[];
};

/** How many recent notes the "On tasks that closed" list reads. Notes are typed by hand, so this is a long history. */
const CLOSED_NOTES_LIMIT = 500;

/**
 * Notes whose task is no longer synced (it closed, so the sync deleted its row), grouped by task
 * with the title from when the note was written, most recent task first. Null when migration 0012
 * is not applied.
 */
export async function loadClosedTaskNotes(db: Db, viewer: string): Promise<ClosedTaskNotes[] | null> {
  try {
    const rows = await db
      .select(noteColumns)
      .from(operatorTaskNotes)
      .where(sql`not exists (select 1 from ${operatorTasks} where ${operatorTasks.key} = ${operatorTaskNotes.taskKey})`)
      .orderBy(desc(operatorTaskNotes.createdAt))
      .limit(CLOSED_NOTES_LIMIT);
    const byTask = new Map<string, ClosedTaskNotes>();
    for (const r of rows) {
      const group = byTask.get(r.taskKey) ?? {
        taskKey: r.taskKey,
        appName: r.appName,
        taskNumber: r.taskNumber,
        taskTitle: r.taskTitle,
        notes: [],
      };
      group.notes.push(toNoteView(r, viewer));
      byTask.set(r.taskKey, group);
    }
    return [...byTask.values()];
  } catch (err) {
    if (isMissingRelation(err, "operator_task_note")) return null;
    throw err;
  }
}

/**
 * Store a note or question with a snapshot of its task, in ONE statement that reads the task row,
 * so a note never points at a task that was not synced. Returns the new id, or null when the task
 * row is gone (a sync removed it).
 */
export async function addTaskNote(
  db: Db,
  input: { key: string; kind: "note" | "question"; body: string; author: string },
): Promise<string | null> {
  const result = await db.execute(sql`
    insert into operator_task_note (task_key, app, app_name, task_number, task_title, repo_path, task_file, kind, body, author)
    select key, app, app_name, number, title, repo_path, file, ${input.kind}, ${input.body}, ${input.author}
    from operator_task where key = ${input.key}
    returning id
  `);
  const id = result.rows[0]?.id;
  return typeof id === "string" ? id : null;
}

export type DeleteNoteOutcome = "deleted" | "not_found" | "not_yours" | "answered";

/**
 * Delete the viewer's own note or question while Claude has not replied to it. When nothing was
 * deleted, a second read says why, so the page can explain.
 */
export async function deleteTaskNote(db: Db, id: string, author: string): Promise<DeleteNoteOutcome> {
  const deleted = await db.execute(sql`
    delete from operator_task_note n
    where n.id = ${id}::uuid and lower(n.author) = ${author.toLowerCase()} and n.kind in ('note', 'question')
      and not exists (select 1 from operator_task_note r where r.reply_to = n.id)
    returning n.id
  `);
  if (deleted.rows.length > 0) return "deleted";
  const why = await db.execute(sql`
    select exists (select 1 from operator_task_note r where r.reply_to = n.id) as answered
    from operator_task_note n where n.id = ${id}::uuid
  `);
  const row = why.rows[0];
  if (!row) return "not_found";
  return row.answered === true ? "answered" : "not_yours";
}

/** Waiting questions and note counts for every task, in one aggregate query. Null when migration 0012 is not applied. */
async function loadNoteCounts(db: Db): Promise<NoteCounts | null> {
  try {
    const rows = await db
      .select({
        taskKey: operatorTaskNotes.taskKey,
        waiting: sql<number>`(count(*) filter (where ${operatorTaskNotes.kind} = 'question' and ${operatorTaskNotes.seenAt} is null))::int`,
        total: sql<number>`(count(*) filter (where ${operatorTaskNotes.kind} in ('note', 'question')))::int`,
      })
      .from(operatorTaskNotes)
      .groupBy(operatorTaskNotes.taskKey);
    const counts: NoteCounts = {};
    for (const r of rows) counts[r.taskKey] = { waiting: Number(r.waiting), total: Number(r.total) };
    return counts;
  } catch (err) {
    if (isMissingRelation(err, "operator_task_note")) return null;
    throw err;
  }
}

/** Every synced task without its body (bodies load one at a time when a row is opened). */
export async function loadTasks(db: Db): Promise<TaskListResult> {
  try {
    const [rows, [sync], noteCounts] = await Promise.all([
      db
        .select({
          key: operatorTasks.key,
          app: operatorTasks.app,
          appName: operatorTasks.appName,
          repoPath: operatorTasks.repoPath,
          number: operatorTasks.number,
          numberInt: operatorTasks.numberInt,
          file: operatorTasks.file,
          title: operatorTasks.title,
          scope: operatorTasks.scope,
          blocks: operatorTasks.blocks,
          status: operatorTasks.status,
          bodyWithheld: operatorTasks.bodyWithheld,
          hasBody: sql<boolean>`${operatorTasks.body} is not null`,
          unindexed: operatorTasks.unindexed,
          sourceUpdatedAt: operatorTasks.sourceUpdatedAt,
          doneAt: operatorTasks.doneAt,
          doneBy: operatorTasks.doneBy,
        })
        .from(operatorTasks),
      db.select({ lastSync: max(operatorTasks.syncedAt) }).from(operatorTasks),
      loadNoteCounts(db),
    ]);
    return { ok: true, rows, lastSync: sync?.lastSync ?? null, noteCounts: noteCounts ?? {}, notesAvailable: noteCounts !== null };
  } catch (err) {
    if (isMissingTable(err)) {
      return {
        ok: false,
        code: "missing-table",
        message: "The operator_task table is not in this database yet. Apply migration 0009 (docs/01-operations.md, App database migrations).",
      };
    }
    return { ok: false, code: "error", message: `Could not read tasks (${err instanceof Error ? err.name : "unknown error"}).` };
  }
}

/** One task's markdown body and full index cells, or null when there is no such row. */
export async function loadTaskBody(db: Db, key: string) {
  const [row] = await db
    .select({
      body: operatorTasks.body,
      bodyWithheld: operatorTasks.bodyWithheld,
      file: operatorTasks.file,
      repoPath: operatorTasks.repoPath,
      scope: operatorTasks.scope,
      blocks: operatorTasks.blocks,
      status: operatorTasks.status,
    })
    .from(operatorTasks)
    .where(eq(operatorTasks.key, key))
    .limit(1);
  return row ?? null;
}

/**
 * Set or clear the done mark and write the audit row in ONE statement, so a click can never land
 * without its audit row (the Neon HTTP driver has no interactive transactions). Returns false when
 * nothing changed: the row is gone (a sync removed it) or was already in that state.
 */
export async function setTaskDone(db: Db, key: string, actor: string, done: boolean): Promise<boolean> {
  const result = done
    ? await db.execute(sql`
        with t as (
          update operator_task set done_at = now(), done_by = ${actor}
          where key = ${key} and done_at is null
          returning key, app, title
        )
        insert into operator_task_event (task_key, app, title, action, actor)
        select key, app, title, 'done', ${actor} from t
        returning task_key
      `)
    : await db.execute(sql`
        with t as (
          update operator_task set done_at = null, done_by = null
          where key = ${key} and done_at is not null
          returning key, app, title
        )
        insert into operator_task_event (task_key, app, title, action, actor)
        select key, app, title, 'undo', ${actor} from t
        returning task_key
      `);
  return result.rows.length > 0;
}
