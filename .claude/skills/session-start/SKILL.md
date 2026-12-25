---
name: session-start
description: Start a session in a WitUS ecosystem repo. Reconciles the task queues with the site, verifies the last session's branches and deploys against the remotes, answers BAM's site notes for this repo, and finds his new notes in the checklist. Use on the first turn of a session, after a resume or a context compaction, or when BAM says "start the session".
---

# Session start

The remotes, the deploys and the files are the record; BAM's ticks and an earlier session's summary are claims to check.
Paths below are absolute because this skill runs in every ecosystem repo; `WITUS` is
`/Users/bam/Code_NOiCloud/ai-builds/gemini/witus`. The rules this carries out are the shared-rules block in this
repo's CLAUDE.md ("Sync and check at session start and end", Branch hygiene Half 2); read them there when a step is unclear.

## Steps

1. **Where the checkout stands.** Run `git fetch -q origin`, `git status -s`, `git branch --show-current` and
   `git log --oneline -5 origin/main`. If the checkout is on a branch from an earlier session, check whether
   `origin/main` already contains it (`git merge-base --is-ancestor <branch> origin/main`).
   Done when you can say the branch, whether the tree is clean, and `main`'s head.

2. **Read the queues against the site.** Run `node $WITUS/scripts/sync-user-tasks.mjs --check` (read-only).
   Done when you have its two lists in hand: "Marked done on the site" and "Notes and questions from the site".

3. **Verify each task marked done, then close or reopen it.** A task whose last step is a merge closes only when the
   branch is in `origin/main` and that app's newest Production deploy on `main`'s head succeeded:
   `gh api "repos/dapperAuteur/<repo>/deployments?environment=Production&per_page=1"`, then
   `gh api repos/dapperAuteur/<repo>/deployments/<id>/statuses --jq '.[0].state'`. A task that ends in a database
   step closes on a read-only query, or stays open with "unknown, run this first". Move each verified task to
   `completed/` and set its Status in `00-descriptions.md`; give a failed or behind deploy back its open Status
   with the failure named.
   Done when every task on the list is either in `completed/` or open with the evidence it lacks written in its Status.

4. **Answer the site notes for this repo.** For each question about a task in this repo:
   `node $WITUS/scripts/task-notes.mjs --reply <id> --text "..."` in plain words, no secrets, no email addresses.
   Mark a note `--seen <id>` once you have acted on it. Notes for other repos stay for their sessions.
   Done when every note for this repo is replied to or seen.

5. **Find BAM's new notes in the checklist.** His checklist is `$WITUS/plans/user-tasks/03-bam-checklist.md`
   (open items, each labeled with its repo). A new note is a line in his words with no `> Claude, <date>, <time>:`
   answer after it. In the witus coordinating session, list every new note; in another repo, list the ones under
   items labeled with this repo. Only the coordinating session edits 03; another repo's session reports its answers
   in chat for the coordinating session to place.
   Done when each new note is on a list you will answer this turn.

6. **Write the sync.** Run `node $WITUS/scripts/sync-user-tasks.mjs` with no flag, so
   https://www.witus.online/admin/tasks matches the queues.
   Done when it prints its summary with no error.

7. **Read the hand-off.** The newest "Handoff" line in the auto-memory index, the file it points to, and this repo's
   `plans/user-tasks/00-descriptions.md`. Check any claim there that a later step depends on (a branch, a deploy, a
   count) before using it.

8. **Report in four lines:** the checkout state; what closed and on what evidence; what reopened and why; the notes
   to answer this turn. Then do the work BAM asked for.

## Times

Write times the way the checklist does, from the clock, never from memory: `date "+%Y-%m-%d"` and
`date "+%-I:%M %p %Z"`. The laptop travels, so the zone is part of the time.
