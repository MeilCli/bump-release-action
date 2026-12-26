---
name: address-pr-feedback
description: >-
  Use this skill when checking CI status, diagnosing failed checks (including
  CI-PR and the asynchronous Lint Report workflow), or addressing human/bot
  review comments on an existing pull request in bump-release-action.
---

# Address PR Feedback & CI Failures

Use this workflow to inspect pull request checks and review comments, apply fixes cleanly, re-verify, and push updates to the PR branch.

## 1. Inspect PR Checks & Review Comments

1. Check out the PR's head branch (never work on `master`):
   ```bash
   gh pr checkout <number>
   ```
2. Inspect all checks and wait for asynchronous check runs to complete:
   ```bash
   gh pr checks <number>
   ```
   **Important CI detail**: `.github/workflows/ci-base-build.yml` runs `pnpm run lint:report` with `continue-on-error: true`, and `.github/workflows/report.yml` posts the **`Lint Report`** check run asynchronously after `CI-PR` finishes. Confirm **both** `CI-PR` and `Lint Report` are green.
3. Inspect failed workflow logs (if any check failed):
   ```bash
   gh run list --branch "$(git branch --show-current)" --limit 5
   gh run view <run-id> --log-failed
   ```
4. Read PR discussion comments, top-level review summaries, and inline review threads:
   ```bash
   gh pr view <number> --comments
   gh pr view <number> --json reviews --jq '.reviews[] | {state, author: .author.login, body}'
   gh api repos/MeilCli/bump-release-action/pulls/<number>/comments \
     --jq '.[] | {id, path, line, user: .user.login, body}'
   ```

## 2. Fix, Verify, and Re-Review

1. Address every failing check and actionable review comment (keep all files, comments, and commit messages in **English**).
2. Run the `verify-changes` skill (`pnpm run check`, plus `pnpm run pack` + bundle smoke checks + `git checkout -- dist/` if `packages/` or dependencies changed).
3. Run the `review-changes` skill for modified areas and resolve all `[BLOCKING]` findings.
4. Confirm `git status --short` has no modified `dist/` or leftover `eslint_report.json`.

## 3. Commit, Push, and Re-Check CI

1. Commit fixes with the matching `.github/bump.yml` prefix (e.g., `fix: ...` or `change: ...`):
   ```bash
   git commit -m "<prefix>: <concise English summary>"
   git push
   ```
   Do not force-push unless the user explicitly requested it.
2. Verify whether PR labels still match the updated diff (`gh pr view <number> --json labels`).
3. Re-check `gh pr checks <number>` until both `CI-PR` and `Lint Report` succeed, and summarize the changes made for the user.
