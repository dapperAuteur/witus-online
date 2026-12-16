// Unit tests for scripts/check-post-deploy-automation.mjs, the doctor that fails when an ecosystem
// repo has database migrations and no migrate workflow (Post-deploy automation rule, CLAUDE.md).
// Local mode runs on fixture folders in a temp directory; remote mode runs on a fake fetch. No
// network, no real repos.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  FIX_LINE,
  findMigrations,
  isMigrateWorkflow,
  main,
} from "../check-post-deploy-automation.mjs";

const SCRIPT = fileURLToPath(new URL("../check-post-deploy-automation.mjs", import.meta.url));

const MIGRATE_WORKFLOW = `name: Migrate production
on:
  push:
    branches: [main]
    paths: ["src/db/migrations/**"]
  workflow_dispatch:
concurrency:
  group: migrate-production
  cancel-in-progress: false
jobs:
  migrate:
    runs-on: ubuntu-latest
    steps:
      - run: pnpm db:migrate:prod
`;

// Dispatchable, and it mentions migrations, but only in comments and a paths filter: not a migrate step.
const CI_WORKFLOW = `name: CI
on:
  pull_request:
  workflow_dispatch:
  # migrations are run by hand for now (npm run db:migrate)
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - run: npm ci # then db:migrate, one day
      - run: npx drizzle-kit check
`;

let root;
let manifest;
let exceptions;

/** Writes `files` (repo-relative path -> text) under root/name. */
function repo(name, files) {
  const dir = join(root, name);
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  }
  return dir;
}

before(() => {
  root = mkdtempSync(join(tmpdir(), "witus-post-deploy-"));
  const withFlow = repo("with-flow", {
    "package.json": "{}",
    "src/db/migrations/0000_init.sql": "create table a (id int);",
    "src/db/migrations/0001_more.sql": "create table b (id int);",
    "src/db/migrations/meta/_journal.json": "{}",
    ".github/workflows/migrate-production.yml": MIGRATE_WORKFLOW,
    ".github/workflows/ci.yml": CI_WORKFLOW,
  });
  const noFlow = repo("no-flow", {
    "db/migrations/0000_init.sql": "create table a (id int);",
    "db/migrations/meta/_journal.json": "{}",
    ".github/workflows/ci.yml": CI_WORKFLOW,
    // A virtualenv's Django migrations must never count (git ignores it; the walk skips it).
    ".venv/lib/django/contrib/auth/migrations/0001_initial.py": "",
  });
  const noMigrations = repo("no-migrations", {
    "package.json": "{}",
    "scripts/migrations/post.mdx": "# a content move, not a database migration",
  });
  const mongo = repo("mongo-app", { "models/user.ts": "export {};" });
  manifest = join(root, "repos.json");
  writeFileSync(
    manifest,
    JSON.stringify({ source: withFlow, targets: [noFlow, noMigrations, mongo, join(root, "not-on-this-machine")] }),
  );
  exceptions = join(root, "exceptions.json");
  writeFileSync(
    exceptions,
    JSON.stringify({ exceptions: [{ repo: "mongo-app", reason: "MongoDB, no migration files", since: "2026-12-16" }] }),
  );
});

after(() => rmSync(root, { recursive: true, force: true }));

/** Runs main() and captures its output. */
async function run(argv, deps = {}) {
  const lines = [];
  const errors = [];
  const code = await main(argv, { env: {}, log: (l) => lines.push(l), error: (l) => errors.push(l), ...deps });
  return { code, out: lines.join("\n"), err: errors.join("\n") };
}

const verdicts = (json) => Object.fromEntries(json.repos.map((r) => [r.name, r.verdict]));

test("findMigrations: Drizzle, Supabase, numbered SQL and Django folders, with counts", () => {
  const found = findMigrations([
    "src/db/migrations/0000_a.sql",
    "src/db/migrations/0001_b.sql",
    "src/db/migrations/meta/_journal.json",
    "db/identity-migrations/0000_x.sql",
    "db/identity-migrations/meta/_journal.json",
    "supabase/migrations/20240101120000_init.sql",
    "drizzle/0000_first.sql",
    "sql/0007_patch.sql",
    "app/accounts/migrations/0001_initial.py",
    "app/accounts/migrations/__init__.py",
    "docs/notes.sql",
    "scripts/migrations/post.mdx",
  ]);
  assert.deepEqual(
    found.map((m) => `${m.kind} ${m.folder} ${m.count}`),
    [
      "django app/accounts/migrations 1",
      "drizzle db/identity-migrations 1",
      "drizzle drizzle 1",
      "sql sql 1",
      "drizzle src/db/migrations 2",
      "supabase supabase/migrations 1",
    ],
  );
  assert.deepEqual(findMigrations(["README.md", "db/schema.ts"]), []);
});

test("isMigrateWorkflow: needs workflow_dispatch and a migrate step outside comments", () => {
  assert.equal(isMigrateWorkflow(MIGRATE_WORKFLOW), true);
  assert.equal(isMigrateWorkflow(CI_WORKFLOW), false, "comments and drizzle-kit check are not a migrate step");
  assert.equal(isMigrateWorkflow(MIGRATE_WORKFLOW.replace("  workflow_dispatch:\n", "")), false, "no manual trigger");
  assert.equal(isMigrateWorkflow("on: [push, workflow_dispatch]\njobs:\n  m:\n    steps:\n      - run: uv run python manage.py migrate --database direct\n"), true);
  assert.equal(isMigrateWorkflow("on:\n  workflow_dispatch:\njobs:\n  m:\n    steps:\n      - run: bash scripts/migrate-production.sh\n"), true);
  assert.equal(isMigrateWorkflow("on:\n  workflow_dispatch:\njobs:\n  s:\n    steps:\n      - run: pnpm exec tsx scripts/seed-courses.ts\n"), true);
});

test("local mode: one verdict per repo, and exit 1 when one has migrations and no workflow", async () => {
  const { code, out } = await run(["--json", "--manifest", manifest, "--exceptions", exceptions]);
  assert.equal(code, 1);
  const json = JSON.parse(out);
  assert.deepEqual(verdicts(json), {
    "with-flow": "ok",
    "no-flow": "missing",
    "no-migrations": "none",
    "mongo-app": "exception",
    "not-on-this-machine": "skipped",
  });
  const withFlow = json.repos.find((r) => r.name === "with-flow");
  assert.deepEqual(withFlow.workflows, ["migrate-production.yml"], "ci.yml is not listed");
  assert.equal(withFlow.migrationCount, 2);
  assert.equal(json.repos.find((r) => r.name === "no-flow").migrationCount, 1, "the .venv Django migration is not counted");
  assert.deepEqual(json.missing, ["no-flow"]);
  assert.deepEqual(json.unknownExceptions, []);
  assert.equal(json.exitCode, 1);
});

test("local mode text report names the missing repo and prints the fix in one line", async () => {
  const { code, out } = await run(["--manifest", manifest, "--exceptions", exceptions]);
  assert.equal(code, 1);
  assert.match(out, /missing\s+no-flow\s+db\/migrations \(drizzle, 1\); no migrate workflow/);
  assert.match(out, /skipped\s+not-on-this-machine\s+not on this machine/);
  assert.ok(out.includes(`Fix: ${FIX_LINE}.`));
  assert.doesNotMatch(out, /::error/, "annotations only inside GitHub Actions");
  const inActions = await run(["--manifest", manifest, "--exceptions", exceptions], { env: { GITHUB_ACTIONS: "true" } });
  assert.match(inActions.out, /::error title=Post-deploy automation::no-flow has 1 migration file\(s\)/);
});

test("exit 0 when no repo is missing (an exception and a skipped repo do not fail the run)", async () => {
  const passing = join(root, "passing.json");
  writeFileSync(passing, JSON.stringify({ source: join(root, "with-flow"), targets: [join(root, "mongo-app"), join(root, "gone")] }));
  const { code, out } = await run(["--manifest", passing, "--exceptions", exceptions]);
  assert.equal(code, 0);
  assert.match(out, /No repo is missing its migrate workflow \(1 ok, 0 missing, 0 none, 1 exception, 1 skipped\)/);
});

test("the CLI process exits 1 on a missing repo and 2 on a bad argument", () => {
  const r = spawnSync(process.execPath, [SCRIPT, "--manifest", manifest, "--exceptions", exceptions], { encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /1 repo\(s\) have migrations and no migrate workflow: no-flow/);
  const bad = spawnSync(process.execPath, [SCRIPT, "--nope"], { encoding: "utf8" });
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /unknown argument "--nope"/);
});

test("a malformed exception is a config error (exit 2), not a silent pass", async () => {
  const badExceptions = join(root, "bad-exceptions.json");
  writeFileSync(badExceptions, JSON.stringify({ exceptions: [{ repo: "no-flow", reason: "", since: "soon" }] }));
  const { code, err } = await run(["--manifest", manifest, "--exceptions", badExceptions]);
  assert.equal(code, 2);
  assert.match(err, /every exception needs/);
});

// ── Remote mode ───────────────────────────────────────────────────────────────────────────────

const TOKEN = "ghp_fake_token_never_printed";
const REGISTRY = [
  { localPath: "/x/with-flow", githubRepo: "owner/with-flow", branch: "main" },
  { localPath: "/x/no-flow", githubRepo: "owner/no-flow", branch: "main" },
  { localPath: "/x/no-migrations", githubRepo: "owner/no-migrations", branch: "main" },
  { localPath: "/x/mongo-app", githubRepo: "owner/mongo-app", branch: "main" },
  { localPath: "/x/private", githubRepo: "owner/private", branch: "main" },
  { localPath: "/x/limited", githubRepo: "owner/limited", branch: "main" },
  { localPath: "/x/idea-only", githubRepo: null, branch: "main" },
];
const TREES = {
  "with-flow": ["src/db/migrations/0000_init.sql", "src/db/migrations/meta/_journal.json", ".github/workflows/migrate-production.yml", ".github/workflows/ci.yml"],
  "no-flow": ["supabase/migrations/20240101_init.sql", "supabase/migrations/20240102_more.sql", ".github/workflows/ci.yml"],
  "no-migrations": ["package.json", ".github/workflows/ci.yml"],
  "mongo-app": ["models/user.ts"],
};
const WORKFLOWS = {
  "with-flow": { "migrate-production.yml": MIGRATE_WORKFLOW, "ci.yml": CI_WORKFLOW },
  "no-flow": { "ci.yml": CI_WORKFLOW },
};

const json = (status, body, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

function fakeGitHub() {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const u = String(url);
    calls.push({ method: init.method ?? "GET", url: u, auth: init.headers?.Authorization });
    const tree = /^https:\/\/api\.github\.com\/repos\/owner\/([\w.-]+)\/git\/trees\/main\?recursive=1$/.exec(u);
    if (tree) {
      const name = tree[1];
      if (name === "private") return json(404, { message: "Not Found" });
      if (name === "limited") {
        return json(403, { message: "API rate limit exceeded" }, { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "1797000000" });
      }
      return json(200, { truncated: false, tree: TREES[name].map((path) => ({ path, type: "blob" })) });
    }
    if (u === "https://api.github.com/graphql" && init.method === "POST") {
      const query = JSON.parse(init.body).query;
      const data = {};
      for (const m of query.matchAll(/(r\d+): repository\(owner: "owner", name: "([\w.-]+)"\)/g)) {
        const files = WORKFLOWS[m[2]] ?? {};
        data[m[1]] = {
          object: { entries: Object.entries(files).map(([name, text]) => ({ name, type: "blob", object: { text } })) },
        };
      }
      return json(200, { data });
    }
    return json(500, { message: `unexpected ${u}` });
  };
  return { fetch, calls };
}

test("remote mode: verdicts from the GitHub tree, one tree request per repo, one GraphQL request", async () => {
  const remoteManifest = join(root, "remote.json");
  writeFileSync(remoteManifest, JSON.stringify({ source: "/x/with-flow", targets: REGISTRY.slice(1).map((a) => a.localPath).concat("/x/unregistered") }));
  const gh = fakeGitHub();
  const { code, out } = await run(["--remote", "--json", "--manifest", remoteManifest, "--exceptions", exceptions], {
    env: { GITHUB_ROADMAP_TOKEN: TOKEN },
    registry: REGISTRY,
    fetch: gh.fetch,
  });
  assert.equal(code, 1, "exit 1 for the missing repo only; the 404 and the rate limit fail soft");
  const result = JSON.parse(out);
  assert.deepEqual(verdicts(result), {
    "with-flow": "ok",
    "no-flow": "missing",
    "no-migrations": "none",
    "mongo-app": "exception",
    private: "skipped",
    limited: "skipped",
    "idea-only": "skipped",
    unregistered: "skipped",
  });
  const reason = (name) => result.repos.find((r) => r.name === name).reason;
  assert.match(reason("private"), /GitHub 404/);
  assert.match(reason("limited"), /rate limit reached until \d\d:\d\d UTC/);
  assert.match(reason("unregistered"), /no GitHub repo for this path in lib\/roadmap\/registry\.ts/);
  assert.equal(result.repos.find((r) => r.name === "no-flow").migrationCount, 2);

  const trees = gh.calls.filter((c) => c.url.includes("/git/trees/"));
  const graphql = gh.calls.filter((c) => c.url.endsWith("/graphql"));
  assert.equal(trees.length, 6, "one tree request per repo with a GitHub repo");
  assert.equal(new Set(trees.map((c) => c.url)).size, 6);
  assert.equal(graphql.length, 1, "workflow files for every repo with migrations in one request");
  assert.ok(gh.calls.every((c) => c.auth === `Bearer ${TOKEN}`));
  assert.ok(!out.includes(TOKEN), "the token is never printed");
});

test("remote mode without GITHUB_ROADMAP_TOKEN: exit 2, nothing fetched", async () => {
  const gh = fakeGitHub();
  const { code, err } = await run(["--remote", "--manifest", manifest], { env: {}, registry: REGISTRY, fetch: gh.fetch });
  assert.equal(code, 2);
  assert.match(err, /GITHUB_ROADMAP_TOKEN, which is not set/);
  assert.equal(gh.calls.length, 0);
});

test("remote mode: a failed GraphQL call skips the repos with migrations instead of calling them missing", async () => {
  const remoteManifest = join(root, "remote-gql.json");
  writeFileSync(remoteManifest, JSON.stringify({ source: "/x/with-flow", targets: ["/x/no-flow", "/x/no-migrations"] }));
  const gh = fakeGitHub();
  const fetch = async (url, init = {}) =>
    String(url).endsWith("/graphql") ? json(502, { message: "Bad Gateway" }) : gh.fetch(url, init);
  const { code, out } = await run(["--remote", "--json", "--manifest", remoteManifest, "--exceptions", exceptions], {
    env: { GITHUB_ROADMAP_TOKEN: TOKEN },
    registry: REGISTRY,
    fetch,
  });
  assert.equal(code, 0);
  assert.deepEqual(verdicts(JSON.parse(out)), { "with-flow": "skipped", "no-flow": "skipped", "no-migrations": "none" });
});
