---
app: witus-online
name: WitUS
stage: live
url: https://www.witus.online
updated: 2026-12-16
---

# Roadmap

witus.online is the ecosystem hub: the public site and app directory, the WitUS Accounts sign-in
(accounts.witus.online), and the owner admin that watches every other app. This file is read by the
admin roadmap page, so it keeps the shared five-section format.

## Live now
- Public site with the ecosystem app directory and the public roadmap
- WitUS Accounts: "Sign in with WitUS" for the ecosystem apps, account and devices pages
- Owner admin: operator tasks from every repo, production deploys, unmerged branches, roadmap, library, episodes, invitations
- Owner admin: vendor costs with a daily snapshot, cost cleanup, Claude Code usage and mistake cost
- Migrate-on-merge workflows for the app and identity databases

## In progress
- Post-deploy automation check: `npm run check:post-deploy` fails when an ecosystem repo has database migrations and no migrate workflow; reads the local checkouts or, with `--remote`, `main` on GitHub; exceptions in `docs/post-deploy-exceptions.json`; a CI step once the roadmap token is an Actions secret (branch `chore/check-post-deploy-automation`, task 184)
- Status reports three times a day (plan 44): a facts script and a Claude Code skill on the Mac write the report; `POST /api/reports/status` mails the summary with the PDF and the EPUB to the Kindle; `/admin/reports` keeps the history (branch `feat/status-reports`, migration 0013, tasks 175 and 176)
- Replies to a status report by email: each summary email's Reply-To is its own address with a token keyed by `REPORTS_SECRET`; a Mailgun receiving route forwards replies to `POST /api/reports/reply`, which checks Mailgun's signature, the token and the sender and stores the reply as a note, and the next session-start check prints it (branch `feat/report-replies`; needs the Mailgun route, `MAILGUN_WEBHOOK_SIGNING_KEY` and `REPORTS_REPLY_TO`)
- Operator tasks (`/admin/tasks`): the urgency badges filter the list, and BAM can leave notes and ask Claude questions on a task; the session-start sync prints them and `scripts/task-notes.mjs` answers them (branch `feat/admin-tasks-filters-and-notes`, migration 0012)
- DORA metrics page (`/admin/dora`): deploy frequency, lead time (authoring and merge wait), change fail rate, recovery time, rework rate and credits per change, per app and ecosystem-wide over 30 and 90 days, plus the hourly failed-deploy alarm email (branch `feat/dora-metrics`, task 159)

## Next
- Run button for every app's post-deploy workflows on the admin (post-deploy automation rule)

## Backlog
- Shared UI rule: the manual System / Light / Dark theme switch is mandatory in `docs/shared-ui-ux-dx.md` v2 (branch `docs/shared-rules-v14-challenge-rule`, 2026-12-15; BAM's 2026-12-07 instruction); apps add it with their next UI change
- Record each Claude response's working directory in the usage archive, so helper work is charged to the repo it changed instead of the coordination line
- Library ebook: every ecosystem test suite, with the command to run it and what a pass and a fail look like (BAM, 2026-12-10; `plans/future/ecosystem-tests-ebook-2026-12-10.md`)

## Blocked on
- Actions: Read-only on the roadmap token, for post-deploy workflow data on the DORA page (task 159)
