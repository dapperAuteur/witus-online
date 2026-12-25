---
name: grilling
description: Grill BAM on an idea, plan or decision until nothing is left assumed. Verdict and the case against first, then decisions in numbered rounds with a recommended answer each; facts are looked up, never asked. Use when BAM types /grill-me or asks to stress-test something, or when his suggestion changes scope, a design, a rule, a public surface, money, a schedule, other people's data or more than one repo.
---

# Grilling

The idea is a **design tree**: each decision branches into the decisions that hang off it. You walk the tree in
**rounds** until every branch is settled, and you act only after BAM confirms you share one understanding of it.
This is the full form of the Challenge rule in this repo's CLAUDE.md; that rule's order and its "reaffirmed means
decided" hold here. Adapted from Matt Pocock's `grilling` skill (mattpocock/skills, MIT License, version 1.3.1).

## Steps

1. **State the idea in BAM's words**, quoted, with the date. Search for prior work before anything else: the idea is
   usually already in a gitignored `plans/` folder (`rg -uu -il '<term>'` across this repo, then the repos in
   `docs/ecosystem-repos.json`, skipping `node_modules`, `.next`, `.git` and worktrees).
   Done when you can name the prior plan, or say what you searched and that it found nothing.

2. **Open with the verdict and the case against.** First sentence: agree, disagree, or "needs answers". Then the
   strongest objection and what it costs if BAM is wrong, then the alternative you would pick and why. No praise, no
   restating the idea as a plan.

3. **Draw the tree and sort its nodes.** List every decision and every fact the idea rests on. A fact is anything a
   file, a log, a read-only query, a vendor page or a helper can answer; look each one up now, or send a helper while
   you ask the rest. A decision is BAM's: scope, money, people, his time, his name in public, anything only he knows.
   Done when every node is marked fact or decision, and every fact is either answered with its source or running.

4. **Ask the frontier as one round.** The frontier is every decision whose prerequisites are settled; a question that
   depends on another open question waits for a later round. Format each as:

   **1. Title.** The question and its choices, in plain words.
   Recommended: the answer you would give, worded so "yes" accepts it.

   Then stop and wait. Never answer your own question and act on it.

5. **Record each answer where it lives, then recompute.** A decision goes into the plan or analysis file it belongs
   to (BAM's words, the date, `> Claude` notes beside them), and into the checklist item when it changes his queue.
   Settled answers open new branches; ask the next frontier as the next round.

6. **Close the tree.** Done when the frontier is empty, every fact is looked up, and nothing is parked as "assume for
   now". Write the shared understanding in one short section (the decisions, the facts they rest on, what happens
   first) and ask BAM to confirm it. Act on the first step only after he does.

## Ways this goes wrong

- **Passivity.** Round after round of "agreed" means the tree was too shallow or the questions too soft. Say so, and
  put the branch with the most at stake back in front of him with its cost.
- **Asking facts.** A question BAM has to look up for you is a question you should have answered in step 3.
- **Relitigating.** When BAM has heard the case and repeats his answer, it is decided; record it with the objection
  in one line and move on.
- **An app idea is scored, not only grilled.** Grilling settles the goal and the scope; the vetting rubric
  (`docs/app-idea-vetting-rubric.md`) scores the idea before any code. Hand off to it once the goal is decided.
