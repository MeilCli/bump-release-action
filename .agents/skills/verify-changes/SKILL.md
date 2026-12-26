---
name: verify-changes
description: >-
  Use this skill to verify code, configuration, or documentation changes in
  bump-release-action before committing or creating a pull request. Covers
  TypeScript build, ESLint/Prettier lint, Jest tests, ncc pack dry-check, and
  working-tree hygiene.
---

# Verify Changes

Run this verification workflow before committing changes or opening a pull request.

## Prerequisites

- Ensure Node 24 and `pnpm` are active (configured via `.agents/environment.json`).
- Never use `npm` or `yarn`.

## Steps

1. **Run the unified check suite** (TypeScript build, ESLint + Prettier, and Jest tests):
   ```bash
   pnpm run check
   ```
   Or run each step individually when diagnosing failures:
   - Build: `pnpm run build`
   - Lint: `pnpm run lint`
   - Test: `pnpm run test`

2. **Check formatting on modified non-TypeScript files** (e.g., YAML, JSON, Markdown):
   ```bash
   pnpm exec prettier --check <modified-files>
   ```
   Note `.prettierrc` overrides: `.yml` files use 2-space indentation and single quotes; TypeScript/JSON files use 4-space indentation and double quotes.

3. **Dry-check the action bundle when `src/` or dependencies changed**:
   If any file under `src/`, `package.json`, or `pnpm-lock.yaml` was modified, verify `@vercel/ncc` bundling succeeds, then discard changes to `dist/`:
   ```bash
   pnpm run pack
   git checkout -- dist/
   ```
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

- `pnpm run build` exits `0` with no TypeScript errors.
- `pnpm run lint` exits `0` with 0 errors and 0 warnings (CI runs `lint:report` with `continue-on-error: true`, so local lint must be clean).
- `pnpm run test` exits `0` with all Jest suites passing.
- `pnpm run pack` (when applicable) exits `0`, and `git diff -- dist/` is empty afterward.
