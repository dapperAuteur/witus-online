// /admin/tasks/deploys: which GitHub environments hold a repo's production deploys
// (lib/ops/deploy-state.mjs, read by lib/ops/deploys.ts and lib/ops/dora.ts). GitHub is mocked with
// a route table; no network.
// Why (bug 2026-11-10): the Deploys tab asked only for "Production". A repo linked to two Vercel
// projects records its deploys under "Production \u2013 <project>", so fit-t-cent-assessments read
// as having no deployments while it was live.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadProductionDeployments, productionEnvironments } from "../../lib/ops/deploy-state.mjs";

const PER_PROJECT = "Production \u2013 fit-t-cent-assessments";
const dep = (id, at, environment) => ({ id, sha: `sha${id}`, created_at: at, environment });

/** A fake githubGet: `routes` maps an environment name to its deployments (or a failure). */
function fakeGet(repo, routes) {
  const calls = [];
  const get = async (path) => {
    calls.push(path);
    const u = new URL(`https://api.github.com${path}`);
    assert.equal(u.pathname, `/repos/${repo}/deployments`);
    const env = u.searchParams.get("environment");
    const r = routes[env];
    if (r && "status" in r) return { ok: false, status: r.status, message: r.message };
    const perPage = Number(u.searchParams.get("per_page"));
    return { ok: true, data: (r ?? []).slice(0, perPage) };
  };
  return { get, calls };
}

test("productionEnvironments: plain Production and the project named after the repo", () => {
  assert.deepEqual(productionEnvironments("dapperAuteur/fit-t-cent-assessments"), ["Production", PER_PROJECT]);
  assert.deepEqual(productionEnvironments("dapperAuteur/witus-online"), ["Production", "Production \u2013 witus-online"]);
});

test("a two-project repo: its deploys are found under the per-project environment", async () => {
  // The 2026-12-14 shape of fit-t-cent-assessments: nothing under "Production".
  const repo = "dapperAuteur/fit-t-cent-assessments";
  const { get, calls } = fakeGet(repo, {
    [PER_PROJECT]: [dep(3, "2026-12-05T16:35:37Z", PER_PROJECT), dep(2, "2026-11-17T01:51:40Z", PER_PROJECT)],
  });
  const r = await loadProductionDeployments({ repo, get });
  assert.equal(r.ok, true);
  assert.deepEqual(r.data.map((d) => d.id), [3, 2]);
  // The en dash is sent encoded, and both environments are asked for.
  assert.ok(calls.some((p) => p.includes("environment=Production%20%E2%80%93%20fit-t-cent-assessments")));
  assert.ok(calls.some((p) => p.includes("environment=Production&")));
});

test("a one-project repo reads as before", async () => {
  const repo = "dapperAuteur/witus-online";
  const { get } = fakeGet(repo, { Production: [dep(9, "2026-12-14T10:00:00Z", "Production"), dep(8, "2026-12-13T10:00:00Z", "Production")] });
  const r = await loadProductionDeployments({ repo, get });
  assert.deepEqual(r.data.map((d) => d.id), [9, 8]);
});

test("old Production deploys and newer per-project ones merge newest first, capped at per_page", async () => {
  // A repo that went from one Vercel project to two keeps its old "Production" deploys.
  const repo = "dapperAuteur/fit-t-cent-assessments";
  const { get } = fakeGet(repo, {
    Production: [dep(1, "2026-10-01T00:00:00Z", "Production"), dep(0, "2026-09-01T00:00:00Z", "Production")],
    [PER_PROJECT]: [dep(3, "2026-12-05T00:00:00Z", PER_PROJECT), dep(2, "2026-11-17T00:00:00Z", PER_PROJECT)],
  });
  const r = await loadProductionDeployments({ repo, get, perPage: 3 });
  assert.deepEqual(r.data.map((d) => d.id), [3, 2, 1]);
});

test("a failed read is returned as is, so the page's permission message still applies", async () => {
  const repo = "dapperAuteur/fit-t-cent-assessments";
  const { get } = fakeGet(repo, { [PER_PROJECT]: { status: 403, message: "Resource not accessible by personal access token" } });
  const r = await loadProductionDeployments({ repo, get });
  assert.deepEqual(r, { ok: false, status: 403, message: "Resource not accessible by personal access token" });
});
