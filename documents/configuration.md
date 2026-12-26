# Configuration Reference

`bump-release-action` reads its configuration from the YAML file passed to the required `config_path` input (for example, `.github/bump.yml`). Every section and key is optional—omitted keys fall back to sensible defaults defined in [`src/config.ts`](../src/config.ts).

## Complete Example

```yaml
release:
  title-prefix: 'v'
  title-postfix: ''
  body-title: "What's Changed"
  body-when-empty-changes: 'This release has no changes'
  initial-version: '1.0.0'
  tag-prefix: 'v'
  tag-postfix: ''
  sort-by: 'commit_at'
  sort-direction: 'descending'
  commit-note-replacers:
    - replace-prefix: 'feature: '
      new-prefix: ''
    - replace-prefix: 'fix: '
      new-prefix: ''
  pull-request-commit: 'exclude'

branch:
  base-branch: 'master'
  version-branch-prefix: 'v'
  version-branch-postfix: ''
  create-major-version-branch: true
  create-minor-version-branch: false
  bump-version-commit-prefix: 'v'
  bump-version-commit-postfix: ''

categories:
  - title: 'Breaking Changes!'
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
  - title: 'Bug Fixes'
    labels:
      - 'Bug'
    commits:
      - 'fix:'
    changes-prefix: ':ambulance: '
  - title: 'Dependency Updates'
    labels:
      - 'Dependencies'
    skip-label: 'Development'
    commits:
      - 'dependency:'
    changes-prefix: ':green_book: '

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
  patch:
    labels:
      - 'Bug'
    commits:
      - 'fix:'

files:
  - file-path: 'package.json'
    line: 3
  - file-path: 'version.txt'
    line: 1
    start: 10
```

---

## `release`

Controls release title, tag naming, release note sorting, commit message rewriting, and pull request commit filtering.

| Key | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `title-prefix` | `string` | `""` | Prefix prepended to the release title (`<title-prefix><next_version><title-postfix>`). |
| `title-postfix` | `string` | `""` | Postfix appended to the release title. |
| `body-title` | `string` | `"What's Changed"` | Top-level `##` heading rendered when at least one categorized change exists. |
| `body-when-empty-changes` | `string` | `"This release has no changes"` | Release body used when no PRs or commits match any configured category. |
| `initial-version` | `string` | `"1.0.0"` | Version used for the first release when no existing latest GitHub Release is found. |
| `tag-prefix` | `string` | `""` | Prefix prepended to the created git tag and stripped when parsing the latest release tag. |
| `tag-postfix` | `string` | `""` | Postfix appended to the created git tag and stripped when parsing the latest release tag. |
| `sort-by` | `'commit_at' \| 'note'` | `'commit_at'` | Sort key for items inside each category section. Invalid values fall back to `'commit_at'`. |
| `sort-direction` | `'descending' \| 'ascending'` | `'descending'` | Sort order inside each category section. Invalid values fall back to `'descending'`. |
| `commit-note-replacers` | `array` | `[]` | Ordered list of prefix replacement rules applied to commit messages in release notes. |
| `pull-request-commit` | `'exclude' \| 'include' \| 'include_merge_commit_only' \| 'include_branch_commit_only'` | `'exclude'` | Controls whether merge commits and branch commits belonging to merged PRs are included alongside PR metadata. Invalid values fall back to `'exclude'`. |

### `release.commit-note-replacers[]`

Each entry rewrites a matching commit message prefix before adding it to the release notes (only affects direct/included commits, not pull request titles):

| Key | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `replace-prefix` | `string` | Yes | Exact prefix matched against the start of the commit subject (`startsWith`). |
| `new-prefix` | `string` | Yes | Replacement string (may be an empty string `''` to strip the prefix). |

> [!TIP]
> Replacers are evaluated in order and stop at the **first matching rule** (only one replacer is applied per commit). Entries missing either `replace-prefix` or `new-prefix` are ignored.

See [Commit Calculating Strategy](./commit-calculating-strategy.md) for visual diagrams of all four `pull-request-commit` modes.

---

## `branch`

Controls the required base branch, version branch synchronization, and the commit message used when updating files in `files`.

| Key | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `base-branch` | `string` | `'master'` | Branch that must be checked out when running the action; also used as the `target_commitish` for releases and the source for version branch merges. |
| `version-branch-prefix` | `string` | `""` | Prefix prepended to major/minor version branch names (e.g. `'v'` produces `v1` and `v1.2`). |
| `version-branch-postfix` | `string` | `""` | Postfix appended to major/minor version branch names (e.g. `'-stable'` produces `v1-stable`). |
| `create-major-version-branch` | `boolean` | `true` | When `true`, merges `base-branch` into `<prefix><major><postfix>` and pushes it. |
| `create-minor-version-branch` | `boolean` | `false` | When `true`, merges `base-branch` into `<prefix><major>.<minor><postfix>` and pushes it. |
| `bump-version-commit-prefix` | `string` | `""` | Prefix for the commit message pushed to `base-branch` when `files` updates occur. Avoid spaces (passed unquoted to `git commit -m`). |
| `bump-version-commit-postfix` | `string` | `""` | Postfix for the commit message pushed to `base-branch` when `files` updates occur. Avoid spaces (passed unquoted to `git commit -m`). |

See [Branching & Releases](./branching-and-releases.md) for branch synchronization details and examples.

---

## `categories`

An ordered array of release note category rules. Each item in `categories` maps matching pull requests and/or commits into a release note section.

| Key | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `title` | `string` | `'Changes'` | Section heading (`### <title>`) in the release notes. |
| `labels` | `string[]` | `[]` | Exact PR label names that match this category. |
| `skip-label` | `string` | `undefined` | Exact PR label name that causes this category to skip the PR (PRs only). |
| `commits` | `string[]` | `[]` | Commit subject prefixes (`startsWith`) that match this category. |
| `changes-prefix` | `string` | `""` | String prepended to each formatted release note entry in this category (e.g. `':gift: '`). |
| `changes-postfix` | `string` | `""` | String appended to each formatted release note entry in this category. |

### Matching & Merging Semantics

- **First-match wins**: Categories are evaluated from top to bottom. As soon as a PR or commit matches a category, it is added to that category and evaluation stops for that change.
- **Merging sections with the same `title`**: Multiple category entries can share the same `title` (for example, `'Changes'`) while using different `changes-prefix` icons (such as `:gift: `, `:hammer: `, and `:blue_book: `). All entries with the same `title` are combined under a single `### <title>` heading in the release notes, preserving the order in which each unique title first appears, and sorted together using `release.sort-by` and `release.sort-direction`.
- **Behavior of `skip-label`**: If a PR carries a category's `skip-label`, that category skips the PR and evaluation continues to any subsequent categories.
- **Unmatched changes**: Changes that do not match any category are omitted from the release notes, though they can still trigger a version bump if they match a rule under `bump`.

---

## `bump`

Defines how the action determines whether to perform a `major`, `minor`, or `patch` bump when the `bump` workflow input is not explicitly provided.

| Key | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `default` | `'major' \| 'minor' \| 'patch'` | `'patch'` | Fallback bump type when no change matches `major`, `minor`, or `patch` rules (or when there are no changes). Invalid values fall back to `'patch'`. |
| `major.labels` | `string[]` | `[]` | Exact PR label names that trigger a `major` bump. |
| `major.commits` | `string[]` | `[]` | Commit subject prefixes (`startsWith`) that trigger a `major` bump. |
| `minor.labels` | `string[]` | `[]` | Exact PR label names that trigger a `minor` bump. |
| `minor.commits` | `string[]` | `[]` | Commit subject prefixes (`startsWith`) that trigger a `minor` bump. |
| `patch.labels` | `string[]` | `[]` | Exact PR label names that trigger a `patch` bump. |
| `patch.commits` | `string[]` | `[]` | Commit subject prefixes (`startsWith`) that trigger a `patch` bump. |

Priority is strictly **`major` > `minor` > `patch` > `bump.default`**, and a valid `bump` action input (`major`, `minor`, or `patch`) overrides the automatic result. See [Versioning & File Updates](./versioning-and-files.md) for the full decision flow.

---

## `files`

An optional array of versioned file locations to update automatically before pushing version branches and creating the release.

| Key | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `file-path` | `string` | Yes | Repository-relative path to the file to update. Entries without `file-path` are skipped. |
| `line` | `number` | Yes | **1-indexed** line number containing the version string to replace. Entries without `line` are skipped. |
| `start` | `number` | No (`0`) | **0-indexed** character offset on `line` where searching for `\d+\.\d+\.\d+` begins. Useful when a single line contains multiple version strings. |

See [Versioning & File Updates](./versioning-and-files.md#updating-versioned-files) for downgrade protection, multi-line updates, and line-ending preservation details.

---

## Related Guides

- [Getting Started](./getting-started.md)
- [Commit Calculating Strategy](./commit-calculating-strategy.md)
- [Versioning & File Updates](./versioning-and-files.md)
- [Branching & Releases](./branching-and-releases.md)
- [Recipes & Troubleshooting](./recipes.md)
