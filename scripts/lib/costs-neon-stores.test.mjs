// /admin/costs: one service row per Neon project (lib/costs/neon-stores.ts, called by
// lib/costs/collect.ts). Hand-made stores and projects; no network, no database.
// Why (bug 2026-11-09): 21 Neon projects showed twice, once as the Vercel store row (plan "Launch")
// and once as the Neon API row (no plan, "verify").
import { test } from "node:test";
import assert from "node:assert/strict";
import { hideSupersededNeonStoreRows, isNeonStore, pairNeonStores, storeFields } from "../../lib/costs/neon-stores.ts";

const store = (name, extra = {}) => ({ id: `store_${name}`, name, type: "postgres", product: "Neon", plan: "Launch", planId: "launch", projectCount: 1, status: "available", ...extra });
const project = (projectId, name) => ({ projectId, name });

test("isNeonStore: the Neon product by name or slug, nothing else", () => {
  assert.equal(isNeonStore({ product: "Neon" }), true);
  assert.equal(isNeonStore({ product: "neon" }), true);
  assert.equal(isNeonStore({ product: "Supabase" }), false);
  assert.equal(isNeonStore({ product: "Vercel Blob" }), false);
});

test("a collector run pairs each Neon project with its store, so each project is one row", () => {
  // The 2026-11-09 shape: two keyed projects with stores, one store no key reads ("unlinked").
  const stores = [store("invest-db"), store("vogoat-db"), store("neon-aureolin-school", { projectCount: 0 })];
  const projects = [project("proj-invest", "invest-db"), project("proj-vogoat", "vogoat-db")];
  const { storeFor, unpaired } = pairNeonStores(stores, projects);

  // Rows the collector writes: one per Neon project read, plus one per store nobody claimed.
  const rows = [...projects.map((p) => `Neon: ${p.name}`), ...unpaired.map((st) => `Neon: ${st.name}`)];
  assert.deepEqual(rows.sort(), ["Neon: invest-db", "Neon: neon-aureolin-school", "Neon: vogoat-db"]);
  assert.equal(new Set(rows).size, rows.length, "no Neon project appears twice");

  assert.equal(storeFor.get("proj-invest")?.id, "store_invest-db");
  assert.equal(storeFor.get("proj-vogoat")?.id, "store_vogoat-db");
  assert.deepEqual(unpaired.map((st) => st.name), ["neon-aureolin-school"]);
});

test("a Neon project with no store (created outside Vercel) still gets its row, with no store fields", () => {
  const { storeFor, unpaired } = pairNeonStores([], [project("proj-x", "made-in-neon")]);
  assert.equal(storeFor.size, 0);
  assert.deepEqual(unpaired, []);
});

test("a project whose read failed leaves its store unpaired, so the store still shows once", () => {
  const { storeFor, unpaired } = pairNeonStores([store("invest-db")], []);
  assert.equal(storeFor.size, 0);
  assert.deepEqual(unpaired.map((st) => st.name), ["invest-db"]);
});

test("two stores with one name: only the first pairs, the second keeps its own row", () => {
  const a = store("dup-db", { id: "store_a" });
  const b = store("dup-db", { id: "store_b" });
  const { storeFor, unpaired } = pairNeonStores([a, b], [project("p1", "dup-db")]);
  assert.equal(storeFor.get("p1")?.id, "store_a");
  assert.deepEqual(unpaired.map((st) => st.id), ["store_b"]);
});

test("storeFields: the plan, the linked project count, and whether it is installed", () => {
  assert.deepEqual(storeFields(store("a")), { plan: "Launch", usedBy: "1 project(s)", active: true });
  assert.deepEqual(storeFields(store("b", { plan: undefined, projectCount: 0, status: "uninstalled" })), { plan: null, usedBy: "unlinked", active: false });
});

test("the page hides store rows an older run wrote for a project that now has its own row", () => {
  // What the table holds before the first run of the fixed collector: both halves of each pair.
  const rows = [
    { slug: "vercel-store-invest-db", name: "Neon: invest-db", usage_source: "vercel_store" },
    { slug: "neon-proj-invest", name: "Neon: invest-db", usage_source: "neon" },
    { slug: "vercel-store-neon-aureolin-school", name: "Neon: neon-aureolin-school", usage_source: "vercel_store" },
    { slug: "vercel-store-witus-blob", name: "Vercel Blob: witus-blob", usage_source: "vercel_store" },
    { slug: "vercel", name: "Vercel (team bam-apps)", usage_source: "vercel" },
  ];
  assert.deepEqual(
    hideSupersededNeonStoreRows(rows).map((r) => r.slug),
    ["neon-proj-invest", "vercel-store-neon-aureolin-school", "vercel-store-witus-blob", "vercel"],
  );
});
