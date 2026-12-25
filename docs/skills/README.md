# In-house skills

The skills this repo tracks under `.claude/skills/`. Each is a procedure Claude runs by name (`/<name>`) or on its own
when its description matches; the rule it carries out lives in CLAUDE.md or `docs/shared-rules.md`, and the skill
holds only the order and the commands. The plan is `plans/48-skills-and-agents-plan.md` (local only).

| Skill | What it does | Since |
|---|---|---|
| `status-report` | Writes and sends BAM's status report from the facts script (plan 44) | 2026-12-13 |
| `relocation-research` | Researches whether a posting's city makes business sense as a move; BAM decides | 2026-12-17 |
| `session-start` | Reconciles the queues with the site, verifies the last session's branches and deploys, answers notes | 2026-12-25 |
| `session-end` | Branches pushed, gates passed, tasks filed, queues synced, worktrees removed, hand-off written | 2026-12-25 |
| `grilling` | Stress-tests an idea in rounds of numbered decisions with recommended answers (the Challenge rule in full) | 2026-12-25 |

## Adding one

1. Write `.claude/skills/<name>/SKILL.md` with `name` (the folder name) and `description` in its frontmatter. The
   plugin skill `mattpocock-skills:writing-for-agents` is the style guide: the description's first words do the
   triggering, every step ends on a check you can see, and reference sits behind a pointer.
2. Un-ignore the folder in `.gitignore` (`!.claude/skills/<name>/`), or it never reaches `main`.
3. Add its row above.
4. `npm test` runs `scripts/lib/skills.test.mjs`, which fails when a tracked skill is missing from this table or
   from `.gitignore`, when its frontmatter name differs from its folder, when it contains an em or en dash, or when
   it names a `scripts/` file that does not exist.

## Other repos

`session-start`, `session-end` and `grilling` run in witus first. Plan 48 section 4 copies them into every repo in
`docs/ecosystem-repos.json` the way the shared rules move, once they have run here for a week.
