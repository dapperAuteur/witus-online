#!/usr/bin/env node
/**
 * Fail when an ecosystem repo has database migrations and no workflow that runs them.
 *
 *   node scripts/check-post-deploy-automation.mjs            # the local checkouts (BAM's machine)
 *   node scripts/check-post-deploy-automation.mjs --remote   # main on GitHub (GITHUB_ROADMAP_TOKEN)
 *   node scripts/check-post-deploy-automation.mjs --json     # same verdicts as JSON, same exit code
 *   npm run check:post-deploy [-- --remote] [-- --json]
 *
 * Exit codes: 0 when no repo is `missing`; 1 when one or more are; 2 for a usage or config error
 * (an unknown flag, an unreadable manifest or exceptions file, --remote with no token).
 *
 * WHY
 *
 * The Post-deploy automation rule (CLAUDE.md, shared rules v9) says every step that must run after
 * a deploy (migrations first) runs from a merge-to-main workflow with `workflow_dispatch`. It sat in
 * every repo's CLAUDE.md from October 2026 and produced workflows only where a session happened to
 * add a migration: on 2026-12-16 seven repos complied and eleven with migrations ran them by hand
 * (inventory in plans/future/post-deploy-automation-backlog-2026-10-28.md). A rule nothing checks
 * is a rule that drifts, so this makes it a check. Same shape as scripts/check-registries.mjs and
 * scripts/check-posthog-conformance.mjs: cheap, specific, exits non-zero, explains itself.
 *
 * ONE LINE PER REPO in docs/ecosystem-repos.json (`source` plus `targets`):
 *
 *   ok         migration files and at least one migrate workflow
 *   missing    migration files and no migrate workflow (the only verdict that fails the run)
 *   none       no migration files
 *   exception  listed in docs/post-deploy-exceptions.json (a store with no migration files)
 *   skipped    could not be read: not on this machine, a GitHub error, no GitHub repo in
 *              lib/roadmap/registry.ts. Never fails the run; the line says why.
 *
 * WHAT COUNTS (textual checks, like the PostHog doctor: a false alarm beats a false pass)
 *
 *   Migrations: a Drizzle folder (any `<dir>/meta/_journal.json`, counting the `.sql` beside it),
 *   `supabase/migrations/*.sql`, `drizzle/*.sql`, any folder of `NNNN_*.sql`, and Django
 *   `<app>/migrations/0*.py`. Folders with no migration files do not count.
 *   A migrate workflow: a `.github/workflows/*.yml` whose text, comments removed, has
 *   `workflow_dispatch` and a migrate, seed or `db:` step (STEP_PATTERNS below).
 *
 * LOCAL MODE lists files with `git ls-files --cached --others --exclude-standard`, so ignored
 * folders (node_modules, virtualenvs, plans/, worktrees) never count; a folder that is not a git
 * repo is walked with a skip list instead. It reads whatever branch each checkout is on.
 *
 * REMOTE MODE reads `main` on GitHub, so it runs where the sibling checkouts are absent (witus CI,
 * the admin later). Each repo's "owner/repo" and branch come from lib/roadmap/registry.ts, matched
 * on the manifest path. One recursive tree request per repo (four in flight), then ONE batched
 * GraphQL request for the workflow files of the repos that have migrations. Any failure is a
 * `skipped` line for that repo. The token is sent only to api.github.com and never printed.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { mapWithConcurrency } from "../lib/ops/concurrency.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
export const DEFAULT_MANIFEST = join(ROOT, "docs/ecosystem-repos.json");
export const DEFAULT_EXCEPTIONS = join(ROOT, "docs/post-deploy-exceptions.json");
export const FIX_LINE = "add .github/workflows/migrate-production.yml; see CLAUDE.md Post-deploy automation rule";

const GITHUB_API = "https://api.github.com";
const REMOTE_CONCURRENCY = 4;

// ── Migrations ───────────────────────────────────────────────────────────────────────────────

const DRIZZLE_JOURNAL = /^(?:(.*)\/)?meta\/_journal\.json$/;
const SUPABASE_SQL = /(?:^|\/)supabase\/migrations\/[^/]+\.sql$/;
const DRIZZLE_DIR_SQL = /(?:^|\/)drizzle\/[^/]+\.sql$/;
const NUMBERED_SQL = /^\d{4}_[^/]*\.sql$/;
const DJANGO_MIGRATION = /(?:^|\/)migrations\/0[^/]*\.py$/;

/**
 * Find migration folders in a list of repo-relative paths (forward slashes).
 * @param {readonly string[]} paths
 * @returns {{ kind: "drizzle" | "supabase" | "sql" | "django", folder: string, count: number }[]}
 */
export function findMigrations(paths) {
  const journalDirs = new Set();
  for (const p of paths) {
    const m = DRIZZLE_JOURNAL.exec(p);
    if (m) journalDirs.add(m[1] ?? "");
  }
  /** @type {Map<string, { kind: "drizzle" | "supabase" | "sql" | "django", folder: string, count: number }>} */
  const found = new Map();
  const add = (kind, folder) => {
    const key = `${kind}:${folder}`;
    const entry = found.get(key) ?? { kind, folder, count: 0 };
    entry.count++;
    found.set(key, entry);
  };
  for (const p of paths) {
    const slash = p.lastIndexOf("/");
    const dir = slash === -1 ? "" : p.slice(0, slash);
    const file = p.slice(slash + 1);
    if (file.endsWith(".sql")) {
      if (journalDirs.has(dir) || DRIZZLE_DIR_SQL.test(p)) add("drizzle", dir);
      else if (SUPABASE_SQL.test(p)) add("supabase", dir);
      else if (NUMBERED_SQL.test(file)) add("sql", dir);
    } else if (DJANGO_MIGRATION.test(p)) {
      add("django", dir);
    }
  }
  return [...found.values()].sort((a, b) => a.folder.localeCompare(b.folder));
}

// ── Workflows ────────────────────────────────────────────────────────────────────────────────

const WORKFLOW_FILE = /^\.github\/workflows\/[^/]+\.ya?ml$/;

/**
 * A step that runs migrations or seeds. Matched on the workflow text with comments removed, so a
 * CI file that only mentions migrations in a comment does not pass.
 */
export const STEP_PATTERNS = [
  /\bdb:(?:migrate|seed|push|deploy)\b/i, // npm/pnpm run db:migrate, db:migrate:prod, db:seed
  /\bdrizzle-kit\s+(?:migrate|push)\b/i,
  /\bmanage\.py\s+migrate\b/i, // Django
  /\bprisma\s+migrate\s+deploy\b/i,
  /\bsupabase\s+(?:db\s+push|migration\s+up)\b/i,
  /\balembic\s+upgrade\b/i,
  /\b(?:migrate|seed)[\w.-]*\.(?:sh|mjs|cjs|js|ts|py)\b/i, // scripts/migrate.ts, migrate-production.sh
  /\b(?:npm\s+run|pnpm(?:\s+run)?|yarn|bun\s+run)\s+(?:migrate|seed)[\w:-]*/i,
];

/** Drop YAML comments: a `#` at the start of a line or after whitespace, to the end of the line. */
function stripYamlComments(text) {
  return text
    .split("\n")
    .map((line) => line.replace(/(^|\s)#.*$/, "$1"))
    .join("\n");
}

/** True when a workflow can be dispatched by hand and runs a migrate, seed or `db:` step. */
export function isMigrateWorkflow(text) {
  const t = stripYamlComments(text);
  return /\bworkflow_dispatch\b/.test(t) && STEP_PATTERNS.some((re) => re.test(t));
}

/** Workflow paths (repo-relative) in a file list. */
export function workflowPaths(paths) {
  return paths.filter((p) => WORKFLOW_FILE.test(p)).sort();
}

// ── Verdicts ─────────────────────────────────────────────────────────────────────────────────

/**
 * @typedef {{ kind: string, folder: string, count: number }} MigrationFolder
 * @typedef {{
 *   name: string, path: string, githubRepo: string | null,
 *   verdict: "ok" | "missing" | "none" | "exception" | "skipped",
 *   migrations: MigrationFolder[], migrationCount: number, workflows: string[],
 *   reason?: string, notes: string[]
 * }} RepoResult
 */

/**
 * The verdict for one repo, given what was read. Pure.
 * @param {{ name: string, path: string, githubRepo?: string | null, migrations: MigrationFolder[],
 *   workflows: string[], exception?: { reason: string, since: string } | null, notes?: string[] }} r
 * @returns {RepoResult}
 */
export function verdictFor(r) {
  const migrationCount = r.migrations.reduce((n, m) => n + m.count, 0);
  const notes = [...(r.notes ?? [])];
  const base = {
    name: r.name,
    path: r.path,
    githubRepo: r.githubRepo ?? null,
    migrations: r.migrations,
    migrationCount,
    workflows: r.workflows,
    notes,
  };
  if (r.exception) {
    if (migrationCount > 0 && r.workflows.length === 0) {
      notes.push(`listed as an exception but has ${migrationCount} migration file(s) and no migrate workflow; review the exception`);
    }
    return { ...base, verdict: "exception", reason: `${r.exception.reason} (since ${r.exception.since})` };
  }
  if (migrationCount === 0) return { ...base, verdict: "none" };
  return { ...base, verdict: r.workflows.length > 0 ? "ok" : "missing" };
}

/** A repo that could not be read. */
function skipped(name, path, githubRepo, reason) {
  return { name, path, githubRepo, verdict: "skipped", migrations: [], migrationCount: 0, workflows: [], reason, notes: [] };
}

// ── Config ───────────────────────────────────────────────────────────────────────────────────

class ConfigError extends Error {}

/** `source` plus `targets` from docs/ecosystem-repos.json, as absolute paths. */
export function readManifest(file) {
  let json;
  try {
    json = JSON.parse(readFileSync(file, "utf8"));
  } catch (err) {
    throw new ConfigError(`cannot read the repo list ${file}: ${err instanceof Error ? err.message : err}`);
  }
  const paths = [json.source, ...(Array.isArray(json.targets) ? json.targets : [])].filter(Boolean);
  if (paths.length === 0) throw new ConfigError(`${file} lists no repos (expected "source" and "targets").`);
  return paths;
}

/**
 * docs/post-deploy-exceptions.json: `{ "exceptions": [{ "repo", "reason", "since" }] }`. `repo` is
 * the folder name in the manifest or the GitHub repo name. A missing file means no exceptions.
 * @returns {Map<string, { repo: string, reason: string, since: string }>}
 */
export function readExceptions(file) {
  if (!existsSync(file)) return new Map();
  let json;
  try {
    json = JSON.parse(readFileSync(file, "utf8"));
  } catch (err) {
    throw new ConfigError(`cannot read the exceptions file ${file}: ${err instanceof Error ? err.message : err}`);
  }
  const list = Array.isArray(json) ? json : json.exceptions;
  if (!Array.isArray(list)) throw new ConfigError(`${file} needs an "exceptions" array.`);
  const out = new Map();
  for (const e of list) {
    const ok =
      e && typeof e.repo === "string" && e.repo.trim() &&
      typeof e.reason === "string" && e.reason.trim() &&
      typeof e.since === "string" && /^\d{4}-\d{2}-\d{2}$/.test(e.since);
    if (!ok) {
      throw new ConfigError(
        `${file}: every exception needs "repo", a non-empty "reason" and "since" as YYYY-MM-DD; got ${JSON.stringify(e)}.`,
      );
    }
    out.set(e.repo, e);
  }
  return out;
}

function exceptionFor(exceptions, name, githubRepo) {
  return exceptions.get(name) ?? (githubRepo ? exceptions.get(githubRepo.split("/")[1]) : undefined) ?? null;
}

// ── Local mode ───────────────────────────────────────────────────────────────────────────────

/** Folders never walked when a path is not a git repo (git's own ignore rules cover the rest). */
const SKIP_DIRS = new Set([
  "node_modules", ".git", ".next", ".vercel", "dist", "build", "coverage", ".turbo", ".claude",
  "worktrees", "plans", "__pycache__", "site-packages", ".tox", ".pytest_cache", ".mypy_cache", ".ruff_cache",
]);

function walk(root, dir = "", out = [], depth = 0) {
  if (depth > 10) return out;
  let entries;
  try {
    entries = readdirSync(join(root, dir), { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const rel = dir ? `${dir}/${e.name}` : e.name;
    if (e.isDirectory()) {
      if (SKIP_DIRS.has(e.name) || /venv/i.test(e.name)) continue;
      walk(root, rel, out, depth + 1);
    } else if (e.isFile()) {
      out.push(rel);
    }
  }
  return out;
}

/** Repo-relative file paths: git's view when the folder is in a git repo, else a bounded walk. */
export function listLocalFiles(repoPath) {
  const r = spawnSync("git", ["-C", repoPath, "ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
    encoding: "utf8",
    maxBuffer: 512 * 1024 * 1024,
  });
  if (r.status === 0) return r.stdout.split("\0").filter((f) => f && !f.endsWith("/"));
  return walk(repoPath);
}

/** @returns {RepoResult} */
export function auditLocalRepo(repoPath, exceptions) {
  const name = basename(repoPath);
  if (!existsSync(repoPath)) return skipped(name, repoPath, null, "not on this machine");
  const files = listLocalFiles(repoPath);
  const migrations = findMigrations(files);
  const workflows = workflowPaths(files)
    .filter((p) => {
      try {
        return isMigrateWorkflow(readFileSync(join(repoPath, p), "utf8"));
      } catch {
        return false; // listed by git but deleted in the working tree
      }
    })
    .map((p) => basename(p));
  return verdictFor({ name, path: repoPath, migrations, workflows, exception: exceptionFor(exceptions, name, null) });
}

// ── Remote mode ──────────────────────────────────────────────────────────────────────────────

function ghHeaders(token) {
  return {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "witus-online-post-deploy-check",
  };
}

/** A short, token-free description of a failed GitHub response. */
async function describeFailure(res) {
  let message = res.statusText || "";
  try {
    const body = await res.json();
    if (body && typeof body.message === "string") message = body.message;
  } catch {
    // not JSON; the status text is enough
  }
  if ((res.status === 403 || res.status === 429) && res.headers.get("x-ratelimit-remaining") === "0") {
    const reset = Number(res.headers.get("x-ratelimit-reset"));
    const at = Number.isFinite(reset) && reset > 0 ? ` until ${new Date(reset * 1000).toISOString().slice(11, 16)} UTC` : "";
    return `GitHub rate limit reached${at}`;
  }
  if (res.status === 404) return `GitHub 404 (repo or branch not found, or the token cannot read it): ${message}`;
  if (res.status === 401) return `GitHub 401 (token rejected): ${message}`;
  return `GitHub ${res.status}: ${message}`;
}

/** One recursive tree read. @returns {Promise<{ files: string[], truncated: boolean } | { error: string }>} */
async function fetchTree(githubRepo, branch, token, fetchImpl) {
  let res;
  try {
    res = await fetchImpl(`${GITHUB_API}/repos/${githubRepo}/git/trees/${encodeURIComponent(branch)}?recursive=1`, {
      headers: ghHeaders(token),
    });
  } catch (err) {
    return { error: `network error reading the GitHub tree (${err instanceof Error ? err.name : "unknown"})` };
  }
  if (!res.ok) return { error: await describeFailure(res) };
  try {
    const body = await res.json();
    const files = (body.tree ?? []).filter((e) => e.type === "blob").map((e) => e.path);
    return { files, truncated: Boolean(body.truncated) };
  } catch {
    return { error: "GitHub answered with a tree that is not JSON" };
  }
}

/**
 * Workflow files of several repos in ONE GraphQL request.
 * @param {{ githubRepo: string, branch: string }[]} repos
 * @returns {Promise<Map<string, { files: { name: string, text: string }[] } | { error: string }>>}
 */
async function fetchWorkflowTexts(repos, token, fetchImpl) {
  const out = new Map();
  if (repos.length === 0) return out;
  const fields = repos.map(({ githubRepo, branch }, i) => {
    const [owner, name] = githubRepo.split("/");
    return (
      `r${i}: repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(name)}) { ` +
      `object(expression: ${JSON.stringify(`${branch}:.github/workflows`)}) { ` +
      `... on Tree { entries { name type object { ... on Blob { text } } } } } }`
    );
  });
  const failAll = (error) => {
    for (const r of repos) out.set(r.githubRepo, { error });
    return out;
  };
  let res;
  try {
    res = await fetchImpl(`${GITHUB_API}/graphql`, {
      method: "POST",
      headers: { ...ghHeaders(token), "Content-Type": "application/json" },
      body: JSON.stringify({ query: `query {\n${fields.join("\n")}\n}` }),
    });
  } catch (err) {
    return failAll(`network error reading workflow files (${err instanceof Error ? err.name : "unknown"})`);
  }
  if (!res.ok) return failAll(`workflow files not read: ${await describeFailure(res)}`);
  let body;
  try {
    body = await res.json();
  } catch {
    return failAll("workflow files not read: GitHub GraphQL answered with something that is not JSON");
  }
  const errorsByAlias = new Map();
  for (const e of body.errors ?? []) {
    const alias = Array.isArray(e.path) ? e.path[0] : undefined;
    if (alias) errorsByAlias.set(alias, e.message ?? "GraphQL error");
  }
  repos.forEach((r, i) => {
    const alias = `r${i}`;
    const node = body.data?.[alias];
    if (!node) {
      out.set(r.githubRepo, { error: `workflow files not read: ${errorsByAlias.get(alias) ?? "repository not visible to the token"}` });
      return;
    }
    const entries = node.object?.entries ?? []; // no .github/workflows folder: no workflows
    out.set(r.githubRepo, {
      files: entries
        .filter((e) => e.type === "blob" && /\.ya?ml$/.test(e.name) && typeof e.object?.text === "string")
        .map((e) => ({ name: e.name, text: e.object.text })),
    });
  });
  return out;
}

/**
 * @param {readonly string[]} repoPaths  manifest paths, used as keys into the registry
 * @param {readonly { localPath: string | null, githubRepo: string | null, branch: string }[]} registry
 * @returns {Promise<RepoResult[]>}
 */
export async function auditRemote(repoPaths, registry, exceptions, { token, fetchImpl = globalThis.fetch }) {
  const byPath = new Map(registry.filter((a) => a.localPath).map((a) => [a.localPath, a]));
  const trees = await mapWithConcurrency(repoPaths, REMOTE_CONCURRENCY, async (path) => {
    const name = basename(path);
    const app = byPath.get(path);
    if (!app || !app.githubRepo) {
      return { name, path, githubRepo: null, error: "no GitHub repo for this path in lib/roadmap/registry.ts" };
    }
    const branch = app.branch || "main";
    const tree = await fetchTree(app.githubRepo, branch, token, fetchImpl);
    return { name, path, githubRepo: app.githubRepo, branch, ...tree };
  });

  const needWorkflows = [];
  for (const t of trees) {
    if (t.error) continue;
    t.migrations = findMigrations(t.files);
    if (t.migrations.length > 0) needWorkflows.push({ githubRepo: t.githubRepo, branch: t.branch });
  }
  const texts = await fetchWorkflowTexts(needWorkflows, token, fetchImpl);

  return trees.map((t) => {
    if (t.error) return skipped(t.name, t.path, t.githubRepo, t.error);
    const exception = exceptionFor(exceptions, t.name, t.githubRepo);
    const notes = [];
    if (t.truncated) {
      if (t.migrations.length === 0 && !exception) {
        return skipped(t.name, t.path, t.githubRepo, "GitHub truncated the tree, so a missing migrations folder proves nothing; run the local check");
      }
      notes.push("GitHub truncated the tree; migration counts may be low");
    }
    let workflows = [];
    if (t.migrations.length > 0) {
      const w = texts.get(t.githubRepo);
      if (!w || "error" in w) {
        if (!exception) return skipped(t.name, t.path, t.githubRepo, w?.error ?? "workflow files not read");
      } else {
        workflows = w.files.filter((f) => isMigrateWorkflow(f.text)).map((f) => f.name).sort();
      }
    }
    return verdictFor({ name: t.name, path: t.path, githubRepo: t.githubRepo, migrations: t.migrations, workflows, exception, notes });
  });
}

// ── Report ───────────────────────────────────────────────────────────────────────────────────

export function summarize(results) {
  const counts = { ok: 0, missing: 0, none: 0, exception: 0, skipped: 0 };
  for (const r of results) counts[r.verdict]++;
  return { counts, missing: results.filter((r) => r.verdict === "missing").map((r) => r.name) };
}

/** "db/migrations (drizzle, 14)"; a kind with more than two folders (Django apps) is one entry. */
function foldersText(migrations) {
  const byKind = new Map();
  for (const m of migrations) byKind.set(m.kind, [...(byKind.get(m.kind) ?? []), m]);
  const parts = [];
  for (const [kind, list] of byKind) {
    if (list.length > 2) {
      parts.push(`${kind}: ${list.reduce((n, m) => n + m.count, 0)} files in ${list.length} folders`);
    } else {
      for (const m of list) parts.push(`${m.folder || "."} (${kind}, ${m.count})`);
    }
  }
  return parts.join(", ");
}

function detail(r) {
  if (r.verdict === "skipped" || r.verdict === "exception") return r.reason ?? "";
  if (r.verdict === "none") return r.workflows.length ? `no migration files; workflows: ${r.workflows.join(", ")}` : "no migration files";
  const folders = foldersText(r.migrations);
  return r.verdict === "ok" ? `${folders}; workflows: ${r.workflows.join(", ")}` : `${folders}; no migrate workflow`;
}

/** The human report as lines. */
export function formatReport(results, mode, { actions = false } = {}) {
  const { counts, missing } = summarize(results);
  const rule = "─".repeat(72);
  const width = Math.max(10, ...results.map((r) => r.name.length)) + 2;
  const lines = [
    "",
    `Post-deploy automation check (${mode === "remote" ? "main on GitHub" : "local checkouts"}): ${results.length} repos from docs/ecosystem-repos.json`,
    rule,
  ];
  for (const r of results) {
    lines.push(`  ${r.verdict.padEnd(10)} ${r.name.padEnd(width)} ${detail(r)}`);
    for (const n of r.notes) lines.push(`  ${"".padEnd(10)} ${"".padEnd(width)} note: ${n}`);
  }
  lines.push(rule);
  const tally = `${counts.ok} ok, ${counts.missing} missing, ${counts.none} none, ${counts.exception} exception, ${counts.skipped} skipped`;
  if (missing.length) {
    lines.push(`✖ ${missing.length} repo(s) have migrations and no migrate workflow: ${missing.join(", ")}`);
    lines.push(`  Fix: ${FIX_LINE}.`);
    lines.push(`  (${tally})`);
    if (actions) {
      for (const r of results.filter((x) => x.verdict === "missing")) {
        lines.push(`::error title=Post-deploy automation::${r.name} has ${r.migrationCount} migration file(s) and no migrate workflow. Fix: ${FIX_LINE}.`);
      }
    }
  } else {
    lines.push(`✔ No repo is missing its migrate workflow (${tally}).`);
  }
  lines.push("");
  return lines;
}

// ── CLI ──────────────────────────────────────────────────────────────────────────────────────

const USAGE = "usage: node scripts/check-post-deploy-automation.mjs [--remote] [--json] [--manifest <file>] [--exceptions <file>]";

export function parseArgs(argv) {
  const opts = { remote: false, json: false, manifest: DEFAULT_MANIFEST, exceptions: DEFAULT_EXCEPTIONS, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--remote") opts.remote = true;
    else if (a === "--json") opts.json = true;
    else if (a === "--help" || a === "-h") opts.help = true;
    else if ((a === "--manifest" || a === "--exceptions") && argv[i + 1]) opts[a.slice(2)] = resolve(argv[++i]);
    else throw new ConfigError(`unknown argument "${a}"\n${USAGE}`);
  }
  return opts;
}

/** Loads lib/roadmap/registry.ts; Node 22 needs --experimental-strip-types, so respawn with it. */
async function loadRoadmapApps() {
  try {
    return (await import("../lib/roadmap/registry.ts")).ROADMAP_APPS;
  } catch (err) {
    if (err?.code !== "ERR_UNKNOWN_FILE_EXTENSION" || process.env.__WITUS_PDA_RESPAWN) throw err;
    const r = spawnSync(
      process.execPath,
      ["--experimental-strip-types", "--no-warnings", fileURLToPath(import.meta.url), ...process.argv.slice(2)],
      { stdio: "inherit", env: { ...process.env, __WITUS_PDA_RESPAWN: "1" } },
    );
    process.exit(r.status ?? 1);
  }
}

/**
 * Runs the check and returns the exit code. Everything outside the files it reads is injectable,
 * so scripts/lib/post-deploy-automation.test.mjs drives it with fixtures and a fake fetch.
 */
export async function main(argv, deps = {}) {
  const env = deps.env ?? process.env;
  const out = deps.log ?? ((line) => console.log(line));
  const err = deps.error ?? ((line) => console.error(line));
  let opts;
  try {
    opts = parseArgs(argv);
    if (opts.help) {
      out(USAGE);
      return 0;
    }
    const repoPaths = readManifest(opts.manifest);
    const exceptions = readExceptions(opts.exceptions);
    let results;
    if (opts.remote) {
      const token = env.GITHUB_ROADMAP_TOKEN;
      if (!token) {
        throw new ConfigError(
          "--remote reads GitHub with GITHUB_ROADMAP_TOKEN, which is not set. Nothing was checked. " +
            "Run without --remote on BAM's machine, or set the token (task 132).",
        );
      }
      const registry = deps.registry ?? (await loadRoadmapApps());
      results = await auditRemote(repoPaths, registry, exceptions, { token, fetchImpl: deps.fetch ?? globalThis.fetch });
    } else {
      results = repoPaths.map((p) => auditLocalRepo(p, exceptions));
    }
    const known = new Set(results.flatMap((r) => [r.name, r.githubRepo?.split("/")[1]].filter(Boolean)));
    const unknown = [...exceptions.keys()].filter((k) => !known.has(k));
    const { counts, missing } = summarize(results);
    const exitCode = missing.length ? 1 : 0;
    if (opts.json) {
      out(JSON.stringify({ mode: opts.remote ? "remote" : "local", exitCode, counts, missing, unknownExceptions: unknown, fix: FIX_LINE, repos: results }, null, 2));
    } else {
      for (const line of formatReport(results, opts.remote ? "remote" : "local", { actions: env.GITHUB_ACTIONS === "true" })) out(line);
      for (const k of unknown) out(`⚠ docs/post-deploy-exceptions.json names "${k}", which is not in docs/ecosystem-repos.json.`);
    }
    return exitCode;
  } catch (e) {
    if (e instanceof ConfigError) {
      err(`check-post-deploy-automation: ${e.message}`);
      return 2;
    }
    throw e;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
