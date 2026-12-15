// One service row per Neon project on /admin/costs. Pure (type imports only), so `npm test` covers
// it (scripts/lib/costs-neon-stores.test.mjs); lib/costs/collect.ts calls it.
//
// Why (bug 2026-11-09): every Neon project created through Vercel's marketplace was written twice,
// once from Vercel's store list (`vercel-store-<name>`, plan "Launch", used by "1 project(s)") and once
// from the Neon API (`neon-<project id>`, no plan, so the page said "verify"). 21 projects showed as
// two rows each. The Neon row wins: it is keyed on the Neon project id, which survives a rename
// (the store slug is made from the display name), and it carries the usage lines (branches, preview
// branches, compute, storage, written data). The store adds what only Vercel knows: the plan, the
// linked project count, and whether the integration is still installed.
//
// Pairing is by name: Vercel names the Neon project after the store, and on BAM's 2026-11-09
// printout every duplicate pair had the same name. A Neon store no Neon key reads (or whose read
// failed this run) keeps its own store row, so it still shows once.
import type { NeonProjectUsage } from "./neon";
import type { VercelStore } from "./vercel";

/** A Vercel marketplace store that is a Neon database (product name "Neon", or slug "neon"). */
export function isNeonStore(st: Pick<VercelStore, "product">): boolean {
  return st.product.trim().toLowerCase() === "neon";
}

/**
 * Matches each Neon project read this run to the Neon store with the same name. `storeFor` maps a
 * Neon project id to its store; `unpaired` lists the Neon stores no project claimed. A name two
 * stores share pairs with the first one only, so nothing is merged twice.
 */
export function pairNeonStores(
  neonStores: VercelStore[],
  projects: Pick<NeonProjectUsage, "projectId" | "name">[],
): { storeFor: Map<string, VercelStore>; unpaired: VercelStore[] } {
  const byName = new Map<string, VercelStore>();
  for (const st of neonStores) if (!byName.has(st.name)) byName.set(st.name, st);
  const storeFor = new Map<string, VercelStore>();
  const claimed = new Set<VercelStore>();
  for (const p of projects) {
    const st = byName.get(p.name);
    if (!st || claimed.has(st)) continue;
    storeFor.set(p.projectId, st);
    claimed.add(st);
  }
  return { storeFor, unpaired: neonStores.filter((st) => !claimed.has(st)) };
}

/** What a paired store adds to its Neon project's service row. */
export function storeFields(st: VercelStore): { plan: string | null; usedBy: string; active: boolean } {
  return {
    plan: st.plan ?? null,
    usedBy: st.projectCount ? `${st.projectCount} project(s)` : "unlinked",
    active: st.status !== "uninstalled",
  };
}

/**
 * Drops the store rows that an older collector run wrote for a Neon project that now has its own
 * `neon` row with the same name. Those rows are no longer refreshed but stay in the table, so the
 * page hides them instead of anyone deleting rows by hand.
 */
export function hideSupersededNeonStoreRows<T extends { name: string; usage_source: string }>(rows: T[]): T[] {
  const neonNames = new Set(rows.filter((r) => r.usage_source === "neon").map((r) => r.name));
  return rows.filter((r) => !(r.usage_source === "vercel_store" && neonNames.has(r.name)));
}
