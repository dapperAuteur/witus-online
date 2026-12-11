// Database half of scripts/sync-user-tasks.mjs and scripts/task-notes.mjs. Takes any
// tagged-template `sql` that returns rows (the Neon HTTP driver in production; tests pass a
// node-postgres adapter for a scratch database), so the statements are exercised without a
// production write.
import { isIdPrefix, validateNote } from "../../lib/operator-tasks/notes.mjs";

/**
 * Rows BAM marked done on /admin/tasks that the local queue has not caught up with yet.
 * @param {(strings: TemplateStringsArray, ...values: unknown[]) => Promise<any[]>} sql
 */
export async function readSiteDone(sql) {
  return sql`
    SELECT key, app, app_name, repo_path, file, number, title, done_at, done_by
    FROM operator_task WHERE done_at IS NOT NULL
    ORDER BY app, number_int NULLS LAST, key
  `;
}

/**
 * Replace one app's rows with `tasks`: upsert every task (keeping done_at/done_by), then delete the
 * app's rows whose key is no longer open locally. Returns the deleted rows that had been marked done
 * on the site (those are now reconciled) and the counts.
 * @param {(strings: TemplateStringsArray, ...values: unknown[]) => Promise<any[]>} sql
 * @param {string} app
 * @param {import("./user-tasks-collect.mjs").TaskRow[]} tasks
 */
export async function replaceAppTasks(sql, app, tasks) {
  const payload = JSON.stringify(
    tasks.map((t) => ({
      key: t.key,
      app: t.app,
      app_name: t.appName,
      repo_path: t.repoPath,
      number: t.number,
      number_int: t.numberInt,
      file: t.file,
      title: t.title,
      scope: t.scope,
      blocks: t.blocks,
      status: t.status,
      body: t.body,
      body_withheld: t.bodyWithheld,
      unindexed: t.unindexed,
      source_updated_at: t.sourceUpdatedAt,
    })),
  );
  if (tasks.length) {
    await sql`
      INSERT INTO operator_task (key, app, app_name, repo_path, number, number_int, file, title, scope,
        blocks, status, body, body_withheld, unindexed, source_updated_at, synced_at)
      SELECT key, app, app_name, repo_path, number, number_int, file, title, scope, blocks, status, body,
        body_withheld, unindexed, source_updated_at, now()
      FROM jsonb_to_recordset(${payload}::jsonb) AS x(
        key text, app text, app_name text, repo_path text, number text, number_int integer, file text,
        title text, scope text, blocks text, status text, body text, body_withheld text,
        unindexed boolean, source_updated_at timestamptz)
      ON CONFLICT (key) DO UPDATE SET
        app = excluded.app, app_name = excluded.app_name, repo_path = excluded.repo_path,
        number = excluded.number, number_int = excluded.number_int, file = excluded.file,
        title = excluded.title, scope = excluded.scope, blocks = excluded.blocks,
        status = excluded.status, body = excluded.body, body_withheld = excluded.body_withheld,
        unindexed = excluded.unindexed, source_updated_at = excluded.source_updated_at,
        synced_at = now()
    `;
  }
  const keys = JSON.stringify(tasks.map((t) => t.key));
  const removed = await sql`
    DELETE FROM operator_task
    WHERE app = ${app}
      AND key NOT IN (SELECT jsonb_array_elements_text(${keys}::jsonb))
    RETURNING key, title, done_at
  `;
  return {
    upserted: tasks.length,
    removed: removed.length,
    reconciled: removed.filter((r) => r.done_at != null),
  };
}

// ── Notes and questions (operator_task_note, migration 0012) ────────────────────────────────────

/**
 * BAM's notes and questions from /admin/tasks, oldest first per app. Default: the ones no session
 * has acknowledged yet (seen_at null; replies are never unread). `all`: every note, question and
 * reply. `task_open` is false when the task has since closed (its row is gone).
 * @param {(strings: TemplateStringsArray, ...values: unknown[]) => Promise<any[]>} sql
 * @param {{ all?: boolean, app?: string | null }} [opts]
 * @returns {Promise<import("../../lib/operator-tasks/notes.mjs").NoteRow[]>}
 */
export async function readSiteNotes(sql, { all = false, app = null } = {}) {
  return all
    ? sql`
        SELECT n.id, n.task_key, n.app, n.app_name, n.task_number, n.task_title, n.repo_path, n.task_file,
          n.kind, n.body, n.author, n.reply_to, n.created_at, n.seen_at, (t.key IS NOT NULL) AS task_open
        FROM operator_task_note n LEFT JOIN operator_task t ON t.key = n.task_key
        WHERE (${app}::text IS NULL OR n.app = ${app}::text)
        ORDER BY n.app, n.created_at, n.id
      `
    : sql`
        SELECT n.id, n.task_key, n.app, n.app_name, n.task_number, n.task_title, n.repo_path, n.task_file,
          n.kind, n.body, n.author, n.reply_to, n.created_at, n.seen_at, (t.key IS NOT NULL) AS task_open
        FROM operator_task_note n LEFT JOIN operator_task t ON t.key = n.task_key
        WHERE n.seen_at IS NULL AND n.kind IN ('note', 'question')
          AND (${app}::text IS NULL OR n.app = ${app}::text)
        ORDER BY n.app, n.created_at, n.id
      `;
}

/**
 * Note ids that start with `prefix` (at most 10, enough to tell unique from ambiguous). The prefix
 * must pass isIdPrefix (hex and dashes), so it cannot carry LIKE wildcards.
 * @param {(strings: TemplateStringsArray, ...values: unknown[]) => Promise<any[]>} sql
 * @param {string} prefix
 * @returns {Promise<string[]>}
 */
export async function findNoteIds(sql, prefix) {
  if (!isIdPrefix(prefix)) return [];
  const rows = await sql`
    SELECT id::text AS id FROM operator_task_note WHERE id::text LIKE ${`${prefix.toLowerCase()}%`} ORDER BY id LIMIT 10
  `;
  return rows.map((r) => String(r.id));
}

/**
 * Claude's answer to a note or question: insert a kind='reply' row by 'claude' with the parent's
 * task snapshot AND set the parent's seen_at, in ONE statement (the Neon HTTP driver has no
 * interactive transactions). Returns the new reply, or null when `id` is not a note or question.
 * Throws when the text fails validateNote (empty, too long, a secret, an email address).
 * @param {(strings: TemplateStringsArray, ...values: unknown[]) => Promise<any[]>} sql
 * @param {string} id full note id
 * @param {string} text
 * @returns {Promise<{ id: string, reply_to: string } | null>}
 */
export async function replyToNote(sql, id, text) {
  const checked = validateNote({ kind: "reply", body: text }, { allowReply: true });
  if (!checked.ok) throw new Error(checked.error);
  const rows = await sql`
    WITH parent AS (
      UPDATE operator_task_note SET seen_at = coalesce(seen_at, now())
      WHERE id = ${id}::uuid AND kind IN ('note', 'question')
      RETURNING id, task_key, app, app_name, task_number, task_title, repo_path, task_file
    )
    INSERT INTO operator_task_note (task_key, app, app_name, task_number, task_title, repo_path, task_file,
      kind, body, author, reply_to)
    SELECT task_key, app, app_name, task_number, task_title, repo_path, task_file, 'reply', ${checked.body}, 'claude', id
    FROM parent
    RETURNING id, reply_to
  `;
  return rows[0] ?? null;
}

/**
 * Mark notes and questions seen (a session acted on them). Already-seen ids and replies are left
 * alone. Returns the ids that changed.
 * @param {(strings: TemplateStringsArray, ...values: unknown[]) => Promise<any[]>} sql
 * @param {string[]} ids full note ids
 * @returns {Promise<string[]>}
 */
export async function markNotesSeen(sql, ids) {
  if (ids.length === 0) return [];
  const rows = await sql`
    UPDATE operator_task_note SET seen_at = now()
    WHERE id IN (SELECT jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb)::uuid)
      AND seen_at IS NULL AND kind IN ('note', 'question')
    RETURNING id
  `;
  return rows.map((r) => String(r.id));
}
