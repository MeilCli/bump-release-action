import { beforeEach, describe, expect, jest, test } from "@jest/globals";
import type { ExecGitOptions, ExecGitResult } from "../src/exec.js";
import type { Logger } from "../src/logger.js";

const mockExecGit = jest.fn<(args: string[], options?: ExecGitOptions) => Promise<ExecGitResult>>();

jest.unstable_mockModule("../src/exec.js", () => ({
    execGit: mockExecGit,
}));

const { createConfig } = await import("./helpers/fixtures.js");
const { listCommits, listMergeCommitBranchCommits, parseCommits } = await import("../src/commit.js");

describe("parseCommits", () => {
    test("returns an empty array for empty or whitespace-only input", () => {
        expect(parseCommits("")).toEqual([]);
        expect(parseCommits("   \n\r\n  ")).toEqual([]);
    });

    test("parses multiple commits separated by LF", () => {
        const text = `
c1 10 add ci
c2 11 add issue template
c3 12 add codeowner
c4 13 init`;

        expect(parseCommits(text)).toEqual([
            { sha: "c1", unixTime: 10, message: "add ci" },
            { sha: "c2", unixTime: 11, message: "add issue template" },
            { sha: "c3", unixTime: 12, message: "add codeowner" },
            { sha: "c4", unixTime: 13, message: "init" },
        ]);
    });

    test("handles CRLF line endings, surrounding whitespace, and blank lines", () => {
        const text = "\r\n  sha1 100 first commit  \r\n\r\n  sha2 200 second commit\r\n";

        expect(parseCommits(text)).toEqual([
            { sha: "sha1", unixTime: 100, message: "first commit" },
            { sha: "sha2", unixTime: 200, message: "second commit" },
        ]);
    });

    test("preserves colons, multiple spaces, and special characters in commit messages", () => {
        const text = "abcdef1 1700000000 feature: support foo -> bar (#42) [skip ci]";

        expect(parseCommits(text)).toEqual([
            {
                sha: "abcdef1",
                unixTime: 1700000000,
                message: "feature: support foo -> bar (#42) [skip ci]",
            },
        ]);
    });
});

describe("listCommits", () => {
    beforeEach(() => {
        mockExecGit.mockReset();
    });
    test("executes git log for the configured base branch and parses commits", async () => {
        const mockInfo = jest.fn<(message: string) => void>();
        const logger: Logger = { info: mockInfo, warning: jest.fn(), error: jest.fn() };
        mockExecGit.mockResolvedValueOnce({
            exitCode: 0,
            stdout: "sha1 1700000002 fix: second part\nsha2 1700000001 feature: first\n",
            stderr: "",
        });

        const config = createConfig({ branch: { baseBranch: "main" } });
        const commits = await listCommits(config, logger);

        expect(mockExecGit).toHaveBeenCalledTimes(1);
        expect(mockExecGit).toHaveBeenCalledWith(["--no-pager", "log", "main", "--pretty=format:%H %at %s"], {
            ignoreReturnCode: true,
        });
        expect(mockInfo).toHaveBeenCalledWith("");
        expect(commits).toEqual([
            { sha: "sha1", unixTime: 1700000002, message: "fix: second part" },
            { sha: "sha2", unixTime: 1700000001, message: "feature: first" },
        ]);
    });

    test("falls back to origin/<branch> when local branch ref is missing and returns empty array if both fail", async () => {
        const mockInfo = jest.fn<(message: string) => void>();
        const logger: Logger = { info: mockInfo, warning: jest.fn(), error: jest.fn() };
        mockExecGit
            .mockResolvedValueOnce({ exitCode: 128, stdout: "", stderr: "unknown revision" })
            .mockResolvedValueOnce({ exitCode: 0, stdout: "sha9 1700000010 feature: remote\n", stderr: "" });

        const fromOrigin = await listCommits(createConfig({ branch: { baseBranch: "develop" } }), logger);
        expect(mockExecGit).toHaveBeenNthCalledWith(1, ["--no-pager", "log", "develop", "--pretty=format:%H %at %s"], {
            ignoreReturnCode: true,
        });
        expect(mockExecGit).toHaveBeenNthCalledWith(
            2,
            ["--no-pager", "log", "origin/develop", "--pretty=format:%H %at %s"],
            { ignoreReturnCode: true },
        );
        expect(fromOrigin).toEqual([{ sha: "sha9", unixTime: 1700000010, message: "feature: remote" }]);

        mockExecGit
            .mockResolvedValueOnce({ exitCode: 128, stdout: "", stderr: "" })
            .mockResolvedValueOnce({ exitCode: 128, stdout: "", stderr: "" });
        const empty = await listCommits(createConfig(), logger);
        expect(empty).toEqual([]);
        expect(mockInfo).toHaveBeenCalledWith("");
    });

    test("uses explicit ref override instead of config.branch.baseBranch when provided", async () => {
        mockExecGit.mockResolvedValueOnce({ exitCode: 0, stdout: "sha1 100 fix: head\n", stderr: "" });

        const commits = await listCommits(createConfig({ branch: { baseBranch: "master" } }), undefined, "HEAD");

        expect(mockExecGit).toHaveBeenCalledWith(["--no-pager", "log", "HEAD", "--pretty=format:%H %at %s"], {
            ignoreReturnCode: true,
        });
        expect(commits).toEqual([{ sha: "sha1", unixTime: 100, message: "fix: head" }]);
    });

    test.each(["--upload-pack=evil", "-HEAD", ""])(
        "rejects invalid git ref %j via explicit ref or config.branch.baseBranch without invoking git",
        async (invalidRef) => {
            await expect(listCommits(createConfig(), undefined, invalidRef)).rejects.toThrow("invalid git ref");
            await expect(listCommits(createConfig({ branch: { baseBranch: invalidRef } }))).rejects.toThrow(
                "invalid git ref",
            );
            expect(mockExecGit).not.toHaveBeenCalled();
        },
    );
});

describe("listMergeCommitBranchCommits", () => {
    beforeEach(() => {
        mockExecGit.mockReset();
    });

    test("returns branch commits for a valid 40-char merge commit SHA", async () => {
        const sha = "a".repeat(40);
        mockExecGit.mockResolvedValueOnce({
            exitCode: 0,
            stdout: "c1 100 feature: one\nc2 90 fix: two\n",
            stderr: "",
        });

        const result = await listMergeCommitBranchCommits(sha);

        expect(mockExecGit).toHaveBeenCalledWith(
            ["--no-pager", "log", `${sha}^1..${sha}^2`, "--pretty=format:%H %at %s"],
            { ignoreReturnCode: true },
        );
        expect(result).toEqual([
            { sha: "c1", unixTime: 100, message: "feature: one" },
            { sha: "c2", unixTime: 90, message: "fix: two" },
        ]);
    });

    test("returns null without invoking git when SHA is not a 40-char hex string", async () => {
        expect(await listMergeCommitBranchCommits("short-sha")).toBeNull();
        expect(await listMergeCommitBranchCommits("--exec=evil")).toBeNull();
        expect(mockExecGit).not.toHaveBeenCalled();
    });

    test("returns null when git exits non-zero or rejects (e.g. non-merge commit or maxBuffer error)", async () => {
        const sha = "b".repeat(40);
        mockExecGit.mockResolvedValueOnce({ exitCode: 128, stdout: "", stderr: "unknown revision" });
        expect(await listMergeCommitBranchCommits(sha)).toBeNull();

        mockExecGit.mockRejectedValueOnce(new Error("maxBuffer exceeded"));
        expect(await listMergeCommitBranchCommits(sha)).toBeNull();
    });
});
