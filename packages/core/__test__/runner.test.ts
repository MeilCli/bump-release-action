import { beforeEach, describe, expect, jest, test } from "@jest/globals";
import type { Changes } from "../src/calculate.js";
import type { Commit } from "../src/commit.js";
import type { Config } from "../src/config.js";
import type { Logger } from "../src/logger.js";
import type { Option } from "../src/option.js";
import type { PullRequest } from "../src/pull_request.js";
import type { ExistingRelease, Release } from "../src/release.js";

const mockCreateGitHubClient = jest.fn<(token: string, baseURL?: string) => unknown>();
const mockGetConfigFromFile = jest.fn<(filePath: string) => Config>();
const mockListCommits = jest.fn<(config: Config, logger?: Logger, ref?: string) => Promise<Commit[]>>();
const mockGetLatestRelease = jest.fn<(client: unknown, option: Option) => Promise<Release | null>>();
const mockGetLatestDraftRelease = jest.fn<(client: unknown, option: Option) => Promise<ExistingRelease | null>>();
const mockGetReleaseByTag =
    jest.fn<(client: unknown, option: Option, tagName: string) => Promise<ExistingRelease | null>>();
const mockGetPreviousRelease =
    jest.fn<
        (
            client: unknown,
            option: Option,
            targetTag: string,
            commits: Commit[],
            targetIndex: number,
            includePrerelease?: boolean,
        ) => Promise<Release | null>
    >();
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
            tagNameOverride?: string,
        ) => Promise<string>
    >();
const mockUpdateRelease =
    jest.fn<
        (
            client: unknown,
            option: Option,
            config: Config,
            existingRelease: ExistingRelease,
            nextVersion: string,
            changes: Changes[],
            logger?: Logger,
            targetCommitish?: string,
            tagName?: string,
        ) => Promise<string>
    >();
const mockListPullRequests =
    jest.fn<
        (
            client: unknown,
            option: Option,
            config: Config,
            commits: Commit[],
            sinceUnixTime?: number,
            untilUnixTime?: number,
        ) => Promise<[Commit, PullRequest | null][]>
    >();
const mockCalculateChanges = jest.fn<(config: Config, pairs: [Commit, PullRequest | null][]) => Changes[]>();
const mockCalculateCurrentVersion = jest.fn<(config: Config, release: Release | null) => string>();
const mockCalculateNextVersion =
    jest.fn<(option: Option, config: Config, release: Release | null, changes: Changes[]) => string>();
const mockCleanTagName = jest.fn<(config: Config, tagName: string) => string>();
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
    getLatestDraftRelease: mockGetLatestDraftRelease,
    getReleaseByTag: mockGetReleaseByTag,
    getPreviousRelease: mockGetPreviousRelease,
    createRelease: mockCreateRelease,
    updateRelease: mockUpdateRelease,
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
    cleanTagName: mockCleanTagName,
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
            nestedPullRequest: {
                mode: "exclude",
                labels: [],
                branches: [],
                maxDepth: 1,
            },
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
        mockGetLatestDraftRelease.mockReset().mockResolvedValue(null);
        mockGetReleaseByTag.mockReset().mockResolvedValue(null);
        mockGetPreviousRelease.mockReset().mockResolvedValue(null);
        mockListPullRequests.mockReset().mockResolvedValue([[commitNew, null]]);
        mockCalculateChanges.mockReset().mockReturnValue(sampleChanges);
        mockCalculateCurrentVersion.mockReset().mockReturnValue("1.0.0");
        mockCalculateNextVersion.mockReset().mockReturnValue("1.1.0");
        mockCleanTagName.mockReset().mockImplementation((_cfg, tag) => tag.replace(/^v/, ""));
        mockReplaceVersions.mockReset().mockReturnValue(true);
        mockPushBaseBranch.mockReset().mockResolvedValue(undefined);
        mockPushVersionBranch.mockReset().mockResolvedValue(undefined);
        mockPushBaseBranchViaGitHubApi.mockReset().mockResolvedValue("verified-sha");
        mockPushVersionBranchViaGitHubApi.mockReset().mockResolvedValue(undefined);
        mockCreateRelease.mockReset().mockResolvedValue('{"id":1}');
        mockUpdateRelease.mockReset().mockResolvedValue('{"id":2}');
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

    test("rejects targetTag when releaseMode is create (default)", async () => {
        await expect(executeRelease(makeOption({ targetTag: "v1.0.0" }), { logger })).rejects.toThrow(
            "targetTag can only be used when releaseMode is 'update' or 'upsert'",
        );
        expect(mockListCommits).not.toHaveBeenCalled();
        expect(mockUpdateRelease).not.toHaveBeenCalled();
        expect(mockCreateRelease).not.toHaveBeenCalled();
    });

    test("updates latest draft release when releaseMode is update or upsert without targetTag", async () => {
        const draftRelease: ExistingRelease = {
            id: 42,
            tagName: "v1.0.1",
            commitSha: "",
            draft: true,
            prerelease: false,
        };
        const config = makeConfig("master");
        mockGetConfigFromFile.mockReturnValueOnce(config);
        mockGetLatestDraftRelease.mockResolvedValueOnce(draftRelease);

        const result = await executeRelease(makeOption({ releaseMode: "upsert", draft: true }), { logger });

        expect(mockGetLatestDraftRelease).toHaveBeenCalledWith(fakeClient, expect.anything());
        expect(mockGetReleaseByTag).not.toHaveBeenCalled();
        expect(mockUpdateRelease).toHaveBeenCalledWith(
            fakeClient,
            expect.anything(),
            config,
            draftRelease,
            "1.1.0",
            sampleChanges,
            logger,
            "master",
        );
        expect(mockCreateRelease).not.toHaveBeenCalled();
        expect(result.release).toBe('{"id":2}');
    });

    test("falls back to getReleaseByTag(nextTag) when no draft exists in update/upsert mode, creates in upsert, and throws in update", async () => {
        const publishedRelease: ExistingRelease = {
            id: 50,
            tagName: "v1.1.0",
            commitSha: "sha-new",
            draft: false,
            prerelease: false,
        };
        const config = makeConfig("master");
        config.release.tagPrefix = "v";
        mockGetConfigFromFile.mockReturnValue(config);

        mockGetReleaseByTag.mockResolvedValueOnce(publishedRelease);
        const updated = await executeRelease(makeOption({ releaseMode: "update" }), { logger });
        expect(mockGetReleaseByTag).toHaveBeenCalledWith(fakeClient, expect.anything(), "v1.1.0");
        expect(mockUpdateRelease).toHaveBeenCalledWith(
            fakeClient,
            expect.anything(),
            config,
            publishedRelease,
            "1.1.0",
            sampleChanges,
            logger,
            undefined,
        );
        expect(updated.release).toBe('{"id":2}');

        mockUpdateRelease.mockClear();
        mockGetReleaseByTag.mockResolvedValueOnce(null);
        const created = await executeRelease(makeOption({ releaseMode: "upsert" }), { logger });
        expect(mockCreateRelease).toHaveBeenCalledTimes(1);
        expect(mockUpdateRelease).not.toHaveBeenCalled();
        expect(created.release).toBe('{"id":1}');

        mockReplaceVersions.mockClear();
        mockPushBaseBranch.mockClear();
        mockPushVersionBranch.mockClear();
        mockGetReleaseByTag.mockResolvedValueOnce(null);
        await expect(executeRelease(makeOption({ releaseMode: "update" }), { logger })).rejects.toThrow(
            "no existing release found to update (checked draft releases and tag v1.1.0)",
        );
        expect(mockReplaceVersions).not.toHaveBeenCalled();
        expect(mockPushBaseBranch).not.toHaveBeenCalled();
        expect(mockPushVersionBranch).not.toHaveBeenCalled();
    });

    test("skips existing release lookup when skipRelease is true in update mode", async () => {
        const result = await executeRelease(makeOption({ releaseMode: "update", skipRelease: true }), { logger });

        expect(mockGetLatestDraftRelease).not.toHaveBeenCalled();
        expect(mockGetReleaseByTag).not.toHaveBeenCalled();
        expect(mockUpdateRelease).not.toHaveBeenCalled();
        expect(result.release).toBe("");
    });

    test("regenerates published targetTag release notes by walking target commitSha directly without git or file mutations", async () => {
        const commitTarget: Commit = { sha: "sha-target", unixTime: 250, message: "v1.1.0" };
        const commitFeat: Commit = { sha: "sha-feat", unixTime: 200, message: "feature: x" };
        const commitPrev: Commit = { sha: "sha-prev", unixTime: 100, message: "v1.0.0" };
        const config = makeConfig("master");
        mockGetConfigFromFile.mockReturnValueOnce(config);
        mockListCommits.mockResolvedValueOnce([commitTarget, commitFeat, commitPrev]);
        const published: ExistingRelease = {
            id: 88,
            tagName: "v1.1.0",
            commitSha: "sha-target",
            draft: false,
            prerelease: false,
        };
        mockGetReleaseByTag.mockResolvedValueOnce(published);
        mockGetPreviousRelease.mockResolvedValueOnce({ tagName: "v1.0.0", commitSha: "sha-prev" });
        mockCalculateCurrentVersion.mockReturnValueOnce("1.0.0");

        const result = await executeRelease(makeOption({ releaseMode: "update", targetTag: "v1.1.0" }), { logger });

        expect(mockEchoCurrentBranch).not.toHaveBeenCalled();
        expect(mockReplaceVersions).not.toHaveBeenCalled();
        expect(mockPushBaseBranch).not.toHaveBeenCalled();
        expect(mockPushVersionBranch).not.toHaveBeenCalled();
        expect(mockListCommits).toHaveBeenCalledWith(config, logger, "sha-target");
        expect(mockGetPreviousRelease).toHaveBeenCalledWith(
            fakeClient,
            expect.anything(),
            "v1.1.0",
            [commitTarget, commitFeat, commitPrev],
            0,
            false,
        );
        expect(mockListPullRequests).toHaveBeenCalledWith(
            fakeClient,
            expect.anything(),
            config,
            [commitTarget, commitFeat],
            undefined,
            commitTarget.unixTime,
        );
        expect(mockUpdateRelease).toHaveBeenCalledWith(
            fakeClient,
            expect.anything(),
            config,
            published,
            "1.1.0",
            sampleChanges,
            logger,
            undefined,
            "v1.1.0",
        );
        expect(result).toEqual({
            currentVersion: "1.0.0",
            nextVersion: "1.1.0",
            release: '{"id":2}',
        });
    });

    test("handles targetTag for initial release, prerelease with explicit version, and skipRelease", async () => {
        const config = makeConfig("master");
        mockGetConfigFromFile.mockReturnValue(config);

        const initial: ExistingRelease = {
            id: 10,
            tagName: "v1.0.0",
            commitSha: "sha-release",
            draft: false,
            prerelease: false,
        };
        mockGetReleaseByTag.mockResolvedValueOnce(initial);
        mockListCommits.mockResolvedValueOnce([commitRelease, commitOld]);
        mockGetPreviousRelease.mockResolvedValueOnce(null);
        const initialRes = await executeRelease(makeOption({ releaseMode: "update", targetTag: "v1.0.0" }), { logger });
        expect(mockListCommits).toHaveBeenLastCalledWith(config, logger, "sha-release");
        expect(mockListPullRequests).toHaveBeenLastCalledWith(
            fakeClient,
            expect.anything(),
            config,
            [commitRelease, commitOld],
            undefined,
            commitRelease.unixTime,
        );
        expect(initialRes.currentVersion).toBe("1.0.0");
        expect(initialRes.nextVersion).toBe("1.0.0");

        const preTarget: ExistingRelease = {
            id: 14,
            tagName: "v1.2.0-rc.1",
            commitSha: "sha-release",
            draft: false,
            prerelease: true,
        };
        mockGetReleaseByTag.mockResolvedValueOnce(preTarget);
        mockListCommits.mockResolvedValueOnce([commitRelease, commitOld]);
        mockGetPreviousRelease.mockResolvedValueOnce(null);
        await executeRelease(makeOption({ releaseMode: "update", targetTag: "v1.2.0-rc.1", version: "1.2.0-rc.2" }), {
            logger,
        });
        expect(mockGetPreviousRelease).toHaveBeenLastCalledWith(
            fakeClient,
            expect.anything(),
            "v1.2.0-rc.1",
            [commitRelease, commitOld],
            0,
            true,
        );
        expect(mockUpdateRelease).toHaveBeenLastCalledWith(
            fakeClient,
            expect.anything(),
            config,
            preTarget,
            "1.2.0-rc.2",
            sampleChanges,
            logger,
            undefined,
            undefined,
        );

        mockUpdateRelease.mockClear();
        mockGetReleaseByTag.mockResolvedValueOnce(initial);
        mockListCommits.mockResolvedValueOnce([commitRelease, commitOld]);
        mockGetPreviousRelease.mockResolvedValueOnce(null);
        const skipped = await executeRelease(
            makeOption({ releaseMode: "update", targetTag: "v1.0.0", skipRelease: true }),
            { logger },
        );
        expect(mockUpdateRelease).not.toHaveBeenCalled();
        expect(skipped.release).toBe("");
    });

    test("handles targetTag for draft release, missing upsert/update, custom tag preservation, and missing commit history errors", async () => {
        const config = makeConfig("master");
        mockGetConfigFromFile.mockReturnValue(config);

        const draftTarget: ExistingRelease = {
            id: 11,
            tagName: "release-1.2.0",
            commitSha: "",
            draft: true,
            prerelease: false,
        };
        mockGetReleaseByTag.mockResolvedValueOnce(draftTarget);
        mockCleanTagName.mockReturnValueOnce("1.2.0");
        await executeRelease(makeOption({ releaseMode: "update", targetTag: "release-1.2.0", skipBranchCheck: true }), {
            logger,
        });
        expect(mockListCommits).toHaveBeenLastCalledWith(config, logger, "HEAD");
        expect(mockListPullRequests).toHaveBeenLastCalledWith(fakeClient, expect.anything(), config, [commitNew]);
        expect(mockUpdateRelease).toHaveBeenLastCalledWith(
            fakeClient,
            expect.anything(),
            config,
            draftTarget,
            "1.2.0",
            sampleChanges,
            logger,
            commitNew.sha,
            "release-1.2.0",
        );

        // Draft targetTag with skipBranchCheck: false uses baseBranch for commit listing and updateCommitish.
        mockGetReleaseByTag.mockResolvedValueOnce(draftTarget);
        mockCleanTagName.mockReturnValueOnce("1.2.0");
        await executeRelease(makeOption({ releaseMode: "update", targetTag: "release-1.2.0" }), { logger });
        expect(mockListCommits).toHaveBeenLastCalledWith(config, logger);
        expect(mockUpdateRelease).toHaveBeenLastCalledWith(
            fakeClient,
            expect.anything(),
            config,
            draftTarget,
            "1.2.0",
            sampleChanges,
            logger,
            "master",
            "release-1.2.0",
        );

        // Upsert missing targetTag with explicit version uses config tag format, without version preserves custom targetTag.
        mockGetReleaseByTag.mockResolvedValueOnce(null);
        await executeRelease(makeOption({ releaseMode: "upsert", targetTag: "v2.0.0", version: "2.0.1" }), { logger });
        expect(mockCreateRelease).toHaveBeenLastCalledWith(
            fakeClient,
            expect.anything(),
            config,
            "2.0.1",
            sampleChanges,
            logger,
        );

        mockGetReleaseByTag.mockResolvedValueOnce(null);
        mockCleanTagName.mockReturnValueOnce("2.0.0");
        await executeRelease(makeOption({ releaseMode: "upsert", targetTag: "custom-2.0.0", skipBranchCheck: true }), {
            logger,
        });
        expect(mockCreateRelease).toHaveBeenLastCalledWith(
            fakeClient,
            expect.anything(),
            config,
            "2.0.0",
            sampleChanges,
            logger,
            commitNew.sha,
            "custom-2.0.0",
        );

        mockGetReleaseByTag.mockResolvedValueOnce(null);
        await expect(
            executeRelease(makeOption({ releaseMode: "update", targetTag: "v9.9.9" }), { logger }),
        ).rejects.toThrow("release not found for tag: v9.9.9");

        mockGetReleaseByTag.mockResolvedValueOnce({
            id: 12,
            tagName: "v1.0.0",
            commitSha: "",
            draft: false,
            prerelease: false,
        });
        await expect(
            executeRelease(makeOption({ releaseMode: "update", targetTag: "v1.0.0" }), { logger }),
        ).rejects.toThrow("cannot resolve commit sha for published release tag: v1.0.0");

        mockGetReleaseByTag.mockResolvedValueOnce({
            id: 13,
            tagName: "v0.9.0",
            commitSha: "not-in-history",
            draft: false,
            prerelease: false,
        });
        mockListCommits.mockResolvedValueOnce([]);
        await expect(
            executeRelease(makeOption({ releaseMode: "update", targetTag: "v0.9.0" }), { logger }),
        ).rejects.toThrow("commit(not-in-history) for tag(v0.9.0) was not found in git history");

        mockGetReleaseByTag.mockResolvedValueOnce({
            id: 15,
            tagName: "v0.8.0",
            commitSha: "mismatch-sha",
            draft: false,
            prerelease: false,
        });
        mockListCommits.mockResolvedValueOnce([commitNew]);
        await expect(
            executeRelease(makeOption({ releaseMode: "update", targetTag: "v0.8.0" }), { logger }),
        ).rejects.toThrow("commit(mismatch-sha) for tag(v0.8.0) was not found in git history");
    });

    test("delegates idempotent published upsert/update re-runs to targetTag regeneration without wiping release notes or mutating git/files", async () => {
        const commitTarget: Commit = { sha: "sha-v123", unixTime: 300, message: "v1.2.3" };
        const commitFeat: Commit = { sha: "sha-feat", unixTime: 250, message: "feature: add api" };
        const commitPrev: Commit = { sha: "sha-v122", unixTime: 100, message: "v1.2.2" };
        const config = makeConfig("master");
        config.release.tagPrefix = "v";
        mockGetConfigFromFile.mockReturnValue(config);

        const publishedLatest: ExistingRelease = {
            id: 99,
            tagName: "v1.2.3",
            commitSha: "sha-v123",
            draft: false,
            prerelease: false,
        };
        mockListCommits
            .mockResolvedValueOnce([commitTarget, commitFeat, commitPrev])
            .mockResolvedValueOnce([commitTarget, commitFeat, commitPrev]);
        mockGetLatestRelease.mockResolvedValueOnce({ tagName: "v1.2.3", commitSha: "sha-v123" });
        mockCalculateNextVersion.mockReturnValueOnce("1.2.3");
        mockGetReleaseByTag.mockResolvedValueOnce(publishedLatest);
        mockGetPreviousRelease.mockResolvedValueOnce({ tagName: "v1.2.2", commitSha: "sha-v122" });
        mockCalculateCurrentVersion.mockReturnValueOnce("1.2.3").mockReturnValueOnce("1.2.2");

        const result = await executeRelease(makeOption({ releaseMode: "upsert", version: "1.2.3" }), { logger });

        expect(mockReplaceVersions).not.toHaveBeenCalled();
        expect(mockPushBaseBranch).not.toHaveBeenCalled();
        expect(mockPushVersionBranch).not.toHaveBeenCalled();
        // Should NOT invoke getReleaseByTag a second time thanks to prefetchedRelease reuse.
        expect(mockGetReleaseByTag).toHaveBeenCalledTimes(1);
        expect(mockGetPreviousRelease).toHaveBeenCalledWith(
            fakeClient,
            expect.anything(),
            "v1.2.3",
            [commitTarget, commitFeat, commitPrev],
            0,
            false,
        );
        expect(mockListPullRequests).toHaveBeenLastCalledWith(
            fakeClient,
            expect.anything(),
            config,
            [commitTarget, commitFeat],
            undefined,
            commitTarget.unixTime,
        );
        expect(mockUpdateRelease).toHaveBeenCalledWith(
            fakeClient,
            expect.anything(),
            config,
            publishedLatest,
            "1.2.3",
            sampleChanges,
            logger,
            undefined,
            undefined,
        );
        expect(result).toEqual({
            currentVersion: "1.2.2",
            nextVersion: "1.2.3",
            release: '{"id":2}',
        });
    });

    test("forwards sinceUnixTime and untilUnixTime in executeTargetTagRelease when nestedPullRequest is enabled", async () => {
        const commitTarget: Commit = { sha: "sha-target", unixTime: 300, message: "v2.0.0" };
        const commitFeat: Commit = { sha: "sha-feat", unixTime: 200, message: "merge epic" };
        const commitPrev: Commit = { sha: "sha-prev", unixTime: 100, message: "v1.0.0" };
        const config = makeConfig("master");
        config.release.nestedPullRequest = { mode: "replace", labels: [], branches: ["epic/*"], maxDepth: 2 };
        mockGetConfigFromFile.mockReturnValue(config);

        // Published targetTag forwards previousRelease commit unixTime as sinceUnixTime and target unixTime as untilUnixTime.
        mockGetReleaseByTag.mockResolvedValueOnce({
            id: 70,
            tagName: "v2.0.0",
            commitSha: "sha-target",
            draft: false,
            prerelease: false,
        });
        mockListCommits.mockResolvedValueOnce([commitTarget, commitFeat, commitPrev]);
        mockGetPreviousRelease.mockResolvedValueOnce({ tagName: "v1.0.0", commitSha: "sha-prev" });
        await executeRelease(makeOption({ releaseMode: "update", targetTag: "v2.0.0" }), { logger });
        expect(mockListPullRequests).toHaveBeenLastCalledWith(
            fakeClient,
            expect.anything(),
            config,
            [commitTarget, commitFeat],
            commitPrev.unixTime,
            commitTarget.unixTime,
        );

        // Draft/upsert targetTag forwards latestRelease commit unixTime as sinceUnixTime without untilUnixTime.
        mockGetReleaseByTag.mockResolvedValueOnce({
            id: 71,
            tagName: "v2.1.0",
            commitSha: "",
            draft: true,
            prerelease: false,
        });
        mockListCommits.mockResolvedValueOnce([commitNew, commitRelease, commitOld]);
        await executeRelease(makeOption({ releaseMode: "upsert", targetTag: "v2.1.0" }), { logger });
        expect(mockListPullRequests).toHaveBeenLastCalledWith(
            fakeClient,
            expect.anything(),
            config,
            [commitNew],
            commitRelease.unixTime,
        );
    });

    test("forwards verifiedBaseSha (github-api) and headCommitSha (skipBranchCheck) when updating a draft release", async () => {
        const draftRelease: ExistingRelease = {
            id: 60,
            tagName: "v1.1.0",
            commitSha: "",
            draft: true,
            prerelease: false,
        };
        const apiConfig = makeConfig("master", "github-api");
        mockGetConfigFromFile.mockReturnValueOnce(apiConfig);
        mockGetLatestDraftRelease.mockResolvedValueOnce(draftRelease);

        await executeRelease(makeOption({ releaseMode: "upsert", draft: true }), { logger });
        expect(mockUpdateRelease).toHaveBeenLastCalledWith(
            fakeClient,
            expect.anything(),
            apiConfig,
            draftRelease,
            "1.1.0",
            sampleChanges,
            logger,
            "verified-sha",
        );

        // skipBranchCheck + draft update passes headCommitSha.
        const gitConfig = makeConfig("master", "git");
        mockGetConfigFromFile.mockReturnValueOnce(gitConfig);
        mockGetLatestDraftRelease.mockResolvedValueOnce(draftRelease);
        await executeRelease(
            makeOption({
                releaseMode: "upsert",
                draft: true,
                skipBranchCheck: true,
                skipFileUpdate: true,
                skipGitPush: true,
            }),
            { logger },
        );
        expect(mockUpdateRelease).toHaveBeenLastCalledWith(
            fakeClient,
            expect.anything(),
            gitConfig,
            draftRelease,
            "1.1.0",
            sampleChanges,
            logger,
            commitNew.sha,
        );
    });

    test("enforces and propagates runtime option.baseBranch override and rejects invalid config.branch.baseBranch", async () => {
        mockEchoCurrentBranch.mockResolvedValueOnce("master");
        await expect(executeRelease(makeOption({ baseBranch: "epic/v2", dryRun: true }), { logger })).rejects.toThrow(
            "current branch(master) is not base branch(epic/v2)",
        );

        mockEchoCurrentBranch.mockResolvedValueOnce("epic/v2");
        const result = await executeRelease(makeOption({ baseBranch: "epic/v2", dryRun: true }), { logger });
        expect(mockCreateRelease).toHaveBeenLastCalledWith(
            fakeClient,
            expect.anything(),
            expect.objectContaining({ branch: expect.objectContaining({ baseBranch: "epic/v2" }) }),
            "1.1.0",
            sampleChanges,
            logger,
        );
        expect(result.nextVersion).toBe("1.1.0");

        mockGetConfigFromFile.mockReturnValueOnce(makeConfig("--bad-branch"));
        await expect(executeRelease(makeOption(), { logger })).rejects.toThrow("invalid baseBranch: --bad-branch");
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

    test("applies runtime option.baseBranch override without mutating config, forwards sinceUnixTime when nested mode is enabled, and rejects unsafe branch names", async () => {
        const originalConfig = makeConfig("master");
        originalConfig.release.nestedPullRequest = { mode: "replace", labels: [], branches: [], maxDepth: 1 };
        mockGetConfigFromFile.mockReturnValue(originalConfig);

        const summary = await calculateVersionSummary(makeOption({ baseBranch: "  epic/v2  " }), { logger });

        expect(summary.config.branch.baseBranch).toBe("epic/v2");
        expect(originalConfig.branch.baseBranch).toBe("master");
        expect(mockListCommits).toHaveBeenCalledWith(
            expect.objectContaining({ branch: expect.objectContaining({ baseBranch: "epic/v2" }) }),
            logger,
        );
        expect(mockListPullRequests).toHaveBeenCalledWith(
            fakeClient,
            expect.anything(),
            expect.objectContaining({ branch: expect.objectContaining({ baseBranch: "epic/v2" }) }),
            [commitNew],
            commitRelease.unixTime,
        );

        // Whitespace-only baseBranch falls back to config.branch.baseBranch
        const fallbackSummary = await calculateVersionSummary(makeOption({ baseBranch: "   " }), { logger });
        expect(fallbackSummary.config.branch.baseBranch).toBe("master");

        // Unsafe git flag or whitespace-containing baseBranch is rejected
        await expect(calculateVersionSummary(makeOption({ baseBranch: "--all" }), { logger })).rejects.toThrow(
            "invalid baseBranch: --all",
        );
        await expect(calculateVersionSummary(makeOption({ baseBranch: "epic branch" }), { logger })).rejects.toThrow(
            "invalid baseBranch: epic branch",
        );
    });
});
