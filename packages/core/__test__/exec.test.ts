import { beforeEach, describe, expect, jest, test } from "@jest/globals";
import type { ExecFileException } from "node:child_process";

type ExecFileCallback = (error: ExecFileException | null, stdout: string, stderr: string) => void;

const mockExecFile =
    jest.fn<
        (
            file: string,
            args: string[],
            options: { cwd?: string; maxBuffer?: number; encoding?: string },
            callback: ExecFileCallback,
        ) => void
    >();

jest.unstable_mockModule("node:child_process", () => ({
    execFile: mockExecFile,
}));

const { execGit, sanitizeGitSecrets } = await import("../src/exec.js");

describe("sanitizeGitSecrets", () => {
    test("masks all x-access-token credentials while leaving other text intact", () => {
        const input =
            "push https://x-access-token:ghp_first123@github.com/a/b.git and https://x-access-token:ghp_second456@git.example.com/c/d.git";
        expect(sanitizeGitSecrets(input)).toBe(
            "push https://x-access-token:***@github.com/a/b.git and https://x-access-token:***@git.example.com/c/d.git",
        );
    });

    test("returns text unchanged when no token is present", () => {
        expect(sanitizeGitSecrets("git status --short")).toBe("git status --short");
    });

    test("handles whitespace-separated prefixes, empty tokens, EOF dangling prefixes, and large inputs without @ in linear time", () => {
        expect(sanitizeGitSecrets("x-access-token: x-access-token:secret@github.com")).toBe(
            "x-access-token: x-access-token:***@github.com",
        );
        expect(sanitizeGitSecrets("x-access-token:foo\nx-access-token:secret@github.com")).toBe(
            "x-access-token:foo\nx-access-token:***@github.com",
        );
        expect(sanitizeGitSecrets("x-access-token:foo\tx-access-token:secret@github.com")).toBe(
            "x-access-token:foo\tx-access-token:***@github.com",
        );
        expect(sanitizeGitSecrets("https://x-access-token:@github.com/o/r.git")).toBe(
            "https://x-access-token:@github.com/o/r.git",
        );
        expect(sanitizeGitSecrets("x-access-token:@x-access-token:secret@github.com")).toBe(
            "x-access-token:@x-access-token:***@github.com",
        );
        expect(sanitizeGitSecrets("https://x-access-token:dangling")).toBe("https://x-access-token:dangling");

        const adversarial = "x-access-token:".repeat(20000);
        expect(sanitizeGitSecrets(adversarial)).toBe(adversarial);
    });
});

describe("execGit", () => {
    beforeEach(() => {
        mockExecFile.mockReset();
    });

    test("resolves stdout, stderr, and exitCode 0 and forwards cwd and maxBuffer", async () => {
        mockExecFile.mockImplementationOnce((_file, _args, _options, callback) => {
            callback(null, "git version 2.45.0\n", "");
        });

        const result = await execGit(["--version"], { cwd: "/tmp/repo", maxBuffer: 1024 });

        expect(result).toEqual({ exitCode: 0, stdout: "git version 2.45.0\n", stderr: "" });
        expect(mockExecFile).toHaveBeenCalledWith(
            "git",
            ["--version"],
            { cwd: "/tmp/repo", maxBuffer: 1024, encoding: "utf8" },
            expect.any(Function),
        );
    });

    test("returns numeric exitCode when ignoreReturnCode is true", async () => {
        mockExecFile.mockImplementationOnce((_file, _args, _options, callback) => {
            const error = Object.assign(new Error("exit 128"), { code: 128 }) as ExecFileException;
            callback(error, "", "fatal: not a git repository");
        });

        const result = await execGit(["rev-parse", "--short", "HEAD"], { ignoreReturnCode: true });

        expect(result).toEqual({ exitCode: 128, stdout: "", stderr: "fatal: not a git repository" });
    });

    test("rejects spawn or maxBuffer errors even when ignoreReturnCode is true", async () => {
        mockExecFile.mockImplementationOnce((_file, _args, _options, callback) => {
            const error = Object.assign(new Error("spawn git ENOENT"), { code: "ENOENT" }) as ExecFileException;
            callback(error, "", "");
        });

        await expect(execGit(["--version"], { ignoreReturnCode: true })).rejects.toThrow(
            "git --version failed with exit code 1: spawn git ENOENT",
        );
    });

    test("sanitizes x-access-token in both args and stderr on failure", async () => {
        mockExecFile.mockImplementationOnce((_file, _args, _options, callback) => {
            const error = Object.assign(new Error("Command failed"), { code: 128 }) as ExecFileException;
            callback(
                error,
                "",
                "fatal: repository 'https://x-access-token:super_secret_token@github.com/o/r.git' not found\n",
            );
        });

        let caughtError: Error | undefined;
        try {
            await execGit(["push", "https://x-access-token:super_secret_token@github.com/o/r.git", "HEAD:master"]);
        } catch (error) {
            caughtError = error as Error;
        }

        expect(caughtError).toBeInstanceOf(Error);
        expect(caughtError?.message).toBe(
            "git push https://x-access-token:***@github.com/o/r.git HEAD:master failed with exit code 128: fatal: repository 'https://x-access-token:***@github.com/o/r.git' not found",
        );
        expect(caughtError?.message).not.toContain("super_secret_token");
    });

    test("falls back to sanitized error.message when stderr is empty and omits detail when both are empty", async () => {
        mockExecFile.mockImplementationOnce((_file, _args, _options, callback) => {
            const error = Object.assign(new Error("failed https://x-access-token:tok123@github.com/o/r.git"), {
                code: 1,
            }) as ExecFileException;
            callback(error, "", "   ");
        });

        await expect(execGit(["fetch"])).rejects.toThrow(
            "git fetch failed with exit code 1: failed https://x-access-token:***@github.com/o/r.git",
        );

        mockExecFile.mockImplementationOnce((_file, _args, _options, callback) => {
            const error = Object.assign(new Error(""), { code: 2 }) as ExecFileException;
            callback(error, "", "");
        });

        await expect(execGit(["status"])).rejects.toThrow(/^git status failed with exit code 2$/);
    });
});
