## Summary

<!-- Briefly describe what this pull request changes and why. -->

## Changes

-

## Release Impact

Select the label matching `.github/bump.yml` (attach the corresponding GitHub PR label):

- [ ] `BreakingChange` — major version bump (`Breaking Changes!`)
- [ ] `Feature` — minor version bump (`Changes`)
- [ ] `Bug` — patch version bump (`Bug Fixes`)
- [ ] `Maintenance` — patch version bump (`Changes`)
- [ ] `Documentation` — patch version bump (`Changes`)
- [ ] `Dependencies` — patch version bump (`Dependency Updates`; also attach `Development` to omit from release notes)

## Verification

- [ ] `pnpm run build`
- [ ] `pnpm run lint`
- [ ] `pnpm run test`
- [ ] Completed applicable reviews (`code-reviewer` / `doc-reviewer` / `test-reviewer`) with 0 blocking findings
- [ ] Verified `dist/` is untouched (`CI-Master` builds and updates `dist/` automatically)
