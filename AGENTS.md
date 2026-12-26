# Agent Guidelines for `bump-release-action`

This repository implements `MeilCli/bump-release-action`, a TypeScript GitHub Action running on Node 24 (`dist/index.js`) that calculates semantic version bumps, updates versioned files, pushes version branches, and publishes GitHub Releases based on `.github/bump.yml`.

## Language Policy

- **User chat**: Respond in the language the user used.
- **Repository artifacts**: Write **all** files, code comments, documentation, branch names, commit messages, pull request titles, and pull request descriptions in **English**.

## Git & Branching Rules

- The default branch is `master`. Never commit directly to `master`; always create a working branch from `master` (e.g., `feature/<topic>`, `fix/<topic>`, `change/<topic>`, `docs/<topic>`).
- Use commit prefixes matching `.github/bump.yml`:
  - `breaking: ` — breaking changes (major bump)
  - `feature: ` — new features (minor bump)
  - `change: ` — maintenance, refactoring, CI, tooling, harness updates (patch bump)
  - `fix: ` — bug fixes (patch bump)
  - `document: ` — documentation changes (patch bump)
  - `dependency: ` — dependency updates (patch bump)
- Never commit generated build artifacts (`dist/`, `lib/`, `eslint_report.json`). `CI-Master` runs `pnpm run pack` after merge and automatically opens/merges the `update/action` PR to update `dist/index.js`.
- Never use `update actions` as a PR title (reserved for the automated `CI-Master` bot PR and auto-merged by `.github/workflows/ci-base-merge.yml`).

## Toolchain & Verification

- **Runtime**: Node 24 (`action.yml` uses `node24`; `.agents/environment.json` provisions Node 24 and `pnpm`).
- **Package manager**: Use `pnpm` exclusively (`pnpm-lock.yaml`). Do not use `npm` or `yarn`.
- Run verification before committing or opening a PR (see `.agents/skills/verify-changes/SKILL.md`):
  - `pnpm run check` — runs `build`, `lint`, and `test` in sequence
  - `pnpm run build` — TypeScript compile (`tsc` -> `lib/`)
  - `pnpm run lint` — ESLint + Prettier check on `src/**/*.ts` and `__test__/**/*.test.ts`
  - `pnpm run test` — Jest ESM suite (`NODE_OPTIONS=--experimental-vm-modules jest`)
  - `pnpm run pack` — dry-check `@vercel/ncc` bundling when `src/` or dependencies change, then restore `dist/` with `git checkout -- dist/` before committing.

## Codebase Structure & Conventions

- `action.yml` — Action inputs, outputs, and `node24` entrypoint (`dist/index.js`)
- `src/main.ts` — Action orchestration entrypoint
- `src/option.ts` — Parses GitHub Action inputs from `@actions/core`
- `src/config.ts` — Parses YAML configuration (`.github/bump.yml`) and defines defaults
- `src/commit.ts` — Lists and parses git commits via `@actions/exec`
- `src/pull_request.ts` — Fetches merged PRs and commit associations via Octokit
- `src/calculate.ts` — Categorizes commits/PRs into release note sections according to `pull-request-commit` strategy (see `documents/commit-calculating-strategy.md`)
- `src/version.ts` — Semver calculation (`major` / `minor` / `patch`) and tag cleaning
- `src/file.ts` — Line-targeted version string replacement in configured files
- `src/git.ts` — Branch checkout and git push operations for base/version branches
- `src/release.ts` — Latest release lookup, release body formatting, and GitHub Release creation
- `__test__/*.test.ts` — Jest unit tests (ESM via `ts-jest`)
- **ESM imports**: This package is `"type": "module"` with `"module": "nodenext"`. Relative imports in `src/*.ts` **must** use `.js` extensions (e.g., `import { getOption } from "./option.js";`).
- **Formatting**: Follow `.prettierrc` and `eslint.config.mjs` (TypeScript: 4-space indent, 120 printWidth, semicolons, double quotes; YAML: 2-space indent, single quotes).

## Pull Requests & Release Labels

- This repository releases itself with `.github/bump.yml` (`pull-request-commit` defaults to `exclude`), so **PR titles and PR labels directly drive release notes and semver bumps**.
- Always follow `.agents/skills/create-pull-request/SKILL.md` when opening a PR and attach the appropriate label(s) (`BreakingChange`, `Feature`, `Bug`, `Maintenance`, `Documentation`, `Dependencies`, and optionally `Development` as `skip-label` with `Dependencies`).

## Skills & Agent Definitions

Use the following workspace skills and agent definitions under `.agents/`:

- **Skills** (`.agents/skills/`):
  - `verify-changes` (`.agents/skills/verify-changes/SKILL.md`) — Standard build, lint, format, test, and `ncc` pack dry-check workflow
  - `create-pull-request` (`.agents/skills/create-pull-request/SKILL.md`) — Branch, commit, `.github/bump.yml`-driven label selection, and `gh pr create` workflow
  - `update-action-spec` (`.agents/skills/update-action-spec/SKILL.md`) — Checklist for keeping `action.yml`, `src/option.ts`, `src/config.ts`, tests, and `README.md` synchronized
- **Agents** (`.agents/agents/`):
  - `verifier` (`.agents/agents/verifier.md`) — Runs build/lint/test/pack verification and reports failures concisely
  - `pr-reviewer` (`.agents/agents/pr-reviewer.md`) — Read-only pre-PR review for code rules, tests, `dist/` hygiene, English consistency, and `.github/bump.yml` label alignment
- **Hooks** (`.agents/hooks.json`):
  - Guardrails blocking direct commits/pushes to `master`, committing `dist/` or `eslint_report.json`, and creating PRs titled `update actions` or missing labels.
