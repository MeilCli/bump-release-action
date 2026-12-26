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

## When Changing Action Inputs, CLI Flags, or Outputs

1. **Action metadata**: Update `inputs` or `outputs` in `action.yml` (keep descriptions accurate and defaults explicit).
2. **Core option interface**: Update `Option` (and shared enums) in `packages/core/src/option.ts`.
3. **Action & CLI parsing**: Update `getOption()` in `packages/action/src/option.ts`, `parseCliArgs()` / `formatHelpText()` in `packages/cli/src/args.ts`, and option forwarding in `packages/cli/src/cli.ts`.
4. **Output emission**: Update `core.setOutput(...)` calls in `packages/action/src/runner.ts` if outputs changed.
5. **Tests**: Update shared test fixture builders (`packages/core/__test__/helpers/fixtures.ts`) and add unit tests covering new inputs/flags/defaults in `packages/action/__test__/option.test.ts`, `packages/cli/__test__/args.test.ts`, `packages/cli/__test__/cli.test.ts`, and `packages/core/__test__/runner.test.ts`.
6. **Documentation**: Update the inputs/outputs tables and examples in `README.md` and `documents/cli.md`.

## When Changing `bump.yml` Configuration Options

1. **Types & defaults**: Update `Config*`, `Yaml*`, default constants, and `getConfigFromYaml()` in `packages/core/src/config.ts`.
2. **Consumers**: Update all downstream modules using the config (`packages/core/src/{calculate,version,release,git,git_api,file,pull_request,commit,runner,validate}.ts`).
3. **Tests**:
   - Add the new field to the full YAML fixture and verify fallback defaults in `packages/core/__test__/config.test.ts`.
   - Add behavior tests in the relevant `packages/core/__test__/*.test.ts` file.
4. **Documentation**: Document the new YAML key, allowed values, and default in `README.md` and `documents/configuration.md` (plus strategy/branching guides if affected).
5. **Self-dogfooding**: Check whether `.github/bump.yml` or `.github/workflows/release.yml` should adopt the new option.

## When Upgrading the Node.js Runtime Version

Keep the Node.js major version synchronized across all runtime, CI, and agent environment definitions:

1. **Action runtime**: `runs.using` in `action.yml` (e.g., `node24`).
2. **Bundler & package engines**: `target: "node24"` in `packages/action/tsdown.config.ts` and `packages/cli/tsdown.config.ts`, and `engines.node` in `packages/cli/package.json`.
3. **GitHub Actions workflows**: `node-version` in `.github/workflows/ci-base-build.yml`, `.github/workflows/release.yml`, and `.github/workflows/publish-github-packages.yml`.
4. **Remote agent VM setup**: `nvm which` / `nvm install` major version in `.agents/environment.json`.
5. **Type definitions & docs**: `@types/node` in `package.json` (if needed), `AGENTS.md`, `.agents/skills/verify-changes/SKILL.md`, `.agents/agents/code-reviewer.md`, and `.agents/agents/doc-reviewer.md`.

## Validation

- Run the `verify-changes` skill (`pnpm run check`, plus `pnpm run pack` + bundle smoke checks + `git checkout -- dist/`).
- Choose the matching semver label (`Feature` for backwards-compatible additions, `BreakingChange` for removals/incompatible changes or Node runtime drops) when opening the PR.
