# witus.online operations runbook

Steps that run after a deploy, how they are automated, and how to run them by hand when the
automation can't. Required by the post-deploy automation rule (CLAUDE.md, shared rules v9): every
post-deploy step has a workflow, a manual fallback written here, and (later) a Run button on the
witus.online admin.

This repo has two separate Neon databases. Never point one's tooling at the other.

| Database | Schema | Migrations | drizzle config | Automated |
| --- | --- | --- | --- | --- |
| App (witus.online site) | `db/schema.ts` | `db/migrations/` | `drizzle.config.ts` | Yes, below (from migration 0009) |
| Identity (WitUS Accounts, accounts.witus.online) | `db/identity-schema.ts` | `db/identity-migrations/` | `drizzle.identity.config.ts` | Yes, below |

Never use `db:push` / `drizzle-kit push` against either production database. Generate a migration
file and migrate.

## Identity database migrations

### What runs, and when

`.github/workflows/identity-migrate-production.yml` runs
`npx drizzle-kit migrate --config drizzle.identity.config.ts`:

- on every push to `main` that changes `db/identity-migrations/**`, and
- on demand: GitHub, **Actions**, **Migrate production identity database**, **Run workflow**.

It reads one repository secret, `IDENTITY_STORAGE_DATABASE_URL_UNPOOLED`: the direct (unpooled)
Neon connection string for the identity database. That is the first variable
`drizzle.identity.config.ts` looks for. If the secret is missing the job fails at its first step
with an `::error::` that points here. The job summary lists the migration files in the repo and the
rows in `drizzle.__drizzle_migrations`, so you can see what production has.

drizzle-kit applies only the journal entries whose `when` is newer than the newest
`created_at` in `drizzle.__drizzle_migrations`. Running it twice is a no-op.

### Order: migration first, code second

better-auth's drizzle adapter reads with `select()` over EVERY column declared in
`db/identity-schema.ts` and writes with `returning()`. If code that declares a new column reaches
production before the column exists, every session read fails (`column ... does not exist`), and
"Sign in with WitUS" breaks for every app. So a change that adds identity columns ships in two
merges:

1. A branch with only the migration files (`db/identity-migrations/**`). Merging it runs this
   workflow; wait for it to go green. The extra nullable columns are unused and harmless.
2. Then the branch that adds the columns to `db/identity-schema.ts` and the code that uses them.

Don't run `npm run db:identity:generate` between the two merges: `main` would have a snapshot that
lists the new columns and a schema that doesn't, and drizzle-kit would write a migration dropping
them.

### Set the secret (once)

Pipe the value so it is never pasted into a terminal, chat or log. Find the identity project's id
with `neon projects list` (it is the identity project, not the site's app database project):

```sh
neon connection-string --project-id <identity project id> \
  | gh secret set IDENTITY_STORAGE_DATABASE_URL_UNPOOLED --repo dapperAuteur/witus-online
```

`neon connection-string` returns the direct (unpooled) string unless `--pooled` is passed. If the
production identity database is on a non-default Neon branch or role, add `--branch` / `--role`
to match what Vercel's `IDENTITY_STORAGE_DATABASE_URL_UNPOOLED` uses.

### Check the history table first (before the first automated run)

drizzle-kit decides what to apply from `drizzle.__drizzle_migrations`. If production's identity
schema was created some other way (for example `db:push`) and `0000_far_namorita` is not recorded,
`migrate` would try to replay 0000 and fail on `CREATE TABLE "user"` because the table exists.

Read-only check, from a laptop with the production identity URL in `.env.local`, run from the repo
root (prints no secrets):

```sh
node -e '
const {config}=require("dotenv"); const r={}; config({path:".env.local",processEnv:r,quiet:true});
const u=new URL(r.IDENTITY_STORAGE_DATABASE_URL_UNPOOLED);
require("child_process").spawnSync("psql",["-X","-A","-t","-c",
 "select id, hash, created_at from drizzle.__drizzle_migrations order by id"],
 {stdio:"inherit",env:{...process.env,PGHOST:u.hostname,PGUSER:decodeURIComponent(u.username),
 PGPASSWORD:decodeURIComponent(u.password),PGDATABASE:u.pathname.slice(1),PGSSLMODE:"require",
 PGOPTIONS:"-c default_transaction_read_only=on"}});'
```

Expected: one row per applied migration. For 0000 the `hash` is the SHA-256 of
`db/identity-migrations/0000_far_namorita.sql` (`shasum -a 256` it to compare) and `created_at` is
`1782822370487`, the `when` in `db/identity-migrations/meta/_journal.json`.

If the table is missing or 0000 is not recorded (baseline, only when the 0000 tables already
exist in production):

```sql
CREATE SCHEMA IF NOT EXISTS drizzle;
CREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations (
  id SERIAL PRIMARY KEY, hash text NOT NULL, created_at bigint
);
INSERT INTO drizzle.__drizzle_migrations (hash, created_at)
VALUES ('<sha256 of 0000_far_namorita.sql>', 1782822370487);
```

Run that in the Neon SQL editor for the identity project, then re-run the check.

### Manual fallback (run the migration from the laptop)

Use this only when the workflow can't run. From the repo root, with the production identity
database's direct URL in `.env.local` as `IDENTITY_STORAGE_DATABASE_URL_UNPOOLED` (for example from
`vercel env pull`, if the variable is not marked Sensitive):

```sh
npm ci
npm run db:identity:migrate
```

Expected output ends with `[✓] migrations applied successfully!`. Re-run the read-only check above;
the newest row's `created_at` should equal the newest `when` in `meta/_journal.json`.

### Migration log

| File | What it does | Additive |
| --- | --- | --- |
| `0000_far_namorita.sql` | better-auth tables for core + magic-link + jwt + oidcProvider | n/a (initial) |
| `0001_session_location.sql` | `session.city`, `session.region`, `session.country` (nullable text) for the Your devices page | Yes |

## App database migrations

### What runs, and when

`.github/workflows/migrate-production.yml` runs `npx drizzle-kit migrate --config drizzle.config.ts`:

- on every push to `main` that changes `db/migrations/**`, and
- on demand: GitHub, **Actions**, **Migrate production app database**, **Run workflow**.

It reads one repository secret, `STORAGE_DATABASE_URL_UNPOOLED`: the direct (unpooled) Neon
connection string for the site's database (the project Vercel's `STORAGE_DATABASE_URL` points at,
not the identity project). That is the first variable `drizzle.config.ts` looks for. If the secret
is missing the job fails at its first step with an `::error::` that points here. The job summary
lists the migration files and the rows in `drizzle.__drizzle_migrations`.

Before this workflow (through 0008), app migrations were applied by hand with `npm run db:migrate`
(tasks 106 and 126).

### Order

App migrations are additive (new tables, new nullable columns), and the pages that read a new table
show "not in this database yet" instead of failing, so code and migration can merge together:
Vercel deploys while the workflow runs, and the page works once the job is green. A change that
renames or drops a column needs two merges (migration first), as described for the identity
database above.

### Set the secret (once)

Pipe the value so it is never pasted into a terminal, chat or log. Find the site project's id with
`neon projects list` (the witus.online app database, not the identity project):

```sh
neon connection-string --project-id <site project id> \
  | gh secret set STORAGE_DATABASE_URL_UNPOOLED --repo dapperAuteur/witus-online
```

`neon connection-string` returns the direct string unless `--pooled` is passed. Add `--branch` /
`--role` if Vercel's `STORAGE_DATABASE_URL_UNPOOLED` uses a non-default branch or role.

### Check the history table (read-only)

From a laptop with the production app URL in `.env.local`, from the repo root (prints no secrets):

```sh
node -e '
const {config}=require("dotenv"); const r={}; config({path:".env.local",processEnv:r,quiet:true});
const u=new URL(r.STORAGE_DATABASE_URL_UNPOOLED);
require("child_process").spawnSync("psql",["-X","-A","-t","-c",
 "select id, created_at from drizzle.__drizzle_migrations order by id"],
 {stdio:"inherit",env:{...process.env,PGHOST:u.hostname,PGUSER:decodeURIComponent(u.username),
 PGPASSWORD:decodeURIComponent(u.password),PGDATABASE:u.pathname.slice(1),PGSSLMODE:"require",
 PGOPTIONS:"-c default_transaction_read_only=on"}});'
```

Expected: one row per applied migration; the newest `created_at` equals the newest `when` in
`db/migrations/meta/_journal.json`. On 2026-10-31 the database `.env.local` points at had 9 rows
(0000 through 0008, newest `created_at` 1793220974459), so the first workflow run applies 0009 only.

### Manual fallback (run the migration from the laptop)

Use this only when the workflow can't run. From the repo root, with the production app database's
direct URL in `.env.local` as `STORAGE_DATABASE_URL_UNPOOLED`:

```sh
npm ci
npm run db:migrate
```

Expected output ends with `[✓] migrations applied successfully!`. Re-run the read-only check above.

### Migration log

| File | What it does | Additive |
| --- | --- | --- |
| `0000_auth_foundation.sql` | NextAuth tables: `user`, `account`, `session`, `verificationToken` | n/a (initial) |
| `0001_episodes.sql` | `episode` table and the `episode_status` / `podcast_show` enums | Yes |
| `0002_disctopia_import.sql` | `episode.disctopia_guid` (unique), `episode_number` nullable, drops the show+number unique | No (drops a constraint) |
| `0003_invitations.sql` | `invitation` table | Yes |
| `0004_gigantic_magik.sql` | `library_document` table | Yes |
| `0005_freezing_whizzer.sql` | `library_document.pdf`, `pdf_bytes` | Yes |
| `0006_aromatic_epoch.sql` | `service`, `service_snapshot` (admin costs) | Yes |
| `0007_claude_usage_snapshots.sql` | `claude_usage_snapshots` (admin usage) | Yes |
| `0008_claude_usage_responses.sql` | `claude_usage_responses` archive plus two indexes | Yes |
| `0009_operator_tasks.sql` | `operator_task`, `operator_task_event` (admin tasks) plus two indexes | Yes |
| `0010_library_epub.sql` | `library_document.epub`, `epub_bytes` (nullable; EPUB download on /admin/library) | Yes |
| `0011_dora_alarms.sql` | `dora_alarms` (failed-deploy alarm sends, /admin/dora) plus one index | Yes |
| `0012_operator_task_notes.sql` | `operator_task_note` (notes and questions on /admin/tasks) plus two indexes | Yes |
| `0013_status_reports.sql` | `status_reports` (one row per status report sent, /admin/reports) plus two indexes | Yes |

## Operator task sync (a laptop command, not a post-deploy step)

`/admin/tasks` shows every ecosystem repo's open operator tasks. Those live in gitignored
`plans/user-tasks/` folders on BAM's machine, so no workflow can read them; like
`scripts/sync-library.mjs`, the sync runs from the laptop:

```sh
node scripts/sync-user-tasks.mjs --dry-run   # parse every queue, no database
node scripts/sync-user-tasks.mjs --check     # read-only: what was marked done on the site
node scripts/sync-user-tasks.mjs             # upload (replaces each app's rows)
```

It reads the site database URL from `.env.local` (same variables as `sync-library.mjs`). A task
file that matches a secret pattern is not uploaded; the output names the file, the pattern and the
line, never the value. "Mark done" on the site only records the click (with an audit row in
`operator_task_event`); the next run lists those tasks with their file paths so the session moves
each file to `completed/`, and the upload after that drops the row.

### Notes and questions on a task

On an open task, BAM can **Save note** or **Ask Claude**. Each entry is a row in `operator_task_note`
(migration 0012): plain text, at most 4,000 characters, refused when it matches a secret pattern.
There is no foreign key to `operator_task`, because the sync deletes a task's row when it closes;
each note keeps a snapshot of the task (app, number, title, repo path, file), and `?tier=notes`
lists notes on closed tasks under "On tasks that closed". Until the migration reaches the database,
the page says so and every other part of the tab works.

Both sync commands that read the database (`--check` and the upload) print the unread notes and
questions after the "Marked done on the site" list. Answering is a laptop command:

```sh
node scripts/task-notes.mjs                          # unread notes and questions
node scripts/task-notes.mjs --all --app witus-online # everything for one app, replies included
node scripts/task-notes.mjs --reply <id> --text "..." # answer (also marks the question seen)
node scripts/task-notes.mjs --seen <id> [<id>...]    # acknowledge a note after acting on it
```

Ids accept a unique prefix of 8 or more characters. A reply is stored as a `kind = 'reply'` row by
`claude` and shows under BAM's question on the page; it is refused when it matches a secret pattern
or holds an email address. The script reads the same database URL as the sync (the witus
`.env.local` first, so it works when run by absolute path from another repo) and never prints it.

## Production deploy check (/admin/tasks/deploys)

The Deploys tab reads GitHub's deployments API for every repo in `lib/roadmap/registry.ts`: the
newest `Production` deployment, its newest status, the newest successful one, and the head of
`main`. Red means the newest production deploy failed or the live deploy is not `main`'s head
("merged" is not "live"). Reads are cached five minutes; **Refresh now** expires the cache.

It uses `GITHUB_ROADMAP_TOKEN` (task 132), which needs **Deployments: Read-only** in addition to
Contents and Metadata. Without it the tab says so and every row reads "Could not read". Add it on
GitHub (Settings, Developer settings, Fine-grained tokens, the roadmap token, Edit, Repository
permissions); no Vercel change is needed because the token value stays the same.

## Unmerged branches (/admin/tasks/branches)

The Branches tab lists, per registry repo, every branch ahead of `main` (ahead and behind counts,
last commit, subject), with `fix/security-*` first, then `bundle/*`, and a Stale flag after 14 days
without a commit. One GraphQL query per 100 branches (`Ref.compare` against `main`), cached five
minutes under the same tag as Deploys. It needs only Contents and Metadata read on
`GITHUB_ROADMAP_TOKEN`. It is read-only: each row links to GitHub's compare page, and merging stays
there.

## Preview-cleanup workflow sync: which repos get it, and the 2026-11-10 slip

`scripts/sync-preview-cleanup-workflow.mjs` writes the canonical `neon-preview-cleanup.yml` into every repo in
`docs/ecosystem-repos.json` that has a Neon database. Repos with no Neon database are named in the script's `NON_NEON`
set and are skipped: no database or MongoDB (flashlearn-ai, bam-landing-page, witus-agent-evals, create-witus) and the
Supabase apps (tour-manager-os, centenarian-os). Work.WitUS (contractor-os) is also on Supabase but keeps the workflow on
purpose: its sweep passes because it already holds Neon credentials for its planned move to its own Neon database.

When the rule rolled out (shared rules v6, 2026-10-26) the set did not name the Supabase apps, so Tour Manager OS and
CentenarianOS received the workflow and showed one red "Cleanup Neon preview branches" run on every push to `main` until
BAM noticed on 2026-11-10 (witus task 158). Since that fix the script reports, and with `--write` removes, a synced copy
found in a NON_NEON repo, so a wrong entry shows up in the dry run instead of as a red run in someone else's Actions tab.

A second kind of red run, found 2026-11-16 on witus-learn: a `pull_request: closed` event raised by Dependabot (its PR
for Next 16.4.5 closed when `main` got the same bump) failed the guard step although the repo had both
`NEON_PROJECT_ID` and `NEON_API_KEY`. GitHub runs Dependabot-raised pull_request workflows with no repository secrets
(only Dependabot secrets), so the key was empty. Template v3 skips that one case with an `if:` on the job; the push to
`main`, the branch deletion and the daily schedule sweep the same branch. If a guard failure shows an empty `API_KEY`
but a filled `PROJECT_ID`, check the run's event and actor before setting anything.

Run it without `--write` first and read the summary line (`N repo(s) would change (add/update/remove), N up-to-date,
N skipped`). Keep `NON_NEON` in step with `plans/ecosystem/db-usage.md`; the durable fix is a `database` field per repo
in `docs/ecosystem-repos.json` that both this script and `scripts/check-registries.mjs` read (follow-up, not built).

## DORA metrics and the failed-deploy alarm (/admin/dora)

The page computes deployment frequency, lead time (authoring and merge wait), change fail rate,
recovery time, rework rate and credits per change for every registry repo over 30 and 90 days.
Full definitions: `docs/02-dora-metrics.md`. It reads GitHub with `GITHUB_ROADMAP_TOKEN` (one
cached entry, five minutes, expired by **Refresh now**) and the usage archive from the app database.

Token permissions: Contents, Metadata, Deployments and Commit statuses read (as Deploys), plus
**Actions: Read-only** for the post-deploy workflow runs (task 159; granted 2026-12-01). Without
Actions read the page says "needs Actions read on the token" and computes everything else from
deployment statuses.

### The alarm

`.github/workflows/dora-alarm.yml` runs hourly (minute 17) and on **Run workflow**. It POSTs to
`https://www.witus.online/api/cron/dora-alarm` with `Authorization: Bearer $WITUS_CRON_SECRET`.
The route emails `ADMIN_EMAIL` through Mailgun once per failure open more than 60 minutes, records
it in `dora_alarms`, and marks rows resolved when the app is green again (the Deploys tab banner
reads the unresolved rows). A failure that was already open when the alarm started (2026-11-11
22:42:58 UTC, the first successful run; `ALARM_STARTED_AT` in `lib/ops/dora-core.mjs`) is never
emailed: it is saved, counted as `openBeforeStart`, and listed apart on `/admin/dora` and the
Deploys tab as "Open before the alarm started" (task 159, BAM's decision of 2026-12-01). It needs, on the site, `CRON_SECRET`, `GITHUB_ROADMAP_TOKEN`,
`MAILGUN_API_KEY`, `MAILGUN_DOMAIN`, `ADMIN_EMAIL` and `EMAIL_FROM`; in GitHub, the repository
secret `WITUS_CRON_SECRET` with the same value as `CRON_SECRET`.

Answers (JSON `{ ok, data }` or `{ ok: false, error, code }`):

| HTTP | Meaning |
| --- | --- |
| 200 | Ran. `data.alarms` open failures past an hour that began after the alarm started, `sent` emailed now, `alreadySent`, `openBeforeStart` (open before the alarm started, never emailed), `resolved` |
| 401 | Wrong or missing bearer: the two secrets differ |
| 502 | Ran, but a send or a row save failed (`mail_not_configured` or `partial_failure`); the next hour retries |
| 503 | `cron_secret_missing` (set CRON_SECRET on Vercel, redeploy), `github_token_missing`, or `no_table` (migration 0011 has not run) |

### Set the secret (once)

One generated value, piped to both places and to the login keychain (for the manual fallback), in
one terminal, never pasted:

```sh
cd /Users/bam/Code_NOiCloud/ai-builds/gemini/witus
v="$(openssl rand -hex 32)"
vercel env rm CRON_SECRET production --yes 2>/dev/null   # only if an older value exists
printf %s "$v" | vercel env add CRON_SECRET --environment production --type secret
printf %s "$v" | gh secret set WITUS_CRON_SECRET --repo dapperAuteur/witus-online
security add-generic-password -U -a "$USER" -s witus-cron-secret -w "$v"
unset v
vercel redeploy www.witus.online --environment production
```

The daily cost-snapshot cron uses the same `CRON_SECRET`; Vercel sends the current value, so it
keeps working.

### Manual fallback (run the alarm check from the laptop)

First choice: GitHub, witus-online, Actions, "DORA failed-deploy alarm", **Run workflow**. From the
laptop, with the value from the keychain (never typed; the header goes through stdin, so it is not
in the process list or the shell history):

```sh
printf 'Authorization: Bearer %s\n' "$(security find-generic-password -s witus-cron-secret -w)" \
  | curl -sS -X POST -H @- https://www.witus.online/api/cron/dora-alarm | jq .
```

Expected when nothing is failing: `{"ok":true,"data":{"alarms":0,"openBeforeStart":0,"sent":0,"alreadySent":0,"resolved":0,"errors":[]}}`.
A run is safe to repeat: an alarm already emailed is counted in `alreadySent` and never sent again.

## Status reports (/api/reports/status, /admin/reports)

Three reports a day, at 07:00, 13:00 and 19:00 America/Indianapolis, skipped when nothing changed
(plan 44). The Mac writes them; the server mails them. Pieces:

| Piece | Where | What it does |
| --- | --- | --- |
| Facts | `scripts/status-report/facts.mjs` | Reads task queues, the checklist, GitHub (`gh`), the transcripts' costs, the blog ledger, the job table, bugs and roadmaps; writes `plans/reports/status/<stamp>-facts.json` and `<stamp>-digest.md` |
| Skill | `.claude/skills/status-report/` | The procedure: facts, write the report and summary from `templates/report.md`, check, render, send |
| Checks and state | `scripts/status-report/io.mjs` | `check`, `payload`, `header`, `record`, `skip`, `due-slot`; keeps `plans/reports/status/state.json` and `logs/runs.log` |
| Send | `scripts/status-report/send.sh` | Builds the payload and posts it with curl; the bearer goes through a pipe |
| Schedule | `scripts/status-report/run.sh`, `online.witus.status-report.plist`, `install.sh` | launchd starts `run.sh` at the three times; `run.sh` runs the skill headlessly once per slot |
| Sender | `app/api/reports/status/route.ts` | Stores a `status_reports` row, mails the summary with the PDF and the EPUB to the Kindle |
| History | `/admin/reports` | Every send, newest first, with a link to the stored summary |
| Replies | `app/api/reports/reply/route.ts` | Takes BAM's emailed reply from a Mailgun receiving route and stores it as a note for the next session ("Replies by email" below) |

Everything under `plans/reports/status/` is gitignored: reports, PDFs, EPUBs, facts, the state file,
the cost cache and the logs. The PDF and EPUB are never stored on the server; a resend posts them again.

### The route

`POST https://www.witus.online/api/reports/status` with `Authorization: Bearer <REPORTS_SECRET>` and a
JSON body `{ stamp, slot, subject, summaryHtml, summaryText, pdf: { name, base64 }, epub: { name, base64 },
legs? }` (`legs` is `["email"]`, `["kindle"]` or both, default both). The body limit is 4.4 MB (Vercel
refuses 4.5 MB); the PDF may be 2.5 MB and the EPUB 700 KB decoded.

| HTTP | Meaning |
| --- | --- |
| 200 | `{ ok: true, id, sent: { email, kindle } }`: the row is written and Mailgun accepted every leg asked for |
| 400 | The body is not valid (the error names the field) |
| 401 | Wrong or missing bearer: the Vercel value and the laptop's `.env.local` value differ |
| 413 | Too large: shorten the report |
| 502 | `send_failed`: the row is written, a Mailgun leg failed; resend that leg |
| 503 | A variable is missing (the error names it and points here), or `no_table` (migration 0013 has not run) |

### Environment variables

On Vercel (production), never in the repo:

| Variable | Required | What |
| --- | --- | --- |
| `REPORTS_SECRET` | Yes | The bearer, 16 or more characters. The same value is in the witus `.env.local` on the Mac |
| `REPORTS_TO` | Yes | The address that gets the summary email with the PDF |
| `REPORTS_KINDLE_TO` | Yes | The Send to Kindle address that gets the EPUB |
| `MAILGUN_API_KEY`, `MAILGUN_DOMAIN` | Yes (already set) | The existing Mailgun sender (`lib/mailgun.ts`) |
| `REPORTS_FROM` | No | Overrides the sender. Default `noreply@mg.witus.online`, the address BAM approved on his Amazon account for Send to Kindle (task 177); Amazon drops mail from any other sender, so change it only after approving the new one there |
| `REPORTS_MAILGUN_DOMAIN` | No | The Mailgun domain to send through, when `MAILGUN_DOMAIN` is not one that can send as the sender above |
| `REPORTS_REPLY_TO` | No | One plain address, `reports-reply@mg.witus.online` (no `+`, at most 30 characters before the `@`): the base of each summary email's own Reply-To, `reports-reply+<stamp>.<token>@mg.witus.online`. Unset, the built-in default `reports-reply@mg.witus.online` is used (2026-12-14), so nothing needs setting; `off` sends the email with no Reply-To and no reply line ("Replies by email" below) |
| `MAILGUN_WEBHOOK_SIGNING_KEY` | For replies | Mailgun's HTTP webhook signing key; `/api/reports/reply` checks every forwarded reply with it. `/api/reports/reply` also needs `REPORTS_SECRET` (the reply token's key) and `REPORTS_TO` (the one sender allowed) |

Set them once, in one terminal, without pasting a value (the addresses are typed at a hidden prompt;
the secret is generated and piped to Vercel and to `.env.local`, never shown). The lines work in zsh
(the macOS default) and bash: zsh's `read -p` means "read from a coprocess", so a `read -rs -p "..."`
prompt fails there with `read: -p: no coprocess` and pipes an empty value to Vercel. `--type secret`
answers the Vercel CLI's type question, which otherwise waits at an interactive prompt:

```sh
cd /Users/bam/Code_NOiCloud/ai-builds/gemini/witus
printf 'Reports address: '; read -rs a; echo; printf %s "$a" | vercel env add REPORTS_TO --environment production --type secret; unset a
printf 'Kindle address: '; read -rs a; echo; printf %s "$a" | vercel env add REPORTS_KINDLE_TO --environment production --type secret; unset a
v="$(openssl rand -hex 32)"
printf %s "$v" | vercel env add REPORTS_SECRET --environment production --type secret && printf 'REPORTS_SECRET=%s\n' "$v" >> .env.local
unset v
vercel env ls production | grep REPORTS
vercel redeploy www.witus.online --environment production
```

The secret line writes `.env.local` only when Vercel accepted the value. If Vercel answers "A variable
with the name `REPORTS_SECRET` already exists", the value already there is the one to keep: leave
`.env.local` as it is. `.env.local` must hold exactly one `REPORTS_SECRET` line; with two, dotenv
reads the **last** one, and the report gets a 401.

Check the variables, from any terminal, after the redeploy is Ready:

```sh
curl -sS -X POST -o /dev/null -w '%{http_code}\n' https://www.witus.online/api/reports/status
```

`401` means every variable is in place (the route checks its variables before the bearer); `503`
answers with the name of the one still missing.

To rotate the secret, `vercel env rm REPORTS_SECRET production --yes`, delete the `REPORTS_SECRET`
line from `.env.local`, and run the secret line, `unset v` and the redeploy again.

### Send a report by hand

The whole run, headless, exactly as launchd runs it (ignores the slot gate):

```sh
cd /Users/bam/Code_NOiCloud/ai-builds/gemini/witus
FORCE_STATUS_REPORT=1 scripts/status-report/run.sh
tail -20 plans/reports/status/logs/runs.log
```

Without `FORCE_STATUS_REPORT=1`, `run.sh` starts a session only inside a due slot (7, 1 and 7, each
for two hours, not yet sent or skipped). Run by hand outside one, it says so and stops; under launchd
it stops silently.

Or interactively: open Claude Code in the witus folder and type `/status-report`.

**If a run log shows `API Error: 400 ... claude_code_version_too_old`,** the `claude` that `run.sh`
found is older than the API accepts (2026-12-14: 2.1.112 was refused, "version 2.1.251 or newer is
required"). On this Mac `claude` is the npm global under the nvm node that `install.sh` put on
launchd's PATH, so update that one, then check the version launchd will see:

```sh
npm i -g @anthropic-ai/claude-code@latest     # or: claude update
PATH="$(/usr/libexec/PlistBuddy -c 'Print :EnvironmentVariables:PATH' ~/Library/LaunchAgents/online.witus.status-report.plist)" claude --version
```

The command `run.sh` runs (the flags are the ones `claude --help` lists on this Mac; written against
Claude Code 2.1.112, run since 2026-12-14 on 2.1.346):

```sh
claude -p "/status-report" --session-id "$sid" --permission-mode dontAsk --max-budget-usd 5 \
  --output-format text --allowedTools "Skill(status-report)" "Read" "Grep" "Glob" \
  "Edit(./plans/reports/status/**)" "Bash(node scripts/status-report/facts.mjs)" \
  "Bash(node scripts/status-report/facts.mjs *)" "Bash(node scripts/status-report/io.mjs *)" \
  "Bash(npm run library:pdf -- plans/reports/status/*)" "Bash(npm run library:epub -- plans/reports/status/*)" \
  "Bash(scripts/status-report/send.sh *)"
```

`--permission-mode dontAsk` denies every tool call that would otherwise ask, so the run can never
stop at a prompt; only the allow list runs (an `Edit(...)` rule also covers creating files).
`--max-budget-usd 5` stops the run at the plan's hard flag for one report run. The session id lets
`facts.mjs` price each report run on its own line (`rr-...`). If a log shows a denied step, add the
narrowest rule for it to `run.sh` and to this block.

### Resend a report

The files stay in `plans/reports/status/`, so a resend posts the same report again (a new row on
`/admin/reports`):

```sh
scripts/status-report/send.sh 2026-12-13-1900                # both legs
scripts/status-report/send.sh 2026-12-13-1900 --legs kindle  # only the EPUB to the Kindle
scripts/status-report/send.sh 2026-12-13-1900 --dry          # build and size the payload, post nothing
```

### The schedule (launchd)

```sh
scripts/status-report/install.sh --print      # the filled-in plist; installs nothing
scripts/status-report/install.sh              # install and load (BAM approves this, task 175)
launchctl print gui/$(id -u)/online.witus.status-report | grep -E 'state|last exit'
scripts/status-report/install.sh --uninstall  # stop the reports
```

`install.sh` copies `online.witus.status-report.plist` to `~/Library/LaunchAgents/` with the witus
path and a PATH holding `node`, `claude` and `gh` (launchd does not read the shell profile; run it
again after changing node versions). The job fires at 07:00, 13:00 and 19:00 local time (this Mac is
on America/Indiana/Indianapolis); launchd runs a missed job once on wake, and `run.sh` sends only while
the slot is still due (its hour plus two) and not yet sent or skipped. Logs: `plans/reports/status/logs/`
(`<stamp>-run.log` per run, `runs.log` one line per send or skip, `launchd.out` and `launchd.err`).

### Facts by hand, and "since"

```sh
node scripts/status-report/facts.mjs --dry --no-github > /tmp/facts.json   # counts on stderr, nothing written
node scripts/status-report/facts.mjs --since 2026-12-13T07:00:00-05:00
```

"Since" is the facts time of the last report Mailgun accepted (`state.json`, `lastReport.factsAt`);
a skipped or failed run does not move it. The first run, with no state, looks back 24 hours. The
cost cache (`cost-cache.json`) is safe to delete; the next run re-reads every transcript (about a
minute).

### Replies by email

BAM can answer a report by replying to its summary email. The reply is stored as a note, and the
next session-start check (`node scripts/sync-user-tasks.mjs --check`) prints it under "Notes and
questions from the site" with the report it answers and the report's file:

```text
    c46dd2c0  question  Reply to the status report of 2026-12-14 07:00  (reply to the 2026-12-14 07:00 report)
      /Users/bam/Code_NOiCloud/ai-builds/gemini/witus/plans/reports/status/2026-12-14-0700.md
```

A session answers it like any other note: `node scripts/task-notes.mjs --reply <id> --text "..."` or
`--seen <id>`. On `/admin/tasks` these notes show under "On tasks that closed", because a report has
no task row.

How a reply travels:

1. Each summary email carries its own Reply-To (on `REPORTS_REPLY_TO`, or the built-in
   `reports-reply@mg.witus.online` when it is unset),
   `reports-reply+<stamp>.<token>@mg.witus.online` (for example
   `reports-reply+2026-12-14-0700.<16 hex characters>@mg.witus.online`), and ends with the line
   "Reply to this email: your reply reaches the next Claude session." The token is the first 16 hex
   characters of HMAC-SHA256 of `report-reply:<stamp>` keyed with `REPORTS_SECRET`, so only the
   server (and the laptop, which holds the same secret) can make one. A resend of a report carries
   the same address. With `REPORTS_REPLY_TO=off`, the email is exactly what it was before replies
   existed. The Kindle message never gets a Reply-To.
2. A Mailgun receiving route forwards every message for `reports-reply+...@mg.witus.online` to
   `POST https://www.witus.online/api/reports/reply` as form data.
3. The route (checks in `lib/reports/reply-core.mjs`) lets a message in only past three gates, in
   order: Mailgun's signature; a recipient address (Mailgun's `recipient` field, which may list
   several, comma-separated; one is enough) whose token is the right one for its stamp; and the
   envelope sender or the From address being `REPORTS_TO`. A From header alone can be forged, and
   these notes are read by Claude sessions as BAM's words, so the token is the real gate.
4. It stores Mailgun's `stripped-text` (the reply without the quoted report; `body-plain` when that
   is empty) in `operator_task_note`: task key `report:<stamp>` from the recipient's stamp (the
   subject is read only for the title text, never for the key or the gates), author `email-reply`,
   kind `question` when the text has a `?`, else `note`.

What it keeps out: no address is stored (the author is `email-reply`, and any address in the text
becomes `<address>`), and no log line carries an address, a name or the text. Text over 4,000
characters is cut, with a marker saying so. A reply holding a secret shape (the same patterns the
site's notes refuse) is not stored at all; the log names the pattern, never the value. The same text
for the same report within 24 hours is stored once, because Mailgun retries a forward it thinks
failed for about 8 hours.

Every log line after the signature ends with what Mailgun's `X-Mailgun-Spf` and
`X-Mailgun-Dkim-Check-Result` headers said, for example `(spf=Pass dkim=Pass)`: `absent` when the
header is missing, `other` when its value is not one plain word, `headers=unreadable` when
`message-headers` does not parse. They are recorded, not used to refuse. The lines:

| Log line | Meaning |
| --- | --- |
| `[reports-reply] stored <kind> <id> for report:<stamp> (...)` | Stored (`already stored` on a Mailgun retry) |
| `[reports-reply] ignored: no valid reply token (...)` | No `+<stamp>.<token>` address, a wrong token, or a malformed stamp |
| `[reports-reply] ignored: sender not allowed (...)` | The token was right but the sender was not `REPORTS_TO` |
| `[reports-reply] refused: That looks like ... (...)` | A secret shape in the text |
| `[reports-reply] refused: bad_signature` (or `missing_signature`, `stale_signature`) | Not signed by Mailgun with the key on Vercel |

| HTTP | Meaning |
| --- | --- |
| 200 | `{ ok: true, stored: true, id }`: stored (`duplicate: true` on a retry of the same text). `{ ok: true, stored: false }`: dropped on purpose (`code: "bad_token"`, no valid token; no code, another sender; `code: "empty"`, no text; `code: "secret"`, a secret shape). Mailgun does not retry a 200 |
| 401 | Bad, missing or stale signature (Mailgun's timestamp more than 24 hours old or more than 5 minutes ahead). If every forward gets a 401, the key on Vercel is not the one Mailgun shows |
| 500 | Database error; Mailgun retries |
| 503 | `MAILGUN_WEBHOOK_SIGNING_KEY`, `REPORTS_SECRET` or `REPORTS_TO` is missing (the error names it), or `no_table` (migration 0012); Mailgun retries |

Set it up once:

1. **The Mailgun route.** In Mailgun: Send, Receiving, Create route, priority 0, action "Forward" to
   `https://www.witus.online/api/reports/reply`. The filter matches every per-report address with a
   regular expression, in either of two ways:
   - Expression type "Custom", expression:
     `match_recipient("^reports-reply\+.*@mg\.witus\.online$")`
   - Expression type "Match recipient", recipient: `^reports-reply\+.*@mg\.witus\.online$`

   One backslash before the `+` and each dot, as in Mailgun's own route-filter example
   (`match_recipient("^chris\+(.*)@example.com$")`; Mailgun reads Python-style regular expressions).
   Keep the forward URL as it is: Mailgun posts JSON or raw MIME instead of the parsed form to a URL
   ending in `json` or `mime`. Receiving needs the MX records of `mg.witus.online` to point at
   Mailgun; on 2026-12-14 `dig +short MX mg.witus.online` answered `mxa.mailgun.org` and
   `mxb.mailgun.org`.
2. **The signing key** (`REPORTS_REPLY_TO` is not needed: since 2026-12-14 the reply address is
   built in, and the variable only overrides it), in one terminal (zsh or bash). `REPORTS_SECRET` and `REPORTS_TO` are
   already set for the sender. The signing key is in Mailgun under Send, Sending, Webhooks, "HTTP
   webhook signing key" (Mailgun's own documentation lists the same key under Settings, API
   Security). It is account-wide, and it is neither the API key nor a domain's sending key. It goes
   in at a hidden prompt, so it never shows on screen or in the shell history:

   ```sh
   cd /Users/bam/Code_NOiCloud/ai-builds/gemini/witus
   printf 'Signing key: '; read -rs k; echo; printf %s "$k" | vercel env add MAILGUN_WEBHOOK_SIGNING_KEY --environment production --type secret; unset k
   vercel env ls production | grep -E 'MAILGUN_WEBHOOK_SIGNING_KEY|REPORTS_SECRET|REPORTS_TO'
   vercel redeploy www.witus.online --environment production
   ```

3. **Check**, after the redeploy is Ready:

   ```sh
   curl -sS -X POST -o /dev/null -w '%{http_code}\n' https://www.witus.online/api/reports/reply
   ```

   `401` means every variable the route reads is in place (it checks them before the signature);
   `503` answers with the name of the one still missing. Then wait for the next report email: only
   reports sent after the redeploy carry the `reports-reply+<stamp>.<token>` Reply-To. Reply to it,
   and run `node scripts/sync-user-tasks.mjs --check`: the reply prints under "Notes and questions
   from the site". If it does not, the Vercel function log for `/api/reports/reply` has one
   `[reports-reply]` line per forward saying which gate stopped it (table above). No line at all
   means Mailgun did not forward it: check the route's expression against the reply's recipient.

A reply to a report sent before replies were switched on goes to the no-reply sender address,
`noreply@mg.witus.online`, which the route does not match, so it never arrives. Writing to the bare
`reports-reply@mg.witus.online` does not work either: the route's expression needs the `+` part, and
without a token `/api/reports/reply` would store nothing anyway (`bad_token`). To answer an older
report, reply to the next one.
