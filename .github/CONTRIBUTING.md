# Contributing

Thank you for considering contributing to `MeilCli/bump-release-action`!

## How You Can Contribute

### Reporting Issues

If you encounter a bug or have a feature request or question, please open an issue using one of the prepared templates in [`.github/ISSUE_TEMPLATE`](./ISSUE_TEMPLATE).

### Submitting Pull Requests

Pull requests for bug fixes, enhancements, and documentation improvements are welcome.

1. Fork this repository and clone your fork locally.
2. Create a working branch from `master` (never commit directly to `master`).
3. Ensure **Node 24** and **`pnpm`** are installed (this repository uses `pnpm` exclusively—do not use `npm` or `yarn`).
4. *(Optional)* Open the repository in [Visual Studio Code](https://code.visualstudio.com/) and install the recommended extensions:
   - `dbaeumer.vscode-eslint` and `esbenp.prettier-vscode` for linting and formatting
   - `bierner.markdown-preview-github-styles` for previewing Markdown files
5. Install dependencies:
   ```bash
   pnpm install
   ```
6. Make your changes in English (code, comments, documentation, commit messages, and PR descriptions).
7. Run the full verification suite:
   ```bash
   pnpm run check
   ```
   This runs `pnpm run build`, `pnpm run lint`, `pnpm run test`, and `pnpm run test:hooks`.
8. Commit and push your branch:
   - Do **not** commit generated build artifacts (`dist/`, `packages/*/dist/`, `packages/*/lib/`, `lib/`, `eslint_report.json`). `CI-Master` runs `pnpm run pack` and automatically updates `dist/index.js` after merge.
   - Follow the commit prefixes defined in [`.github/bump.yml`](./bump.yml) (`breaking: `, `feature: `, `change: `, `fix: `, `document: `, `dependency: `).
9. Open a pull request against `master` following [`.github/PULL_REQUEST_TEMPLATE.md`](./PULL_REQUEST_TEMPLATE.md), and never use `update actions` as the PR title (reserved for the automated `CI-Master` PR).