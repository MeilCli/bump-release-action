# CLI Guide (`@meilcli/bump-release`)

`@meilcli/bump-release` is the standalone Node 24 CLI bundled from the same `@meilcli/bump-release-core` engine used by `MeilCli/bump-release-action`.

## Installation

### From GitHub Packages

Configure the `@meilcli` scope to resolve from GitHub Packages in `.npmrc` (requires a GitHub token with `read:packages` scope):

```ini
@meilcli:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}
```

Then run directly or install as a devDependency with `pnpm`:

```bash
pnpm dlx @meilcli/bump-release --help
# or install stable / prerelease as a devDependency
pnpm add -D @meilcli/bump-release
pnpm add -D @meilcli/bump-release@next
```

> [!NOTE]
> The CLI package targets **Node 24+** (`engines.node: ">=24"`) and ships as a single self-contained ESM bundle (`dist/index.mjs`) with zero runtime npm dependencies. Stable releases are published under the `latest` dist-tag and prereleases under `next`.

---

## Commands

```text
Usage: bump-release [command] [options]
```

| Command | Description |
| :--- | :--- |
| `run` *(default)* | Calculate next version, update configured files, push base/version branches, and create or update the GitHub Release. |
| `release` | Publish or update the GitHub Release only (automatically sets `--skip-file-update`, `--skip-git-push`, and `--skip-version-branch`). |
| `version` | Calculate `currentVersion` and `nextVersion` without modifying files, git branches, or GitHub Releases. |
| `validate` | Validate `bump.yml` syntax and configured `files` version targets completely offline (no GitHub token or repository remote required). |
| `help` | Print CLI usage and option reference. |

---

## Options

| Flag | Default | Description |
| :--- | :--- | :--- |
| `-c, --config <path>` | `.github/bump.yml` | Path to the YAML configuration file. |
| `-r, --repo <owner/repo>` | Auto-detected | Target repository (`GITHUB_REPOSITORY`, then `git remote get-url origin`). |
| `-t, --token <token>` | Auto-detected | GitHub token (`GITHUB_TOKEN`, then `GH_TOKEN`). Not needed for `validate`. |
| `--base-url <host>` | `github.com` | GitHub hostname (`GITHUB_SERVER_URL` or git origin host). |
| `--base-branch <branch>` | From `bump.yml` | Override `branch.base-branch` at runtime (useful for epic branch previews/prereleases). |
| `--commit-user <name>` | `git config user.name` | Git author name (falls back to `github-action` when unset). |
| `--commit-email <email>` | `git config user.email` | Git author email (falls back to `41898282+github-actions[bot]@users.noreply.github.com`). |
| `--bump <level>` | — | Manual bump override: `major`, `minor`, or `patch`. |
| `--release-version <ver>` | — | Explicit SemVer version to release (skips automatic bump calculation; useful with external versioning tools). |
| `--release-mode <mode>` | `create` | Release mode: `create`, `update`, or `upsert`. |
| `--target-tag <tag>` | — | Existing release tag to update or regenerate release notes for (`update` / `upsert` only; performs no git or file mutations). |
| `--dry-run` | `false` | Preview changes without mutating files, git branches, or releases. |
| `--draft` | `false` | Create or keep the GitHub Release as a draft. |
| `--pre-release` | `false` | Mark the GitHub Release as a prerelease. |
| `--expected-version <ver>` | — | Assert every configured `files` target matches this SemVer version (`validate`). |
| `--skip-branch-check` | `false` | Skip the `branch.base-branch` check and read commit history from `HEAD` (requires `--dry-run` or skipping git mutations for `run`). |
| `--skip-file-update` | `false` | Skip updating configured `files` and committing version bumps. |
| `--skip-git-push` | `false` | Skip committing/pushing `base-branch` updates and version branches. |
| `--skip-version-branch` | `false` | Skip creating or updating major/minor version branches. |
| `--skip-release` | `false` | Skip creating or updating the GitHub Release. |
| `--json` | `false` | Emit structured JSON output to `stdout` (routes informational logs to `stderr`). |
| `-h, --help` | — | Show help text. |
| `-V, --version` | — | Show CLI version. |

---

## Common Examples

### Offline Configuration & File Target Check (CI Unit Test)

```bash
bump-release validate -c .github/bump.yml --expected-version "$(node -p "require('./package.json').version")"
```

### Preview Next Version in CI Scripts

```bash
bump-release version --skip-branch-check --json
# {"currentVersion":"1.2.3","nextVersion":"1.3.0"}
```

### External Versioning Tool Integration (Release-Only Mode)

```bash
bump-release release --release-version "2.1.0" --skip-branch-check
```

### Continuous Draft Release Updates

```bash
bump-release run --release-mode upsert --draft
```

### Regenerate Release Notes for an Existing Published Tag

```bash
bump-release release --release-mode update --target-tag v1.2.0
```

### Preview an Epic Branch Before Merging

```bash
bump-release run --dry-run --base-branch epic/v2
```

---

## Related Guides

- [Configuration Reference](./configuration.md)
- [Commit Calculating Strategy](./commit-calculating-strategy.md)
- [Versioning & File Updates](./versioning-and-files.md)
- [Branching & Releases](./branching-and-releases.md)
