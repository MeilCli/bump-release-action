import { beforeEach, describe, expect, jest, test } from "@jest/globals";
import type { Changes } from "../src/calculate.js";
import type { Commit } from "../src/commit.js";
import type { Config } from "../src/config.js";
import type { Logger } from "../src/logger.js";
import type { Option } from "../src/option.js";
import type { PullRequest } from "../src/pull_request.js";
import type { Release } from "../src/release.js";

const mockCreateGitHubClient = jest.fn<(token: string, baseURL?: string) => unknown>();
const mockGetConfigFromFile = jest.fn<(filePath: string) => Config>();
const mockListCommits = jest.fn<(config: Config, logger?: Logger, ref?: string) => Promise<Commit[]>>();
const mockGetLatestRelease = jest.fn<(client: unknown, option: Option) => Promise<Release | null>>();
const mockCreateRelease =
    jest.fn<
        (
            client: unknown,
            option: Option,
            config: Config,
            nextVersion: string,
            changes: Changes[],
            logger?: Logger,
            targetCommitish?: string,
        ) => Promise<string>
    >();
const mockListPullRequests =
    jest.fn<
        (client: unknown, option: Option, config: Config, commits: Commit[]) => Promise<[Commit, PullRequest | null][]>
    >();
const mockCalculateChanges = jest.fn<(config: Config, pairs: [Commit, PullRequest | null][]) => Changes[]>();
const mockCalculateCurrentVersion = jest.fn<(config: Config, release: Release | null) => string>();
const mockCalculateNextVersion =
    jest.fn<(option: Option, config: Config, release: Release | null, changes: Changes[]) => string>();
const mockEchoCurrentBranch = jest.fn<() => Promise<string>>();
const mockPushBaseBranch = jest.fn<(option: Option, config: Config, version: string) => Promise<void>>();
const mockPushVersionBranch = jest.fn<(option: Option, config: Config, version: string) => Promise<void>>();
const mockPushBaseBranchViaGitHubApi =
    jest.fn<
        (
            client: unknown,
            option: Option,
            config: Config,
            version: string,
            expectedHeadOid?: string,
            baseDir?: string,
        ) => Promise<string | undefined>
    >();
const mockPushVersionBranchViaGitHubApi =
    jest.fn<(client: unknown, option: Option, config: Config, version: string, baseSha?: string) => Promise<void>>();
const mockReplaceVersions = jest.fn<(option: Option, config: Config, version: string, logger?: Logger) => boolean>();
const mockValidateConfigAndFiles =
    jest.fn<
        (
            configPath: string,
            options?: { expectedVersion?: string },
        ) => { valid: boolean; configPath: string; checkedFiles: number; issues: { kind: string; message: string }[] }
    >();
const mockFormatValidationResult = jest.fn<(result: unknown) => string[]>();

jest.unstable_mockModule("../src/github.js", () => ({
    createGitHubClient: mockCreateGitHubClient,
}));

jest.unstable_mockModule("../src/config.js", () => ({
    getConfigFromFile: mockGetConfigFromFile,
}));

jest.unstable_mockModule("../src/commit.js", () => ({
    listCommits: mockListCommits,
}));

jest.unstable_mockModule("../src/release.js", () => ({
    getLatestRelease: mockGetLatestRelease,
    createRelease: mockCreateRelease,
}));

jest.unstable_mockModule("../src/pull_request.js", () => ({
    listPullRequests: mockListPullRequests,
}));

jest.unstable_mockModule("../src/calculate.js", () => ({
    calculateChanges: mockCalculateChanges,
}));

jest.unstable_mockModule("../src/version.js", () => ({
    calculateCurrentVersion: mockCalculateCurrentVersion,
    calculateNextVersion: mockCalculateNextVersion,
}));

jest.unstable_mockModule("../src/git.js", () => ({
    echoCurrentBranch: mockEchoCurrentBranch,
    pushBaseBranch: mockPushBaseBranch,
    pushVersionBranch: mockPushVersionBranch,
}));

jest.unstable_mockModule("../src/git_api.js", () => ({
    pushBaseBranchViaGitHubApi: mockPushBaseBranchViaGitHubApi,
    pushVersionBranchViaGitHubApi: mockPushVersionBranchViaGitHubApi,
}));

jest.unstable_mockModule("../src/file.js", () => ({
    replaceVersions: mockReplaceVersions,
}));

jest.unstable_mockModule("../src/validate.js", () => ({
    validateConfigAndFiles: mockValidateConfigAndFiles,
    formatValidationResult: mockFormatValidationResult,
}));

const { calculateVersionSummary, executeRelease } = await import("../src/runner.js");

function makeOption(overrides: Partial<Option> = {}): Option {
    return {
        githubToken: "test-token",
        commitUser: "github-action",
        commitEmail: "github-action@example.com",
        repository: "MeilCli/bump-release-action",
        baseURL: "github.com",
        configPath: ".github/bump.yml",
        bump: null,
        dryRun: false,
        preRelease: false,
        draft: false,
        ...overrides,
    };
}

function makeConfig(baseBranch = "master", commitStrategy: "git" | "github-api" = "git"): Config {
    return {
        release: {
            titlePrefix: undefined,
            titlePostfix: undefined,
            bodyTitle: "What's Changed",
            bodyWhenEmptyChanges: "This release has no changes",
            initialVersion: "1.0.0",
            tagPrefix: undefined,
            tagPostfix: undefined,
            sortBy: "commit_at",
            sortDirection: "descending",
            commitNoteReplacers: [],
            pullRequestCommit: "exclude",
        },
        branch: {
            baseBranch,
            versionBranchPrefix: undefined,
            versionBranchPostfix: undefined,
            createMajorVersionBranch: true,
            createMinorVersionBranch: false,
            bumpVersionCommitPrefix: undefined,
            bumpVersionCommitPostfix: undefined,
            commitStrategy,
        },
        categories: [],
        bump: {
            default: "patch",
            major: { labels: [], commits: [] },
            minor: { labels: [], commits: [] },
            patch: { labels: [], commits: [] },
        },
        files: [],
    };
}

describe("executeRelease", () => {
    const fakeClient = { rest: {} };
    const commitNew: Commit = { sha: "sha-new", unixTime: 200, message: "feature: new" };
    const commitRelease: Commit = { sha: "sha-release", unixTime: 100, message: "v1.0.0" };
    const commitOld: Commit = { sha: "sha-old", unixTime: 50, message: "init" };
    const sampleChanges: Changes[] = [{ type: "commit", unixTime: 200, value: commitNew }];
    const mockInfo = jest.fn<(message: string) => void>();
    const logger: Logger = { info: mockInfo, warning: jest.fn(), error: jest.fn() };

    beforeEach(() => {
        mockInfo.mockReset();
        mockCreateGitHubClient.mockReset().mockReturnValue(fakeClient);
        mockGetConfigFromFile.mockReset().mockReturnValue(makeConfig("master"));
        mockEchoCurrentBranch.mockReset().mockResolvedValue("master");
        mockListCommits.mockReset().mockResolvedValue([commitNew, commitRelease, commitOld]);
        mockGetLatestRelease.mockReset().mockResolvedValue({ tagName: "v1.0.0", commitSha: "sha-release" });
        mockListPullRequests.mockReset().mockResolvedValue([[commitNew, null]]);
        mockCalculateChanges.mockReset().mockReturnValue(sampleChanges);
        mockCalculateCurrentVersion.mockReset().mockReturnValue("1.0.0");
        mockCalculateNextVersion.mockReset().mockReturnValue("1.1.0");
        mockReplaceVersions.mockReset().mockReturnValue(true);
        mockPushBaseBranch.mockReset().mockResolvedValue(undefined);
        mockPushVersionBranch.mockReset().mockResolvedValue(undefined);
        mockPushBaseBranchViaGitHubApi.mockReset().mockResolvedValue("verified-sha");
        mockPushVersionBranchViaGitHubApi.mockReset().mockResolvedValue(undefined);
        mockCreateRelease.mockReset().mockResolvedValue('{"id":1}');
        mockValidateConfigAndFiles.mockReset();
        mockFormatValidationResult.mockReset();
    });

    test("slices commits at latest release, pushes base and version branches when files change, and returns result", async () => {
        const option = makeOption({ dryRun: false });
        const config = makeConfig("master");
        mockGetConfigFromFile.mockReturnValueOnce(config);

        const result = await executeRelease(option, { logger });

        const latestRelease = { tagName: "v1.0.0", commitSha: "sha-release" };
        expect(mockCreateGitHubClient).toHaveBeenCalledWith("test-token", "github.com");
        expect(mockGetConfigFromFile).toHaveBeenCalledWith(".github/bump.yml");
        expect(mockListCommits).toHaveBeenCalledWith(config, logger);
        expect(mockGetLatestRelease).toHaveBeenCalledWith(fakeClient, option);
        expect(mockListPullRequests).toHaveBeenCalledWith(fakeClient, option, config, [commitNew]);
        expect(mockCalculateChanges).toHaveBeenCalledWith(config, [[commitNew, null]]);
        expect(mockCalculateCurrentVersion).toHaveBeenCalledWith(config, latestRelease);
        expect(mockCalculateNextVersion).toHaveBeenCalledWith(option, config, latestRelease, sampleChanges);
        expect(mockReplaceVersions).toHaveBeenCalledWith(option, config, "1.1.0", logger);
        expect(mockPushBaseBranch).toHaveBeenCalledWith(option, config, "1.1.0");
        expect(mockPushVersionBranch).toHaveBeenCalledWith(option, config, "1.1.0");
        expect(mockCreateRelease).toHaveBeenCalledWith(fakeClient, option, config, "1.1.0", sampleChanges, logger);
        expect(mockReplaceVersions.mock.invocationCallOrder[0]).toBeLessThan(
            mockPushBaseBranch.mock.invocationCallOrder[0],
        );
        expect(mockPushBaseBranch.mock.invocationCallOrder[0]).toBeLessThan(
            mockPushVersionBranch.mock.invocationCallOrder[0],
        );
        expect(mockPushVersionBranch.mock.invocationCallOrder[0]).toBeLessThan(
            mockCreateRelease.mock.invocationCallOrder[0],
        );
        expect(mockInfo).toHaveBeenCalledWith("--- Result ---");
        expect(mockInfo).toHaveBeenCalledWith("current version: 1.0.0");
        expect(mockInfo).toHaveBeenCalledWith("next version: 1.1.0");
        expect(result).toEqual({
            currentVersion: "1.0.0",
            nextVersion: "1.1.0",
            release: '{"id":1}',
        });
    });

    test("slices commits to an empty array when HEAD matches latestRelease commitSha (index === 0)", async () => {
        mockGetLatestRelease.mockResolvedValueOnce({ tagName: "v1.0.0", commitSha: commitNew.sha });

        await executeRelease(makeOption(), { logger });

        expect(mockListPullRequests).toHaveBeenCalledWith(fakeClient, expect.anything(), expect.anything(), []);
    });

    test("skips pushBaseBranch when replaceVersions returns false", async () => {
        mockReplaceVersions.mockReturnValueOnce(false);

        await executeRelease(makeOption(), { logger });

        expect(mockPushBaseBranch).not.toHaveBeenCalled();
        expect(mockPushVersionBranch).toHaveBeenCalledTimes(1);
        expect(mockCreateRelease).toHaveBeenCalledTimes(1);
    });

    test("passes all commits without slicing when latestRelease is null (initial release)", async () => {
        mockGetLatestRelease.mockResolvedValueOnce(null);
        mockCalculateCurrentVersion.mockReturnValueOnce("0.0.1");
        mockCalculateNextVersion.mockReturnValueOnce("0.0.1");

        const result = await executeRelease(makeOption(), { logger });

        expect(mockListPullRequests).toHaveBeenCalledWith(fakeClient, expect.anything(), expect.anything(), [
            commitNew,
            commitRelease,
            commitOld,
        ]);
        expect(result).toEqual({
            currentVersion: "0.0.1",
            nextVersion: "0.0.1",
            release: '{"id":1}',
        });
    });

    test("passes all commits without slicing when latestRelease commitSha is not found in git log", async () => {
        mockGetLatestRelease.mockResolvedValueOnce({ tagName: "v1.0.0", commitSha: "missing-sha" });

        await executeRelease(makeOption(), { logger });

        expect(mockListPullRequests).toHaveBeenCalledWith(fakeClient, expect.anything(), expect.anything(), [
            commitNew,
            commitRelease,
            commitOld,
        ]);
    });

    test("logs dry-run banner and returns empty release string when dryRun is true", async () => {
        mockReplaceVersions.mockReturnValueOnce(false);
        mockCreateRelease.mockResolvedValueOnce("");

        const result = await executeRelease(makeOption({ dryRun: true }), { logger });

        expect(mockInfo).toHaveBeenCalledWith("--- Dry Run Result ---");
        expect(mockInfo).not.toHaveBeenCalledWith("--- Result ---");
        expect(result.release).toBe("");
    });

    test("throws and aborts before any mutating steps when current branch mismatches baseBranch", async () => {
        mockEchoCurrentBranch.mockResolvedValueOnce("feature/work");
        mockGetConfigFromFile.mockReturnValueOnce(makeConfig("master"));

        await expect(executeRelease(makeOption(), { logger })).rejects.toThrow(
            "current branch(feature/work) is not base branch(master)",
        );
        expect(mockListCommits).not.toHaveBeenCalled();
        expect(mockReplaceVersions).not.toHaveBeenCalled();
        expect(mockPushBaseBranch).not.toHaveBeenCalled();
        expect(mockPushVersionBranch).not.toHaveBeenCalled();
        expect(mockCreateRelease).not.toHaveBeenCalled();
    });

    test("uses injected client without calling createGitHubClient and defaults logger to noopLogger", async () => {
        const injectedClient = { rest: { custom: true } } as unknown as Parameters<typeof executeRelease>[1] extends
            { client?: infer C } | undefined
            ? NonNullable<C>
            : never;

        const result = await executeRelease(makeOption(), { client: injectedClient });

        expect(mockCreateGitHubClient).not.toHaveBeenCalled();
        expect(mockGetLatestRelease).toHaveBeenCalledWith(injectedClient, expect.anything());
        expect(mockListPullRequests).toHaveBeenCalledWith(
            injectedClient,
            expect.anything(),
            expect.anything(),
            expect.anything(),
        );
        expect(mockCreateRelease).toHaveBeenCalledWith(
            injectedClient,
            expect.anything(),
            expect.anything(),
            "1.1.0",
            sampleChanges,
            expect.anything(),
        );
        expect(result.nextVersion).toBe("1.1.0");
    });

    test("runs cleanly with omitted deps argument", async () => {
        const result = await executeRelease(makeOption());

        expect(mockCreateGitHubClient).toHaveBeenCalledWith("test-token", "github.com");
        expect(result.nextVersion).toBe("1.1.0");
    });

    test("runs offline validation without git or GitHub API when validateOnly is true", async () => {
        mockValidateConfigAndFiles.mockReturnValueOnce({
            valid: true,
            configPath: ".github/bump.yml",
            checkedFiles: 2,
            issues: [],
        });
        mockFormatValidationResult.mockReturnValueOnce(["Validation passed"]);

        const result = await executeRelease(makeOption({ validateOnly: true, expectedVersion: "1.0.0" }), { logger });

        expect(result).toEqual({ currentVersion: "", nextVersion: "", release: "" });
        expect(mockValidateConfigAndFiles).toHaveBeenCalledWith(".github/bump.yml", { expectedVersion: "1.0.0" });
        expect(mockInfo).toHaveBeenCalledWith("Validation passed");
        expect(mockCreateGitHubClient).not.toHaveBeenCalled();
        expect(mockEchoCurrentBranch).not.toHaveBeenCalled();
        expect(mockListCommits).not.toHaveBeenCalled();
    });

    test("throws formatted errors when validateOnly is true and validation fails (and forwards null expectedVersion as undefined)", async () => {
        mockValidateConfigAndFiles.mockReturnValueOnce({
            valid: false,
            configPath: ".github/bump.yml",
            checkedFiles: 1,
            issues: [{ kind: "missing_file", message: "missing" }],
        });
        mockFormatValidationResult.mockReturnValueOnce(["Validation failed", "- [missing_file] missing"]);

        await expect(
            executeRelease(makeOption({ validateOnly: true, expectedVersion: null }), { logger }),
        ).rejects.toThrow("Validation failed\n- [missing_file] missing");
        expect(mockValidateConfigAndFiles).toHaveBeenCalledWith(".github/bump.yml", { expectedVersion: undefined });
        expect(mockCreateGitHubClient).not.toHaveBeenCalled();
    });

    test("skips branch check and lists commits from HEAD when skipBranchCheck is true with dryRun", async () => {
        const config = makeConfig("master");
        mockGetConfigFromFile.mockReturnValueOnce(config);

        await executeRelease(makeOption({ skipBranchCheck: true, dryRun: true }), { logger });

        expect(mockEchoCurrentBranch).not.toHaveBeenCalled();
        expect(mockListCommits).toHaveBeenCalledWith(config, logger, "HEAD");
    });

    test.each([
        ["all false", { skipFileUpdate: false, skipGitPush: false, skipVersionBranch: false }],
        ["only skipFileUpdate", { skipFileUpdate: true, skipGitPush: false, skipVersionBranch: false }],
        ["missing skipFileUpdate", { skipFileUpdate: false, skipGitPush: true, skipVersionBranch: true }],
    ])("rejects skipBranchCheck with dryRun false when git mutations remain possible (%s)", async (_, flags) => {
        await expect(
            executeRelease(makeOption({ skipBranchCheck: true, dryRun: false, ...flags }), { logger }),
        ).rejects.toThrow("skipBranchCheck can only be used when dryRun is true or git mutations are skipped");

        expect(mockListCommits).not.toHaveBeenCalled();
        expect(mockReplaceVersions).not.toHaveBeenCalled();
        expect(mockPushBaseBranch).not.toHaveBeenCalled();
        expect(mockPushVersionBranch).not.toHaveBeenCalled();
        expect(mockCreateRelease).not.toHaveBeenCalled();
    });

    test.each([
        ["skipFileUpdate + skipGitPush", { skipFileUpdate: true, skipGitPush: true, skipVersionBranch: false }],
        ["skipFileUpdate + skipVersionBranch", { skipFileUpdate: true, skipGitPush: false, skipVersionBranch: true }],
        ["all three skip flags", { skipFileUpdate: true, skipGitPush: true, skipVersionBranch: true }],
    ])(
        "allows skipBranchCheck with dryRun false when %s and forwards HEAD SHA as targetCommitish",
        async (_, flags) => {
            const config = makeConfig("master");
            mockGetConfigFromFile.mockReturnValueOnce(config);

            const result = await executeRelease(
                makeOption({
                    skipBranchCheck: true,
                    dryRun: false,
                    ...flags,
                }),
                { logger },
            );

            expect(mockEchoCurrentBranch).not.toHaveBeenCalled();
            expect(mockListCommits).toHaveBeenCalledWith(config, logger, "HEAD");
            expect(mockReplaceVersions).not.toHaveBeenCalled();
            expect(mockPushBaseBranch).not.toHaveBeenCalled();
            expect(mockPushVersionBranch).not.toHaveBeenCalled();
            expect(mockCreateRelease).toHaveBeenCalledWith(
                fakeClient,
                expect.anything(),
                config,
                "1.1.0",
                sampleChanges,
                logger,
                commitNew.sha,
            );
            expect(result.release).toBe('{"id":1}');
        },
    );

    test("honors skipFileUpdate, skipGitPush, skipVersionBranch, and skipRelease individually", async () => {
        await executeRelease(makeOption({ skipFileUpdate: true }), { logger });
        expect(mockReplaceVersions).not.toHaveBeenCalled();
        expect(mockPushBaseBranch).not.toHaveBeenCalled();
        expect(mockPushVersionBranch).toHaveBeenCalledTimes(1);
        expect(mockCreateRelease).toHaveBeenCalledTimes(1);

        mockReplaceVersions.mockClear();
        mockPushBaseBranch.mockClear();
        mockPushVersionBranch.mockClear();
        mockCreateRelease.mockClear();

        await executeRelease(makeOption({ skipGitPush: true }), { logger });
        expect(mockReplaceVersions).toHaveBeenCalledTimes(1);
        expect(mockPushBaseBranch).not.toHaveBeenCalled();
        expect(mockPushVersionBranch).not.toHaveBeenCalled();
        expect(mockCreateRelease).toHaveBeenCalledTimes(1);

        mockReplaceVersions.mockClear();
        mockPushBaseBranch.mockClear();
        mockPushVersionBranch.mockClear();
        mockCreateRelease.mockClear();

        await executeRelease(makeOption({ skipVersionBranch: true }), { logger });
        expect(mockReplaceVersions).toHaveBeenCalledTimes(1);
        expect(mockPushBaseBranch).toHaveBeenCalledTimes(1);
        expect(mockPushVersionBranch).not.toHaveBeenCalled();
        expect(mockCreateRelease).toHaveBeenCalledTimes(1);

        mockReplaceVersions.mockClear();
        mockPushBaseBranch.mockClear();
        mockPushVersionBranch.mockClear();
        mockCreateRelease.mockClear();

        const skippedRelease = await executeRelease(makeOption({ skipRelease: true }), { logger });
        expect(mockReplaceVersions).toHaveBeenCalledTimes(1);
        expect(mockPushBaseBranch).toHaveBeenCalledTimes(1);
        expect(mockPushVersionBranch).toHaveBeenCalledTimes(1);
        expect(mockCreateRelease).not.toHaveBeenCalled();
        expect(skippedRelease.release).toBe("");
    });

    test("dispatches base and version branch pushes to GitHub API when commitStrategy is github-api and forwards verified SHA", async () => {
        const config = makeConfig("master", "github-api");
        const option = makeOption({ dryRun: false });
        mockGetConfigFromFile.mockReturnValueOnce(config);

        await executeRelease(option, { logger });

        expect(mockPushBaseBranch).not.toHaveBeenCalled();
        expect(mockPushVersionBranch).not.toHaveBeenCalled();
        expect(mockPushBaseBranchViaGitHubApi).toHaveBeenCalledWith(fakeClient, option, config, "1.1.0", commitNew.sha);
        expect(mockPushVersionBranchViaGitHubApi).toHaveBeenCalledWith(
            fakeClient,
            option,
            config,
            "1.1.0",
            "verified-sha",
        );
        expect(mockCreateRelease).toHaveBeenCalledWith(
            fakeClient,
            option,
            config,
            "1.1.0",
            sampleChanges,
            logger,
            "verified-sha",
        );
        expect(mockReplaceVersions.mock.invocationCallOrder[0]).toBeLessThan(
            mockPushBaseBranchViaGitHubApi.mock.invocationCallOrder[0],
        );
        expect(mockPushBaseBranchViaGitHubApi.mock.invocationCallOrder[0]).toBeLessThan(
            mockPushVersionBranchViaGitHubApi.mock.invocationCallOrder[0],
        );
        expect(mockPushVersionBranchViaGitHubApi.mock.invocationCallOrder[0]).toBeLessThan(
            mockCreateRelease.mock.invocationCallOrder[0],
        );
    });

    test("skips pushBaseBranchViaGitHubApi and passes undefined baseSha when commitStrategy is github-api and no files changed", async () => {
        const config = makeConfig("master", "github-api");
        const option = makeOption({ dryRun: false });
        mockGetConfigFromFile.mockReturnValueOnce(config);
        mockReplaceVersions.mockReturnValueOnce(false);

        await executeRelease(option, { logger });

        expect(mockPushBaseBranchViaGitHubApi).not.toHaveBeenCalled();
        expect(mockPushVersionBranchViaGitHubApi).toHaveBeenCalledWith(fakeClient, option, config, "1.1.0", undefined);
        expect(mockCreateRelease).toHaveBeenCalledWith(fakeClient, option, config, "1.1.0", sampleChanges, logger);
    });
});

describe("calculateVersionSummary", () => {
    const fakeClient = { rest: {} };
    const commitNew: Commit = { sha: "sha-new", unixTime: 200, message: "feature: new" };
    const commitRelease: Commit = { sha: "sha-release", unixTime: 100, message: "v1.0.0" };
    const commitOld: Commit = { sha: "sha-old", unixTime: 50, message: "init" };
    const sampleChanges: Changes[] = [{ type: "commit", unixTime: 200, value: commitNew }];
    const mockInfo = jest.fn<(message: string) => void>();
    const logger: Logger = { info: mockInfo, warning: jest.fn(), error: jest.fn() };

    beforeEach(() => {
        mockInfo.mockReset();
        mockCreateGitHubClient.mockReset().mockReturnValue(fakeClient);
        mockGetConfigFromFile.mockReset().mockReturnValue(makeConfig("master"));
        mockEchoCurrentBranch.mockReset();
        mockListCommits.mockReset().mockResolvedValue([commitNew, commitRelease, commitOld]);
        mockGetLatestRelease.mockReset().mockResolvedValue({ tagName: "v1.0.0", commitSha: "sha-release" });
        mockListPullRequests.mockReset().mockResolvedValue([[commitNew, null]]);
        mockCalculateChanges.mockReset().mockReturnValue(sampleChanges);
        mockCalculateCurrentVersion.mockReset().mockReturnValue("1.0.0");
        mockCalculateNextVersion.mockReset().mockReturnValue("1.1.0");
        mockReplaceVersions.mockReset();
        mockPushBaseBranch.mockReset();
        mockPushVersionBranch.mockReset();
        mockPushBaseBranchViaGitHubApi.mockReset();
        mockPushVersionBranchViaGitHubApi.mockReset();
        mockCreateRelease.mockReset();
        mockValidateConfigAndFiles.mockReset();
        mockFormatValidationResult.mockReset();
    });

    test("slices commits at latestRelease, returns summary with config, and performs no mutations or branch check", async () => {
        const config = makeConfig("main");
        const option = makeOption();
        mockGetConfigFromFile.mockReturnValueOnce(config);

        const summary = await calculateVersionSummary(option, { logger });

        expect(mockListCommits).toHaveBeenCalledWith(config, logger);
        expect(mockListPullRequests).toHaveBeenCalledWith(fakeClient, option, config, [commitNew]);
        expect(summary).toEqual({
            currentVersion: "1.0.0",
            nextVersion: "1.1.0",
            latestRelease: { tagName: "v1.0.0", commitSha: "sha-release" },
            changes: sampleChanges,
            config,
            headCommitSha: "sha-new",
        });
        expect(mockEchoCurrentBranch).not.toHaveBeenCalled();
        expect(mockReplaceVersions).not.toHaveBeenCalled();
        expect(mockPushBaseBranch).not.toHaveBeenCalled();
        expect(mockPushVersionBranch).not.toHaveBeenCalled();
        expect(mockPushBaseBranchViaGitHubApi).not.toHaveBeenCalled();
        expect(mockPushVersionBranchViaGitHubApi).not.toHaveBeenCalled();
        expect(mockCreateRelease).not.toHaveBeenCalled();
    });

    test("lists commits from HEAD when skipBranchCheck is true", async () => {
        const config = makeConfig("main");
        mockGetConfigFromFile.mockReturnValueOnce(config);

        await calculateVersionSummary(makeOption({ skipBranchCheck: true }), { logger });

        expect(mockListCommits).toHaveBeenCalledWith(config, logger, "HEAD");
    });

    test("slices to empty commit array when HEAD matches latestRelease commitSha (index === 0)", async () => {
        mockGetLatestRelease.mockResolvedValueOnce({ tagName: "v1.0.0", commitSha: commitNew.sha });

        await calculateVersionSummary(makeOption(), { logger });

        expect(mockListPullRequests).toHaveBeenCalledWith(fakeClient, expect.anything(), expect.anything(), []);
    });

    test("passes all commits unsliced when latestRelease is null or commitSha is missing", async () => {
        mockGetLatestRelease.mockResolvedValueOnce(null);
        await calculateVersionSummary(makeOption(), { logger });
        expect(mockListPullRequests).toHaveBeenLastCalledWith(fakeClient, expect.anything(), expect.anything(), [
            commitNew,
            commitRelease,
            commitOld,
        ]);

        mockGetLatestRelease.mockResolvedValueOnce({ tagName: "v1.0.0", commitSha: "missing-sha" });
        await calculateVersionSummary(makeOption(), { logger });
        expect(mockListPullRequests).toHaveBeenLastCalledWith(fakeClient, expect.anything(), expect.anything(), [
            commitNew,
            commitRelease,
            commitOld,
        ]);
    });

    test("supports injected deps.client and omitted deps", async () => {
        const injectedClient = { rest: { custom: true } } as unknown as Parameters<
            typeof calculateVersionSummary
        >[1] extends { client?: infer C } | undefined
            ? NonNullable<C>
            : never;

        await calculateVersionSummary(makeOption(), { client: injectedClient });
        expect(mockCreateGitHubClient).not.toHaveBeenCalled();
        expect(mockGetLatestRelease).toHaveBeenCalledWith(injectedClient, expect.anything());

        await calculateVersionSummary(makeOption());
        expect(mockCreateGitHubClient).toHaveBeenCalledWith("test-token", "github.com");
    });
});
