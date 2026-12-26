---
name: verify-changes
description: >-
  Use this skill to verify code, configuration, or documentation changes in
  bump-release-action before committing or creating a pull request. Covers
  TypeScript build, ESLint/Prettier lint, Jest tests, hook tests, tsdown pack and
  smoke dry-check, and working-tree hygiene.
---

# Verify Changes

Run this verification workflow before committing changes or opening a pull request.

## Prerequisites

- Ensure Node 24 and `pnpm` are active (configured via `.agents/environment.json`).
- Never use `npm` or `yarn`.

## Steps

1. **Run the unified check suite** (TypeScript build, ESLint + Prettier, Jest tests, and hook tests):
   ```bash
   pnpm run check
   ```
   Or run each step individually when diagnosing failures:
   - Build: `pnpm run build`
   - Lint: `pnpm run lint`
   - Test: `pnpm run test`
   - Hook tests: `pnpm run test:hooks`

2. **Check formatting on modified non-TypeScript files** (e.g., YAML, JSON, `.mjs` hook scripts):
   ```bash
   pnpm exec prettier --check <modified-files>
   ```
   Note `.prettierrc` overrides: `.yml` files use 2-space indentation and single quotes; TypeScript/JavaScript/JSON files use 4-space indentation and double quotes.

3. **Dry-check and smoke-test the bundles when `packages/` or dependencies changed**:
   If any file under `packages/`, `package.json`, `pnpm-workspace.yaml`, or `pnpm-lock.yaml` was modified, verify `tsdown` bundling succeeds and both the Action (`dist/index.js` from `pnpm run pack`) and CLI (`packages/cli/dist/index.mjs` from `pnpm run build`) ESM bundles boot on Node 24 without module-resolution errors, then discard changes to `dist/`:
   ```bash
   pnpm run pack
   INPUT_REPOSITORY=MeilCli/bump-release-action \
     INPUT_GITHUB_TOKEN=dummy \
     INPUT_COMMIT_USER=smoke-test \
     INPUT_COMMIT_EMAIL=smoke-test@example.com \
     INPUT_CONFIG_PATH=.github/bump.yml \
     INPUT_DRY_RUN=true \
     node dist/index.js || true
   pnpm --filter @meilcli/bump-release run build
   node packages/cli/dist/index.mjs --help
   git checkout -- dist/
   ```
   On a working branch (not `master`), confirm `dist/index.js` reaches `::error::current branch(<branch>) is not base branch(master)` and `packages/cli/dist/index.mjs --help` prints CLI usage cleanly.
   **Never commit `dist/` changes** in feature/fix PRs. `CI-Master` builds and opens the `update/action` PR automatically after merge.

4. **Check working-tree hygiene**:
   ```bash
   git status --short
   ```
   Confirm:
   - `dist/` has no staged or unstaged modifications.
   - `eslint_report.json` does not exist in the working tree.
   - Only intended files are modified and all content is in English.

## Validation Criteria

- `pnpm run build` exits `0` with no TypeScript or `tsdown` CLI bundle errors.
- `pnpm run lint` exits `0` with 0 errors and 0 warnings (CI runs `lint:report` with `continue-on-error: true`, so local lint must be clean).
- `pnpm run test` exits `0` with all Jest suites passing.
- `pnpm run test:hooks` exits `0` with all hook guardrail tests passing.
- `pnpm run pack` (when applicable) exits `0`, both `dist/index.js` and `packages/cli/dist/index.mjs` smoke checks load cleanly on Node 24, and `git diff -- dist/` is empty afterward.
