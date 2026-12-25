// The in-house skills under .claude/skills/ (docs/skills/README.md). A skill that is not
// un-ignored never reaches main; one whose frontmatter name differs from its folder is
// invoked by the wrong name; one that names a missing script sends a session to a dead
// command. Plan 48 section 5 asks for this check before any skill ships.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const gitignore = readFileSync(join(ROOT, ".gitignore"), "utf8");
const readme = readFileSync(join(ROOT, "docs/skills/README.md"), "utf8");

// The tracked skills are the folders .gitignore un-ignores, one `!.claude/skills/<name>/` line each.
const tracked = [...gitignore.matchAll(/^!\.claude\/skills\/([a-z0-9-]+)\/$/gm)].map((m) => m[1]);

function frontmatter(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n/);
  if (!m) return null;
  const out = {};
  for (const line of m[1].split("\n")) {
    const kv = line.match(/^([a-z_-]+):\s*(.*)$/);
    if (kv) out[kv[1]] = kv[2].trim();
  }
  return out;
}

test("at least the five in-house skills are tracked", () => {
  for (const name of ["status-report", "relocation-research", "session-start", "session-end", "grilling"]) {
    assert.ok(tracked.includes(name), `${name} is not un-ignored in .gitignore`);
  }
});

test("every skill folder on disk with a SKILL.md that the README lists is tracked", () => {
  const dir = join(ROOT, ".claude/skills");
  for (const name of readdirSync(dir)) {
    if (!existsSync(join(dir, name, "SKILL.md"))) continue;
    if (!readme.includes(`| \`${name}\` |`)) continue; // vendor skills installed by plugins are not ours
    assert.ok(tracked.includes(name), `${name} is in docs/skills/README.md but not un-ignored in .gitignore`);
  }
});

for (const name of tracked) {
  test(`skill ${name}`, () => {
    const file = join(ROOT, ".claude/skills", name, "SKILL.md");
    assert.ok(existsSync(file), `${file} is missing`);
    const text = readFileSync(file, "utf8");

    const fm = frontmatter(text);
    assert.ok(fm, "SKILL.md has no frontmatter");
    assert.equal(fm.name, name, "frontmatter name must equal the folder name");
    assert.ok(fm.description && fm.description.length > 40, "description is missing or too short to trigger");
    assert.ok(fm.description.length <= 1024, "description is longer than 1024 characters");

    assert.ok(!/[\u2013\u2014]/.test(text), "SKILL.md contains an em or en dash");

    for (const m of text.matchAll(/scripts\/[A-Za-z0-9_./-]+\.(?:mjs|js|ts|sh)/g)) {
      assert.ok(existsSync(join(ROOT, m[0])), `names ${m[0]}, which does not exist`);
    }

    assert.ok(readme.includes(`| \`${name}\` |`), "missing from the table in docs/skills/README.md");
  });
}
