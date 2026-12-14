// Unit tests for the status-report facts parsers and rules (plan 44): task index rows as the facts
// script reads them, the checklist, the blog ledger's parts, the job table, the traceability test,
// the benchmark flags, the delta, and the report check. No network, no database; fixtures only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sortTasks } from "../../lib/operator-tasks/core.mjs";
import { collectRepo } from "./user-tasks-collect.mjs";
import {
  BENCHMARKS,
  checkTypes,
  costFlags,
  deltaOf,
  diffIds,
  expandNumbers,
  flagLevel,
  idAllocator,
  idPart,
  jobState,
  localDate,
  parseChecklist,
  parseJobTable,
  parseLedger,
  slotOf,
  stampFor,
  testedWith,
  traceability,
  traceRefs,
} from "../status-report/facts-core.mjs";
import { checkReport, factIds, REPORT_SECTIONS } from "../status-report/report-rules.mjs";

// ── Task index rows ───────────────────────────────────────────────────────────────────────────────

test("task index rows: open rows keep Blocks and Status, closed ones drop, tiers order the list", () => {
  const repo = mkdtempSync(join(tmpdir(), "status-facts-"));
  try {
    const dir = join(repo, "plans/user-tasks");
    mkdirSync(join(dir, "completed"), { recursive: true });
    writeFileSync(
      join(dir, "00-descriptions.md"),
      [
        "| # | Title | Scope | Blocks | Status |",
        "|---|---|---|---|---|",
        "| 03 | [Pick a font](./03-pick-font.md) | `[ui]` | Nothing | Open |",
        "| 05 | [Fix the deploy](./05-fix-deploy.md) | `[deploy]` | Production is down | Failed on main |",
        "| 06 | [Old one](./completed/06-old.md) | `[x]` | x | Done |",
        "| 07 | [Merge the bundle](./07-merge.md) | `[deploy]` | Blocks the launch on Friday | Pushed |",
        "| 08 | Decide the name | `[x]` | | **Done 2026-12-01** |",
      ].join("\n"),
    );
    writeFileSync(join(dir, "03-pick-font.md"), "# 03 Pick a font\n");
    writeFileSync(join(dir, "05-fix-deploy.md"), "# 05 Fix the deploy\n");
    writeFileSync(join(dir, "07-merge.md"), "# 07 Merge\n\nChecked: tsc, lint and npm test green; build passes.\n");
    writeFileSync(join(dir, "completed/06-old.md"), "# 06\n");
    const c = collectRepo(repo, { app: "demo", appName: "Demo" });
    const sorted = sortTasks(c.tasks);
    assert.deepEqual(sorted.map((t) => t.number), ["05", "07", "03"]);
    assert.equal(sorted[0].tierLabel, "Broken");
    assert.equal(sorted[1].tierLabel, "Launch or deadline");
    assert.equal(sorted[0].blocks, "Production is down");
    assert.equal(sorted[0].status, "Failed on main");
    assert.deepEqual(testedWith(sorted[1].body), ["tsc", "lint", "tests", "build"]);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test("ids: stable pieces, and a repeated task number gets a suffix", () => {
  const id = idAllocator();
  assert.equal(id(`t-${idPart("witus-online")}-174`), "t-witus-online-174");
  assert.equal(id("t-witus-online-174"), "t-witus-online-174-2");
  assert.equal(idPart("Feat/Status Reports!"), "feat/status-reports");
  assert.deepEqual(diffIds(["a", "b"], ["b", "c"]), { added: ["c"], removed: ["a"] });
});

test("checklist: open and closed #### items with their section", () => {
  const md = [
    "# BAM's checklist",
    "## Do now",
    "### Fix what's broken or blocks a deploy",
    "#### 0z. [ ] Status reports: three steps are yours (witus tasks 175 to 177)",
    "#### 0m. [x] Guardrail Lab: merged",
    "### Decisions you owe",
    "#### 11p. [ ] Wanderlust: rule on **Gaussian splats**",
  ].join("\n");
  const items = parseChecklist(md);
  assert.equal(items.length, 3);
  assert.deepEqual(items.filter((k) => k.open).map((k) => [k.key, k.section]), [
    ["0z", "Fix what's broken or blocks a deploy"],
    ["11p", "Decisions you owe"],
  ]);
  assert.equal(items[2].title, "Wanderlust: rule on Gaussian splats");
});

// ── Blog ledger ───────────────────────────────────────────────────────────────────────────────────

const LEDGER = [
  "# The Blog Ledger",
  "## At a glance (checked 2026-12-09)",
  "| | Count |",
  "|---|---|",
  "| Live on the blog | **30** (newest 2026-08-11) |",
  "| ...waiting on a gate | **53** in the gate list |",
  "## Part 0: Release calendar",
  "### The calendar",
  "| Day | Date | # | Post | Product or topic | Before you publish |",
  "|---|---|---|---|---|---|",
  "| **1** | Wed 2026-12-16 | 34 | I Was in Every 360 Photo | Wanderlust | None. |",
  "|  |  | 35 | Seven Ways | Wanderlust | Same day as #34. |",
  "### Waiting on a gate (3 posts)",
  "| # | Post | Product | Waits on | Earliest |",
  "|---|---|---|---|---|",
  "| 39 to 41 | Building an LMS, three posts | WitUS | One day, all three | After #43 |",
  "| 69a | Show educators | Learn.WitUS | Links #64 | After #64 |",
  "## Part 1: Live on the blog, in publish order",
  "| # | Published | Title | Slug | Tags |",
  "|---|---|---|---|---|",
  "| 1 | 2025-01-10 | The Skeptics Guide | `statistics/skeptics` | Statistics |",
  "| 30 | 2026-08-11 | 2,085 Tests | `what-my-tests-do-not-cover` | Software |",
  "## Part 2: Waiting, in the recommended publishing order",
  "### Series: Building an LMS With Agents (task 55)",
  "| # | Slug | Title | App | Where | Task | Check | Refs |",
  "|---|---|---|---|---|---|---|---|",
  "| 34 | `i-was-in-every-360-photo` | I Was in Every 360 Photo | Wanderlust | main | 65 | Ready | no |",
  "| 40 | `guards-i-refused-to-build` | Guards I Refused | WitUS | main | 55 | Ready | no |",
  "| 69a | `show-educators` | Show Educators | Learn.WitUS | main | 70 | Needs refs | yes |",
  "## Part 3: How to add a post",
].join("\n");

test("ledger: Part 1 live rows, Part 2 rows with gates and calendar days, the glance counts", () => {
  const L = parseLedger(LEDGER);
  assert.equal(L.live.length, 2);
  assert.equal(L.live.at(-1).date, "2026-08-11");
  assert.equal(L.waiting.length, 3);
  const byNum = Object.fromEntries(L.waiting.map((w) => [w.num, w]));
  assert.equal(byNum["34"].calendarDate, "2026-12-16");
  assert.equal(byNum["34"].gate, null);
  assert.equal(byNum["40"].gate, "One day, all three");
  assert.equal(byNum["69a"].gate, "Links #64");
  assert.equal(byNum["40"].series, "Series: Building an LMS With Agents (task 55)");
  assert.equal(L.glance["Live on the blog"], 30);
  assert.equal(L.gateCount, 4);
});

test("expandNumbers: ranges, lists and lettered posts", () => {
  assert.deepEqual(expandNumbers("39 to 42"), ["39", "40", "41", "42"]);
  assert.deepEqual(expandNumbers("71 to 74, 107"), ["71", "72", "73", "74", "107"]);
  assert.deepEqual(expandNumbers("**69a**"), ["69a"]);
  assert.deepEqual(expandNumbers("#41 and #42"), []);
});

// ── Job table ─────────────────────────────────────────────────────────────────────────────────────

test("job table: columns by header, statuses checked, a comparable state per row", () => {
  const md = [
    "Gitignored.",
    "",
    "| Company | Role | Packet | Date sent | Status | Next step | Next date | Source |",
    "|---|---|---|---|---|---|---|---|",
    "| Thread AI | AI Builder Advocate | A27 | 2026-12-08 | interview | Follow up | 2026-12-15 | notes.md |",
    "| ClickHouse | DevRel Engineer | A28 | | not sent | Apply | | |",
    "| Example Co | Role | B99 | | maybe | | | |",
    "| Atlassian | Senior Solutions Engineer \\| DX | A51 | | not sent | apply | | |",
  ].join("\n");
  const rows = parseJobTable(md);
  assert.equal(rows.length, 4);
  assert.equal(rows[3].role, "Senior Solutions Engineer | DX");
  assert.equal(rows[3].packet, "A51");
  assert.equal(rows[0].packet, "A27");
  assert.equal(rows[0].status, "interview");
  assert.equal(rows[0].nextDate, "2026-12-15");
  assert.equal(rows[1].statusOk, true);
  assert.equal(rows[2].statusOk, false);
  assert.equal(jobState(rows[0]), "interview|2026-12-08|Follow up|2026-12-15");
});

// ── Traceability ──────────────────────────────────────────────────────────────────────────────────

test("traceability: task and plan numbers in text, task-file links, and the untraceable case", () => {
  assert.deepEqual(traceRefs("feat(reports): the sender (witus task 175)"), ["task 175"]);
  assert.ok(traceRefs("design in plans/44-status-reports.md").includes("plans/44-status-reports.md"));
  assert.ok(traceRefs("Build status reports (plan 44, phase 1)").includes("plan 44"));
  assert.deepEqual(traceRefs("fix/task-55-mailgun"), ["task-55"]);
  assert.deepEqual(traceRefs("chore: bump next to 16.4.1 (#123)"), []);
  assert.deepEqual(traceability({ texts: ["chore: tidy"], linkedTasks: [] }), { traceable: false, refs: [], via: null });
  assert.deepEqual(traceability({ texts: ["chore: tidy"], linkedTasks: ["t-demo-7"] }), { traceable: true, refs: ["t-demo-7"], via: "task-file" });
  assert.equal(traceability({ texts: ["see Task #12"] }).via, "text");
});

// ── Benchmarks and flags ──────────────────────────────────────────────────────────────────────────

test("flag thresholds are strictly above the plan 44 numbers", () => {
  assert.equal(flagLevel(40, BENCHMARKS.helperRun), null);
  assert.equal(flagLevel(40.01, BENCHMARKS.helperRun), "first");
  assert.equal(flagLevel(75, BENCHMARKS.helperRun), "first");
  assert.equal(flagLevel(75.01, BENCHMARKS.helperRun), "hard");
  assert.equal(flagLevel(60, BENCHMARKS.coordinatingDay), null);
  assert.equal(flagLevel(90.5, BENCHMARKS.coordinatingDay), "hard");
  assert.equal(flagLevel(3, BENCHMARKS.reportRun), null);
  assert.equal(flagLevel(3.2, BENCHMARKS.reportRun), "first");
  assert.equal(flagLevel(5.1, BENCHMARKS.reportRun), "hard");
  const flags = costFlags({
    helpers: [{ id: "h-a", credits: 16.1 }, { id: "h-b", credits: 217.8 }],
    sessionDays: [{ id: "c-2026-12-13-ee7c326d", credits: 61 }],
    reportRuns: [{ id: "rr-1", credits: 2.9 }],
  });
  assert.deepEqual(flags.map((f) => [f.target, f.level, f.threshold]), [
    ["h-b", "hard", 75],
    ["c-2026-12-13-ee7c326d", "first", 60],
  ]);
});

test("delta: empty only when nothing moved; a few cents of cost alone is not news", () => {
  assert.equal(deltaOf({ tasksNew: 0, periodCredits: 0.4 }).empty, true);
  assert.equal(deltaOf({ tasksNew: 0, periodCredits: 1.2 }).empty, false);
  assert.deepEqual(deltaOf({ tasksNew: 2, bugsNew: 0, periodCredits: 0 }).reasons, ["tasksNew"]);
});

test("check types from workflow names", () => {
  assert.deepEqual(checkTypes(["CI", "E2E (Playwright)", "Migrate production app database"]).sort(), ["browser e2e", "migrate workflow", "unit/build"]);
  assert.deepEqual(checkTypes([]), []);
});

test("time: America/Indianapolis dates, stamps and slots", () => {
  const at = new Date("2026-12-13T12:05:00Z"); // 07:05 EST
  assert.equal(localDate(at), "2026-12-13");
  assert.equal(stampFor(at), "2026-12-13-0705");
  assert.equal(slotOf(at), "07:00");
  assert.equal(slotOf(new Date("2026-12-13T15:00:00Z")), "manual"); // 10:00 EST
  assert.equal(slotOf(new Date("2026-12-14T02:30:00Z")), "19:00"); // 21:30 EST, inside the 19:00 window
  assert.equal(localDate(new Date("2026-12-14T03:30:00Z")), "2026-12-13"); // 22:30 EST is still the 13th
});

// ── The report check ──────────────────────────────────────────────────────────────────────────────

const FACTS = { deploys: [{ id: "d-witus-agent-evals" }], tasks: { open: [{ id: "t-witus-online-175" }] }, flags: [{ id: "f-x", target: "b-demo-feat/x" }] };
const SUMMARY = "# WitUS status, Sunday 2026-12-13, 19:00\n\nDecisions 1, waiting 1.\n";

test("report check: a good report passes and every fact id is known", () => {
  const ids = factIds(FACTS);
  assert.ok(ids.has("d-witus-agent-evals") && ids.has("b-demo-feat/x"));
  const report = [
    "# WitUS status report, Sunday 2026-12-13, 19:00",
    "",
    "## 3. Waiting on you",
    "- Set the three report variables (task 175). [t-witus-online-175]",
    "## 4. Bottlenecks",
    "- witus-agent-evals production failed. [d-witus-agent-evals]",
    "- A long item that wraps onto a second line",
    "  and cites at the end. [d-witus-agent-evals]",
    "## 7. Costs",
    "- Today 12.40 credits.",
  ].join("\n");
  const r = checkReport({ report, summary: SUMMARY, facts: FACTS });
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.sections, ["3", "4", "7"]);
  assert.equal(REPORT_SECTIONS.length, 11);
});

test("report check: order, names, empty sections, dashes, addresses and uncited judgment lines fail", () => {
  const report = [
    "# Report",
    "## 4. Bottlenecks",
    "- a deploy failed",
    "- an unknown id [d-nope]",
    "## 2. Decisions for you",
    "- pick one \u2014 now",
    "## 5. Roadmap",
    "## 9. Jobs",
    "- write to someone@example.test",
  ].join("\n");
  const r = checkReport({ report, summary: "no title", facts: FACTS });
  const all = r.errors.join("\n");
  assert.equal(r.ok, false);
  assert.match(all, /line 3: section 4 items must cite/);
  assert.match(all, /\[d-nope\] is not in the facts file/);
  assert.match(all, /section 2 comes after section 4/);
  assert.match(all, /em or en dash/);
  assert.match(all, /section 9 is "Job applications"/);
  assert.match(all, /email address/);
  assert.match(all, /section 5 is empty/);
  assert.match(all, /summary must start/);
});
