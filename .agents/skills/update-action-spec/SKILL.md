---
name: update-action-spec
description: >-
  Use this skill when adding, modifying, or removing GitHub Action
  inputs/outputs in action.yml or configuration fields in bump.yml. Ensures
  runtime code, TypeScript interfaces, defaults, unit tests, and README.md stay
  synchronized.
---

# Update Action Specification

Use this checklist whenever changing Action inputs/outputs or `.github/bump.yml` configuration options.

## When Changing Action Inputs or Outputs

1. **Action metadata**: Update `inputs` or `outputs` in `action.yml` (keep descriptions accurate and defaults explicit).
2. **Input parsing**: Update `Option` and `getOption()` in `src/option.ts` (note relative imports in `src/` must use `.js` extensions).
3. **Output emission**: Update `core.setOutput(...)` calls in `src/main.ts` if outputs changed.
4. **Tests**: Update test helper factories (`createOption` in `__test__/release.test.ts`, `__test__/version.test.ts`, etc.) and add unit tests covering new inputs/defaults.
5. **Documentation**: Update the inputs/outputs tables and usage examples in `README.md`.

## When Changing `bump.yml` Configuration Options

1. **Types & defaults**: Update `Config*`, `Yaml*`, default constants, and `getConfigFromYaml()` in `src/config.ts`.
2. **Consumers**: Update all downstream modules using the config (`src/calculate.ts`, `src/version.ts`, `src/release.ts`, `src/git.ts`, `src/file.ts`, `src/pull_request.ts`, `src/commit.ts`).
3. **Tests**:
   - Add the new field to `testFull` and verify fallback defaults in `testEmpty` inside `__test__/config.test.ts`.
   - Add behavior tests in the relevant `__test__/*.test.ts` file.
4. **Documentation**: Document the new YAML key, allowed values, and default in `README.md` (and `documents/` if strategy diagrams are affected).
5. **Self-dogfooding**: Check whether `.github/bump.yml` or `.github/workflows/release.yml` should adopt the new option.

## Validation

- Run the `verify-changes` skill (`pnpm run check` + `pnpm run pack && git checkout -- dist/`).
- Choose the matching semver label (`Feature` for backwards-compatible additions, `BreakingChange` for removals/incompatible changes) when opening the PR.
