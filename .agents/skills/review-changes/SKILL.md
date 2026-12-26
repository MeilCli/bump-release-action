---
name: review-changes
description: >-
  Use this skill to run structured code, documentation, and test code review
  steps on local branch changes or an existing GitHub pull request in
  bump-release-action before committing or opening/merging a PR.
---

# Review Changes

Run specialized read-only review agents based on what changed, resolve all `[BLOCKING]` findings, and re-verify before opening or merging a pull request.

## Prerequisites

- For local branch changes, run the `verify-changes` skill (`pnpm run check`) **first** so reviewers focus on logic, docs, and test quality rather than compiler or lint errors.

## 1. Collect the Target Diff

Choose the mode matching the request:

- **Local branch mode (default, pre-PR)**:
  ```bash
  git fetch origin master
  git diff --name-only origin/master...HEAD
  git status --short
  ```
  Include both committed branch changes (`origin/master...HEAD`) and any uncommitted working-tree changes.

- **Pull request mode (reviewing an existing PR by number)**:
  ```bash
  gh pr view <number> --json number,title,body,baseRefName,headRefName,labels,files
  gh pr diff <number>
  ```

## 2. Route Changed Files to Specialist Reviewers

Inspect the changed file list and select every applicable reviewer:

| Changed File Patterns | Reviewer Agent |
| :--- | :--- |
| `packages/*/src/**`, `packages/*/tsdown.config.ts`, `action.yml`, `package.json`, `packages/*/package.json`, `.github/workflows/**`, `.agents/hooks/**` | `code-reviewer` (`.agents/agents/code-reviewer.md`) |
| `packages/*/src/**`, `packages/*/__test__/**`, `action.yml`, `.agents/hooks/**` | `test-reviewer` (`.agents/agents/test-reviewer.md`) |
| `*.md`, `documents/**`, `.github/**/*.md`, `.github/bump.yml`, `.github/labels.yml`, `.agents/**`, `action.yml`, `package.json`, `packages/*/src/option.ts`, `packages/core/src/config.ts`, `packages/cli/src/args.ts` | `doc-reviewer` (`.agents/agents/doc-reviewer.md`) |

Before opening a PR, also run `pr-reviewer` (`.agents/agents/pr-reviewer.md`) as the final Git, label (`.github/bump.yml`), and hygiene gate.

## 3. Execute Reviews in Parallel

- Invoke all selected read-only specialist reviewers concurrently (via subagents or distinct review passes strictly following each `.agents/agents/<name>.md` checklist).
- Provide each reviewer with:
  - The list of changed files and the relevant diff (`git diff origin/master...HEAD` plus uncommitted working-tree diffs and untracked files in local branch mode, or `gh pr diff <number>` in PR mode).
  - Read-only instructions to inspect surrounding files (e.g., `action.yml`, `packages/core/src/config.ts`, `README.md`, `packages/*/__test__/*.test.ts`) whenever checking synchronization or coverage.
- Require every reviewer to return structured findings tagged `[BLOCKING]`, `[SUGGESTION]`, or `[NIT]` with `file:line`, concrete impact, minimal fix, and an explicit `Verdict: APPROVE` or `Verdict: REQUEST_CHANGES`.

## 4. Resolve & Re-Verify Loop

1. Consolidate all findings across reviewers (deduplicating overlaps).
2. Fix every `[BLOCKING]` finding (and any high-value `[SUGGESTION]`).
3. If any file was modified while addressing review feedback:
   - Re-run `verify-changes` (`pnpm run check`, plus `pnpm run pack && git checkout -- dist/` if `packages/` or dependencies changed).
   - Re-run the affected specialist reviewer(s) on the updated diff until every applicable reviewer returns `Verdict: APPROVE`.
4. Proceed to `create-pull-request` (or post/summarize the PR review when in PR mode).
