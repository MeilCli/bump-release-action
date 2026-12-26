import { describe, expect, jest, test } from "@jest/globals";
import type * as exec from "@actions/exec";

const mockExec = jest.fn<(commandLine: string, args?: string[], options?: exec.ExecOptions) => Promise<number>>();
const mockInfo = jest.fn<(message: string) => void>();

jest.unstable_mockModule("@actions/exec", () => ({
    exec: mockExec,
}));

jest.unstable_mockModule("@actions/core", () => ({
    info: mockInfo,
}));

const { createConfig } = await import("./helpers/fixtures.js");
const { listCommits, parseCommits } = await import("../src/commit.js");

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
    test("executes git log for the configured base branch, concatenates stdout chunks, and parses commits", async () => {
        mockExec.mockImplementationOnce(async (_commandLine, _args, options) => {
            options?.listeners?.stdout?.(Buffer.from("sha1 1700000002 fix: second"));
            options?.listeners?.stdout?.(Buffer.from(" part\nsha2 1700000001 feature: first\n"));
            return 0;
        });

        const config = createConfig({ branch: { baseBranch: "main" } });
        const commits = await listCommits(config);

        expect(mockExec).toHaveBeenCalledTimes(1);
        expect(mockExec).toHaveBeenCalledWith(
            'git --no-pager log main --pretty=format:"%H %at %s"',
            undefined,
            expect.objectContaining({
                ignoreReturnCode: true,
                listeners: expect.objectContaining({ stdout: expect.any(Function) }),
            }),
        );
        expect(mockInfo).toHaveBeenCalledWith("");
        expect(commits).toEqual([
            { sha: "sha1", unixTime: 1700000002, message: "fix: second part" },
            { sha: "sha2", unixTime: 1700000001, message: "feature: first" },
        ]);
    });

    test("returns an empty array when git log produces no stdout even with a non-zero exit code", async () => {
        mockExec.mockResolvedValueOnce(128);

        const commits = await listCommits(createConfig());

        expect(commits).toEqual([]);
        expect(mockInfo).toHaveBeenCalledWith("");
    });
});
