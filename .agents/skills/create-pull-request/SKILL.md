---
name: create-pull-request
description: >-
  Use this skill when preparing commits, pushing a branch, or opening a GitHub
  pull request in bump-release-action. Enforces branching from master, English
  commit/PR conventions, and PR label assignment required by .github/bump.yml.
---

# Create Pull Request

This repository uses itself (`MeilCli/bump-release-action`) with `.github/bump.yml` to calculate semantic version bumps and generate release notes. Because `release.pull-request-commit` uses the default (`exclude`), **merged PR titles and PR labels directly determine the release version and changelog**.

## 1. Pre-Flight Checks

1. Confirm you are **not** on `master`:
   ```bash
   git branch --show-current
   ```
   If on `master`, create a new branch first: `<type>/<short-kebab-description>` (e.g., `feature/add-foo`, `fix/parse-tag`, `change/update-harness`, `docs/clarify-config`).
2. Run the `verify-changes` skill (`pnpm run check`, plus `pnpm run pack && git checkout -- dist/` if `packages/` or dependencies changed).
3. Run the `review-changes` skill to complete applicable code, documentation, and test code reviews with 0 `[BLOCKING]` findings, followed by the `pr-reviewer` gate.
4. Verify `git status` shows no modifications in `dist/` and no leftover `eslint_report.json`.
5. Confirm all modified files, comments, commit messages, and PR text are written in **English**.

## 2. Commit Message Convention

Prefix commits according to `release.commit-note-replacers` in `.github/bump.yml`:

| Prefix | Usage |
| :--- | :--- |
| `breaking: ` | Breaking changes |
| `feature: ` | New features or enhancements |
| `change: ` | Maintenance, refactoring, CI, tooling, agent harness |
| `fix: ` | Bug fixes |
| `document: ` | Documentation updates |
| `dependency: ` | Dependency updates |

Example: `change: add agent harness configuration`

## 3. Select PR Label(s) from `.github/bump.yml`

Every PR **must** have at least one release-category label from `.github/bump.yml` (and `.github/labels.yml`):

| Change Type | Required PR Label | Version Bump | Release Note Section | Notes |
| :--- | :--- | :--- | :--- | :--- |
| Breaking change | `BreakingChange` | **major** | `Breaking Changes!` (`:warning:`) | Incompatible behavior/config/API change |
| New feature | `Feature` | **minor** | `Changes` (`:gift:`) | Backwards-compatible functionality |
| Bug fix | `Bug` | **patch** (default) | `Bug Fixes` (`:ambulance:`) | Fixes broken behavior |
| Maintenance / tooling / refactor / harness | `Maintenance` | **patch** (default) | `Changes` (`:hammer:`) | Non-user-facing or operational improvements |
| Documentation | `Documentation` | **patch** (default) | `Changes` (`:blue_book:`) | `README.md`, `documents/`, docs updates |
| Dependency update | `Dependencies` | **patch** (default) | `Dependency Updates` (`:green_book:`) | Add `Development` too if a dev-only dependency update should be skipped from release notes (`skip-label: 'Development'`) |

### Reserved Labels (Do Not Use for Normal PRs)

- `Action` — Reserved exclusively for automated `CI-Master` `dist/` update PRs (`update/action`).
- `Question` — Used for Issues only.
- `GitHubAction` — Used by Dependabot for GitHub Actions updates.

## 4. PR Title & Body Rules

- **Title**: Write a clear, concise English title **without** a commit prefix (e.g., `Add agent harness configuration`, `Fix version parsing for prerelease tags`). The PR title appears verbatim in GitHub Release notes.
- **Forbidden title**: **Never** use `update actions`. `.github/workflows/ci-base-merge.yml` automatically merges PRs titled `update actions` when authored by `MeilCli`.
- **Body**: Follow `.github/PULL_REQUEST_TEMPLATE.md` (Summary, Changes, Release Impact, Verification).

## 5. Push & Create the PR

1. Push the branch:
   ```bash
   git push -u origin "$(git branch --show-current)"
   ```
2. Create the PR targeting `master` with the selected `--label`:
   ```bash
   gh pr create \
     --base master \
     --head "$(git branch --show-current)" \
     --title "<Concise English PR title>" \
     --label "<Label>" \
     --body "$(cat <<'EOF'
   ## Summary
   - <What changed and why>

   ## Release Impact
   - Label: `<Label>` (`major` / `minor` / `patch`)

   ## Verification
   - [x] `pnpm run build`
   - [x] `pnpm run lint`
   - [x] `pnpm run test`
   - [x] Completed applicable reviews (`code-reviewer` / `doc-reviewer` / `test-reviewer`) with 0 blocking findings
   - [x] Confirmed `dist/` is untouched
   EOF
   )"
   ```

## 6. Post-Creation Verification

Verify the PR metadata, labels, and base branch:
```bash
gh pr view --json number,url,title,baseRefName,headRefName,labels
```
Confirm the expected label(s) from `.github/bump.yml` are attached and the target branch is `master`.
