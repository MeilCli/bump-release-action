# Commit Calculating Strategy

Pull requests often come from external contributors or forks, and branch commits inside a pull request frequently contain work-in-progress messages or commit prefixes that do not reflect the final reviewed change.

To keep maintainers in control of Semantic Versioning and release notes, `bump-release-action` **excludes pull request commits by default** and evaluates the merged pull request itself (its title and labels) alongside any direct commits pushed to `branch.base-branch`.

You can customize this behavior with `release.pull-request-commit` in `.github/bump.yml`.

## Strategy Comparison

| Value | PR Metadata (Title & Labels) | Direct Commits on `base-branch` | PR Merge Commit | PR Branch Commits |
| :--- | :---: | :---: | :---: | :---: |
| `'exclude'` *(default)* | Included | Included | Excluded | Excluded |
| `'include'` | Included | Included | Included | Included |
| `'include_merge_commit_only'` | Included | Included | Included | Excluded |
| `'include_branch_commit_only'` | Included | Included | Excluded | Included |

> [!NOTE]
> Unrecognized values for `release.pull-request-commit` safely fall back to `'exclude'`.

---

## `exclude` (Default)

Pull request metadata is included; both the merge commit and all commits belonging to the PR branch are excluded. Direct commits on `base-branch` (`c1`, `c2`, `c5`) remain included.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/strategy-exclude-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/strategy-exclude-light.svg" />
    <img alt="pull-request-commit exclude strategy diagram" src="./assets/strategy-exclude-light.svg" />
  </picture>
</p>

**Best for:** Repositories that manage releases through pull request titles and labels (including open-source projects accepting external PRs).

```yaml
release:
  pull-request-commit: 'exclude'
```

---

## `include`

Pull request metadata, direct commits, the merge commit, **and** every branch commit inside the pull request are all included.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/strategy-include-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/strategy-include-light.svg" />
    <img alt="pull-request-commit include strategy diagram" src="./assets/strategy-include-light.svg" />
  </picture>
</p>

**Best for:** Teams that want every individual commit in git history—as well as the PR summary—to participate in version bump evaluation and release notes.

```yaml
release:
  pull-request-commit: 'include'
```

---

## `include_merge_commit_only`

Pull request metadata, direct commits, and the PR's merge commit are included, while individual commits on the PR branch (`c3`, `c4`) are excluded.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/strategy-include-merge-only-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/strategy-include-merge-only-light.svg" />
    <img alt="pull-request-commit include_merge_commit_only strategy diagram" src="./assets/strategy-include-merge-only-light.svg" />
  </picture>
</p>

**Best for:** Workflows where merge or squash commit messages carry structured commit prefixes (for example, `feature: ...` or `fix: ...`), while noisy WIP commits on feature branches should be ignored.

```yaml
release:
  pull-request-commit: 'include_merge_commit_only'
```

---

## `include_branch_commit_only`

Pull request metadata, direct commits, and individual PR branch commits (`c3`, `c4`) are included, while the synthetic merge commit (`merge`) is excluded.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/strategy-include-branch-only-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/strategy-include-branch-only-light.svg" />
    <img alt="pull-request-commit include_branch_commit_only strategy diagram" src="./assets/strategy-include-branch-only-light.svg" />
  </picture>
</p>

**Best for:** Repositories that use clean conventional commits inside feature branches and want each commit reflected in release notes without duplicating GitHub's `Merge pull request #...` commit.

```yaml
release:
  pull-request-commit: 'include_branch_commit_only'
```

---

## How Pull Requests Are Matched

To associate git history with pull requests, the action:

1. Lists commits on `branch.base-branch` using `git log`, stopping at the commit SHA of the latest GitHub Release tag (if one exists).
2. Queries closed pull requests targeting `branch.base-branch` via the GitHub REST API, filtering for merged PRs with a `merge_commit_sha`.
3. Matches each merged PR to the commit in `git log` whose SHA equals `merge_commit_sha` and collects its branch commits:
   - Uses `pulls.listCommits` (up to 250 commits across 5 pages), and automatically upgrades to local `git log <mergeSha>^1..<mergeSha>^2` when a merge commit reaches 250+ commits (lifting GitHub's 250-commit API cap so large PRs never leak branch commits).
4. Applies the configured `release.pull-request-commit` and `release.nested-pull-request` rules in [`packages/core/src/calculate.ts`](../packages/core/src/calculate.ts) to build the final list of changes passed to version calculation and release note generation.

> [!NOTE]
> Because matching uses each PR's `merge_commit_sha`, squash-merged and standard merge-commit PRs are matched cleanly. Rebase-merged PRs where GitHub sets `merge_commit_sha` to the rebased tip commit are matched on that tip commit.

---

## Nested Pull Requests (`release.nested-pull-request`)

When developing large features on long-lived `epic/*` or `develop` branches, individual feature/fix PRs target the epic branch and a single integration PR later merges `epic/*` into `branch.base-branch`.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/strategy-nested-pr-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/strategy-nested-pr-light.svg" />
    <img alt="Nested pull request expansion strategy diagram" src="./assets/strategy-nested-pr-light.svg" />
  </picture>
</p>

Enable `release.nested-pull-request` to expand those integration PRs into their merged child PRs for both SemVer bump calculation and release notes:

```yaml
release:
  nested-pull-request:
    mode: 'replace' # 'exclude' (default) | 'replace' | 'include'
    labels:
      - 'Epic'
    branches:
      - 'epic/*'
      - 'develop'
    max-depth: 2 # 1..10 (default: 1)
```

| Mode | Behavior |
| :--- | :--- |
| `'exclude'` *(default)* | Evaluates only PRs directly targeting `branch.base-branch`. |
| `'replace'` | Replaces each matching parent PR with its expanded child PRs (keeps the parent PR itself if 0 child PRs are found). |
| `'include'` | Emits both the parent PR and its expanded child PRs (deduplicated by PR number). |

Child PRs are matched against the parent PR's branch commit set (preferring local `git log <sha>^1..<sha>^2` for merge commits, with a `merged_at` window fallback bounded by the previous release commit timestamp for 250+-commit squash-merged epics). Cross-repository and deleted-fork PRs are never expanded, and visited branch/PR tracking prevents infinite recursion on back-merge cycles.

## Related Guides

- [CLI Guide](./cli.md)
- [Configuration Reference](./configuration.md)
- [Versioning & File Updates](./versioning-and-files.md)
- [Branching & Releases](./branching-and-releases.md)
