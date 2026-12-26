# Versioning & File Updates

This guide explains how `bump-release-action` resolves the current version, determines the next Semantic Version (`X.Y.Z`), and updates version strings inside files configured under `files`.

## Version Bump Resolution Flow

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/version-bump-flow-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/version-bump-flow-light.svg" />
    <img alt="Semantic version bump calculation flow" src="./assets/version-bump-flow-light.svg" />
  </picture>
</p>

### 1. Resolving the Current Version

The action calls GitHub's `repos.getLatestRelease` endpoint to locate the latest published (non-draft, non-prerelease) GitHub Release and looks up the git commit SHA referenced by `tags/<tag_name>`:

- **No latest release found**: The run is treated as an **initial release**. Both `current_version` and `next_version` return `release.initial-version` (default: `1.0.0`), without applying any bump rule or `inputs.bump` override.
- **Latest release found**: The tag name is cleaned into a normalized `X.Y.Z` SemVer string in [`cleanTagName`](../src/version.ts):
  1. If `release.tag-prefix` is configured and matches the start of the tag, it is stripped.
  2. If `release.tag-postfix` is configured and matches the end of the tag, it is stripped.
  3. The remaining string is passed to `semver.clean()`. If that returns `null`, a loose fallback extracts digits and dots (`v1` → `1.0.0`, `v1.2` → `1.2.0`, `1.2.3` → `1.2.3`).
  4. If the tag still cannot be resolved, the action fails with `unresolve tag: <tagName>`.

### 2. Determining the Next Version

For non-initial releases, the action evaluates all collected changes (filtered by `release.pull-request-commit`):

- **Pull requests** are matched by **exact label name** against `bump.major.labels`, `bump.minor.labels`, and `bump.patch.labels`.
- **Commits** are matched by **message subject prefix** (`startsWith`) against `bump.major.commits`, `bump.minor.commits`, and `bump.patch.commits`.

Priority order is strictly:

1. **`major`** (`X+1.0.0`) — highest priority; stops scanning as soon as a major match is found.
2. **`minor`** (`X.Y+1.0`) — takes precedence over `patch` and `bump.default`.
3. **`patch`** (`X.Y.Z+1`) — takes precedence over `bump.default` (for example, even if `bump.default` is `'minor'`, a matched `patch` rule yields `patch`).
4. **`bump.default`** — fallback when no change matches any `major`, `minor`, or `patch` rule (default: `'patch'`).

> [!IMPORTANT]
> **Manual override (`inputs.bump`)**: If the workflow passes `bump: 'major'`, `bump: 'minor'`, or `bump: 'patch'` (lowercase exact match), it overrides the automatic bump calculation for non-initial releases. Any other value (such as `''` or `'MAJOR'`) is ignored and falls back to automatic detection.

> [!NOTE]
> Version calculation and release note categorization are independent: a PR or commit that does not match any entry under `categories` still affects the next version if it matches a rule under `bump`.

---

## Updating Versioned Files

When `files` is configured in `.github/bump.yml`, the action updates matching version strings before pushing version branches and creating the GitHub Release.

### Configuration Syntax

```yaml
branch:
  bump-version-commit-prefix: 'v'
  bump-version-commit-postfix: ''

files:
  - file-path: 'package.json'
    line: 3
  - file-path: 'README.md'
    line: 42
    start: 28
```

| Field | Required | Indexing | Description |
| :--- | :---: | :---: | :--- |
| `file-path` | Yes | — | Path to the file relative to the repository root. |
| `line` | Yes | **1-indexed** | Line number in the file where the version string lives (line `1` is the first line). |
| `start` | No | **0-indexed** | Column offset on `line` at which to start searching for `\d+\.\d+\.\d+` (defaults to `0`). |

### How Replacement Works

For each configured entry, [`replaceVersion`](../src/file.ts) performs the following steps:

1. Locates the exact 1-indexed `line` while preserving existing line endings (`LF`, `CRLF`, or `CR`).
2. Slices the line starting at `start` (default `0`) and searches for the first match of `/\d+\.\d+\.\d+/`.
3. **Downgrade & no-op guard**: Compares `next_version` against the matched version using `semver.lte(nextVersion, matchedVersion)`.
   - If `next_version <= matchedVersion`, the line is left **unchanged** (no downgrade, no redundant edit).
   - If `next_version > matchedVersion`, only the matched `X.Y.Z` substring is replaced with `next_version`.
4. If the target `line` does not exist in the file or no `\d+\.\d+\.\d+` pattern is found at or after `start`, the action throws an error and aborts before committing or publishing.

### Updating Multiple Locations in the Same File

You can reference the same `file-path` multiple times to update different lines—or even multiple versions on the same line using `start`:

```yaml
# Example file (version.txt):
#   min=1.0.0 current=1.2.3
#   01234567890123456789...
#             ^ index 10 starts after "min=1.0.0 "
files:
  - file-path: 'version.txt'
    line: 1
    start: 10
  - file-path: 'version.txt'
    line: 5
```

Because `start: 10` skips past `min=1.0.0`, only `current=1.2.3` is replaced with `next_version`.

### Base Branch Commit & Push Behavior

- If at least one configured file actually changed on disk (and `dry_run` is `false`), the action configures local git `user.name` / `user.email` from `commit_user` and `commit_email`, runs `git pull origin <base-branch>` with `pull.ff only`, stages every configured `file-path`, commits with message `<bump-version-commit-prefix><next_version><bump-version-commit-postfix>` (avoid spaces in prefix/postfix because the message is passed unquoted to `git commit -m`), and pushes to `branch.base-branch`.
- If all configured files already contain a version equal to or higher than `next_version`, **no commit is created or pushed** to `branch.base-branch`.
- When `dry_run: 'true'`, files on disk are never modified; planned before/after line diffs are logged to the workflow console instead.

## Related Guides

- [Configuration Reference](./configuration.md)
- [Commit Calculating Strategy](./commit-calculating-strategy.md)
- [Branching & Releases](./branching-and-releases.md)
- [Recipes & Troubleshooting](./recipes.md)
