---
name: update-action-spec
description: >-
  Use this skill when adding, modifying, or removing GitHub Action
  inputs/outputs in action.yml, configuration fields in bump.yml, or upgrading
  the Node.js runtime version. Ensures runtime code, TypeScript interfaces,
  defaults, CI/environment configs, unit tests, and docs stay synchronized.
---

# Update Action Specification

Use this checklist whenever changing Action inputs/outputs, `.github/bump.yml` configuration options, or the Node.js runtime version.

## When Changing Action Inputs or Outputs

1. **Action metadata**: Update `inputs` or `outputs` in `action.yml` (keep descriptions accurate and defaults explicit).
2. **Input parsing**: Update `Option` and `getOption()` in `src/option.ts` (note relative imports in `src/` must use `.js` extensions).
3. **Output emission**: Update `core.setOutput(...)` calls in `src/runner.ts` if outputs changed.
4. **Tests**: Update shared test fixture builders (`__test__/helpers/fixtures.ts`) and add unit tests covering new inputs/defaults in `__test__/option.test.ts` and `__test__/main.test.ts`.
5. **Documentation**: Update the inputs/outputs tables and usage examples in `README.md`.

## When Changing `bump.yml` Configuration Options

1. **Types & defaults**: Update `Config*`, `Yaml*`, default constants, and `getConfigFromYaml()` in `src/config.ts`.
2. **Consumers**: Update all downstream modules using the config (`src/calculate.ts`, `src/version.ts`, `src/release.ts`, `src/git.ts`, `src/file.ts`, `src/pull_request.ts`, `src/commit.ts`).
3. **Tests**:
   - Add the new field to `testFull` and verify fallback defaults in `testEmpty` inside `__test__/config.test.ts`.
   - Add behavior tests in the relevant `__test__/*.test.ts` file.
4. **Documentation**: Document the new YAML key, allowed values, and default in `README.md` (and `documents/` if strategy diagrams are affected).
5. **Self-dogfooding**: Check whether `.github/bump.yml` or `.github/workflows/release.yml` should adopt the new option.

## When Upgrading the Node.js Runtime Version

Keep the Node.js major version synchronized across all runtime, CI, and agent environment definitions:

1. **Action runtime**: `runs.using` in `action.yml` (e.g., `node24`).
2. **GitHub Actions workflows**: `node-version` in `.github/workflows/ci-base-build.yml` and `.github/workflows/release.yml`.
3. **Remote agent VM setup**: `nvm which` / `nvm install` major version in `.agents/environment.json`.
4. **Type definitions & docs**: `@types/node` in `package.json` (if needed), `AGENTS.md`, `.agents/skills/verify-changes/SKILL.md`, `.agents/agents/code-reviewer.md`, and `.agents/agents/doc-reviewer.md`.

## Validation

- Run the `verify-changes` skill (`pnpm run check`, plus `pnpm run pack` + bundle smoke-check + `git checkout -- dist/`).
- Choose the matching semver label (`Feature` for backwards-compatible additions, `BreakingChange` for removals/incompatible changes or Node runtime drops) when opening the PR.
