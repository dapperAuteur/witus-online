#!/usr/bin/env node
/**
 * facts.mjs: everything deterministic behind a status report (plan 44, section 2 "Facts first").
 * Runs on BAM's Mac. Reads the ecosystem's task queues, the witus checklist, GitHub (through `gh`),
 * the Claude Code transcripts (priced with scripts/lib/usage-core.mjs), the blog ledger, the job
 * table, every repo's plans/bugs/ and docs/roadmap.md, and writes one JSON file where every fact has
 * a stable id the report cites (t- tasks, k- checklist, b- branches, d- deploys, w- workflow runs,
 * c- costs, h- helper runs, rr- report runs, bl- blog, j- jobs, g- bugs, r- roadmaps, x- traceability,
 * f- flags). No AI calls. Network: GitHub only, with the User-Agent below.
 *
 * Usage (from the witus repo root):
 *   node scripts/status-report/facts.mjs                 facts since the last sent report (state.json)
 *   node scripts/status-report/facts.mjs --since 2026-12-13T07:00:00-05:00
 *   node scripts/status-report/facts.mjs --out /path/facts.json
 *   node scripts/status-report/facts.mjs --dry           JSON to stdout, counts to stderr, writes nothing
 *   add --no-github or --no-costs to skip those sources (a faster local check)
 *
 * Writes plans/reports/status/<stamp>-facts.json and <stamp>-digest.md (the digest is the short
 * view the skill reads first), plus a per-file cost cache (cost-cache.json) so the transcripts are
 * re-read only when they change. It never writes state.json: scripts/status-report/io.mjs records a
 * sent or skipped report, and that is what moves "since".
 *
 * "Since": --since, else the facts time of the last sent report in state.json, else 24 hours ago.
 * "New" and "closed" compare with the snapshot saved with the last sent report when there is one,
 * and fall back to file times (birth time for new, change time for moved-to-completed) when not.
 */
import { execFile, spawnSync } from "node:child_process";
import { closeSync, createReadStream, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, relative } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { collectRepo } from "../lib/user-tasks-collect.mjs";
import { sortTasks } from "../../lib/operator-tasks/core.mjs";
import { parseRoadmap, sectionItems } from "../../lib/roadmap/roadmap.mjs";
import { classifyDeploy } from "../../lib/ops/deploy-state.mjs";
import { loadVercelStatus } from "../../lib/ops/vercel-status.mjs";
import { mapWithConcurrency } from "../../lib/ops/concurrency.mjs";
import { addToBucket, addUsageLine, emptyBucket, normalizePrices } from "../lib/usage-core.mjs";
import {
  ageDays,
  BRANCH_SIZE_FLAG,
  BENCHMARKS,
  checkTypes,
  costFlags,
  deltaOf,
  diffIds,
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
  TZ,
} from "./facts-core.mjs";

const run = promisify(execFile);
export const USER_AGENT = "Learn.WitUS (https://learn.witus.online)";

const SCRIPT_ROOT = fileURLToPath(new URL("../..", import.meta.url));
const argv = process.argv.slice(2);
const flag = (name) => {
  const i = argv.indexOf(name);
  return i === -1 ? undefined : argv[i + 1];
};
const has = (name) => argv.includes(name);

if (has("--help") || has("-h")) {
  console.log("Usage: node scripts/status-report/facts.mjs [--since <iso>] [--out <path>] [--dry] [--no-github] [--no-costs] [--root <witus path>]");
  process.exit(0);
}

/** Node 22 needs --experimental-strip-types to import the .ts registry; 23.6+ does not. */
async function load(path) {
  try {
    return await import(path);
  } catch (err) {
    if (err?.code !== "ERR_UNKNOWN_FILE_EXTENSION" || process.env.__WITUS_REG_RESPAWN) throw err;
    const r = spawnSync(process.execPath, ["--experimental-strip-types", "--no-warnings", fileURLToPath(import.meta.url), ...argv], {
      stdio: "inherit",
      env: { ...process.env, __WITUS_REG_RESPAWN: "1" },
    });
    process.exit(r.status ?? 1);
  }
}

const { ROADMAP_APPS } = await load("../../lib/roadmap/registry.ts");
const REPOS = JSON.parse(readFileSync(join(SCRIPT_ROOT, "docs/ecosystem-repos.json"), "utf8"));
/** The witus checkout whose plans/ holds the state, the checklist, the ledger and the job table. */
const WITUS = flag("--root") ?? REPOS.source;
const OUT_DIR = join(WITUS, "plans/reports/status");
const STATE_PATH = join(OUT_DIR, "state.json");
const DRY = has("--dry");
const NOW = Date.now();
const errors = [];

const state = existsSync(STATE_PATH) ? JSON.parse(readFileSync(STATE_PATH, "utf8")) : {};
const baseline = state.lastReport?.snapshot ?? null;
const sinceIso = flag("--since") ?? state.lastReport?.factsAt ?? new Date(NOW - 86_400_000).toISOString();
const SINCE = Date.parse(sinceIso);
if (Number.isNaN(SINCE)) {
  console.error(`--since is not a date: ${sinceIso}`);
  process.exit(1);
}
const TODAY = localDate(NOW);
const reportSessions = new Set([...(state.reportSessions ?? []), ...(process.env.STATUS_REPORT_SESSION ? [process.env.STATUS_REPORT_SESSION] : [])]);

const repoPaths = [REPOS.source, ...REPOS.targets];
function identFor(path) {
  const app = ROADMAP_APPS.find((a) => a.localPath === path);
  return app ? { app: app.slug, appName: app.name } : { app: basename(path), appName: basename(path) };
}
const birth = (p) => {
  try {
    const s = statSync(p);
    return s.birthtimeMs > 0 ? s.birthtimeMs : s.mtimeMs;
  } catch {
    return null;
  }
};
const changed = (p) => {
  try {
    const s = statSync(p);
    return Math.max(s.mtimeMs, s.ctimeMs);
  } catch {
    return null;
  }
};
/** Text copied into the facts never carries an email address (the report is mailed and stored). */
/** Em and en dashes become a comma or a hyphen, so the report the model writes from these never has one. */
const scrub = (v) =>
  typeof v === "string"
    ? v
        .replace(/[^\s@<>"'(),;:\[\]]+@[^\s@<>"'(),;:\[\]]+\.[a-z]{2,}/gi, "<address>")
        .replace(/\s+[\u2013\u2014]\s+/g, ", ")
        .replace(/[\u2013\u2014]/g, "-")
    : v;
const iso = (ms) => (ms == null ? null : new Date(ms).toISOString());
const listDir = (dir, filesOnly = true) => {
  try {
    return readdirSync(dir, { withFileTypes: true }).filter((d) => (filesOnly ? d.isFile() : d.isDirectory())).map((d) => d.name);
  } catch {
    return [];
  }
};

// ── 1. Tasks: every repo's open operator tasks, what opened and closed since ──────────────────────
const taskId = idAllocator();
const tasks = [];
const closedTasks = [];
const taskTextByRepo = new Map(); // repoPath -> [{ id, file, text }] for the branch link test
for (const path of repoPaths) {
  const ident = identFor(path);
  const c = collectRepo(path, ident);
  if (c.skipped) continue;
  const dir = join(path, "plans/user-tasks");
  const sorted = sortTasks(c.tasks);
  const texts = [];
  for (const t of sorted) {
    const id = taskId(`t-${idPart(ident.app)}-${t.numberInt ?? idPart(t.number ?? (t.file ?? "x").replace(/\.\w+$/, ""))}`);
    const filePath = t.file ? join(dir, t.file) : null;
    const created = filePath ? birth(filePath) : null;
    const isMerge = /\bmerge\b/i.test(t.title);
    tasks.push({
      id,
      app: ident.app,
      appName: ident.appName,
      number: t.number,
      title: scrub(t.title),
      file: t.file ? `plans/user-tasks/${t.file}` : null,
      scope: scrub(t.scope),
      blocks: scrub(t.blocks),
      status: scrub(t.status),
      tier: t.tier,
      tierLabel: t.tierLabel,
      createdAt: iso(created),
      updatedAt: t.sourceUpdatedAt,
      ageDays: created ? ageDays(created, NOW) : null,
      isNew: baseline ? !(id in (baseline.tasks ?? {})) : created != null && created > SINCE,
      isMerge,
      tested: isMerge ? testedWith(t.body) : undefined,
      tutorial: /\b(tutorial|recording|record|narration|video)\b/i.test(`${t.title} ${t.scope}`),
      unindexed: t.unindexed,
      bodyWithheld: t.bodyWithheld ? true : undefined,
    });
    if (t.body) texts.push({ id, file: t.file, text: t.body });
  }
  for (const f of listDir(join(dir, "completed"))) {
    if (!/\.(md|sh)$/i.test(f)) continue;
    let text = "";
    try {
      text = readFileSync(join(dir, "completed", f), "utf8");
    } catch {
      continue;
    }
    texts.push({ id: `completed/${f}`, file: `completed/${f}`, text });
    if (!baseline) {
      const when = changed(join(dir, "completed", f));
      if (when && when > SINCE) {
        const n = /^(\d+)/.exec(f)?.[1];
        closedTasks.push({ id: `t-${idPart(ident.app)}-${n ? Number(n) : idPart(f.replace(/\.\w+$/, ""))}`, app: ident.app, title: scrub(f.replace(/\.\w+$/, "")), file: `plans/user-tasks/completed/${f}`, via: "moved to completed/" });
      }
    }
  }
  taskTextByRepo.set(path, texts);
}
if (baseline?.tasks) {
  const open = new Set(tasks.map((t) => t.id));
  for (const [id, title] of Object.entries(baseline.tasks)) if (!open.has(id)) closedTasks.push({ id, title, via: "no longer open" });
}

// The witus checklist: open #### items by header.
const CHECKLIST_PATH = join(WITUS, "plans/user-tasks/02-bam-checklist.md");
const checklistAll = existsSync(CHECKLIST_PATH) ? parseChecklist(readFileSync(CHECKLIST_PATH, "utf8")) : [];
const checklist = checklistAll.filter((k) => k.open).map((k) => ({ id: `k-${idPart(k.key)}`, key: k.key, title: scrub(k.title), section: k.section, line: k.line }));
const checklistDiff = baseline?.checklist ? diffIds(Object.keys(baseline.checklist), checklist.map((k) => k.id)) : null;
const checklistChanged = (changed(CHECKLIST_PATH) ?? 0) > SINCE;

// ── 2. GitHub: branches ahead of main, main's deploy, failed workflow runs ───────────────────────
async function gh(path, { method = "GET", fields = [] } = {}) {
  try {
    const args = ["api", "-H", `User-Agent: ${USER_AGENT}`, "-H", "Accept: application/vnd.github+json", "-X", method, path, ...fields];
    const { stdout } = await run("gh", args, { maxBuffer: 64 * 1024 * 1024, timeout: 60_000 });
    return { ok: true, data: JSON.parse(stdout || "null") };
  } catch (err) {
    const text = `${err?.stderr ?? ""}${err?.stdout ?? ""}`;
    const status = Number(/HTTP (\d{3})/.exec(text)?.[1] ?? 0);
    return { ok: false, status, message: (text.split("\n").find((l) => l.trim()) ?? String(err?.message ?? err)).slice(0, 200) };
  }
}
const ghGet = (path) => gh(path.replace(/^\//, ""));

const REFS_QUERY = `query($owner: String!, $name: String!, $after: String) {
  repository(owner: $owner, name: $name) {
    refs(refPrefix: "refs/heads/", first: 100, after: $after) {
      pageInfo { hasNextPage endCursor }
      nodes { name target { ... on Commit { committedDate messageHeadline } } compare(headRef: "main") { aheadBy behindBy } }
    }
  }
}`;

const targets = [];
{
  const seen = new Set();
  for (const a of ROADMAP_APPS) {
    if (!a.githubRepo || seen.has(a.githubRepo)) continue;
    seen.add(a.githubRepo);
    targets.push({ app: a.slug, appName: a.name, repo: a.githubRepo, localPath: a.localPath });
  }
}

const branches = [];
const deploys = [];
const workflowFailures = [];
const branchId = idAllocator();
let githubStatus = "skipped (--no-github)";

async function readRepo(t) {
  const [owner, name] = t.repo.split("/");
  // Branches (one GraphQL query per 100 refs; Ref.compare(headRef: main): behindBy = the branch's own commits).
  const nodes = [];
  let after = null;
  for (let page = 0; page < 5; page++) {
    const fields = ["-f", `query=${REFS_QUERY}`, "-f", `owner=${owner}`, "-f", `name=${name}`, ...(after ? ["-f", `after=${after}`] : [])];
    const r = await gh("graphql", { method: "POST", fields });
    if (!r.ok) {
      errors.push(`${t.repo}: branches not read (${r.message})`);
      break;
    }
    const refs = r.data?.data?.repository?.refs;
    if (!refs) break;
    nodes.push(...refs.nodes);
    if (!refs.pageInfo.hasNextPage) break;
    after = refs.pageInfo.endCursor;
  }
  const ahead = nodes.filter((n) => n.name !== "main" && (n.compare?.behindBy ?? 0) > 0);
  await mapWithConcurrency(ahead, 3, async (n) => {
    const committed = n.target?.committedDate ?? null;
    const age = ageDays(committed, NOW);
    const bot = /^dependabot\//.test(n.name);
    const b = {
      id: branchId(`b-${idPart(t.app)}-${idPart(n.name)}`),
      app: t.app,
      repo: t.repo,
      branch: n.name,
      ahead: n.compare.behindBy,
      behind: n.compare.aheadBy,
      fastForward: n.compare.aheadBy === 0,
      committedAt: committed,
      ageDays: age,
      subject: scrub(n.target?.messageHeadline ?? ""),
      pushedSince: committed != null && Date.parse(committed) > SINCE,
      bundle: n.name.startsWith("bundle/"),
      bot,
      lines: null,
      files: null,
      commits: null,
    };
    // Line counts and the diff stat for branches worth a look: not bots, and recent (14 days) or new since.
    if (!bot && (b.pushedSince || (age != null && age <= 14))) {
      const cmp = await ghGet(`/repos/${t.repo}/compare/main...${encodeURIComponent(n.name)}`);
      if (cmp.ok) {
        const files = (cmp.data.files ?? []).map((f) => ({ file: f.filename, add: f.additions, del: f.deletions }));
        b.files = files;
        b.lines = files.reduce((s, f) => s + f.add + f.del, 0);
        const messages = (cmp.data.commits ?? []).map((c) => c.commit?.message ?? "");
        b.commits = messages.map((m) => scrub(m.split("\n")[0]));
        const linked = (taskTextByRepo.get(t.localPath) ?? []).filter((x) => x.text.includes(n.name)).map((x) => x.id);
        b.linkedTasks = linked;
        b.trace = traceability({ texts: [n.name, ...messages], linkedTasks: linked });
        b.tested = [...new Set(linked.flatMap((id) => testedWith((taskTextByRepo.get(t.localPath) ?? []).find((x) => x.id === id)?.text)))];
        b.oversize = b.lines > BRANCH_SIZE_FLAG;
      } else errors.push(`${t.repo}: compare for ${n.name} not read (${cmp.message})`);
    }
    branches.push(b);
  });

  // Main's production deploy: GitHub deployments, else Vercel's commit status on main.
  const head = await ghGet(`/repos/${t.repo}/commits/main`);
  const mainSha = head.ok ? head.data.sha : null;
  let latest = null;
  let live = null;
  let source = "deployments";
  const deps = await ghGet(`/repos/${t.repo}/deployments?environment=Production&per_page=5`);
  if (deps.ok && Array.isArray(deps.data) && deps.data.length) {
    for (const d of deps.data) {
      const st = await ghGet(`/repos/${t.repo}/deployments/${d.id}/statuses?per_page=1`);
      if (!st.ok) break;
      const s = st.data[0];
      const info = { sha: d.sha, createdAt: d.created_at, state: s?.state ?? "pending", statusAt: s?.created_at ?? d.created_at, logUrl: s?.log_url ?? null };
      if (!latest) latest = info;
      if (info.state === "success" || info.state === "inactive") {
        live = info;
        break;
      }
    }
  } else {
    source = "commit-status";
    const v = await loadVercelStatus({ repo: t.repo, get: ghGet });
    latest = v.latest;
    live = v.live;
    if (v.error) errors.push(`${t.repo}: deploy status not read (${v.error.message})`);
  }
  const verdict = classifyDeploy({ latestState: latest?.state ?? null, latestSha: latest?.sha ?? null, liveSha: live?.sha ?? null, mainSha });

  // Failed workflow runs since; and the workflows' names for the check type.
  const sinceDay = new Date(SINCE).toISOString().slice(0, 10);
  const runs = await ghGet(`/repos/${t.repo}/actions/runs?status=failure&per_page=30&created=%3E%3D${sinceDay}`);
  if (runs.ok) {
    for (const r of runs.data.workflow_runs ?? []) {
      if (Date.parse(r.created_at) <= SINCE) continue;
      // Dependabot's own update jobs run as event "dynamic"; they are counted apart, not listed.
      const bot = r.event === "dynamic" || /dependabot/i.test(`${r.actor?.login ?? ""} ${r.head_branch ?? ""}`);
      workflowFailures.push({ id: `w-${idPart(t.app)}-${r.id}`, app: t.app, repo: t.repo, workflow: scrub(r.name), branch: r.head_branch, event: r.event, at: r.created_at, url: r.html_url, onMain: r.head_branch === "main", bot });
    }
  } else if (runs.status !== 404) errors.push(`${t.repo}: workflow runs not read (${runs.message})`);
  const wf = await ghGet(`/repos/${t.repo}/actions/workflows?per_page=50`);
  const workflowNames = wf.ok ? (wf.data.workflows ?? []).filter((w) => w.state === "active").map((w) => w.name) : [];

  deploys.push({
    id: `d-${idPart(t.app)}`,
    app: t.app,
    appName: t.appName,
    repo: t.repo,
    source,
    state: verdict.state,
    mainSha: mainSha?.slice(0, 7) ?? null,
    latest: latest ? { sha: latest.sha.slice(0, 7), state: latest.state, at: latest.statusAt ?? latest.createdAt, logUrl: latest.logUrl ?? null } : null,
    liveSha: live?.sha?.slice(0, 7) ?? null,
    checks: checkTypes(workflowNames),
    changed: baseline?.deploys ? baseline.deploys[t.app] !== verdict.state : verdict.state === "failed",
  });
}

if (!has("--no-github")) {
  const auth = spawnSync("gh", ["auth", "status"], { encoding: "utf8" });
  if (auth.status !== 0) {
    githubStatus = "error: gh is not signed in (run gh auth login)";
    errors.push(githubStatus);
  } else {
    await mapWithConcurrency(targets, 4, async (t) => {
      try {
        await readRepo(t);
      } catch (err) {
        errors.push(`${t.repo}: ${err instanceof Error ? err.message.split("\n")[0] : String(err)}`);
      }
    });
    githubStatus = `read ${targets.length} repos`;
  }
}
branches.sort((a, b) => (Date.parse(b.committedAt ?? "") || 0) - (Date.parse(a.committedAt ?? "") || 0));
const baselineBranches = baseline?.branches ? Object.keys(baseline.branches) : null;
const branchesGone = baselineBranches && !has("--no-github") ? diffIds(baselineBranches, branches.map((b) => b.id)).removed : [];

// ── 3. Costs: the transcripts, priced with usage-core (the by-day.mjs method) ───────────────────
const PROJECTS = join(homedir(), ".claude/projects");
const WITUS_PROJECT = WITUS.replace(/[^a-zA-Z0-9]/g, "-"); // how Claude Code names a project folder
const CACHE_PATH = join(OUT_DIR, "cost-cache.json");
let costs = { status: "skipped (--no-costs)" };
const helpers = [];
const reportRuns = [];

async function priceFile(file, prices) {
  const records = new Map();
  const rl = createInterface({ input: createReadStream(file), crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line.includes('"usage"')) continue;
    let p;
    try {
      p = JSON.parse(line);
    } catch {
      continue;
    }
    addUsageLine(records, p, { file, rel: file, project: "", session: "", isSub: false });
  }
  const days = {};
  const total = emptyBucket();
  const period = emptyBucket();
  let firstTs = null;
  let lastTs = null;
  for (const r of records.values()) {
    const d = r.ts ? localDate(r.ts) : "unknown";
    days[d] ??= emptyBucket();
    addToBucket(days[d], r, prices);
    addToBucket(total, r, prices);
    if (r.ts && Date.parse(r.ts) > SINCE) addToBucket(period, r, prices);
    if (r.ts && (!firstTs || r.ts < firstTs)) firstTs = r.ts;
    if (r.ts && (!lastTs || r.ts > lastTs)) lastTs = r.ts;
  }
  const slim = (b) => ({ usd: Math.round(b.usd * 10000) / 10000, responses: b.responses });
  return { days: Object.fromEntries(Object.entries(days).map(([k, v]) => [k, slim(v)])), total: slim(total), period: slim(period), firstTs, lastTs };
}

function firstPrompt(file) {
  // The helper's brief is the first user line; read only the head of the file.
  try {
    const fd = openSync(file, "r");
    const buf = Buffer.alloc(400_000);
    const n = readSync(fd, buf, 0, buf.length, 0);
    closeSync(fd);
    for (const line of buf.subarray(0, n).toString("utf8").split("\n")) {
      if (!line.includes('"user"')) continue;
      try {
        const p = JSON.parse(line);
        if (p.type !== "user") continue;
        const c = p.message?.content;
        if (typeof c === "string") return c.slice(0, 6000);
        if (Array.isArray(c)) return c.map((x) => x?.text ?? "").join("\n").slice(0, 6000);
      } catch {
        // a partial line at the cut
      }
    }
  } catch {
    // unreadable: no prompt
  }
  return "";
}

if (!has("--no-costs")) {
  const prices = normalizePrices(JSON.parse(readFileSync(join(SCRIPT_ROOT, "scripts/lib/claude-prices.json"), "utf8")));
  const cache = existsSync(CACHE_PATH) ? JSON.parse(readFileSync(CACHE_PATH, "utf8")) : {};
  const nextCache = {};
  const startOfToday = Date.parse(`${TODAY}T00:00:00Z`) - 14 * 3_600_000; // generous: any file touched since yesterday evening UTC
  const cutoff = Math.min(SINCE, startOfToday);

  /** Every transcript: top-level sessions and their helpers, with what kind each is. */
  const files = [];
  for (const proj of listDir(PROJECTS, false)) {
    const pdir = join(PROJECTS, proj);
    const witus = proj === WITUS_PROJECT;
    for (const f of listDir(pdir)) {
      if (!f.endsWith(".jsonl")) continue;
      files.push({ path: join(pdir, f), project: proj, witus, kind: "session", session: f.replace(/\.jsonl$/, "") });
    }
    for (const s of listDir(pdir, false)) {
      const sub = join(pdir, s, "subagents");
      for (const f of listDir(sub)) {
        if (!f.endsWith(".jsonl")) continue;
        files.push({ path: join(sub, f), project: proj, witus, kind: "helper", session: s, agent: f.replace(/\.jsonl$/, "") });
      }
    }
  }

  const byProjectToday = {};
  const periodByProject = {};
  let witusTotal = 0;
  let witusMonth = 0;
  const month = TODAY.slice(0, 7);
  const witusDays = {};
  const sessionDays = [];
  let periodCredits = 0;
  let todayCredits = 0;
  let read = 0;
  let cached = 0;
  let skipped = 0;

  for (const f of files) {
    let st;
    try {
      st = statSync(f.path);
    } catch {
      continue;
    }
    const isReport = f.kind === "session" && reportSessions.has(f.session);
    const recent = st.mtimeMs > cutoff;
    if (!f.witus && !recent) {
      skipped++;
      continue; // other projects: only what moved today or since
    }
    const key = f.path;
    let agg;
    const hit = cache[key] && cache[key].size === st.size && cache[key].mtimeMs === st.mtimeMs;
    if (hit && st.mtimeMs <= SINCE) {
      agg = { ...cache[key], period: { usd: 0, responses: 0 } };
      cached++;
    } else {
      agg = await priceFile(f.path, prices);
      read++;
    }
    nextCache[key] = { size: st.size, mtimeMs: st.mtimeMs, days: agg.days, total: agg.total, firstTs: agg.firstTs, lastTs: agg.lastTs };

    const today = agg.days[TODAY]?.usd ?? 0;
    if (f.witus) {
      witusTotal += agg.total.usd;
      for (const [d, b] of Object.entries(agg.days)) {
        if (d.startsWith(month)) witusMonth += b.usd;
        witusDays[d] = (witusDays[d] ?? 0) + b.usd;
      }
    }
    if (isReport) {
      reportRuns.push({ id: `rr-${f.session.slice(0, 8)}`, session: f.session, credits: agg.total.usd, current: f.session === process.env.STATUS_REPORT_SESSION, at: agg.lastTs });
      continue; // report runs are their own line, never in the day's work
    }
    byProjectToday[f.project] = (byProjectToday[f.project] ?? 0) + today;
    periodByProject[f.project] = (periodByProject[f.project] ?? 0) + agg.period.usd;
    periodCredits += agg.period.usd;
    todayCredits += today;
    if (f.kind === "session" && f.witus) {
      for (const [d, b] of Object.entries(agg.days)) {
        if (d >= localDate(SINCE)) sessionDays.push({ id: `c-${d}-${f.session.slice(0, 8)}`, date: d, session: f.session.slice(0, 8), credits: b.usd, responses: b.responses });
      }
    }
    if (f.kind === "helper" && agg.lastTs && Date.parse(agg.lastTs) > SINCE) {
      let meta = {};
      try {
        meta = JSON.parse(readFileSync(f.path.replace(/\.jsonl$/, ".meta.json"), "utf8"));
      } catch {
        // no meta: the description stays empty
      }
      const prompt = firstPrompt(f.path);
      const trace = traceability({ texts: [meta.description ?? "", prompt] });
      helpers.push({
        id: `h-${f.agent.replace(/^agent-/, "")}`,
        project: f.project,
        parentSession: f.session.slice(0, 8),
        description: scrub(meta.description ?? ""),
        model: meta.pickedEffortModel ?? meta.model ?? null,
        credits: Math.round(agg.total.usd * 100) / 100,
        periodCredits: Math.round(agg.period.usd * 100) / 100,
        responses: agg.total.responses,
        startedAt: agg.firstTs,
        lastAt: agg.lastTs,
        trace,
      });
    }
  }
  if (!DRY) {
    mkdirSync(OUT_DIR, { recursive: true });
    writeFileSync(CACHE_PATH, JSON.stringify(nextCache));
  }
  const r2 = (n) => Math.round(n * 100) / 100;
  const projectName = (p) => p.replace(/^-Users-bam-Code-NOiCloud-/, "").replace(/^ai-builds-/, "");
  costs = {
    status: `${files.length} transcripts: ${read} read, ${cached} from the cache, ${skipped} other projects untouched since yesterday`,
    unit: "credits (1 credit = 1 US dollar of API list price)",
    today: { id: `c-${TODAY}`, date: TODAY, credits: r2(todayCredits) },
    period: { id: "c-period", since: new Date(SINCE).toISOString(), credits: r2(periodCredits) },
    byProjectToday: Object.entries(byProjectToday)
      .filter(([, v]) => v >= 0.01)
      .sort((a, b) => b[1] - a[1])
      .map(([p, v]) => ({ id: `c-${TODAY}-${idPart(projectName(p))}`, project: projectName(p), credits: r2(v), periodCredits: r2(periodByProject[p] ?? 0) })),
    witus: {
      id: "c-total",
      note: "the witus project's coordinating sessions and their helpers, each transcript priced on its own (coordinating-sessions.md method)",
      total: r2(witusTotal),
      month: { id: `c-month-${month}`, credits: r2(witusMonth) },
      last7: Object.entries(witusDays)
        .filter(([d]) => d !== "unknown")
        .sort()
        .slice(-7)
        .map(([d, v]) => ({ id: `c-${d}`, date: d, credits: r2(v) })),
    },
    sessionDays: sessionDays.map((s) => ({ ...s, credits: r2(s.credits) })),
    benchmarks: BENCHMARKS,
  };
}
helpers.sort((a, b) => (a.startedAt ?? "").localeCompare(b.startedAt ?? ""));

// ── 4. Blog ledger ─────────────────────────────────────────────────────────────────────────────
const PLAYBOOK = join(WITUS, "plans/playbook");
const ledgerFile = listDir(PLAYBOOK).filter((f) => /-blog-ledger\.md$/.test(f)).sort().at(-1) ?? null;
let blog = { status: "no ledger found" };
if (ledgerFile) {
  const L = parseLedger(readFileSync(join(PLAYBOOK, ledgerFile), "utf8"));
  const newestLive = L.live.at(-1) ?? null;
  const sinceDate = localDate(SINCE);
  blog = {
    status: "read",
    file: `plans/playbook/${ledgerFile}`,
    changedSince: (changed(join(PLAYBOOK, ledgerFile)) ?? 0) > SINCE,
    live: { id: "bl-live", count: L.live.length, newest: newestLive ? { num: newestLive.num, date: newestLive.date, title: newestLive.title } : null },
    publishedSince: L.live.filter((r) => r.date > sinceDate).map((r) => ({ id: `bl-${r.num}`, ...r, title: scrub(r.title) })),
    waiting: {
      id: "bl-waiting",
      count: L.waiting.length,
      gated: L.waiting.filter((w) => w.gate).length,
      onCalendar: L.waiting.filter((w) => w.calendarDate).length,
      notReady: L.waiting.filter((w) => !/^ready/i.test(w.check)).length,
    },
    rows: L.waiting.map((w) => ({ id: `bl-${w.num}`, num: w.num, title: scrub(w.title), app: w.app, task: w.task, check: scrub(w.check), gate: scrub(w.gate), calendarDate: w.calendarDate })),
    glance: L.glance,
  };
}

// ── 5. Job table ───────────────────────────────────────────────────────────────────────────────
const JOBS_PATH = join(WITUS, "plans/job-prep/applications.md");
const PACKETS = join(WITUS, "plans/job-prep/packets");
let jobs = { status: "no table (plans/job-prep/applications.md)" };
{
  const folders = listDir(PACKETS, false).filter((d) => /^[A-Z]\d+-/.test(d));
  const packetIds = folders.map((d) => d.split("-")[0]);
  if (existsSync(JOBS_PATH)) {
    const rows = parseJobTable(readFileSync(JOBS_PATH, "utf8"));
    const soon = localDate(NOW + 3 * 86_400_000);
    const byStatus = {};
    for (const r of rows) byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
    const prev = baseline?.jobs ?? null;
    jobs = {
      status: "read",
      file: "plans/job-prep/applications.md",
      byStatus,
      rows: rows.map((r) => ({ id: `j-${idPart(r.packet)}`, ...r, changed: prev ? prev[r.packet] !== jobState(r) : false, due: /^\d{4}-\d{2}-\d{2}$/.test(r.nextDate) && r.nextDate <= soon })),
      missingPackets: packetIds.filter((p) => !rows.some((r) => r.packet === p)).map((p) => ({ id: `j-missing-${idPart(p)}`, packet: p })),
      badStatus: rows.filter((r) => !r.statusOk).map((r) => `j-${idPart(r.packet)}`),
      changedSince: (changed(JOBS_PATH) ?? 0) > SINCE,
    };
  } else jobs.packets = packetIds.length;
}

// ── 6. Bugs and 7. roadmaps, per repo ────────────────────────────────────────────────────────────
const CLOSED_DIRS = /^(completed|fixed|closed|done|resolved|archive)$/i;
const bugs = { open: [], newSince: [], closedSince: [] };
const roadmaps = [];
const bugId = idAllocator();
for (const path of repoPaths) {
  const ident = identFor(path);
  const bdir = join(path, "plans/bugs");
  for (const f of listDir(bdir)) {
    if (f.startsWith(".") || /^(00-|readme)/i.test(f)) continue; // an index or a README is not a bug
    const id = bugId(`g-${idPart(ident.app)}-${idPart(f.replace(/\.\w+$/, ""))}`);
    const b = birth(join(bdir, f));
    const item = { id, app: ident.app, file: `plans/bugs/${f}`, createdAt: iso(b), ageDays: b ? ageDays(b, NOW) : null };
    bugs.open.push(item);
    if (baseline?.bugs ? !(id in baseline.bugs) : b != null && b > SINCE) bugs.newSince.push(item);
  }
  for (const d of listDir(bdir, false).filter((d) => CLOSED_DIRS.test(d))) {
    for (const f of listDir(join(bdir, d))) {
      const when = changed(join(bdir, d, f));
      if (when && when > SINCE) bugs.closedSince.push({ id: `g-${idPart(ident.app)}-${idPart(f.replace(/\.\w+$/, ""))}`, app: ident.app, file: `plans/bugs/${d}/${f}` });
    }
  }
  const rpath = join(path, "docs/roadmap.md");
  if (!existsSync(path)) continue;
  if (!existsSync(rpath)) {
    roadmaps.push({ id: `r-${idPart(ident.app)}`, app: ident.app, appName: ident.appName, present: false });
    continue;
  }
  const parsed = parseRoadmap(readFileSync(rpath, "utf8"));
  const top = (key, n) => sectionItems(parsed, key).filter((i) => i.depth === 0).slice(0, n).map((i) => scrub(i.text.slice(0, 240)));
  const inProgress = top("inProgress", 8);
  const next = top("next", 5);
  roadmaps.push({
    id: `r-${idPart(ident.app)}`,
    app: ident.app,
    appName: parsed.meta?.name ?? ident.appName,
    present: true,
    stage: parsed.meta?.stage ?? null,
    updated: parsed.meta?.updated ?? null,
    changedSince: (changed(rpath) ?? 0) > SINCE,
    inProgress,
    next,
  });
}
if (baseline?.bugs) {
  const open = new Set(bugs.open.map((b) => b.id));
  for (const [id, file] of Object.entries(baseline.bugs)) if (!open.has(id) && !bugs.closedSince.some((c) => c.id === id)) bugs.closedSince.push({ id, file, via: "no longer open" });
}

// ── 8. Traceability (scope creep) and 9. flags ───────────────────────────────────────────────────
const traceItems = [
  ...branches.filter((b) => b.trace && (b.pushedSince || !baseline)).map((b) => ({ id: `x-${b.id}`, target: b.id, kind: "branch", traceable: b.trace.traceable, refs: b.trace.refs, via: b.trace.via, lines: b.lines })),
  ...helpers.map((h) => ({ id: `x-${h.id}`, target: h.id, kind: "helper run", traceable: h.trace.traceable, refs: h.trace.refs, via: h.trace.via, credits: h.credits })),
];

const flagId = idAllocator();
const flags = [];
const addFlag = (f) => flags.push({ id: flagId(`f-${idPart(f.kind)}-${idPart(f.target)}`), ...f });
for (const f of costFlags({
  helpers: helpers.map((h) => ({ id: h.id, credits: h.credits })),
  sessionDays: (costs.sessionDays ?? []).map((s) => ({ id: s.id, credits: s.credits })),
  reportRuns: reportRuns.map((r) => ({ id: r.id, credits: r.credits })),
}))
  addFlag(f);
for (const b of branches) if (b.oversize) addFlag({ target: b.id, kind: "branch size", level: "first", lines: b.lines, threshold: BRANCH_SIZE_FLAG, question: "should this be several merges?" });
for (const t of tasks) if (t.isMerge && t.tested && t.tested.length === 0) addFlag({ target: t.id, kind: "merge without testing summary", level: "first" });
for (const d of deploys) if (d.state === "failed" || d.state === "behind") addFlag({ target: d.id, kind: `deploy ${d.state}`, level: d.state === "failed" ? "hard" : "first" });
for (const x of traceItems) if (!x.traceable) addFlag({ target: x.target, kind: "not traceable", level: "first" });

// ── 10. The delta, the snapshot, and the output ──────────────────────────────────────────────────
const helpersCredits = helpers.reduce((s, h) => s + h.periodCredits, 0);
const delta = deltaOf({
  tasksNew: tasks.filter((t) => t.isNew).length,
  tasksClosed: closedTasks.length,
  checklistNew: checklistDiff ? checklistDiff.added.length : 0,
  checklistClosed: checklistDiff ? checklistDiff.removed.length : 0,
  checklistEdited: !checklistDiff && checklistChanged ? 1 : 0,
  branchesPushed: branches.filter((b) => b.pushedSince && !b.bot).length,
  branchesGone: branchesGone.length,
  deployChanges: deploys.filter((d) => d.changed).length,
  workflowFailures: workflowFailures.filter((w) => !w.bot).length,
  helperRuns: helpers.length,
  periodCredits: costs.period?.credits ?? 0,
  blogPublished: blog.publishedSince?.length ?? 0,
  ledgerEdited: blog.changedSince ? 1 : 0,
  jobChanges: jobs.rows ? jobs.rows.filter((r) => r.changed).length + (baseline?.jobs ? 0 : jobs.changedSince ? 1 : 0) : 0,
  bugsNew: bugs.newSince.length,
  bugsClosed: bugs.closedSince.length,
  roadmapsEdited: roadmaps.filter((r) => r.changedSince).length,
});

const snapshot = {
  tasks: Object.fromEntries(tasks.map((t) => [t.id, t.title])),
  checklist: Object.fromEntries(checklist.map((k) => [k.id, k.title])),
  branches: has("--no-github") ? baseline?.branches ?? {} : Object.fromEntries(branches.map((b) => [b.id, b.committedAt])),
  deploys: has("--no-github") ? baseline?.deploys ?? {} : Object.fromEntries(deploys.map((d) => [d.app, d.state])),
  jobs: jobs.rows ? Object.fromEntries(jobs.rows.map((r) => [r.packet, jobState(r)])) : {},
  bugs: Object.fromEntries(bugs.open.map((b) => [b.id, b.file])),
};

const generatedAt = new Date(NOW).toISOString();
const stamp = stampFor(new Date(NOW));
const facts = {
  version: 1,
  generatedAt,
  stamp,
  slot: slotOf(new Date(NOW)),
  since: new Date(SINCE).toISOString(),
  sinceSource: flag("--since") ? "--since" : state.lastReport?.factsAt ? "last sent report" : "24 hours (no report sent yet)",
  timezone: TZ,
  baseline: baseline ? `snapshot of report ${state.lastReport.stamp}` : "none (new and closed come from file times)",
  sources: { repos: repoPaths.length, github: githubStatus, costs: costs.status, blog: blog.status, jobs: jobs.status },
  delta,
  tasks: {
    open: tasks,
    closedSince: closedTasks,
    openOver14Days: tasks.filter((t) => (t.ageDays ?? 0) > 14).length,
    tutorials: tasks.filter((t) => t.tutorial).map((t) => t.id),
  },
  checklist: { file: "plans/user-tasks/02-bam-checklist.md", open: checklist, added: checklistDiff?.added ?? [], closed: checklistDiff?.removed ?? [], edited: checklistChanged },
  branches: { ahead: branches, gone: branchesGone },
  deploys,
  workflowFailures,
  costs,
  helpers,
  reportRuns,
  blog,
  jobs,
  bugs,
  roadmaps,
  traceability: traceItems,
  flags,
  errors,
  snapshot,
};

const counts = {
  tasksOpen: tasks.length,
  tasksNew: delta.counts.tasksNew,
  tasksClosed: closedTasks.length,
  tasksOver14Days: facts.tasks.openOver14Days,
  checklistOpen: checklist.length,
  branchesAhead: branches.length,
  branchesPushedSince: delta.counts.branchesPushed,
  deploys: deploys.length,
  deploysFailedOrBehind: deploys.filter((d) => d.state === "failed" || d.state === "behind").length,
  workflowFailures: workflowFailures.length,
  todayCredits: costs.today?.credits ?? null,
  periodCredits: costs.period?.credits ?? null,
  helperRuns: helpers.length,
  helperCredits: Math.round(helpersCredits * 100) / 100,
  reportRuns: reportRuns.length,
  blogLive: blog.live?.count ?? null,
  blogWaiting: blog.waiting?.count ?? null,
  blogGated: blog.waiting?.gated ?? null,
  jobRows: jobs.rows?.length ?? 0,
  bugsOpen: bugs.open.length,
  bugsNew: bugs.newSince.length,
  roadmapsPresent: roadmaps.filter((r) => r.present).length,
  roadmapsMissing: roadmaps.filter((r) => !r.present).length,
  untraceable: traceItems.filter((x) => !x.traceable).length,
  flags: flags.length,
  errors: errors.length,
};
facts.counts = counts;

// ── The digest: the short view the skill reads first (every line carries its fact id) ──────────
function digest(f) {
  const L = [];
  const p = (s = "") => L.push(s);
  const local = (isoStr) => (isoStr ? `${localDate(isoStr)} ${new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(isoStr))}` : "?");
  p(`# Facts digest ${f.stamp} (slot ${f.slot})`);
  p();
  p(`Since ${local(f.since)} (${f.sinceSource}); baseline: ${f.baseline}. Full facts: the JSON beside this file.`);
  p(`Delta: ${f.delta.empty ? "EMPTY (do not send)" : `not empty (${f.delta.reasons.join(", ")})`}.`);
  p(`Sources: github ${f.sources.github}; costs ${f.sources.costs}; blog ${f.sources.blog}; jobs ${f.sources.jobs}.`);
  p();
  p("## 1. What Claude did");
  for (const b of f.branches.ahead.filter((b) => b.pushedSince && !b.bot))
    p(`- ${b.id}: ${b.repo} \`${b.branch}\`, ${b.ahead} commits, ${b.lines ?? "?"} lines, ${b.fastForward ? "fast-forwards" : `behind main by ${b.behind}`}; tested: ${b.tested?.length ? b.tested.join(", ") : "not stated"}; ${b.trace?.traceable ? `traceable (${b.trace.refs.slice(0, 3).join("; ")})` : "NOT traceable"}`);
  for (const t of f.tasks.closedSince) p(`- ${t.id}: closed: ${t.title} (${t.via})`);
  for (const h of f.helpers) p(`- ${h.id}: helper "${h.description}" (${h.model ?? "?"}), ${h.credits} credits, ${h.responses} responses; ${h.trace.traceable ? "traceable" : "NOT traceable"}`);
  for (const t of f.tasks.open.filter((t) => t.isNew)) p(`- ${t.id}: new task: ${t.title} [${t.tierLabel}]`);
  p();
  p("## 2 and 3. Open tasks by what they block (tier, then number), and the checklist");
  for (const t of f.tasks.open.filter((t) => t.tier <= 3).slice(0, 40))
    p(`- ${t.id} [${t.tierLabel}] ${t.title}${t.blocks ? `; blocks: ${t.blocks.slice(0, 140)}` : ""}${t.status ? `; status: ${t.status.slice(0, 100)}` : ""}${t.isMerge ? `; tested: ${t.tested?.length ? t.tested.join(", ") : "NOT STATED"}` : ""}`);
  const rest = f.tasks.open.filter((t) => t.tier > 3).length;
  if (rest) p(`- (${rest} more open tasks at Open or Later tier in the JSON)`);
  for (const k of f.checklist.open) p(`- ${k.id} (${k.section}) ${k.title}`);
  p();
  p("## 4. Bottlenecks");
  for (const d of f.deploys.filter((d) => d.state !== "live" && d.state !== "none")) p(`- ${d.id}: ${d.repo} production ${d.state} (latest ${d.latest?.sha ?? "?"} ${d.latest?.state ?? "?"}, main ${d.mainSha ?? "?"}); checks: ${d.checks.join(", ") || "none found"}`);
  for (const w of f.workflowFailures.filter((w) => !w.bot)) p(`- ${w.id}: ${w.repo} "${w.workflow}" failed on ${w.branch} at ${local(w.at)}`);
  const botRuns = f.workflowFailures.filter((w) => w.bot);
  if (botRuns.length) p(`- Dependabot update jobs failed: ${botRuns.length} (${[...new Set(botRuns.map((w) => w.app))].join(", ")}); ids in the JSON`);
  p(`- Tasks open more than 14 days: ${f.tasks.openOver14Days} (ages in the JSON, tasks.open[].ageDays)`);
  p(`- Bugs open: ${f.bugs.open.length}${f.bugs.open.length ? ` (oldest: ${[...f.bugs.open].sort((a, b) => (b.ageDays ?? 0) - (a.ageDays ?? 0)).slice(0, 3).map((b) => `${b.id} ${b.ageDays}d`).join(", ")})` : ""}`);
  const stale = f.branches.ahead.filter((b) => !b.bot && (b.ageDays ?? 0) > 14).length;
  p(`- Branches ahead of main and older than 14 days (not bots): ${stale}`);
  p();
  p("## 5. Roadmaps");
  for (const r of f.roadmaps) {
    if (!r.present) {
      p(`- ${r.id}: ${r.appName}: no roadmap on file`);
      continue;
    }
    p(`- ${r.id}: ${r.appName} (${r.stage ?? "?"}, updated ${r.updated ?? "?"}${r.changedSince ? ", edited since" : ""})`);
    for (const i of r.inProgress.slice(0, 4)) p(`  - in progress: ${i.slice(0, 160)}`);
    for (const i of r.next.slice(0, 2)) p(`  - next: ${i.slice(0, 160)}`);
  }
  p();
  p("## 6. Traceability");
  for (const x of f.traceability) p(`- ${x.id}: ${x.kind} ${x.target} ${x.traceable ? `traceable via ${x.via} (${x.refs.slice(0, 3).join("; ")})` : "NOT traceable"}`);
  p();
  p("## 7. Costs (credits)");
  if (f.costs.today) {
    p(`- ${f.costs.today.id}: today ${f.costs.today.credits}; ${f.costs.period.id}: since last report ${f.costs.period.credits}; ${f.costs.witus.month.id}: month ${f.costs.witus.month.credits}; ${f.costs.witus.id}: witus running total ${f.costs.witus.total}`);
    for (const c of f.costs.byProjectToday) p(`- ${c.id}: ${c.project} today ${c.credits} (since last report ${c.periodCredits})`);
    for (const s of f.costs.sessionDays) p(`- ${s.id}: coordinating session ${s.session} on ${s.date}: ${s.credits} (${s.responses} responses)`);
  } else p(`- costs: ${f.costs.status}`);
  for (const r of f.reportRuns) p(`- ${r.id}: report run ${r.credits.toFixed(2)}${r.current ? " (this run, so far)" : ""}`);
  for (const fl of f.flags.filter((x) => /helper|coordinating|report/.test(x.kind))) p(`- ${fl.id}: FLAG ${fl.level}: ${fl.kind} ${fl.target} at ${fl.credits} (threshold ${fl.threshold})`);
  p();
  p("## 8. Blog");
  if (f.blog.live) {
    p(`- ${f.blog.live.id}: live ${f.blog.live.count}, newest #${f.blog.live.newest?.num} ${f.blog.live.newest?.date}`);
    p(`- ${f.blog.waiting.id}: waiting ${f.blog.waiting.count} (${f.blog.waiting.gated} on a gate, ${f.blog.waiting.onCalendar} on the calendar, ${f.blog.waiting.notReady} not marked Ready); ledger ${f.blog.file}${f.blog.changedSince ? " (edited since)" : ""}`);
    for (const r of f.blog.publishedSince) p(`- ${r.id}: published ${r.date}: ${r.title}`);
    const upcoming = f.blog.rows.filter((r) => r.calendarDate && r.calendarDate >= TODAY).sort((a, b) => a.calendarDate.localeCompare(b.calendarDate)).slice(0, 5);
    for (const r of upcoming) p(`- ${r.id}: calendar ${r.calendarDate}: ${r.title}`);
  } else p(`- ${f.blog.status}`);
  p();
  p("## 9. Job applications");
  if (f.jobs.rows) {
    p(`- by status: ${Object.entries(f.jobs.byStatus).map(([k, v]) => `${k} ${v}`).join(", ")}`);
    for (const r of f.jobs.rows.filter((r) => r.status !== "not sent" || r.changed || r.due)) p(`- ${r.id}: ${r.company}, ${r.role}: ${r.status}${r.dateSent ? `, sent ${r.dateSent}` : ""}${r.nextStep ? `; next: ${r.nextStep}` : ""}${r.nextDate ? ` (${r.nextDate})` : ""}${r.changed ? " [changed]" : ""}${r.due ? " [due]" : ""}`);
    for (const m of f.jobs.missingPackets) p(`- ${m.id}: packet ${m.packet} has no row in the table`);
  } else p(`- ${f.jobs.status}`);
  p();
  p("## 10. Tutorials and recordings (tasks)");
  for (const id of f.tasks.tutorials) {
    const t = f.tasks.open.find((x) => x.id === id);
    p(`- ${id}: ${t.title}${t.status ? `; ${t.status.slice(0, 100)}` : ""}`);
  }
  p();
  p("## 11. Bugs");
  for (const b of f.bugs.newSince) p(`- ${b.id}: new: ${b.app} ${b.file}`);
  for (const b of f.bugs.closedSince) p(`- ${b.id}: closed: ${b.file}`);
  if (!f.bugs.newSince.length && !f.bugs.closedSince.length) p(`- none new or closed; ${f.bugs.open.length} open`);
  p();
  p("## Other flags and errors");
  const noTest = f.flags.filter((x) => x.kind === "merge without testing summary");
  if (noTest.length) p(`- merge tasks whose file names no check (tsc, lint, tests, build, e2e): ${noTest.length}: ${noTest.map((x) => x.target).join(", ")}`);
  for (const fl of f.flags.filter((x) => !/helper|coordinating|report|merge without/.test(x.kind))) p(`- ${fl.id}: ${fl.level}: ${fl.kind} ${fl.target}${fl.lines ? ` (${fl.lines} lines)` : ""}${fl.question ? `: ${fl.question}` : ""}`);
  for (const e of f.errors) p(`- error: ${e}`);
  return `${L.join("\n")}\n`;
}

if (DRY) {
  process.stdout.write(`${JSON.stringify(facts, null, 2)}\n`);
  process.stderr.write(`facts --dry: ${Object.entries(counts).map(([k, v]) => `${k}=${v}`).join(" ")}\ndelta: ${delta.empty ? "empty" : delta.reasons.join(", ")}\n`);
} else {
  const out = flag("--out") ?? join(OUT_DIR, `${stamp}-facts.json`);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify(facts, null, 2)}\n`);
  const dpath = out.replace(/(-facts)?\.json$/, "-digest.md");
  writeFileSync(dpath, digest(facts));
  console.log(`facts: ${relative(process.cwd(), out) || out}`);
  console.log(`digest: ${relative(process.cwd(), dpath) || dpath}`);
  console.log(`stamp: ${stamp}  slot: ${facts.slot}  since: ${facts.since}`);
  console.log(`delta: ${delta.empty ? "EMPTY" : `not empty (${delta.reasons.join(", ")})`}`);
  console.log(`counts: ${Object.entries(counts).map(([k, v]) => `${k}=${v}`).join(" ")}`);
}
