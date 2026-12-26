# `@meilcli/bump-release`

Standalone Node 24+ CLI for semantic version bumping, versioned file updates, version branches, and GitHub Releases, built on the same core engine as [`MeilCli/bump-release-action`](https://github.com/MeilCli/bump-release-action).

## Installation

### GitHub Packages

Configure `@meilcli` to resolve from GitHub Packages in your `.npmrc` (requires a GitHub token with `read:packages` scope):

```ini
@meilcli:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}
```

Then run or install with `pnpm`:

```bash
pnpm dlx @meilcli/bump-release --help
# or add as a devDependency
pnpm add -D @meilcli/bump-release
```

## Quick Start

```bash
# Validate .github/bump.yml and configured versioned files offline
bump-release validate -c .github/bump.yml

# Preview the next version in JSON
bump-release version --skip-branch-check --json

# Dry-run the full release workflow
bump-release run --dry-run

# Create or update a GitHub Release
bump-release run --release-mode upsert --draft
```

## Documentation

For full command, flag, and `.github/bump.yml` documentation, see the [CLI Guide](https://github.com/MeilCli/bump-release-action/blob/master/documents/cli.md) and [Configuration Reference](https://github.com/MeilCli/bump-release-action/blob/master/documents/configuration.md).
