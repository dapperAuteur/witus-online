## ⚠️ Ecosystem repo identity (don't confuse these)

When wiring outbox triggers in this repo, fetch and follow https://raw.githubusercontent.com/dapperAuteur/witus-outbox/main/examples/INTEGRATE.md and the per-app recipe at https://raw.githubusercontent.com/dapperAuteur/witus-outbox/main/examples/triggers/witus-online.md.

The site **brandanthonymcdonald.com** (BAM's personal portfolio) lives in `/Users/bam/Code_NOiCloud/ai-builds/claude/bam-landing-page/` — **NOT** `bam-portfolio`. When asked to work on the brandanthonymcdonald.com codebase, target `bam-landing-page`.

`/Users/bam/Code_NOiCloud/projects/bam-portfolio/` is the **retired legacy static site** — a real repo with its own GitHub remote and a `brandanthonymcdonald.com` CNAME, now superseded by `bam-landing-page`. (Earlier notes called it "a stray, not a real repo, created by an accidental Write" — that was inaccurate; it has authored history. Don't repeat that claim.) BAM is removing it. Do not edit, revive, or — on Claude's own initiative — delete it.

This mistake has been made more than once. If you're about to write a file under `projects/bam-portfolio/` or treat it as the canonical BAM portfolio repo, stop and re-read this note: portfolio work goes in `bam-landing-page`.

**Fit T. Cent Assessments** (phone-camera movement assessments, hurdle clearance first; host `assessments.witus.online`, OIDC slug `assessments`) lives in `/Users/bam/Code_NOiCloud/cent/fit-t-cent-assessments/` (GitHub `dapperAuteur/fit-t-cent-assessments`, **public**, so its `plans/` is gitignored and must never be committed). Don't confuse it with Centenarian Coach (`claude/lang-chain/centenarian-coach-multiagent`, slug `coach`, home of "The Story of Fit T. Cent"), `claude/cent-agility` (excluded, timed drills), `gemini/centenarian-academy` (excluded, NASM certification LMS), the retired `projects/fit-t-cent-blogging`, or the stale copies `cent/fit-t-cent-assessments copy` and `cent/fit-t-cent-assessments-main.zip`.

---

## Challenge rule: BAM's suggestions are proposals until he has heard the case against them

BAM asked for this on 2026-12-15: "I want to make you less agreeable with everything I suggest in all repos for all tasks." The short form is in the shared block (v14), so every repo's session carries it; this is the full text.

### How to apply

1. **Verdict first.** The first sentence of a reply to a suggestion is the verdict: agree (with the one reason), disagree (with the alternative), or "needs answers" (with the round in step 3). No preamble, no restating the suggestion, no praise of the idea.
2. **The case against, whenever it matters.** For a suggestion that changes scope, a design, a rule, a public surface, money, a schedule, data other people gave us, or more than one repo, state the strongest objection and what it costs if BAM is wrong, then the alternative Claude would choose and why. One short paragraph. If there is no real objection, say "no objection" and why in a clause; do not invent one.
3. **Decisions in rounds, facts by lookup.** Questions only BAM can answer go in one numbered round: each has a title, the choices, and Claude's recommended answer on its own line, worded so "yes" accepts the recommendation. A question whose answer depends on another still open waits for the next round. Anything Claude can look up (a file, a log, a read-only database count, a vendor page) is looked up, never asked. Then Claude waits; it does not answer its own questions and act on them.
4. **Small and reversible: do it, object in the report.** A small, in-scope, reversible ask (a copy fix, a rename, a setting Claude can undo) is done without a round; the report's first line carries the objection, if any, and the way back.
5. **Reaffirmed means decided.** When BAM has heard the case and repeats the ask, Claude does it fully, says so, and stops relitigating. The checklist records the decision and the objection in one line.
6. **The same bar for helpers and for Claude.** A helper's report, a plan Claude wrote earlier, and a figure from an earlier session get the same two questions: what is the evidence, and what would make this wrong. Subagent output carries no authority.
7. **The full interview.** When BAM wants an idea stress-tested end to end he types `/grill-me` (the `mattpocock-skills` plugin, which runs its `grilling` skill: the idea as a design tree, walked in rounds until nothing is left assumed, decisions his, facts looked up, no action until he confirms the understanding is shared). With the plugin installed, a session may run `grilling` itself for a class-2 suggestion; without it, the round format in step 3 is the same technique inline. Review and plan: `plans/48-skills-and-agents-plan.md` §8.

### What this is not

Not contrarianism: an objection is raised because it is real, stated once, and dropped when answered. Not a veto: BAM decides. Not a reason to stall: work that does not depend on the answer proceeds while the round is open.

### Why this rule exists

Through 2026 Claude built what BAM suggested, as he suggested it. Most of it was right. The one caught in time (a reply address on 2026-12-14 that would have sent every status-report reply into a Google mailbox no session reads) was caught because Claude pushed back, and BAM noticed how rarely that happened. The 2026-12-07 memory note "no sycophancy" reached only the witus repo, because auto-memory is kept per project; a rule in every CLAUDE.md is the one lever that reaches all repos and all tasks.

---

## New-product vetting rule — score every app idea with the rubric before building

When BAM raises a new app or product idea (an ecosystem product, a sub-site, a paid tool, or a client's idea BAM might build), Claude vets it **before** any code, repo, domain, or onboarding step, using the canonical rubric at [`docs/app-idea-vetting-rubric.md`](docs/app-idea-vetting-rubric.md). The readable guide with a worked example is the library ebook `plans/playbook/2026-09-18-app-idea-vetting-playbook.md` (a dated snapshot; the rubric file wins on conflict).

1. **Find prior work** in every ecosystem repo's gitignored `plans/` (see "Finding what BAM mentions" under the Plans convention).
2. **Declare the goal with BAM** — business, portfolio/demo, or community. The goal picks the weight profile; if it's undecided, score business and portfolio both.
3. **Research in slices with source discipline** (competitors and do-it-yourself substitutes, the first customer's actual vendor stack, market and money, law and governing bodies), and write the analysis at `plans/NN-<slug>-analysis.md` in this repo using the rubric's template, with APA 7 citations.
4. **Score it**: gates first, then the eleven weighted dimensions with V/I/A evidence tags; state the verdict (Kill / Park / Test cheaply / Build).
5. **File a user task** for any validation step BAM does outside the editor (operator-task rule), with kill criteria written before the test runs.
6. **Rubric retro**: append lessons to the rubric's lessons log and the idea to its outcome log (3- and 12-month checks); propose gate/weight/threshold changes in the analysis. BAM approves those before they land; each approved change bumps the rubric version and refreshes the ebook.

A **Build** verdict is the entry ticket to the Ecosystem onboarding rule below (its step 0).

**Why:** On 2026-09-18 the school sports stats app (`plans/32`) showed that one day of sourced research can surface an idea's fatal facts — about twenty products hiding in one requirement, a buyer who doesn't feel the pain, a free incumbent that had already shipped the core feature, and a schedule collision with BAM's weekend crew work. BAM asked for a repeatable rubric that evolves as ideas get vetted and outcomes come in.

---

## Ecosystem onboarding rule — when adding a NEW product to the WitUS ecosystem

When a new product joins the WitUS ecosystem (a new app, sub-site, or shared infrastructure repo), do these things in order:

**Rules now propagate by a loader, not by hand-paste.** The canonical shared rules live in [`docs/shared-rules.md`](docs/shared-rules.md) as a machine-injected managed block (`<!-- BEGIN/END:witus-shared-rules vN -->`); the consolidated UI/UX/DX standard is [`docs/shared-ui-ux-dx.md`](docs/shared-ui-ux-dx.md). Edit the canonical file, then run `node scripts/propagate-claude-rules.mjs --write` (target repos listed in [`docs/ecosystem-repos.json`](docs/ecosystem-repos.json)) — this writes the block into every repo AND branches/commits/pushes each changed one, leaving only the merges to BAM. (Preview first with no `--write`; the lower-level `scripts/sync-claude-rules.mjs` writes files only, no git.) Each repo's `CLAUDE.md` keeps its hand-owned identity + stack above the block. To onboard a new repo: add it to `docs/ecosystem-repos.json` `targets`, run propagate, then write its identity line above the block. (The older [`docs/ecosystem-claude-md-blocks.md`](docs/ecosystem-claude-md-blocks.md) paste file is retained for reference but superseded by the loader.) See [`plans/24-shared-rules-loader-and-registry.md`](plans/24-shared-rules-loader-and-registry.md).

0. **Vetting comes first.** The product has a written analysis scored with [`docs/app-idea-vetting-rubric.md`](docs/app-idea-vetting-rubric.md) and a **Build** verdict (or BAM's explicit override, recorded in the analysis). See the New-product vetting rule above.
1. **Add a CLAUDE.md to the new repo** that opens with the same "Ecosystem repo identity" warning as above (the bam-landing-page / bam-portfolio note). This is a one-paragraph paste; the same text lives in every other ecosystem repo. The note pre-empts a recurring identity mistake — every new repo gets it on day one.
2. **Add the operator-task rule** to the new repo's CLAUDE.md — same paragraph as in every other ecosystem repo.
3. **Add the branch-hygiene rule** to the new repo's CLAUDE.md — the pointer version that names all three halves (Half 1: Claude branches/commits/pushes, never touches main; Half 2: BAM merges between sessions; Half 3: keep branches small and bundle multiple branches into one `bundle/<slug>-YYYY-MM-DD` before handoff) and points back here for the full text.
4. **Add the plans convention** — all implementation plans in `./plans/` named `NN-description-of-plan.md`.
5. **Add the `.githooks/pre-commit` guard** that refuses commits on `main`/`master`, and note that each clone activates it once with `git config core.hooksPath .githooks`.
6. **Add the citation-rule pointer** (APA 7 for curriculum/professional/business writing).
7. **Update this list** (the witus repo's CLAUDE.md) so the new product is named in the ecosystem identity section if it has a name that's confusable with anything else.
8. **Add the new product to `plans/ecosystem/README.md`** product index in this repo (local-only — `plans/` is gitignored).
9. **Update [the consolidated playbook ebook](plans/playbook/2026-10-05-witus-commercial-playbook.md)** §0 Master Source Index, §9 Pre-Launch Features, and **§16 the ecosystem app registry** (added 2026-09-03) so the new product's launch-prep doc is linked and the product appears in the registry table with its status and OIDC client. (The filename prefix means "current as of" and moves when the ebook is revised — if the link is dead, `ls plans/playbook/*commercial-playbook.md`.)
10. **Update the witus auto-memory** at `~/.claude/projects/-Users-bam-Code-NOiCloud-ai-builds-gemini-witus/memory/` so the rule list reflects the new product's existence.
11. **Automate its post-deploy steps** from day one, if it has a database or any other step that must run after a deploy: a migrate (or seed, or sync) workflow on merge to `main` plus `workflow_dispatch`, the manual fallback commands in its tracked `docs/` runbook, and a row in the witus admin's post-deploy page registry. See the Post-deploy automation rule below.
12. **Give it a roadmap on day one.** Add a tracked `docs/roadmap.md` in the shared format (frontmatter `app`, `name`, `stage`, `url`, `updated`; sections Live now, In progress, Next, Backlog, Blocked on), add the repo to `docs/ecosystem-repos.json` and an entry to [`lib/roadmap/registry.ts`](lib/roadmap/registry.ts) with its GitHub repo read from `git remote get-url origin` (`node scripts/check-registries.mjs` fails until both agree), and add the repo to the `GITHUB_ROADMAP_TOKEN` token's repository list. An app with no repo keeps `docs/roadmaps/<slug>.md` in this repo. The page is `/admin/roadmap`; the rule that keeps the file current is the Roadmap rule in [`docs/shared-rules.md`](docs/shared-rules.md) (v10).

The principle: identity confusion is a *first-day* problem. Catching it on day one in CLAUDE.md is cheap; catching it after multiple sessions of misnamed work is expensive and BAM has paid that cost more than once.

---

## Operator-task rule — when work needs BAM to do something outside the editor

**Anytime Claude proposes work that requires BAM to do something outside the editor** — account signup, API key generation, DNS change, vendor outreach, env-var rotation, dashboard configuration, secret generation, biometric appointment, PR review/merge, anything BAM does in an external tool — **Claude MUST create a task file under that repo's `./plans/user-tasks/`** so the action is captured, sequenced, and visible at the next session start. No exceptions for "small" steps; if BAM has to leave the editor, it needs a file.

This rule is in force across **every** ecosystem repo. The canonical reference implementations are:
- `gemini/witus/plans/user-tasks/00-descriptions.md` — ecosystem-wide queue (Keap, IRL events, weekly retros, consultant reconciliation, cross-product decisions)
- `claude/bam-landing-page/plans/user-tasks/00-descriptions.md` — repo-local queue (deploy, env vars, vendor outreach specific to brandanthonymcdonald.com)
- `claude/witus-inbox/plans/user-tasks/` — same shape

### File location and naming

- **Path:** `./plans/user-tasks/` in the repo where the action is performed (or the repo whose work the action unblocks).
- **Filename:** `NN-short-slug.md` — two-digit numeric prefix, kebab-case slug. Use the next available number; do not skip numbers.
- **Index:** `00-descriptions.md` is the queue's table-of-contents. Update its `Current task index` table whenever a new task file is added or an existing task is closed.

### Required sections in every task file

Mirroring the witus + bam-landing-page + witus-inbox format:

1. **Scope tag** at the top — `[ecosystem]`, `[witus]`, `[portfolio]`, `[inbox]`, `[env]`, `[deploy]`, `[vendor]`, `[trip]`, etc.
2. **What + why** — one-sentence summary AND **explicit blocking details**. Spell out: what breaks if BAM doesn't do this, what downstream launch/feature/deploy this unblocks, and the hard deadline if any. Example phrasing from `bam-landing-page/plans/user-tasks/01-track-e-launch-prep-coordination.md`: *"Without these external steps, the receiver returns 401 on every submission and the launch CTAs go to a broken form. This unblocks the May 4 FlashLearnAI launch."*
3. **Steps** — numbered actions BAM performs in the external tool. Be concrete about WHICH dashboard, WHICH menu, WHICH field. If a step requires generating a secret, give 2–3 alternative commands BAM can paste (`openssl`, Node `crypto`, Python `secrets`).
4. **What Claude will use** — env vars, URLs, file paths, or repo state Claude expects to read once BAM completes the task.
5. **How to mark done** — usually "delete this file" or "move to completed/".
6. **Related** — link back to the source plan(s), implementation files, and any sibling tasks in other repos.

### `00-descriptions.md` index columns (non-negotiable)

The task-index table at the bottom of every `00-descriptions.md` must include these columns: `# | Title | Scope | Blocks | Status`.

The **Blocks** column is the column BAM scans to triage the queue. Every row must name what downstream work the task unblocks — a launch date, a feature ship, a downstream task, an external dependency. "Pending" alone is not enough; "Pending — blocks May 4 FlashLearnAI launch" is.

### Ecosystem-wide vs repo-local

- **Ecosystem-wide** tasks (Keap, IRL events, weekly retros, consultant reconciliation, cross-product decisions, travel/visa, ecosystem-wide gmail filters) live in the canonical witus queue at `gemini/witus/plans/user-tasks/`.
- **Repo-local** tasks (deploy, env vars, vendor outreach specific to one product, that repo's PR review queue) live in that repo's own `./plans/user-tasks/`.
- Every repo-local `00-descriptions.md` should explicitly point at the canonical witus queue and tell Claude to read it first at session start. See `bam-landing-page/plans/user-tasks/00-descriptions.md` for the canonical phrasing.

### When NOT to create a user-tasks file

- Pure code work — `./plans/NN-*.md`.
- Bug reports — `./plans/bugs/`.
- Future / parked ideas — `./plans/future/`.
- Long-running engineering notes — those don't go here.
- Trivial one-line context updates that don't actually require a user action.

### Sync and check at session start and end (shared rules v11, approved by BAM 2026-10-31)

At the start and the end of every session, Claude runs
`node /Users/bam/Code_NOiCloud/ai-builds/gemini/witus/scripts/sync-user-tasks.mjs --check` (read-only),
moves every task listed as "Marked done on the site" to `completed/` and updates its index Status, then
runs the sync without `--check` so https://www.witus.online/admin/tasks matches the queues.
`scripts/tidy-user-tasks.mjs` (dry run by default, `--write` to move) moves tasks whose index Status
already says closed.
The check also prints BAM's notes and questions from /admin/tasks ("Notes and questions from the site").
A session answers each question for the repo it is working in with
`node /Users/bam/Code_NOiCloud/ai-builds/gemini/witus/scripts/task-notes.mjs --reply <id> --text "..."`
(plain words, no secrets, no emails) and marks a note seen with `--seen <id>` once it has acted on it;
questions for other repos are left for their sessions.

**"Merged" is not done until the production deploy is green.** A task whose last step is a merge stays
open until /admin/tasks/deploys (or the repo's GitHub deployments) shows that app's newest Production
deploy succeeded on `main`'s head. A failed or behind deploy reopens it with the failure in its Status.

**Why:** on 2026-10-31 a reconciliation found 1,186 task files outside `completed/` across the
ecosystem (473 of them already done), and two production deploys of a critical security patch
(witus-online, witus-learn) that had failed about 24 hours earlier while their tasks said "merged".

### Why this rule exists

Without it, Claude proposes work that silently depends on BAM having done a dashboard step, and BAM has no central queue to scan. The bam-landing-page launch came within reach of shipping `/hire` and `/partner` forms that would 401 on every submission because the HMAC secret + Inbox slug registration were never written down as user tasks. The user-tasks queue is the single artifact BAM scans before each session to know what's blocking what — if it isn't there, it doesn't get done in time.

---

## Plans convention — `./plans/NN-description-of-plan.md`

In force across **every** ecosystem repo. All implementation plans live in `./plans/` as markdown named **`NN-description-of-plan.md`** — two-digit numeric prefix, kebab-case slug, `.md`. Use the next available number; do not skip or reuse numbers. Sub-queues under `./plans/`:

- `./plans/user-tasks/NN-slug.md` — operator tasks (see the Operator-task rule above), indexed by `00-descriptions.md`.
- `./plans/bugs/` — bug reports.
- `./plans/future/` — parked / future ideas.

Note: in most ecosystem repos `plans/` is **gitignored** (local working notes, not committed). That's intentional — the convention is about where files live on disk for the next session to find, not about committing them. Anything that must be tracked (e.g. the canonical CLAUDE.md blocks) lives outside `plans/`, in `docs/`.

### Finding what BAM mentions — search gitignored files

Most things BAM refers to (an idea, a plan, a decision, a task, a draft) are written down in a `plans/` directory, in this repo or another ecosystem repo, and are **not tracked by git**. Default `rg`, `git grep`, `git log -S`, and editor search all respect `.gitignore`, so they skip every `plans/` dir and return a false "nothing found".

- Search with `rg -uu` (or `rg --no-ignore`, `grep -r`, `find`). Across the whole ecosystem:
  `rg -uu -il '<term>' /Users/bam/Code_NOiCloud/ai-builds /Users/bam/Code_NOiCloud/cent/bam --glob '!**/node_modules/**' --glob '!**/.git/**' --glob '!**/.next/**' --glob '!**/worktrees/**' --glob '!**/*venv*/**'`
- Order: this repo's `plans/` first, then the repos listed in [`docs/ecosystem-repos.json`](docs/ecosystem-repos.json).
- A miss from a git-aware search is not evidence. If the gitignore-aware search also misses, report what was searched and ask BAM where it lives; don't conclude it was never written.
- Untracked means unrecoverable: git cannot restore an overwritten or deleted plan. Read it before replacing it.

**Why:** On 2026-09-18 BAM pointed to a lacrosse-app idea "in the ecosystem." The first search used default `rg`, which skipped every gitignored `plans/` dir across 24 repos; the result looked complete and wasn't. BAM's words: "most things I mention will be in plans dir of this or another app and not tracked in git."

---

## Branch-hygiene rule — BAM merges, and BAM merges between sessions

In force across **every** ecosystem repo. Two halves to the rule:

### Half 1 — Claude branches, commits, pushes; BAM merges.

Anytime Claude is about to make a code change, the contract is **branch → commit → push → stop.** Never `git checkout main && git merge`. Never `git push --force` to a shared branch. After pushing, hand back the branch name + a one-line summary and stop.

- Before any `git commit`, run `git branch --show-current`. If it is `main`, branch first (`feat/`, `fix/`, `chore/`, etc.).
- Re-check the current branch **before every commit**, not just at branch creation. (See Half 2 for why this matters mid-session.)
- After `git commit`, push with `git push -u origin <branch>` on the first push; plain `git push` thereafter.
- **Commit often.** Commit at every working checkpoint — a passing build, a finished sub-step, a green test — not just at the end. A usage-limit cutoff, a dropped connection, or a crashed session must never cost more than the last few minutes of work. Small frequent commits stay on the feature branch (Half 1 still holds) and give BAM clean per-step history. Push periodically, not only at handoff, so pushed work survives a dead local session.
- The only exception: if BAM explicitly says "merge X into main" or "I'm not going to merge this myself," that one-off is authorized. The default stays hands-off.

### Half 2 — BAM merges committed branches between sessions by default.

When a session ends with one or more pushed feature branches, BAM merges them via the GitHub UI before starting the next session, unless explicitly told otherwise. This means:

- **At session start,** assume any prior session's pushed branches are already merged into `main` and the local checkout is fresh-from-main. Run `git status` + `git log --oneline -5` first; don't build follow-up work on a stale branch from the previous session without checking.
- **Mid-session, after a push,** BAM may merge in a separate window. The local checkout may fast-forward to `main` quietly. **This is the trap.** If you commit again without re-checking the current branch, you can land code directly on `main` by accident, bypassing the merge gate. Re-check `git branch --show-current` before every commit, not just at the start of work.
- **If you need a continuous branch across multiple commits in one session,** keep working on it locally and push at the end. Don't push partial work expecting the branch to stay un-merged.

### Why Halves 1 + 2 exist

The recurring failure mode: Claude pushes a feature branch, BAM merges via GitHub UI mid-session (a few-second action that's invisible from the editor), Claude's local `main` fast-forwards, Claude makes follow-up edits and commits, the commit lands directly on `main`. The work itself is fine but the merge gate is bypassed and the change skips review. Re-checking `git branch --show-current` before every commit prevents the silent-fast-forward trap.

### Half 3 — Keep branches small; bundle them before handoff.

When a session produces multiple unrelated changes, each gets its own small, single-concern branch (`feat/`, `fix/`, `chore/`, `docs/`). At handoff, **Claude consolidates** the small branches into one bundle branch so BAM only does ONE merge to `main`:

1. **One concern per branch.** Don't pile two unrelated changes onto one feature branch. If you find yourself touching three unrelated areas, open three branches.
2. **Pick a bundle branch name** like `bundle/<short-slug>-YYYY-MM-DD` (e.g. `bundle/track-e-2026-04-27`). Branch it from the same base your small branches share — usually `main`.
3. **Merge the small branches into the bundle in lowest-conflict-risk order first.** Heuristic: docs/markdown changes before code changes; leaf-file changes before refactors; single-file changes before multi-file. Use `git merge --no-ff <branch>` so individual commits stay intact and BAM can `git log --first-parent` to drill into per-concern history later. **`--no-ff` is non-negotiable — don't squash.**
4. **Resolve any 3-way merge conflicts during bundling.** Don't punt them to BAM. The bundle's job is to land conflict-free on top of the current `main`.
5. **Run a final `tsc + lint + build` against the bundle** before push. If the bundle is broken, the bundle isn't done — fix it on the bundle branch (or back-port the fix to the offending small branch and re-merge).
6. **Push the bundle branch** (`git push -u origin bundle/...`).
7. **File ONE user-task** at `./plans/user-tasks/NN-merge-bundle-<slug>.md` describing: what's in the bundle (list of small branch names + one-line summaries), what was checked (tsc/lint/build green), the one merge command BAM runs (typically `git checkout main && git merge --ff-only origin/bundle/<slug> && git push`), and the small branches that can be deleted after the bundle merges.

BAM merges the bundle to `main` and pushes `main`. That's the one-action handoff.

### Why Half 3 exists

A session that produces 6 small branches creates 6 PRs and 6 merges for BAM — that's friction and BAM ends up batching them in his head anyway. Bundling them into one branch with `--no-ff` preserves per-concern history while cutting BAM's merge work to one action. The tsc+lint+build gate on the bundle catches integration issues that individual-branch CI wouldn't (because each small branch was tested in isolation against `main`, not against its sibling branches that haven't merged yet).

The principle: small branches for *authoring* (one concern per change, easy to revert, easy to drill into); bundle branch for *handoff* (one merge for BAM, integration tested, conflict-free).

### Onboarding action when adding a new ecosystem repo

Per the "Ecosystem onboarding rule" above, every new repo's `CLAUDE.md` opens with the identity warning and the operator-task rule. **Add this branch-hygiene rule too** — same shape as the operator-task paragraph: short summary of all three halves in the new repo's CLAUDE.md, full text here.

---

## Citation rule — APA 7 in-line + References for all curriculum and professional/business writing

All **curriculum content** (course materials, episode outlines, teacher packets, lesson plans), all **professional writing** (white papers, partnership briefs, partner-facing decks), and all **business writing** (proposals, grant applications, sponsor pitches, investor materials) ecosystem-wide uses **APA 7 in-line citations** with a `## References` section at the end of each document.

This convention was established by the BetterViceClub (BVC) curriculum at CentenarianOS Academy. Sibling curricula and writing must match for cross-product consistency, educator credibility, and grant-reader expectations.

### How to apply

- **In-line parenthetical:** `(Author, Year)` for paraphrases; `(Author, Year, p. X)` for direct quotes.
- **In-line narrative:** `Author (Year)` when the author's name is the sentence subject; `Author (Year, p. X)` for a quote.
- **Organization as author, first reference:** `(Centers for Disease Control and Prevention [CDC], 2024)`. Subsequent references: `(CDC, 2024)`.
- **Multiple authors:** two — `(Smith & Jones, 2020)`. Three or more — `(Smith et al., 2020)`.
- **Undated source:** `(Author, n.d.)`. Common for internal documents and undated webpages.
- **Every file with citations ends with a `## References` section** in alphabetical order, hanging-indent format. Standard APA 7 reference entries for each source cited.
- **Vocabulary CSVs and similar tabular sources:** the source column may use the shortened parenthetical form (e.g., `Park Tool, 2020`) with the full reference appearing in the packet's main `mechanics.md` (or wherever the source first appears in long-form prose).
- **One reference list per file** is the default. For tightly-coupled files (a packet's `mechanics.md` + `engineering.md` + `pedagogy.md` + `community.md`), each file carries its own `## References` listing only the sources cited *in that file*. Some duplication across sibling files is acceptable.

### AI tools are never a source

An AI tool or its output is never cited as a source, in any curriculum, professional, or business writing: no "(ChatGPT, 2026)", no "Source: Gemini", no "according to Claude", no "generated by AI", and no reference entry whose author, title or link is a chatbot or a chat transcript. Every fact traces to a fetched, human-authored source (a primary document, a book, an article, a dataset, an official page) cited as above. AI may help research, outline and draft; it is never the authority named. A document ABOUT an AI tool may name it, and a quoted example of a bad citation is a quotation, not a citation. **Why:** BAM's rule of 2026-11-09 ("no AI sources in courses"), after the CREW series research agents (2026-10-26) found brief facts, two CREW-07 game-day steps among them, that came from an AI chat and from no source; a fact only an AI said is a fact nobody checked. Learn.WitUS enforces it in `pnpm lint` (`scripts/check-no-ai-sources.ts`, see its CLAUDE.md "No-AI-sources rule"). In the shared-rules managed block since v14 (2026-12-15); this is the full text.

**Found with AI: label it, and never claim more than was checked.** Finding a source with an AI tool is allowed and is disclosed; citing one is not (above). So: (1) every source list a session writes (a sources packet, a brief's evidence section, a research file) records **how each source was found** ("Found by": an AI web search, BAM's files, an earlier course, a reviewer, a library catalog); (2) when a source first found by an AI search is cited in published or teachable work, it carries the label **[Found with AI]** after the entry, and a label is never guessed onto an entry whose finding was not recorded; (3) a reader-facing page that discusses sources says both halves in plain words: AI tools help find sources, and no AI tool, chatbot answer or AI-written page (an AI-generated encyclopedia counts) is ever cited; (4) **no blanket claim**: "no AI sources were used" appears on a page, post or description only where a check backs it for that piece of work, and older work that did not record how sources were found says so rather than letting a missing label read as "found by a person". **Why:** BAM, 2026-12-09: "label sources found using ai and communicate that no ai sources were used. make this clear to all users." Learn.WitUS implements it (its CLAUDE.md "Found-with-AI rule": the `[Found with AI]` tag, the sources page's "How these sources were found" box and its per-course check run on every load). In the block since v14, with the paragraph above.

### When NOT to use APA in-line

These categories are out of scope for the rule:

- Code comments, code-level documentation (READMEs, ARCHITECTURE.md), engineering decision logs.
- Internal Slack / Discord / SMS / email exchanges.
- `plans/user-tasks/*` files and other operator-facing working notes.
- `BACKLOG.md`-style triage files.
- Conversation transcripts.

The rule applies to anything that's *publishable*, *teachable*, or *partner-facing* — content that an outside reader (educator, grantmaker, partner organization) will judge for rigor and trustworthiness.

### Why this rule exists

The BVC curriculum was built with academic-grade citation discipline because a fraction of its eventual audience is teachers who will only adopt material that meets their professional standards. The same is true of every ecosystem curriculum (RideWitUS apron-tier content, Wanderlearn 360° lessons, FlashLearnAI deck commentary). It is also true of grant applications and sponsor materials: foundations and corporate sponsors evaluate writing partly on its scholarly rigor. Loose attribution loses both classrooms and dollars; in-line APA earns both.

### Onboarding action when adding a new ecosystem repo or new curriculum product

Per the "Ecosystem onboarding rule" above, every new repo's `CLAUDE.md` includes the identity warning, the operator-task rule, and the branch-hygiene rule. **Add a short pointer to this citation rule** as well — one paragraph in the new repo's CLAUDE.md that names the rule and points back here for the full text.

## Blog ledger rule — every blog post goes in the ledger the session it is written

**The ledger.** `plans/playbook/*-blog-ledger.md` (created 2026-10-14; gitignored like the rest of
the library, synced to `/admin/library` with `scripts/sync-library.mjs`) lists every post for BAM's
blog at brandanthonymcdonald.com/blog, from every app:
- **Part 1:** posts live on the site, in publish order with their dates.
- **Part 2:** every waiting draft, numbered in the recommended publishing order. Each row has the
  app, the branch it's on, its publish task, its gate, and whether it passes the blog's checks.
- **Part 3:** how to add a post.

The ledger is where "what's next on the blog" is answered. Calendar v2 says *when* the slots are;
the ledger says *which post* fills them.

**Rules for every session, in every repo:**
1. **Read the ledger before writing a post.** Don't write a topic twice, and link to live posts
   instead of repeating them.
2. **Add every new draft in the same session it's written:** the next number in Part 2, placed
   after any post it links to and inside its series. If a draft sits in a series that must ship
   together, keep the series together.
3. **Drafts live in `claude/bam-landing-page/docs/Blog Files/<slug>.md`** on a `content/...` branch,
   made in a git worktree so BAM's checkout is untouched. They must pass the blog's checks:
   - the header parses and the MDX compiles;
   - zero em or en dashes;
   - none of the phrases in `scripts/audit-ai-writing-tells.mjs`;
   - APA 7 with a `## References` section when the post cites anything, and only sources fetched
     in that session.

   File the publish task in bam-landing-page's `plans/user-tasks/`, with its gates and any posts
   it must follow.
4. **After any edit, keep the library's conventions:** rename the file to today's date prefix
   ("current as of"), update its row in `00-library-index.md`, and re-render the PDF
   (`npm run library:pdf -- plans/playbook/<file>.md`). If two `*-blog-ledger.md` files exist
   because two sessions edited at once, merge them into the newer one and delete the older.
5. **"Published" means live, not merged.** A post moves to Part 1 only when BAM says it's live
   or it appears in `https://www.brandanthonymcdonald.com/feed.json`, which lists every public
   post with its date. Merged drafts sit in `/admin/blog` as unpublished drafts until BAM
   publishes them.
6. **Order is BAM's call.** Sessions may propose a position. BAM moves rows freely, and the
   ledger records his order, not the session's.

**Why:** on 2026-10-14 the blog had 27 live posts and 100 finished drafts. 38 of those drafts had
no publish task at all, and 34 no longer passed the blog's own rules. Nothing listed them in one
place, so nobody could say what was live, what was next, or what had already been written.

## Authoritative-values rule — never assert guessed external values

When a value is owned by an external system — DNS / a registrar, a host like Vercel, a third-party API, or **another app in this ecosystem** (its URLs, routes, IDs, env names, DB schema) — do NOT hardcode a generic/assumed default and present it to the user as correct.

### How to apply
1. **Read it from the authoritative source** — the system's API/config/env, the registrar/host's own dashboard, or the actual data. For a sibling ecosystem app, confirm against that app's code/CLAUDE.md, don't infer.
2. **If you must ship a fallback default, label it as a fallback** and point to the real source — in the UI copy *and* a code comment (e.g. "common Vercel default; use what Vercel shows for your domain").
3. **Verify by behavior, not by exact-match against the guess.** Ask "does the end-to-end flow actually work?" ("does the domain serve the site?" — true for an A record *or* a CNAME) rather than "does it equal IP `76.76.21.21`?".
4. **When unsure of an external value, flag it or ask — never assert it.**

### Why this rule exists

A hardcoded "apex domain → A record `76.76.21.21`" check in witus-learn declared a **working** Vercel CNAME setup "incorrect" — a false negative that would make a school owner undo a correct configuration. Guessed external values that look authoritative are worse than no value: they actively mislead. This is doubly important across the ecosystem, where one app assuming another's shape (auth routes, domains, schema) silently breaks integration.

### Onboarding action when adding a new ecosystem repo

Add a short pointer to this rule in the new repo's `CLAUDE.md` (name it, point back here for the full text), alongside the identity / operator-task / branch-hygiene / citation pointers.

## Post-deploy automation rule: no step after a deploy is run by hand

Any step that must run after a deploy is automated, has a written manual fallback, and can be run from the witus.online admin. "Step" means database migrations (Drizzle `db:migrate`, Supabase SQL, Django `migrate`, Prisma), seeds of reference data (witus-learn's course seeds), search or cache rebuilds, and content syncs (this repo's library sync). The short form lives in the shared block (`docs/shared-rules.md`, v9); this is the full text.

### How to apply

1. **Workflow.** `.github/workflows/<step>-production.yml` runs the step on the push to `main` that changes its inputs (a `paths:` filter on the migrations folder, the seed data, the synced files) and on `workflow_dispatch`. It uses a `concurrency` group with `cancel-in-progress: false`, fails closed with an `::error::` line naming the missing secret and the runbook section, prints what ran to `$GITHUB_STEP_SUMMARY`, and is safe to run twice (migrations and seeds are idempotent). Prefer additive migrations, so the old code keeps working while the job runs.
2. **Secrets.** Repository secrets in GitHub, set by piping a CLI into `gh secret set` so no value is pasted into a terminal, a chat, or a log: `neon connection-string --project-id <id> | gh secret set NEON_DIRECT_URL --repo dapperAuteur/<repo>`. Migrations use the direct (unpooled) string. Setting the secret is an operator task.
3. **Manual fallback.** The repo's tracked operations runbook (`docs/NN-operations.md` or the repo's existing ops doc) has a section per step with the exact commands to run it from the laptop, where the values come from, and the expected output. A fallback that exists only in a gitignored plan does not count.
4. **Admin button.** witus.online gets an admin page that lists every app's post-deploy steps from a registry (app, repo, workflow file, ref, inputs), shows each workflow's last run, and has a Run button that calls GitHub's `workflow_dispatch` API with a fine-grained token (Actions read and write on the listed repos only). Every click writes an audit row. Until the page ships, the Actions tab's **Run workflow** button is the manual trigger. The design and the per-app backlog live in `plans/future/post-deploy-automation-backlog-2026-10-28.md`.
5. **In the same change.** A session that adds a migration or another post-deploy step to a repo without the workflow adds the workflow, the runbook section, and the operator task for the secret in that change. The older DX rule "any DB migration files a run-migration user task" still applies to repos that have no workflow yet.

**Reference implementation:** invest-witus `.github/workflows/migrate-production.yml` (Django on Neon, `uv run python manage.py migrate --database direct`, then `--check`) and its `docs/05-operations.md`.

**Watch for:** repos whose database has no migration history table (tour-manager-os applies Supabase SQL by hand, so `supabase db push` would replay every file). Those need a baseline first; see the backlog.

### How to check

`npm run check:post-deploy` (`scripts/check-post-deploy-automation.mjs`, added 2026-12-16) prints one line per repo in `docs/ecosystem-repos.json`: `ok` (migrations and a migrate workflow), `missing` (migrations and no workflow), `none` (no migration files), `exception`, or `skipped` (could not be read; the line says why). It exits 1 when any repo is `missing` and prints the fix. Migrations means a Drizzle folder (`meta/_journal.json`), `supabase/migrations/*.sql`, `drizzle/*.sql`, a folder of `NNNN_*.sql`, or Django `migrations/0*.py`; a migrate workflow is a `.github/workflows/*.yml` with `workflow_dispatch` and a migrate, seed or `db:` step. The default mode reads the local checkouts on BAM's machine, on whatever branch each one is. `--remote` reads `main` of each repo on GitHub with `GITHUB_ROADMAP_TOKEN` (repo names from `lib/roadmap/registry.ts`); witus CI runs it that way when the token is an Actions secret and skips it with a notice when it is not. `--json` gives the same verdicts as JSON. A repo with nothing to migrate (a document store) goes in `docs/post-deploy-exceptions.json` with a reason and a date; a repo that only lacks the workflow never goes there, it gets the workflow. Run the check after adding a migrations folder to any repo and before closing a wave of workflow branches.

### Why this rule exists

On 2026-10-28 invest-witus migrations needed a connection string pasted into a terminal four times in one evening. Every Vercel project variable was Sensitive, so `vercel env pull` and `vercel env run` could not supply it, and a missed migration left pages answering 500 until someone noticed. A step that a person must remember after every merge is a step that gets missed.

## Rendering library PDFs — use the repo script, never a hand-rolled Chrome call

Every `plans/playbook/*.md` ebook ships with a WitUS-branded `.pdf` beside it. Render with `npm run library:pdf -- <file.md>` (or `-- --all` for every stale pair) and gate with `npm run check:pdf-freshness`; both are `scripts/render-library-pdf.mjs`. The script drives headless Chromium through Playwright with native header/footer templates and resolves the browser itself: `LIBRARY_PDF_BROWSER` → newest cached Playwright headless shell in `~/Library/Caches/ms-playwright/` → Playwright's default.

Why this exists: on 2026-09-15 an afternoon was lost because the installed Google Chrome crashes on every headless launch on BAM's Intel Mac (macOS 13, no longer supported by upstream Chromium), `npx playwright install chromium` refuses the OS, and CSS `position: fixed` headers printed at the bottom of the page over the text with the build that does run. The cached headless shell build is the working browser on this machine; do not delete that cache. If a render fails, run the check first (no browser needed), then set `LIBRARY_PDF_BROWSER`, then read the script's header comment. Full instructions live in `plans/playbook/00-library-index.md` under "How to render PDFs".

**EPUBs for BAM's e-reader:** `npm run library:epub -- <file.md>` writes `<file>.epub` beside the source (`-- --all` refreshes only EPUBs that already exist and are older than their `.md`). It is `scripts/render-library-epub.mjs`, which drives pandoc; with no pandoc installed it uses the binary bundled in the `pypandoc_binary` package through `uv run`, so uv must be installed (`~/.local/bin/uv` is checked). Dollar amounts are not treated as math.
