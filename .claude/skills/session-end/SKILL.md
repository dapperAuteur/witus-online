---
name: session-end
description: End a session in a WitUS ecosystem repo. Leaves every branch pushed with nothing on main, gates every file written, files the merge and operator tasks, reconciles the queues with the site, removes finished worktrees, and writes the hand-off memory. Use before the final message of a session, before a planned stop, or when BAM says "wrap up" or "end the session".
---

# Session end

A session is over when the next one can start from the remotes and the files alone, and BAM can act from one checklist.
`WITUS` is `/Users/bam/Code_NOiCloud/ai-builds/gemini/witus`. The rules behind each step are in this repo's CLAUDE.md
(Branch hygiene, Operator-task rule, "Sync and check at session start and end"); this skill carries the order and
the commands.

## Steps

1. **Every branch is on the remote, and `main` has nothing of yours.** For each repo touched this session:
   `git branch --show-current`, `git status -s`, and for each branch you made, `git log --oneline origin/<branch>..<branch>`
   (empty means pushed). `git log --oneline origin/main..main` must be empty too; a commit there is a commit that
   skipped BAM's merge, so move it to a branch before anything else.
   Done when every branch you made prints nothing for both checks.

2. **Every file written passes the gates.** Prose: `/usr/bin/grep -cE $'\xe2\x80\x94|\xe2\x80\x93' <file>` prints `0`
   for each file you wrote or edited (grep exits 1 on a zero count; that is a pass). The pattern is the em and en
   dash as UTF-8 bytes, so the line that states the gate passes it too; it gives the same count as the literal
   characters in zsh and in macOS bash. If you change the gate, run it on a file that should fail first. Code: the repo's typecheck, lint and tests, on a fresh install in the worktree, never on the
   root checkout's `node_modules`.
   Done when each file has a recorded pass.

3. **Several branches in one repo become one bundle.** Branch-hygiene Half 3: `bundle/<slug>-YYYY-MM-DD` from
   `origin/main`, `git merge --no-ff` docs before code, resolve conflicts here, gates on the bundle, push.
   Done when each repo has at most one branch for BAM to merge.

4. **Everything BAM must do is a task.** Each merge and each outside-the-editor step has a
   `plans/user-tasks/NN-slug.md` in the repo it belongs to, with its row in `00-descriptions.md` naming what it
   blocks. In the coordinating session, `$WITUS/plans/user-tasks/03-bam-checklist.md` carries each one under the
   item labeled with its repo, with the exact command to paste, and an answer under each note BAM left this session
   (`> Claude, <date>, <time>:`; time from `date "+%-I:%M %p %Z"`). A correction replaces the old paste; it never
   sits below it, because BAM copies the first one he sees.
   Done when every action you asked of BAM this session has a task file and a checklist line.

5. **Reconcile with the site.** `node $WITUS/scripts/sync-user-tasks.mjs --check`; move each task it lists as
   "Marked done on the site" to `completed/` after verifying it (the session-start rules for merges and databases
   apply); then `node $WITUS/scripts/sync-user-tasks.mjs`. `node $WITUS/scripts/tidy-user-tasks.mjs` shows tasks whose
   Status already says closed; add `--write` to move them.
   Done when the write sync prints its summary with no error.

6. **Leave no worktree or helper behind.** `git worktree list` in each repo touched; `git worktree remove <path>` for
   each worktree whose branch step 1 shows pushed. A worktree with unpushed work stays, and the hand-off names it.
   Stop background jobs this session started that have finished their purpose; name any still running.
   Done when `git worktree list` shows only worktrees the hand-off names, and `df -h /Users/bam` is read.

7. **Write the hand-off.** In the coordinating session: a dated memory `project_session_handoff_YYYY_MM_DD.md` (what
   is merged and green, what waits on BAM with task numbers, what the next session does first, any worktree or helper
   left running) and its one line in `MEMORY.md`, replacing the older hand-off line when this one supersedes it. Add
   the day's row to `$WITUS/plans/usage-reports/coordinating-sessions.md` by its "How to update" section.
   Done when the memory file exists and the index points to it.

8. **Final message.** Branches with one line each, the paste-ready merge commands (or the checklist item that holds
   them), what BAM must do in order, and what stays open. Nothing in the message that the checklist does not also say.
