import Link from "next/link";
import {
  groupByApp,
  NOTES_FILTER,
  parseTaskFilter,
  plainPreview,
  sortTasks,
  TIERS,
  tierSlug,
} from "@/lib/operator-tasks/core.mjs";
import { NOTES_MISSING, noteBadge } from "@/lib/operator-tasks/notes.mjs";
import type { ClosedTaskNotes, NoteCounts, TaskListRow } from "@/lib/operator-tasks/queries";
import { TaskItem, TierBadge, type TaskItemData } from "./task-item";
import { ClosedTaskNotesList } from "./task-notes";

/** Tasks shown per app before "Show N more". Keeps the phone page short. */
const VISIBLE_PER_APP = 5;

const dateFmt = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });

const focusRing = "focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-300";

export type TaskFilter = ReturnType<typeof parseTaskFilter>;

function toItem(t: TaskListRow & { tier: number; tierLabel: string }, counts: NoteCounts): TaskItemData {
  return {
    key: t.key,
    number: t.number,
    title: t.title,
    tier: t.tier,
    tierLabel: t.tierLabel,
    blocksPreview: plainPreview(t.blocks, 220),
    statusPreview: plainPreview(t.status, 140),
    file: t.file,
    repoPath: t.repoPath,
    hasBody: t.hasBody,
    bodyWithheld: t.bodyWithheld,
    doneAt: t.doneAt ? t.doneAt.toISOString() : null,
    doneBy: t.doneBy,
    noteBadge: noteBadge(counts[t.key]),
  };
}

export function Notice({ tone, children }: { tone: "amber" | "red"; children: React.ReactNode }) {
  const cls = tone === "red" ? "border-red-800 bg-red-950/50 text-red-100" : "border-amber-700 bg-amber-950/50 text-amber-100";
  return <div className={`rounded-lg border px-4 py-3 text-sm ${cls}`}>{children}</div>;
}

/** One filter link: 44px tall, a focus ring, and a selected style that does not rely on color alone. */
function FilterLink({ href, current, children }: { href: string; current: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={current ? "page" : undefined}
      className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border-2 px-2 text-sm ${focusRing} ${
        current
          ? "border-teal-300 bg-slate-800 font-semibold text-slate-100 underline decoration-teal-300 decoration-2 underline-offset-4"
          : "border-slate-800 text-slate-300 hover:border-slate-600"
      }`}
    >
      {children}
    </Link>
  );
}

function filterHref(slug: string | null) {
  return slug ? `/admin/tasks?tier=${slug}` : "/admin/tasks";
}

/**
 * The Tasks tab for a non-empty list of synced rows. Split from page.tsx so it renders without a
 * database. `filter` narrows the "Do now" list to one urgency tier or to tasks with notes; the
 * done and unindexed sections show only on the unfiltered view.
 */
export function TasksView({
  rows,
  lastSync,
  filter = { kind: "all" },
  noteCounts = {},
  notesAvailable = true,
  closedNotes = null,
}: {
  rows: TaskListRow[];
  lastSync: Date | null;
  filter?: TaskFilter;
  noteCounts?: NoteCounts;
  notesAvailable?: boolean;
  closedNotes?: ClosedTaskNotes[] | null;
}) {
  const open = rows.filter((r) => !r.doneAt && !r.unindexed);
  const unindexed = rows.filter((r) => !r.doneAt && r.unindexed);
  const done = sortTasks(rows.filter((r) => r.doneAt));
  const groups = groupByApp(open);
  const tierCounts = TIERS.map((label, tier) => ({
    label,
    tier,
    count: groups.reduce((n, g) => n + g.tasks.filter((t) => t.tier === tier).length, 0),
  }));
  const unindexedGroups = groupByApp(unindexed);
  const staleHours = lastSync ? (Date.now() - lastSync.getTime()) / 3_600_000 : null;
  const hasNotes = (key: string) => (noteCounts[key]?.total ?? 0) > 0;
  // The Notes view covers every synced task with a note, including ones marked done here or
  // missing from an index, because those sections are hidden while a filter is on.
  const withNotes = rows.filter((r) => hasNotes(r.key));

  const shownGroups =
    filter.kind === "tier"
      ? groups
          .map((g) => {
            const tasks = g.tasks.filter((t) => t.tier === filter.tier);
            return { ...g, tasks, urgent: tasks.filter((t) => t.tier <= 2).length };
          })
          .filter((g) => g.tasks.length > 0)
      : filter.kind === "notes"
        ? groupByApp(withNotes)
        : groups;
  const shownCount = shownGroups.reduce((n, g) => n + g.tasks.length, 0);

  return (
    <div className="space-y-8">
      <section aria-labelledby="sync-heading" className="space-y-3">
        <h2 id="sync-heading" className="sr-only">
          Sync status
        </h2>
        <p className="text-sm text-slate-300">
          {open.length} open in {groups.length} apps
          {lastSync ? <> · synced {dateFmt.format(lastSync)} UTC</> : null}
        </p>
        {staleHours !== null && staleHours > 24 ? (
          <Notice tone="amber">
            <p>
              The last sync was {Math.floor(staleHours / 24)} day{staleHours >= 48 ? "s" : ""} ago, so this list may be
              out of date. Run <span className="font-mono">node scripts/sync-user-tasks.mjs</span> on the laptop.
            </p>
          </Notice>
        ) : null}
        <nav aria-label="Filter tasks">
          <ul className="flex flex-wrap gap-2">
            <li>
              <FilterLink href={filterHref(null)} current={filter.kind === "all"}>
                All <span>{open.length}</span>
              </FilterLink>
            </li>
            {tierCounts
              .filter((t) => t.count > 0 || (filter.kind === "tier" && filter.tier === t.tier))
              .map((t) => (
                <li key={t.tier}>
                  <FilterLink href={filterHref(tierSlug(t.tier))} current={filter.kind === "tier" && filter.tier === t.tier}>
                    <TierBadge tier={t.tier} label={t.label} />
                    <span>
                      {t.count}
                      <span className="sr-only"> tasks</span>
                    </span>
                  </FilterLink>
                </li>
              ))}
            <li>
              <FilterLink href={filterHref(NOTES_FILTER)} current={filter.kind === "notes"}>
                Notes <span>{withNotes.length}</span>
              </FilterLink>
            </li>
          </ul>
        </nav>
        <p className="text-xs text-slate-500">
          Urgency is a guess from each row&apos;s words (security, failed, launch, deadline). Mark done records your click;
          the next local sync moves the file to completed/. Notes and questions reach Claude at the next session start or
          end.
        </p>
      </section>

      <section aria-labelledby="do-now-heading" className="space-y-6">
        <div className="space-y-1">
          <h2 id="do-now-heading" className="text-xl font-semibold tracking-tight text-slate-100">
            Do now
          </h2>
          {filter.kind === "all" ? null : (
            <p className="text-sm text-slate-300">
              {filter.kind === "tier"
                ? `Showing ${shownCount} ${filter.label} task${shownCount === 1 ? "" : "s"}`
                : `Showing ${shownCount} task${shownCount === 1 ? "" : "s"} with notes or questions`}
              {" · "}
              <Link href="/admin/tasks" className={`font-semibold text-teal-300 underline hover:text-teal-200 ${focusRing}`}>
                Show all
              </Link>
            </p>
          )}
        </div>
        {filter.kind === "notes" && !notesAvailable ? (
          <Notice tone="amber">
            <p>{NOTES_MISSING}</p>
          </Notice>
        ) : null}
        {shownGroups.length === 0 && (filter.kind !== "notes" || notesAvailable) ? (
          <p className="text-sm text-slate-400">
            {filter.kind === "notes"
              ? "No task on the list has a note or a question yet. Open a task and use the form under its text."
              : "No open tasks here."}
          </p>
        ) : null}
        {shownGroups.map((g) => {
          const head = g.tasks.slice(0, VISIBLE_PER_APP);
          const rest = g.tasks.slice(VISIBLE_PER_APP);
          const headingId = `app-${g.app}`;
          return (
            <section key={g.app} aria-labelledby={headingId} className="space-y-2">
              <h3 id={headingId} className="flex flex-wrap items-baseline gap-x-2 text-base font-semibold text-slate-100">
                {g.appName}
                <span className="text-sm font-normal text-slate-400">
                  {filter.kind === "notes"
                    ? `${g.tasks.length} with notes`
                    : `${g.tasks.length} open${g.urgent ? `, ${g.urgent} urgent` : ""}`}
                </span>
              </h3>
              <ul className="space-y-2">
                {head.map((t) => (
                  <TaskItem key={t.key} task={toItem(t, noteCounts)} />
                ))}
              </ul>
              {rest.length > 0 ? (
                <details className="rounded-lg">
                  <summary className={`inline-flex min-h-11 cursor-pointer items-center rounded-lg px-1 text-sm font-semibold text-teal-300 hover:text-teal-200 ${focusRing}`}>
                    Show {rest.length} more in {g.appName}
                  </summary>
                  <ul className="mt-2 space-y-2">
                    {rest.map((t) => (
                      <TaskItem key={t.key} task={toItem(t, noteCounts)} />
                    ))}
                  </ul>
                </details>
              ) : null}
            </section>
          );
        })}
      </section>

      {filter.kind === "notes" && closedNotes && closedNotes.length > 0 ? (
        <section aria-labelledby="closed-notes-heading" className="space-y-2">
          <h2 id="closed-notes-heading" className="text-xl font-semibold tracking-tight text-slate-100">
            On tasks that closed
          </h2>
          <p className="text-sm text-slate-400">
            These tasks are no longer open, so each shows the title it had when the note was written.
          </p>
          <ClosedTaskNotesList groups={closedNotes} />
        </section>
      ) : null}

      {filter.kind === "all" && done.length > 0 ? (
        <section aria-labelledby="done-heading" className="space-y-2">
          <h2 id="done-heading" className="text-xl font-semibold tracking-tight text-slate-100">
            Marked done here, waiting for the local sync ({done.length})
          </h2>
          <p className="text-sm text-slate-400">
            The next <span className="font-mono">node scripts/sync-user-tasks.mjs</span> lists these so Claude moves each
            file to completed/; then they drop off.
          </p>
          <ul className="space-y-2">
            {done.map((t) => (
              <TaskItem key={t.key} task={toItem(t, noteCounts)} />
            ))}
          </ul>
        </section>
      ) : null}

      {filter.kind === "all" && unindexed.length > 0 ? (
        <section aria-labelledby="unindexed-heading" className="space-y-2">
          <h2 id="unindexed-heading" className="text-xl font-semibold tracking-tight text-slate-100">
            Not in any index ({unindexed.length})
          </h2>
          <p className="text-sm text-slate-400">
            Task files in a queue&apos;s folder that its <span className="font-mono">00-descriptions.md</span> does not list.
            Most are finished work never moved to completed/; a session should index or close them.
          </p>
          {unindexedGroups.map((g) => (
            <details key={g.app} className="rounded-lg border border-slate-800">
              <summary className={`flex min-h-11 cursor-pointer items-center px-3 text-sm font-semibold text-slate-200 ${focusRing}`}>
                {g.appName} ({g.tasks.length})
              </summary>
              <ul className="space-y-2 px-3 pb-3">
                {g.tasks.map((t) => (
                  <TaskItem key={t.key} task={toItem(t, noteCounts)} showStatus={false} />
                ))}
              </ul>
            </details>
          ))}
        </section>
      ) : null}
    </div>
  );
}
