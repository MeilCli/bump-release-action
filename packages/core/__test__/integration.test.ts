import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import { calculateChanges } from "../src/calculate.js";
import { replaceVersions } from "../src/file.js";
import { createReleaseBody } from "../src/release.js";
import { validateConfigAndFiles } from "../src/validate.js";
import { calculateNextVersion } from "../src/version.js";
import { createCommit, createConfig, createOption, createPullRequest } from "./helpers/fixtures.js";

describe("core pure pipeline integration", () => {
    let tempDir: string;

    beforeEach(() => {
        tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "bump-release-integration-"));
    });

    afterEach(() => {
        fs.rmSync(tempDir, { recursive: true, force: true });
    });

    test("evaluates nested epic PRs end-to-end across calculateChanges, calculateNextVersion, and createReleaseBody", () => {
        const childBreaking = createPullRequest({
            number: 101,
            title: "Drop legacy API",
            labels: [{ name: "BreakingChange" }],
            mergedAtUnixTime: 500,
            commits: [createCommit({ sha: "c-101", unixTime: 490, message: "wip" })],
        });
        const childFeatureA = createPullRequest({
            number: 102,
            title: "Add OAuth login",
            labels: [{ name: "Feature" }],
            mergedAtUnixTime: 400,
            commits: [createCommit({ sha: "c-102", unixTime: 390, message: "wip" })],
        });
        const childFeatureB = createPullRequest({
            number: 103,
            title: "Add SSO callback",
            labels: [{ name: "Feature" }],
            mergedAtUnixTime: 400,
            commits: [createCommit({ sha: "c-103", unixTime: 395, message: "wip" })],
        });
        const epicPr = createPullRequest({
            number: 200,
            title: "Epic: Auth v2",
            labels: [{ name: "Maintenance" }],
            mergeCommitSha: "sha-epic-merge",
            headRef: "epic/auth",
            baseRef: "master",
            commits: [
                createCommit({ sha: "c-101", unixTime: 490, message: "wip" }),
                createCommit({ sha: "c-102", unixTime: 390, message: "wip" }),
                createCommit({ sha: "c-103", unixTime: 395, message: "wip" }),
            ],
            childPullRequests: [childBreaking, childFeatureA, childFeatureB],
        });
        const epicMergeCommit = createCommit({ sha: "sha-epic-merge", unixTime: 600, message: "Merge PR #200" });

        const option = createOption({ repository: "owner/repo" });
        const baseConfig = createConfig({
            release: {
                pullRequestCommit: "exclude",
                sortBy: "commit_at",
                sortDirection: "descending",
                nestedPullRequest: {
                    mode: "replace",
                    labels: [],
                    branches: ["epic/*"],
                    maxDepth: 2,
                },
            },
            bump: {
                default: "patch",
                major: { labels: ["BreakingChange"], commits: [] },
                minor: { labels: ["Feature"], commits: [] },
                patch: { labels: ["Maintenance"], commits: [] },
            },
            categories: [
                {
                    title: "Breaking Changes",
                    labels: ["BreakingChange"],
                    skipLabel: undefined,
                    commits: [],
                    changesPrefix: undefined,
                    changesPostfix: undefined,
                },
                {
                    title: "Features",
                    labels: ["Feature"],
                    skipLabel: undefined,
                    commits: [],
                    changesPrefix: undefined,
                    changesPostfix: undefined,
                },
                {
                    title: "Maintenance",
                    labels: ["Maintenance"],
                    skipLabel: undefined,
                    commits: [],
                    changesPrefix: undefined,
                    changesPostfix: undefined,
                },
            ],
        });

        // Under 'replace': Maintenance epic PR is replaced by BreakingChange + Feature children -> major bump.
        const replaceChanges = calculateChanges(baseConfig, [[epicMergeCommit, epicPr]]);
        const nextVersion = calculateNextVersion(
            option,
            baseConfig,
            { tagName: "v1.2.3", commitSha: "old" },
            replaceChanges,
        );
        const replaceBody = createReleaseBody(option, baseConfig, replaceChanges);

        expect(nextVersion).toBe("2.0.0");
        expect(replaceBody).toContain("### Breaking Changes\n- Drop legacy API ([#101]");
        expect(replaceBody).toContain("### Features\n- Add OAuth login ([#102]");
        expect(replaceBody).toContain("- Add SSO callback ([#103]");
        expect(replaceBody).not.toContain("Epic: Auth v2");
        // Stable ordering preserved for equal timestamps (400): #102 remains before #103.
        expect(replaceBody.indexOf("#102")).toBeLessThan(replaceBody.indexOf("#103"));

        // Under 'include': parent Maintenance PR is retained alongside children.
        const includeConfig = createConfig({
            ...baseConfig,
            release: {
                ...baseConfig.release,
                nestedPullRequest: { mode: "include", labels: [], branches: ["epic/*"], maxDepth: 2 },
            },
        });
        const includeChanges = calculateChanges(includeConfig, [[epicMergeCommit, epicPr]]);
        const includeBody = createReleaseBody(option, includeConfig, includeChanges);
        expect(includeBody).toContain("### Maintenance\n- Epic: Auth v2 ([#200]");
        expect(includeBody).toContain("Drop legacy API ([#101]");
    });

    test("keeps validateConfigAndFiles and replaceVersions consistent across prerelease promotion", () => {
        const pkgFile = path.join(tempDir, "package.json");
        const cfgFile = path.join(tempDir, "bump.yml");
        fs.writeFileSync(pkgFile, '{\n  "version": "2.0.0-beta.1"\n}\n', "utf8");
        fs.writeFileSync(cfgFile, `files:\n  - file-path: '${pkgFile}'\n    line: 2\n`, "utf8");

        expect(validateConfigAndFiles(cfgFile, { expectedVersion: "2.0.0-beta.1" }).valid).toBe(true);

        const changed = replaceVersions(
            createOption({ dryRun: false }),
            createConfig({ files: [{ filePath: pkgFile, line: 2, start: undefined }] }),
            "2.0.0",
        );
        expect(changed).toBe(true);
        expect(fs.readFileSync(pkgFile, "utf8")).toBe('{\n  "version": "2.0.0"\n}\n');
        expect(validateConfigAndFiles(cfgFile, { expectedVersion: "2.0.0" }).valid).toBe(true);
    });
});
