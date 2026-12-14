// Production deploy health from GitHub's deployments API, as one verdict per app. Pure, no
// imports, so `npm test` covers it (scripts/lib/ops.test.mjs). Fetching is lib/ops/deploys.ts.
//
// Vercel's GitHub integration records every deploy as a GitHub deployment in the "Production"
// environment (or a per-project one, see productionEnvironments) with a status (success, failure,
// error, pending, queued, in_progress, inactive). loadProductionDeployments reads them through an
// injected `get`, so it is tested without a network (scripts/lib/deploy-environments.test.mjs).
// "merged" is not "live": the 2026-10-30 witus-online deploy failed while its task said merged.

/** Most urgent first; the page sorts by this. */
export const DEPLOY_STATES = /** @type {const} */ ([
  "failed", //      the newest production deploy failed; the site runs an older one (or nothing)
  "behind", //      the live deploy is not main's head
  "error", //       GitHub could not be read for this repo
  "in-progress", // a production deploy is building
  "live", //        the live deploy is main's head
  "none", //        no production deployments on GitHub (not on Vercel, or never deployed)
]);

/** Red when failed or behind (the brief), amber while building or unreadable, green when live. */
export const DEPLOY_TONE = /** @type {const} */ ({
  failed: "red",
  behind: "red",
  error: "amber",
  "in-progress": "amber",
  live: "green",
  none: "grey",
});

/**
 * latestState: the newest Production deployment's newest status (null = no deployments).
 * latestSha: that deployment's commit. liveSha: the newest deployment whose status is success.
 * mainSha: head of main (null = unknown, so "behind" cannot be judged).
 * @param {{ latestState: string | null, latestSha: string | null, liveSha: string | null, mainSha: string | null }} input
 * @returns {{ state: typeof DEPLOY_STATES[number], tone: string }}
 */
export function classifyDeploy({ latestState, latestSha, liveSha, mainSha }) {
  /** @param {typeof DEPLOY_STATES[number]} state */
  const out = (state) => ({ state, tone: DEPLOY_TONE[state] });
  if (latestState == null || latestSha == null) return out("none");
  if (latestState === "failure" || latestState === "error") return out("failed");
  if (latestState === "pending" || latestState === "queued" || latestState === "in_progress") return out("in-progress");
  const deployed = latestState === "success" || latestState === "inactive" ? latestSha : liveSha;
  if (mainSha && deployed && deployed !== mainSha) return out("behind");
  return out("live");
}

/** Sort key: DEPLOY_STATES order. */
export function deployRank(state) {
  const i = DEPLOY_STATES.indexOf(state);
  return i === -1 ? DEPLOY_STATES.length : i;
}

/**
 * GitHub environments that hold a repo's production deploys. A repo linked to one Vercel project
 * gets "Production"; a repo linked to several gets "Production \u2013 <project>" per project (the
 * Vercel integration's naming, with an en dash; on 2026-12-14 fit-t-cent-assessments had only
 * "Production \u2013 fit-t-cent-assessments", so a read of "Production" found nothing). The project
 * read is the one named after the repo, the same rule /admin/dora uses (lib/ops/dora.ts reads
 * these names too).
 * @param {string} repo "owner/name"
 * @returns {string[]}
 */
export function productionEnvironments(repo) {
  const name = repo.split("/").pop();
  return ["Production", `Production \u2013 ${name}`];
}

/**
 * The newest `perPage` production deployments across productionEnvironments(repo), newest first:
 * one request per environment through `get` (lib/ops/deploys.ts passes githubGet). A repo that
 * moved from one Vercel project to two keeps its old "Production" deploys, so both lists are read
 * and merged instead of stopping at the first one that is not empty. Any failed read is returned
 * as is, so the caller's permission and error messages still apply.
 * @template {{ id: number, created_at: string }} D
 * @param {{ repo: string, get: (path: string) => Promise<{ ok: true, data: D[] } | { ok: false, status: number, message: string }>, perPage?: number }} input
 * @returns {Promise<{ ok: true, data: D[] } | { ok: false, status: number, message: string }>}
 */
export async function loadProductionDeployments({ repo, get, perPage = 5 }) {
  const reads = await Promise.all(
    productionEnvironments(repo).map((env) => get(`/repos/${repo}/deployments?environment=${encodeURIComponent(env)}&per_page=${perPage}`)),
  );
  const failed = reads.find((r) => !r.ok);
  if (failed) return failed;
  const all = reads.flatMap((r) => (r.ok ? r.data : []));
  all.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  return { ok: true, data: all.slice(0, perPage) };
}
