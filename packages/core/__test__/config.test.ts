import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import * as Config from "../src/config.js";

const fullYaml = `
release:
  title-prefix: 'v'
  title-postfix: ' Released!'
  body-title: 'Changed'
  body-when-empty-changes: 'No changes'
  initial-version: '0.0.1'
  tag-prefix: 'v'
  tag-postfix: '-stable'
  sort-by: 'note'
  sort-direction: 'ascending'
  commit-note-replacers:
    - replace-prefix: 'feature: '
      new-prefix: 'feature '
    - replace-prefix: 'document: '
      new-prefix: ''
  pull-request-commit: 'include_merge_commit_only'
  nested-pull-request:
    mode: 'replace'
    labels:
      - 'Epic'
    branches:
      - 'epic/*'
      - 'develop'
    max-depth: 2
branch:
  base-branch: 'develop'
  version-branch-prefix: 'v'
  version-branch-postfix: '-stable'
  create-major-version-branch: false
  create-minor-version-branch: true
  bump-version-commit-prefix: 'v'
  bump-version-commit-postfix: '-stable'
  commit-strategy: 'github-api'
categories:
  - title: 'Feature'
    labels:
      - 'feature'
    skip-label: 'skip'
    commits:
      - 'feature:'
    changes-prefix: '🎁'
    changes-postfix: '😊'
bump:
  default: 'minor'
  major:
    labels:
      - 'major'
    commits:
      - 'major:'
  minor:
    labels:
      - 'minor'
    commits:
      - 'minor:'
  patch:
    labels:
      - 'patch'
    commits:
      - 'patch:'
files:
  - file-path: 'version1.txt'
    line: 1
    start: 10
  - file-path: 'version2.txt'
    line: 2
  - start: 5
`;

describe("getConfigFromYaml", () => {
    test("parses all fields from a fully populated YAML config", () => {
        const config = Config.getConfigFromYaml(fullYaml);

        expect(config).toEqual({
            release: {
                titlePrefix: "v",
                titlePostfix: " Released!",
                bodyTitle: "Changed",
                bodyWhenEmptyChanges: "No changes",
                initialVersion: "0.0.1",
                tagPrefix: "v",
                tagPostfix: "-stable",
                sortBy: "note",
                sortDirection: "ascending",
                commitNoteReplacers: [
                    { replacePrefix: "feature: ", newPrefix: "feature " },
                    { replacePrefix: "document: ", newPrefix: "" },
                ],
                pullRequestCommit: "include_merge_commit_only",
                nestedPullRequest: {
                    mode: "replace",
                    labels: ["Epic"],
                    branches: ["epic/*", "develop"],
                    maxDepth: 2,
                },
            },
            branch: {
                baseBranch: "develop",
                versionBranchPrefix: "v",
                versionBranchPostfix: "-stable",
                createMajorVersionBranch: false,
                createMinorVersionBranch: true,
                bumpVersionCommitPrefix: "v",
                bumpVersionCommitPostfix: "-stable",
                commitStrategy: "github-api",
            },
            categories: [
                {
                    title: "Feature",
                    labels: ["feature"],
                    skipLabel: "skip",
                    commits: ["feature:"],
                    changesPrefix: "🎁",
                    changesPostfix: "😊",
                },
            ],
            bump: {
                default: "minor",
                major: {
                    labels: ["major"],
                    commits: ["major:"],
                },
                minor: {
                    labels: ["minor"],
                    commits: ["minor:"],
                },
                patch: {
                    labels: ["patch"],
                    commits: ["patch:"],
                },
            },
            files: [
                { filePath: "version1.txt", line: 1, start: 10 },
                { filePath: "version2.txt", line: 2, start: undefined },
            ],
        });
    });

    test.each([
        ["empty string", ""],
        ["whitespace-only text", "   \n\t\n  "],
        ["empty YAML mapping", "{}\n"],
    ])("returns default values for %s", (_, yamlText) => {
        const config = Config.getConfigFromYaml(yamlText);

        expect(config).toEqual({
            release: {
                titlePrefix: undefined,
                titlePostfix: undefined,
                bodyTitle: Config.defaultBodyTitle,
                bodyWhenEmptyChanges: Config.defaultBodyWhenEmptyChanges,
                initialVersion: Config.defaultInitialVersion,
                tagPrefix: undefined,
                tagPostfix: undefined,
                sortBy: Config.defaultSortBy,
                sortDirection: Config.defaultSortDirection,
                commitNoteReplacers: [],
                pullRequestCommit: "exclude",
                nestedPullRequest: {
                    mode: Config.defaultNestedPullRequestMode,
                    labels: [],
                    branches: [],
                    maxDepth: Config.defaultNestedPullRequestMaxDepth,
                },
            },
            branch: {
                baseBranch: Config.defaultBaseBranch,
                versionBranchPrefix: undefined,
                versionBranchPostfix: undefined,
                createMajorVersionBranch: Config.defaultCreateMajorVersionBranch,
                createMinorVersionBranch: Config.defaultCreateMinorVersionBranch,
                bumpVersionCommitPrefix: undefined,
                bumpVersionCommitPostfix: undefined,
                commitStrategy: Config.defaultCommitStrategy,
            },
            categories: [],
            bump: {
                default: Config.defaultBump,
                major: { labels: [], commits: [] },
                minor: { labels: [], commits: [] },
                patch: { labels: [], commits: [] },
            },
            files: [],
        });
    });

    test.each([
        ["exclude", "exclude"],
        ["include", "include"],
        ["include_merge_commit_only", "include_merge_commit_only"],
        ["include_branch_commit_only", "include_branch_commit_only"],
        ["unknown_strategy", "exclude"],
    ] as const)("parses release.pull-request-commit '%s' as '%s'", (input, expected) => {
        const config = Config.getConfigFromYaml(`
release:
  pull-request-commit: '${input}'
`);

        expect(config.release.pullRequestCommit).toBe(expected);
    });

    test.each([
        ["exclude", "exclude"],
        ["replace", "replace"],
        ["include", "include"],
        ["invalid", Config.defaultNestedPullRequestMode],
    ] as const)("parses release.nested-pull-request.mode '%s' as '%s'", (input, expected) => {
        const config = Config.getConfigFromYaml(`
release:
  nested-pull-request:
    mode: '${input}'
`);

        expect(config.release.nestedPullRequest?.mode).toBe(expected);
    });

    test("sanitizes release.nested-pull-request labels, branches, and max-depth bounds", () => {
        const clamped = Config.getConfigFromYaml(`
release:
  nested-pull-request:
    mode: 'include'
    labels: ['Epic', '', 123]
    branches: ['epic/*', '']
    max-depth: 50
`);
        expect(clamped.release.nestedPullRequest).toEqual({
            mode: "include",
            labels: ["Epic"],
            branches: ["epic/*"],
            maxDepth: Config.maxNestedPullRequestDepth,
        });

        for (const badDepth of ["0", "-2", "1.5", "'abc'"]) {
            const fallback = Config.getConfigFromYaml(`
release:
  nested-pull-request:
    mode: 'replace'
    max-depth: ${badDepth}
`);
            expect(fallback.release.nestedPullRequest?.maxDepth).toBe(Config.defaultNestedPullRequestMaxDepth);
        }
    });

    test.each([
        ["git", "git"],
        ["github-api", "github-api"],
        ["unknown", Config.defaultCommitStrategy],
    ] as const)("parses branch.commit-strategy '%s' as '%s'", (input, expected) => {
        const config = Config.getConfigFromYaml(`
branch:
  commit-strategy: '${input}'
`);

        expect(config.branch.commitStrategy).toBe(expected);
    });

    test.each([
        ["commit_at", "commit_at"],
        ["note", "note"],
        ["invalid", Config.defaultSortBy],
    ] as const)("parses release.sort-by '%s' as '%s'", (input, expected) => {
        const config = Config.getConfigFromYaml(`
release:
  sort-by: '${input}'
`);

        expect(config.release.sortBy).toBe(expected);
    });

    test.each([
        ["ascending", "ascending"],
        ["descending", "descending"],
        ["invalid", Config.defaultSortDirection],
    ] as const)("parses release.sort-direction '%s' as '%s'", (input, expected) => {
        const config = Config.getConfigFromYaml(`
release:
  sort-direction: '${input}'
`);

        expect(config.release.sortDirection).toBe(expected);
    });

    test.each([
        ["major", "major"],
        ["minor", "minor"],
        ["patch", "patch"],
        ["invalid", Config.defaultBump],
    ] as const)("parses bump.default '%s' as '%s'", (input, expected) => {
        const config = Config.getConfigFromYaml(`
bump:
  default: '${input}'
`);

        expect(config.bump.default).toBe(expected);
    });

    test("skips incomplete commit-note-replacers while accepting empty new-prefix", () => {
        const config = Config.getConfigFromYaml(`
release:
  commit-note-replacers:
    - replace-prefix: 'fix: '
      new-prefix: ''
    - replace-prefix: 'only-replace: '
    - new-prefix: 'only-new: '
`);

        expect(config.release.commitNoteReplacers).toEqual([{ replacePrefix: "fix: ", newPrefix: "" }]);
    });

    test("applies default title and empty arrays when category optional fields are omitted", () => {
        const config = Config.getConfigFromYaml(`
categories:
  - labels:
      - 'changes'
  - title: 'Fixes'
    commits:
      - 'fix:'
`);

        expect(config.categories).toEqual([
            {
                title: Config.defaultCategoryTitle,
                labels: ["changes"],
                skipLabel: undefined,
                commits: [],
                changesPrefix: undefined,
                changesPostfix: undefined,
            },
            {
                title: "Fixes",
                labels: [],
                skipLabel: undefined,
                commits: ["fix:"],
                changesPrefix: undefined,
                changesPostfix: undefined,
            },
        ]);
    });

    test("skips file entries missing file-path or line and preserves start 0", () => {
        const config = Config.getConfigFromYaml(`
files:
  - file-path: 'package.json'
    line: 3
    start: 0
  - file-path: 'missing-line.txt'
  - line: 5
`);

        expect(config.files).toEqual([{ filePath: "package.json", line: 3, start: 0 }]);
    });
});

describe("getConfigFromFile", () => {
    let tempDir: string;

    beforeEach(() => {
        tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "bump-release-config-"));
    });

    afterEach(() => {
        fs.rmSync(tempDir, { recursive: true, force: true });
    });

    test("reads and parses a YAML configuration file from disk", () => {
        const filePath = path.join(tempDir, "bump.yml");
        fs.writeFileSync(filePath, `release:\n  tag-prefix: 'v'\nbranch:\n  base-branch: 'main'\n`, "utf8");

        const config = Config.getConfigFromFile(filePath);

        expect(config.release.tagPrefix).toBe("v");
        expect(config.branch.baseBranch).toBe("main");
        expect(config.bump.default).toBe(Config.defaultBump);
    });

    test("throws when the configuration file does not exist", () => {
        const missingPath = path.join(tempDir, "missing.yml");

        expect(() => Config.getConfigFromFile(missingPath)).toThrow();
    });
});
