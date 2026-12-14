---
name: status-report
description: Write and send BAM's status report (plan 44). Runs the facts script, writes the eleven-section report and the phone-length summary from the template with fact ids cited, checks them, renders the PDF and EPUB, and posts them to witus.online, or logs one line and stops when nothing changed. Use for /status-report, the 07:00, 13:00 and 19:00 launchd run, or "send a status report now".
---

# Status report

The script finds the facts; you write the judgment. Every number, task, branch, date and cost in the report comes from
this run's facts files, never from memory or from this conversation. Work from the witus repo root. `STAMP` below is the
stamp the facts script prints (for example `2026-12-13-0700`); all files live in `plans/reports/status/`.

## Steps

1. **Facts.** `node scripts/status-report/facts.mjs`. Read `plans/reports/status/STAMP-digest.md`. Open
   `STAMP-facts.json` only for a detail the digest lacks, by searching for the id.
2. **Nothing changed.** If the script printed `delta: EMPTY`, run
   `node scripts/status-report/io.mjs skip --stamp STAMP --reason "empty delta"` and stop: no report, no send.
3. **Report.** Write `STAMP.md` from `.claude/skills/status-report/templates/report.md` (rules below). Delete the
   template's comments and every section that has nothing in it; keep the rest in the template's order and numbering.
4. **Summary.** Write `STAMP-summary.md`, the phone-length email (shape below).
5. **Check.** `node scripts/status-report/io.mjs check --stamp STAMP`. Fix every error and run it again until it says ok.
6. **Render.** `npm run library:pdf -- plans/reports/status/STAMP.md`, then
   `npm run library:epub -- plans/reports/status/STAMP.md`.
7. **Send.** `scripts/status-report/send.sh STAMP`. It posts to the server and records the answer in `state.json`. If
   it prints `not sent`, run it once more; if it fails again, stop.
8. **Answer** in one line: sent, skipped or failed, the stamp, and the subject. Nothing more: the report is the record.

## What goes in each section

1. **What Claude did:** branches pushed since the last report (repo, branch, one line on what it does, lines changed,
   how it was tested from the digest's `tested`), tasks closed, documents written, helper runs with their cost. A
   branch over 1,500 lines gets the question "should this be several merges?". A merge with no stated testing says
   "no testing summary".
2. **Decisions for you:** each a question, its options, your recommendation, and what it blocks. Order them the way
   the digest orders tasks (deploy or launch first, then a feature, then a decision that blocks only other
   decisions). This is the section BAM reads on the phone; keep each to two lines.
3. **Waiting on you:** actions, not decisions: merges with their one-line command and deploy state, operator tasks,
   approvals, files to send, each with what it unblocks.
4. **Bottlenecks:** failed or behind deploys, red workflows (Dependabot jobs as one count), tasks open more than 14
   days (the count and the worst few), bugs not picked up, helpers stopped by a limit or a missing secret.
5. **Roadmap and drift:** per product, the roadmap line the period's work served. Work that served no line is drift.
   A repo with no roadmap says "no roadmap on file"; never guess one.
6. **Scope creep:** every branch, helper run or document the traceability test marks NOT traceable: what it was, what
   it cost, and the question keep, park or stop.
7. **Costs:** today, since the last report, the month and the running total (credits, two decimals), each helper run,
   this report run, and every flag against the benchmarks (helper run above 40 first, above 75 hard; coordinating day
   above 60 and 90; report run above 3 and 5).
8. **Blog:** live count, posts published since, drafts waiting with their gates, the next calendar days, and code
   written this period that has no draft yet (the blog ledger rule).
9. **Job applications:** changes in the table, due next steps with dates, packets with no row.
10. **Tutorials and recordings:** the tutorial and recording tasks with their state.
11. **Bugs:** new and closed bug files.

## Rules

- **Cite.** In sections 4 to 6 every line ends with at least one fact id in square brackets, such as
  `[d-witus-agent-evals]` or `[x-h-a472e7759ee149e31]`; elsewhere cite where it helps. `check` refuses a line in 4
  to 6 without one and any id the facts file does not have.
- **Privacy.** No email address, secret, token or personal detail beyond task titles. The server adds the addresses.
- **Style.** Plain words and short lines. No em dashes or en dashes (`check` refuses them). No praise, no filler, no
  "great progress". Say what is broken plainly.
- **Summary shape.** First line `# WitUS status, <weekday> <YYYY-MM-DD>, <slot>` (it becomes the subject). Then one
  line of counts (decisions, waiting, red deploys, credits today), then **Decisions** and **Waiting on you**, at most
  five one-line items each, then: "Full report attached (PDF); the EPUB went to the Kindle. Checklist:
  plans/user-tasks/02-bam-checklist.md; tasks: https://www.witus.online/admin/tasks". At most 2,500 characters.
- **Never** edit anything outside `plans/reports/status/`, never commit, never call any other URL. If a step is denied
  or a script fails, stop and say which step in the one-line answer.
