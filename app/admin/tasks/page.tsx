import { getServerSession } from "next-auth";
import { getDb } from "@/db";
import { authOptions } from "@/lib/auth";
import { parseTaskFilter } from "@/lib/operator-tasks/core.mjs";
import { loadClosedTaskNotes, loadTasks } from "@/lib/operator-tasks/queries";
import { Notice, TasksView } from "./tasks-view";

export const dynamic = "force-dynamic";

/**
 * `?tier=security|broken|launch|blocking|open|later` narrows "Do now" to one urgency tier and
 * `?tier=notes` to tasks with notes or questions; anything else shows everything.
 */
export default async function TasksPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const filter = parseTaskFilter((await searchParams).tier);
  const db = getDb();
  // The admin layout already checked the owner; the email only marks which notes are the viewer's.
  const viewer = filter.kind === "notes" ? ((await getServerSession(authOptions))?.user?.email ?? "") : "";
  const [result, closedNotes] = await Promise.all([
    loadTasks(db),
    filter.kind === "notes" ? loadClosedTaskNotes(db, viewer).catch(() => null) : Promise.resolve(null),
  ]);
  if (!result.ok) {
    return (
      <Notice tone={result.code === "missing-table" ? "amber" : "red"}>
        <p role={result.code === "missing-table" ? undefined : "alert"}>{result.message}</p>
      </Notice>
    );
  }

  if (result.rows.length === 0) {
    return (
      <Notice tone="amber">
        <p>
          Nothing synced yet. From the witus repo root on the laptop, run{" "}
          <span className="font-mono">node scripts/sync-user-tasks.mjs</span>.
        </p>
      </Notice>
    );
  }

  return (
    <TasksView
      rows={result.rows}
      lastSync={result.lastSync}
      filter={filter}
      noteCounts={result.noteCounts}
      notesAvailable={result.notesAvailable}
      closedNotes={closedNotes}
    />
  );
}
