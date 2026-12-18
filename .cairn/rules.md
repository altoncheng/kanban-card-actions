# Cairn rules for this project

Managed by Cairn: `new_project.py --update` replaces this file, so don't edit it here. Project-specific rules go in `AGENTS.md`, which wins on project matters. Change a shared rule in Cairn (`templates/project/rules/`) so every project gets it.

## First task: decide how this project runs

Before building anything, fill in `docs/strategy.md` with the owner: the question this round must answer, the fastest way to test it, how each round runs, and when something may move into the product. Most projects are iterative: a fast demo, then pivots. That's expected. Speed is fine; what must hold is that whatever reaches the product is safe and carries no hidden debt.

**Predictive or adaptive, chosen per part.** Plan and spec up front (predictive) where risk is high, other work depends on it, the scope is settled, or testing and changing it later is expensive: data formats, money, anything published or handed to someone else. Work in short rounds (adaptive: build, try, learn, pivot) where the scope is still moving and change is cheap: gameplay, a story's shape, a layout. Most projects mix both. Write the choice and why in `docs/strategy.md` § Approach, and revisit it at each pivot.

**Choose the tools per project.** Cairn doesn't prescribe a stack or a toolset; pick them in the strategy step, for this project's needs. What's fixed are the principles below.

## Size the work, lightest first

- **Ask or small change:** no spec. For code, a failing test, then the fix.
- **Feature:** anything that crosses a one-way door or spans more than one session needs a spec in `specs/` (copy `specs/_TEMPLATE.md`) before it's built. If you think a request needs a spec and none was asked for, say so in one line and wait.
- **Doors:** two-way doors (layout, wording, internal choices) iterate freely. One-way doors (data formats, deleting or rewriting the owner's work, security, anything others depend on) get a spec first and checks as the gate.
- **Check intent on big or fuzzy asks:** say what you think the goal is, what done looks like and what you'd leave out, and let the owner correct it.

## Fast in the scratch zone, safe in the product

- The scratch zone (see the kind section below) is for speed: no spec, no review, ugly is fine.
- **Promotion gate:** nothing moves from the scratch zone into the product without a spec and passing checks. Rewrite it; don't copy it.
- **Would it hold up as the pattern?** For anything that stays, ask whether this kind of fix, spread through the project, would bury it in debt or make it untrustworthy. Usual suspects: copied code instead of shared, a special case over the root cause, hardcoded paths, silent fallbacks, a check weakened to pass.
- **Name the debt:** a shortcut that stays goes in `docs/strategy.md` § Debt, with when it gets paid. The list should be empty when the project is called final.
- Log each pivot in `docs/strategy.md` § Pivots: what was learned, what changed.

## Checks and review

- The maker doesn't grade its own work: review in a fresh context, and for one-way doors with a second model if one is available.
- Gates are mechanical where they can be (tests, lint, CI, the secret scan). An AI saying "looks good" is not a gate.
- **Spec sync:** a change that alters a format, a decision or an invariant updates its spec in the same commit.

## Hard rules

- Never commit secrets. The pre-commit hook (`.cairn/secret_scan.py`) blocks keys, tokens and never-commit files; don't bypass it.
- Never weaken or delete a failing check to make it pass: fix the work, or flag the conflict to the owner.
- Never push to a remote; the owner pushes.
- Status and the why live in the project's vault note (`Wiki/1-Projects/<Name>/`); keep its frontmatter `status` and `next` current when either changes.

## Software: spec → tests → code

**Core principles, whatever the stack** (the stack itself is chosen per project, in the strategy step):
- Tests come before the code they check, and run automatically: once there's code, the project's own CI (`.github/workflows/ci.yml`, beside Cairn's `cairn.yml`) runs its tests, lint and type checks on every push. Pin third-party CI actions to commit SHAs; Dependabot already watches them.
- Dependencies are pinned (a lock file is committed) and added on purpose, not by habit.
- Small diffs, each readable in one sitting, each tied to a spec or a failing test.
- Errors are handled where they happen or surfaced, never swallowed; no silent fallbacks.
- Configuration and secrets stay out of the code: config in files or the environment, secrets in an ignored `.env`.
- Code is shared, not copied; fix the root cause rather than adding a special case.

1. A feature starts as a spec in `specs/`: the journey it serves, its door, and acceptance criteria as `WHEN … THE SYSTEM SHALL …`.
2. Each criterion becomes a failing test in `tests/` before implementation. Tests are the contract: don't derive them from an existing implementation.
3. Implement until they pass. **Done** means tests, lint and CI green, the spec ticked, and the owner has read the diff.
4. **Scratch zone:** `experiments/` (see `.claude/skills/prototype/SKILL.md`). `src/` (or `Sources/`) never imports from it, and CI doesn't run against it. Stale experiments get deleted.
5. **Parallel work:** one spec, one worker, one branch in its own worktree. Fan out only when specs fix the seams; if two workers would touch the same module, re-slice. Review outcomes against specs, not transcripts.
6. Before merge, run the `code-reviewer` agent (`.claude/agents/code-reviewer.md`) in a fresh context.
7. New agents or skills are made only after the same task has been done by hand twice.
