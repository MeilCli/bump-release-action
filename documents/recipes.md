# Recipes & Troubleshooting

Practical workflow patterns for real-world repositories, followed by solutions to common errors.

## Recipes

### 1. GitHub Action Repository (Manual + Scheduled Releases)

This mirrors how `MeilCli/bump-release-action` releases itself: manual on-demand releases via `workflow_dispatch` (with `bump`, `dry_run`, `draft`, and `pre_release` controls) combined with a twice-monthly schedule, Node 24, `pnpm`, and moving major version branches (`@v3`).

```yaml
# .github/workflows/release.yml
name: Release

on:
  workflow_dispatch:
    inputs:
      bump:
        description: 'Bump type: major, minor, patch, or empty for auto'
        default: ''
      dry_run:
        description: 'Dry run: true or false'
        default: 'false'
      draft:
        description: 'Draft release: true or false'
        default: 'false'
      pre_release:
        description: 'Pre-release: true or false'
        default: 'false'
  schedule:
    # Run on the 1st and 15th of every month at 09:00 UTC
    - cron: '0 9 1,15 * *'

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
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 24
      - run: pnpm install
      - run: pnpm run build
      - run: pnpm run test
      - uses: MeilCli/bump-release-action@v3
        with:
          config_path: '.github/bump.yml'
          bump: ${{ github.event.inputs.bump }}
          dry_run: ${{ github.event.inputs.dry_run }}
          draft: ${{ github.event.inputs.draft }}
          pre_release: ${{ github.event.inputs.pre_release }}
```

---

### 2. Node.js / npm Package Repository (Sync `package.json`, Tags Only)

For libraries that do not need moving version branches (`v1` / `v1.2`), disable version branch creation and sync `package.json` on `main`:

```yaml
# .github/bump.yml
release:
  title-prefix: 'v'
  tag-prefix: 'v'
  initial-version: '0.1.0'

branch:
  base-branch: 'main'
  create-major-version-branch: false
  create-minor-version-branch: false
  bump-version-commit-prefix: 'v'

categories:
  - title: 'Breaking Changes'
    labels:
      - 'BreakingChange'
  - title: 'Features'
    labels:
      - 'Feature'
  - title: 'Bug Fixes'
    labels:
      - 'Bug'

bump:
  default: 'patch'
  major:
    labels:
      - 'BreakingChange'
  minor:
    labels:
      - 'Feature'

files:
  - file-path: 'package.json'
    line: 3
```

You can chain a downstream publish step using the action's outputs:

```yaml
      - id: release
        uses: MeilCli/bump-release-action@v3
        with:
          config_path: '.github/bump.yml'
          dry_run: ${{ github.event.inputs.dry_run }}
      - name: Log next version
        run: echo "Released ${{ steps.release.outputs.current_version }} -> ${{ steps.release.outputs.next_version }}"
```

---

### 3. Protected Base Branches (Using a PAT or GitHub App Token)

When `files` is configured, `bump-release-action` pushes a version-bump commit directly to `branch.base-branch`. If your base branch has branch protection rules or rulesets that block `GITHUB_TOKEN` from pushing directly:

1. Create a fine-grained Personal Access Token (or mint a short-lived GitHub App installation token via `actions/create-github-app-token`) with **Contents: Read & Write** and **Pull requests: Read** permissions and bypass authorization for the protected branch.
2. Store it as a repository secret (e.g., `RELEASE_TOKEN`) and pass it to `github_token`:

```yaml
      - uses: MeilCli/bump-release-action@v3
        with:
          config_path: '.github/bump.yml'
          github_token: ${{ secrets.RELEASE_TOKEN }}
```

> [!NOTE]
> Commits pushed using the default `GITHUB_TOKEN` do not trigger follow-up workflows (`on: push`), whereas commits pushed with a PAT or GitHub App token **do** trigger workflows. Keep this in mind if you have CI or publish workflows triggered on pushes or releases. If your protected branch requires signed **Verified** commits, also set `branch.commit-strategy: 'github-api'` in `.github/bump.yml`.

---

### 4. GitHub Enterprise Server (`base_url`)

If your repository is hosted on GitHub Enterprise Server rather than `github.com`, specify `base_url` without a protocol prefix (`https://`):

```yaml
      - uses: MeilCli/bump-release-action@v3
        with:
          config_path: '.github/bump.yml'
          base_url: 'github.example.com'
```

`base_url` is used when resolving GitHub REST (`/api/v3`, or `api.<host>` for `.ghe.com`) and GraphQL API endpoints, constructing the authenticated git push remote URL, and generating commit links in release notes.

---

### 5. Previewing Releases Before Publishing

Always verify configuration changes with `dry_run: 'true'`:

```yaml
      - uses: MeilCli/bump-release-action@v3
        with:
          config_path: '.github/bump.yml'
          dry_run: 'true'
```

Inspect the workflow log sections `--- Dry Run Change Version ---`, `--- Dry Run Create Release ---`, and `--- Dry Run Result ---` to confirm the exact file diff, tag, release body, and calculated version before running a real release.

---

## Troubleshooting

### `current branch(<branch>) is not base branch(<base-branch>)`

**Cause:** The checked-out branch does not match `branch.base-branch` in your `.github/bump.yml` (which defaults to `master`).

**Fix:**
- If your default branch is `main`, set `branch.base-branch: 'main'` in `.github/bump.yml`.
- Make sure the release workflow is triggered from your base branch (in **Run workflow → Use workflow from**).

---

### Missing commits or incorrect release notes

**Cause:** `actions/checkout` defaults to `fetch-depth: 1`, leaving only a single commit in local git history.

**Fix:** Add `fetch-depth: 0` to `actions/checkout`:

```yaml
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
```

---

### `403 Resource not accessible by integration` or `git push` authentication failure

**Cause:** The workflow's `GITHUB_TOKEN` lacks write permission to contents or read permission to pull requests, or branch protection rules block pushes to `base-branch`.

**Fix:**
- Add explicit `permissions` to your job:
  ```yaml
  permissions:
    contents: write
    pull-requests: read
  ```
- If `base-branch` is protected and `files` is configured, see [Recipe 3: Protected Base Branches](#3-protected-base-branches-using-a-pat-or-github-app-token).

---

### `cannot find replace version, <line>:<start>` or `did not replaced version`

**Cause:** The target `line` (1-indexed) in a `files` entry is out of range or does not contain a `X.Y.Z` (or `X.Y.Z-prerelease`) version string at or after `start` (0-indexed).

**Fix:**
- Double-check the exact 1-indexed line number in the file (for example, `"version": "1.2.3"` in `package.json` is typically line `3`).
- If using `start`, verify it is a 0-indexed character position **before** the first digit of the target `X.Y.Z` version.
- Run offline validation in PR CI (`validate_only: 'true'` or `bump-release validate -c .github/bump.yml`) to catch line-number drift early, and test with `dry_run: 'true'` to inspect the planned diff before publishing.

---

### `unresolve tag: <tagName>`

**Cause:** The latest GitHub Release tag could not be parsed as a Semantic Version even after stripping `release.tag-prefix` and `release.tag-postfix`.

**Fix:** Ensure `release.tag-prefix` and `release.tag-postfix` in `.github/bump.yml` match the format of your existing release tags (for example, `tag-prefix: 'v'` for tags like `v1.2.3`, or `tag-postfix: '-stable'` for `v1.2.3-stable`).

---

### `failed merge branch`

**Cause:** A merge conflict occurred when merging `branch.base-branch` into an existing major or minor version branch (often because commits were pushed directly to the version branch).

**Fix:** Resolve the divergence between `branch.base-branch` and the version branch manually (or disable `create-major-version-branch` / `create-minor-version-branch` if you do not use version branches).

## Related Guides

- [Getting Started](./getting-started.md)
- [CLI Guide](./cli.md)
- [Configuration Reference](./configuration.md)
- [Commit Calculating Strategy](./commit-calculating-strategy.md)
- [Versioning & File Updates](./versioning-and-files.md)
- [Branching & Releases](./branching-and-releases.md)
