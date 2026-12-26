# Getting Started

This guide walks you through setting up `MeilCli/bump-release-action` in your repository, testing your configuration safely with `dry_run`, and publishing your first release.

## How It Works

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/workflow-overview-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/workflow-overview-light.svg" />
    <img alt="bump-release-action execution pipeline" src="./assets/workflow-overview-light.svg" />
  </picture>
</p>

On every run, `bump-release-action` performs the following steps:

1. **Verifies the checked-out branch** matches `branch.base-branch` (or runtime `base_branch` override) and reads git commit history since the latest GitHub Release (or `target_tag`).
2. **Collects merged pull requests and commits** according to `release.pull-request-commit` (default: `exclude`) and optional `release.nested-pull-request` expansion.
3. **Calculates the next Semantic Version** from explicit `version` or `bump` overrides, matched PR labels, commit prefixes, or `bump.default`.
4. **Updates versioned files** (optional) and pushes the version-bump commit to `branch.base-branch` via local `git` or `commit-strategy: 'github-api'` (Verified commit).
5. **Synchronizes version branches** (optional) such as `v1` (major, enabled by default) and `v1.2` (minor, opt-in) via `git` or `github-api`.
6. **Publishes or updates a GitHub Release** (`create`, `update`, or `upsert`, including `target_tag` regeneration) with categorized release notes and sets the `current_version`, `next_version`, and `release` outputs.

## Prerequisites

Before adding the workflow, verify these three requirements:

1. **Full git history (`fetch-depth: 0`)**: The action runs `git log` to find commits since the latest release tag. `actions/checkout` defaults to a shallow clone (`fetch-depth: 1`), so you **must** pass `fetch-depth: 0`.
2. **Required workflow permissions**: Grant the job at least:
   - `contents: write` — required to push version commits/branches and create GitHub Releases.
   - `pull-requests: read` — required to list merged pull requests and their commits/labels.
3. **Run on `branch.base-branch`**: The workflow must run on the branch configured in `branch.base-branch` (default: `master`). If the checked-out branch differs (for example, `main` when `base-branch` is left at `master`), the action fails with an error before mutating anything.

## Step 1: Create `.github/bump.yml`

Add a configuration file (commonly `.github/bump.yml`) to define your release formatting, categories, version bump rules, and branch settings.

> [!NOTE]
> If your default branch is `main`, explicitly set `branch.base-branch: 'main'` because the default value is `'master'`.

```yaml
# .github/bump.yml
release:
  title-prefix: 'v'
  initial-version: '0.1.0'
  tag-prefix: 'v'
  commit-note-replacers:
    - replace-prefix: 'breaking: '
      new-prefix: ''
    - replace-prefix: 'feature: '
      new-prefix: ''
    - replace-prefix: 'fix: '
      new-prefix: ''
    - replace-prefix: 'change: '
      new-prefix: ''

branch:
  base-branch: 'main'
  version-branch-prefix: 'v'
  create-major-version-branch: true
  create-minor-version-branch: false

categories:
  - title: 'Breaking Changes'
    labels:
      - 'BreakingChange'
    commits:
      - 'breaking:'
    changes-prefix: ':warning: '
  - title: 'Changes'
    labels:
      - 'Feature'
    commits:
      - 'feature:'
    changes-prefix: ':gift: '
  - title: 'Changes'
    labels:
      - 'Maintenance'
    commits:
      - 'change:'
    changes-prefix: ':hammer: '
  - title: 'Bug Fixes'
    labels:
      - 'Bug'
    commits:
      - 'fix:'
    changes-prefix: ':ambulance: '

bump:
  default: 'patch'
  major:
    labels:
      - 'BreakingChange'
    commits:
      - 'breaking:'
  minor:
    labels:
      - 'Feature'
    commits:
      - 'feature:'
```

## Step 2: Add a Release Workflow

Create `.github/workflows/release.yml` using `workflow_dispatch` so you can trigger releases (and dry runs) on demand from the **Actions** tab:

```yaml
# .github/workflows/release.yml
name: Release

on:
  workflow_dispatch:
    inputs:
      bump:
        description: 'Manual bump override: major, minor, patch, or empty for auto'
        default: ''
      dry_run:
        description: 'Preview changes without pushing or publishing (true or false)'
        default: 'false'
      draft:
        description: 'Create the release as a draft (true or false)'
        default: 'false'
      pre_release:
        description: 'Mark the release as a prerelease (true or false)'
        default: 'false'

jobs:
  release:
    runs-on: ubuntu-latest
    permissions:
      contents: write
      pull-requests: read
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: MeilCli/bump-release-action@v3
        with:
          config_path: '.github/bump.yml'
          bump: ${{ github.event.inputs.bump }}
          dry_run: ${{ github.event.inputs.dry_run }}
          draft: ${{ github.event.inputs.draft }}
          pre_release: ${{ github.event.inputs.pre_release }}
```

You can pin to the moving major branch `@v3` or to an exact [release tag](https://github.com/MeilCli/bump-release-action/releases) such as `@v3.0.17` (or a full commit SHA).

## Step 3: Preview with `dry_run`

Before publishing a real release, run the workflow manually from **Actions → Release → Run workflow** with `dry_run` set to `true`.

When `dry_run: 'true'`:

- No files are written on disk; planned line diffs are printed under `--- Dry Run Change Version ---`.
- No git commits, tags, or branches are pushed.
- No GitHub Release is created; the planned `draft`, `preRelease`, `title`, `tag`, and formatted `body` are printed under `--- Dry Run Create Release ---`.
- `current_version` and `next_version` outputs are still emitted, while `release` is an empty string (`""`).

## Step 4: Understand Your First Release

If your repository does **not** have any published GitHub Release yet (or `repos.getLatestRelease` returns no latest release):

- Both `current_version` and `next_version` resolve directly to `release.initial-version` (default: `1.0.0`).
- Neither automatic bump rules nor the `bump` input increment this initial version.
- All matching changes on `base-branch` are still formatted into the initial release notes.

Once the first release exists, subsequent runs detect its tag via the GitHub Releases API, collect commits after that tag, and increment the version normally.

### Example Generated Release

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/release-preview-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/release-preview-light.svg" />
    <img alt="Example GitHub Release generated by bump-release-action" src="./assets/release-preview-light.svg" />
  </picture>
</p>

## Next Steps

- [CLI Guide](./cli.md) — Running `@meilcli/bump-release` directly in local terminals or custom CI pipelines
- [Configuration Reference](./configuration.md) — Every YAML option, type, and default in `.github/bump.yml`
- [Commit Calculating Strategy](./commit-calculating-strategy.md) — How merged PR commits are included or excluded
- [Versioning & File Updates](./versioning-and-files.md) — SemVer priority rules, tag parsing, and automated file version updates
- [Branching & Releases](./branching-and-releases.md) — Major/minor version branches, release note formatting, and Marketplace tips
- [Recipes & Troubleshooting](./recipes.md) — Production workflow templates, PATs for protected branches, GHES, and common errors
