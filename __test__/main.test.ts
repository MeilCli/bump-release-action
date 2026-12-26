import { beforeEach, describe, expect, jest, test } from "@jest/globals";
import type { Changes } from "../src/calculate.js";
import type { Commit } from "../src/commit.js";
import type { Config } from "../src/config.js";
import type { Option } from "../src/option.js";
import type { PullRequest } from "../src/pull_request.js";
import type { Release } from "../src/release.js";

const mockInfo = jest.fn<(message: string) => void>();
const mockSetOutput = jest.fn<(name: string, value: unknown) => void>();
const mockSetFailed = jest.fn<(message: string | Error) => void>();
const mockGetOctokit = jest.fn<(token: string) => unknown>();
const mockGetOption = jest.fn<() => Option>();
const mockGetConfigFromFile = jest.fn<(filePath: string) => Config>();
const mockListCommits = jest.fn<(config: Config) => Promise<Commit[]>>();
const mockGetLatestRelease = jest.fn<(client: unknown, option: Option) => Promise<Release | null>>();
const mockCreateRelease =
    jest.fn<
        (client: unknown, option: Option, config: Config, nextVersion: string, changes: Changes[]) => Promise<string>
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
const mockReplaceVersions = jest.fn<(option: Option, config: Config, version: string) => boolean>();

jest.unstable_mockModule("@actions/core", () => ({
    info: mockInfo,
    setOutput: mockSetOutput,
    setFailed: mockSetFailed,
}));

jest.unstable_mockModule("@actions/github", () => ({
    getOctokit: mockGetOctokit,
}));

jest.unstable_mockModule("../src/option.js", () => ({
    getOption: mockGetOption,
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

jest.unstable_mockModule("../src/file.js", () => ({
    replaceVersions: mockReplaceVersions,
}));

const { run } = await import("../src/runner.js");

// Local factories avoid importing __test__/helpers/fixtures.ts, which depends on runtime exports from ../src/config.js.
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

function makeConfig(baseBranch = "master"): Config {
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

describe("run", () => {
    const fakeClient = { rest: {} };
    const commitNew: Commit = { sha: "sha-new", unixTime: 200, message: "feature: new" };
    const commitRelease: Commit = { sha: "sha-release", unixTime: 100, message: "v1.0.0" };
    const commitOld: Commit = { sha: "sha-old", unixTime: 50, message: "init" };
    const sampleChanges: Changes[] = [{ type: "commit", unixTime: 200, value: commitNew }];

    beforeEach(() => {
        mockInfo.mockReset();
        mockSetOutput.mockReset();
        mockSetFailed.mockReset();
        mockGetOctokit.mockReset().mockReturnValue(fakeClient);
        mockGetOption.mockReset().mockReturnValue(makeOption());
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
        mockCreateRelease.mockReset().mockResolvedValue('{"id":1}');
    });

    test("slices commits at latest release, pushes base and version branches when files change, and sets outputs", async () => {
        const option = makeOption({ dryRun: false });
        const config = makeConfig("master");
        mockGetOption.mockReturnValueOnce(option);
        mockGetConfigFromFile.mockReturnValueOnce(config);

        await run();

        const latestRelease = { tagName: "v1.0.0", commitSha: "sha-release" };
        expect(mockGetOctokit).toHaveBeenCalledWith("test-token");
        expect(mockGetConfigFromFile).toHaveBeenCalledWith(".github/bump.yml");
        expect(mockListCommits).toHaveBeenCalledWith(config);
        expect(mockGetLatestRelease).toHaveBeenCalledWith(fakeClient, option);
        expect(mockListPullRequests).toHaveBeenCalledWith(fakeClient, option, config, [commitNew]);
        expect(mockCalculateChanges).toHaveBeenCalledWith(config, [[commitNew, null]]);
        expect(mockCalculateCurrentVersion).toHaveBeenCalledWith(config, latestRelease);
        expect(mockCalculateNextVersion).toHaveBeenCalledWith(option, config, latestRelease, sampleChanges);
        expect(mockReplaceVersions).toHaveBeenCalledWith(option, config, "1.1.0");
        expect(mockPushBaseBranch).toHaveBeenCalledWith(option, config, "1.1.0");
        expect(mockPushVersionBranch).toHaveBeenCalledWith(option, config, "1.1.0");
        expect(mockCreateRelease).toHaveBeenCalledWith(fakeClient, option, config, "1.1.0", sampleChanges);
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
        expect(mockSetOutput).toHaveBeenCalledWith("current_version", "1.0.0");
        expect(mockSetOutput).toHaveBeenCalledWith("next_version", "1.1.0");
        expect(mockSetOutput).toHaveBeenCalledWith("release", '{"id":1}');
        expect(mockSetFailed).not.toHaveBeenCalled();
    });

    test("slices commits to an empty array when HEAD matches latestRelease commitSha (index === 0)", async () => {
        mockGetLatestRelease.mockResolvedValueOnce({ tagName: "v1.0.0", commitSha: commitNew.sha });

        await run();

        expect(mockListPullRequests).toHaveBeenCalledWith(fakeClient, expect.anything(), expect.anything(), []);
    });

    test("skips pushBaseBranch when replaceVersions returns false", async () => {
        mockReplaceVersions.mockReturnValueOnce(false);

        await run();

        expect(mockPushBaseBranch).not.toHaveBeenCalled();
        expect(mockPushVersionBranch).toHaveBeenCalledTimes(1);
        expect(mockCreateRelease).toHaveBeenCalledTimes(1);
        expect(mockSetFailed).not.toHaveBeenCalled();
    });

    test("passes all commits without slicing when latestRelease is null (initial release)", async () => {
        mockGetLatestRelease.mockResolvedValueOnce(null);
        mockCalculateCurrentVersion.mockReturnValueOnce("0.0.1");
        mockCalculateNextVersion.mockReturnValueOnce("0.0.1");

        await run();

        expect(mockListPullRequests).toHaveBeenCalledWith(fakeClient, expect.anything(), expect.anything(), [
            commitNew,
            commitRelease,
            commitOld,
        ]);
        expect(mockCalculateCurrentVersion).toHaveBeenCalledWith(expect.anything(), null);
        expect(mockCalculateNextVersion).toHaveBeenCalledWith(
            expect.anything(),
            expect.anything(),
            null,
            sampleChanges,
        );
        expect(mockSetOutput).toHaveBeenCalledWith("current_version", "0.0.1");
        expect(mockSetOutput).toHaveBeenCalledWith("next_version", "0.0.1");
    });

    test("passes all commits without slicing when latestRelease commitSha is not found in git log", async () => {
        mockGetLatestRelease.mockResolvedValueOnce({ tagName: "v1.0.0", commitSha: "missing-sha" });

        await run();

        expect(mockListPullRequests).toHaveBeenCalledWith(fakeClient, expect.anything(), expect.anything(), [
            commitNew,
            commitRelease,
            commitOld,
        ]);
    });

    test("logs dry-run banner and sets outputs when dryRun is true", async () => {
        mockGetOption.mockReturnValueOnce(makeOption({ dryRun: true }));
        mockReplaceVersions.mockReturnValueOnce(false);
        mockCreateRelease.mockResolvedValueOnce("");

        await run();

        expect(mockInfo).toHaveBeenCalledWith("--- Dry Run Result ---");
        expect(mockInfo).not.toHaveBeenCalledWith("--- Result ---");
        expect(mockSetOutput).toHaveBeenCalledWith("release", "");
        expect(mockSetFailed).not.toHaveBeenCalled();
    });

    test("calls core.setFailed and aborts before any mutating steps when current branch mismatches baseBranch", async () => {
        mockEchoCurrentBranch.mockResolvedValueOnce("feature/work");
        mockGetConfigFromFile.mockReturnValueOnce(makeConfig("master"));

        await run();

        expect(mockSetFailed).toHaveBeenCalledWith("current branch(feature/work) is not base branch(master)");
        expect(mockListCommits).not.toHaveBeenCalled();
        expect(mockReplaceVersions).not.toHaveBeenCalled();
        expect(mockPushBaseBranch).not.toHaveBeenCalled();
        expect(mockPushVersionBranch).not.toHaveBeenCalled();
        expect(mockCreateRelease).not.toHaveBeenCalled();
        expect(mockSetOutput).not.toHaveBeenCalled();
    });

    test("catches downstream Error instances and reports them via core.setFailed", async () => {
        mockCreateRelease.mockRejectedValueOnce(new Error("cannot create release"));

        await run();

        expect(mockSetFailed).toHaveBeenCalledWith("cannot create release");
        expect(mockSetOutput).not.toHaveBeenCalled();
    });

    test("ignores non-Error thrown values without calling core.setFailed", async () => {
        mockCreateRelease.mockRejectedValueOnce("string failure");

        await run();

        expect(mockSetFailed).not.toHaveBeenCalled();
        expect(mockSetOutput).not.toHaveBeenCalled();
    });
});
