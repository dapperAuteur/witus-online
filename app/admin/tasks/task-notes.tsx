"use client";

import { useActionState, useId, useState } from "react";
import {
  buildThread,
  canDeleteNote,
  formatUtc,
  NOTE_MAX,
  NOTES_MISSING,
  noteStatus,
  type NoteView,
} from "@/lib/operator-tasks/notes.mjs";
import { addTaskNoteAction, deleteTaskNoteAction, type NoteActionResult } from "./actions";

/** The `notes` field of /admin/tasks/body's JSON. */
export type NotesPayload = { state: "ok"; items: NoteView[] } | { state: "missing" } | { state: "error" };

const focusRing = "focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-300";

const INITIAL: NoteActionResult = null;

const KIND_LABEL: Record<string, string> = { note: "Note", question: "Question", reply: "Claude" };

function DeleteNoteForm({ id, kind, onDeleted }: { id: string; kind: string; onDeleted?: () => void }) {
  const [result, action, isPending] = useActionState(async (prev: NoteActionResult, formData: FormData) => {
    const r = await deleteTaskNoteAction(prev, formData);
    if (r?.ok) onDeleted?.();
    return r;
  }, INITIAL);
  return (
    <form action={action} className="mt-2 flex flex-wrap items-center gap-3">
      <input type="hidden" name="id" value={id} />
      <button
        type="submit"
        disabled={isPending}
        aria-label={`Delete this ${kind === "question" ? "question" : "note"}`}
        className={`min-h-11 rounded-lg border border-slate-700 px-3 text-sm font-semibold text-slate-300 hover:border-red-400 hover:text-red-200 disabled:opacity-50 ${focusRing}`}
      >
        {isPending ? "Deleting…" : "Delete"}
      </button>
      {result?.ok === false ? (
        <span role="alert" className="text-sm text-red-300">
          {result.error}
        </span>
      ) : null}
    </form>
  );
}

/** Notes and questions with Claude's replies under each. Text is shown as text, never as HTML. */
export function NotesThread({ notes, onChanged }: { notes: NoteView[]; onChanged?: () => void }) {
  const thread = buildThread(notes);
  return (
    <ul className="space-y-2">
      {thread.map((entry) => {
        const status = noteStatus(entry);
        return (
          <li key={entry.id} className="rounded-md border border-slate-800 bg-slate-900/60 px-3 py-2">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
              <span className={`font-semibold ${entry.kind === "reply" ? "text-teal-200" : "text-slate-200"}`}>
                {KIND_LABEL[entry.kind] ?? entry.kind}
              </span>
              <time dateTime={entry.createdAt} className="text-slate-400">
                {formatUtc(entry.createdAt)}
              </time>
              {status ? (
                <span className={status.tone === "waiting" ? "font-semibold text-amber-300" : "text-teal-300"}>
                  {status.label}
                </span>
              ) : null}
            </p>
            <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-100">{entry.body}</p>
            {entry.replies.length > 0 ? (
              <ul className="mt-2 space-y-2 border-l-2 border-teal-800 pl-3">
                {entry.replies.map((r) => (
                  <li key={r.id}>
                    <p className="flex flex-wrap items-center gap-x-2 text-xs">
                      <span className="font-semibold text-teal-200">Claude</span>
                      <time dateTime={r.createdAt} className="text-slate-400">
                        {formatUtc(r.createdAt)}
                      </time>
                    </p>
                    <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-100">{r.body}</p>
                  </li>
                ))}
              </ul>
            ) : null}
            {canDeleteNote(entry) ? <DeleteNoteForm id={entry.id} kind={entry.kind} onDeleted={onChanged} /> : null}
          </li>
        );
      })}
    </ul>
  );
}

function NoteForm({ taskKey, onSaved }: { taskKey: string; onSaved: () => void }) {
  const id = useId();
  const [text, setText] = useState("");
  const [kind, setKind] = useState<"note" | "question">("note");
  const [result, action, isPending] = useActionState(async (prev: NoteActionResult, formData: FormData) => {
    const r = await addTaskNoteAction(prev, formData);
    if (r?.ok) {
      setText("");
      onSaved();
    }
    return r;
  }, INITIAL);
  const describedBy = `${id}-count${result?.ok === false ? ` ${id}-error` : ""}`;
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="key" value={taskKey} />
      <label htmlFor={`${id}-body`} className="block text-sm font-semibold text-slate-300">
        Add a note, or ask Claude a question
      </label>
      <textarea
        id={`${id}-body`}
        name="body"
        rows={3}
        required
        maxLength={NOTE_MAX}
        value={text}
        onChange={(e) => setText(e.target.value)}
        aria-describedby={describedBy}
        aria-invalid={result?.ok === false ? true : undefined}
        className={`block w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-base text-slate-100 placeholder:text-slate-500 sm:text-sm ${focusRing}`}
      />
      <p id={`${id}-count`} className="text-xs text-slate-400">
        {text.length.toLocaleString("en-US")} of {NOTE_MAX.toLocaleString("en-US")} characters. Plain text; keep keys and
        passwords out.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          name="kind"
          value="note"
          disabled={isPending}
          onClick={() => setKind("note")}
          className={`min-h-11 rounded-lg border border-slate-600 px-4 text-sm font-semibold text-slate-100 hover:border-teal-400 disabled:opacity-50 ${focusRing}`}
        >
          {isPending && kind === "note" ? "Saving…" : "Save note"}
        </button>
        <button
          type="submit"
          name="kind"
          value="question"
          disabled={isPending}
          onClick={() => setKind("question")}
          className={`min-h-11 rounded-lg bg-teal-700 px-4 text-sm font-semibold text-white hover:bg-teal-600 disabled:opacity-50 ${focusRing}`}
        >
          {isPending && kind === "question" ? "Sending…" : "Ask Claude"}
        </button>
      </div>
      {result?.ok === false ? (
        <p id={`${id}-error`} role="alert" className="text-sm text-red-300">
          {result.error}
        </p>
      ) : (
        <p role="status" aria-live="polite" className="text-sm text-slate-300">
          {result?.ok
            ? result.data.kind === "question"
              ? "Question saved. A Claude session sees it at its next start or end."
              : "Note saved. A Claude session sees it at its next start or end."
            : ""}
        </p>
      )}
    </form>
  );
}

/** The "Notes and questions" block inside an opened task row. */
export function TaskNotes({ taskKey, payload, onChanged }: { taskKey: string; payload: NotesPayload; onChanged: () => void }) {
  const headingId = useId();
  return (
    <div role="group" aria-labelledby={headingId} className="space-y-3 border-t border-slate-800 pt-4">
      <p id={headingId} className="text-sm font-semibold text-slate-200">
        Notes and questions
      </p>
      {payload.state === "missing" ? (
        <p className="text-sm text-amber-200">{NOTES_MISSING}</p>
      ) : payload.state === "error" ? (
        <p role="alert" className="text-sm text-red-300">
          Could not load the notes. Close and open the task to try again.
        </p>
      ) : payload.items.length === 0 ? (
        <p className="text-sm text-slate-400">None yet. Claude sessions read them when they start and end.</p>
      ) : (
        <NotesThread notes={payload.items} onChanged={onChanged} />
      )}
      {payload.state === "missing" ? null : <NoteForm taskKey={taskKey} onSaved={onChanged} />}
    </div>
  );
}

/** Notes left on tasks that have since closed (the sync removed their rows). Read and delete only. */
export function ClosedTaskNotesList({
  groups,
}: {
  groups: { taskKey: string; appName: string; taskNumber: string | null; taskTitle: string; notes: NoteView[] }[];
}) {
  return (
    <ul className="space-y-4">
      {groups.map((g) => (
        <li key={g.taskKey} className="space-y-2 rounded-lg border border-slate-800 bg-slate-950/40 px-3 py-3">
          <h3 className="break-words text-sm font-semibold text-slate-100">
            <span className="font-normal text-slate-400">{g.appName}</span>{" "}
            {g.taskNumber ? <span className="font-mono text-xs text-slate-400">#{g.taskNumber}</span> : null} {g.taskTitle}
          </h3>
          <NotesThread notes={g.notes} />
        </li>
      ))}
    </ul>
  );
}
