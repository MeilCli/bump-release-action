import { beforeEach, describe, expect, jest, test } from "@jest/globals";
import type { ExecGitOptions, ExecGitResult } from "@meilcli/bump-release-core";

const mockExecGit = jest.fn<(args: string[], options?: ExecGitOptions) => Promise<ExecGitResult>>();

jest.unstable_mockModule("@meilcli/bump-release-core", () => ({
    execGit: mockExecGit,
}));

const {
    DEFAULT_COMMIT_EMAIL,
    DEFAULT_COMMIT_USER,
    normalizeBaseUrl,
    parseGitRemoteRepository,
    resolveGitHubToken,
    resolveGitUser,
    resolveRepository,
} = await import("../src/env.js");

describe("normalizeBaseUrl", () => {
    test("strips protocol and trailing slashes and returns null for empty input", () => {
        expect(normalizeBaseUrl("https://git.example.com/")).toBe("git.example.com");
        expect(normalizeBaseUrl("http://git.example.com///")).toBe("git.example.com");
        expect(normalizeBaseUrl("  github.com  ")).toBe("github.com");
        expect(normalizeBaseUrl("")).toBeNull();
        expect(normalizeBaseUrl("   ")).toBeNull();
        expect(normalizeBaseUrl("https://")).toBeNull();
        expect(normalizeBaseUrl(undefined)).toBeNull();
    });
});

describe("parseGitRemoteRepository", () => {
    test.each([
        ["https://github.com/MeilCli/bump-release-action.git", "MeilCli/bump-release-action", "github.com"],
        ["https://github.com/MeilCli/bump-release-action", "MeilCli/bump-release-action", "github.com"],
        ["https://x-access-token:secret@github.com/MeilCli/demo.git", "MeilCli/demo", "github.com"],
        ["git@github.com:MeilCli/bump-release-action.git", "MeilCli/bump-release-action", "github.com"],
        ["git@github.com:MeilCli/bump-release-action/", "MeilCli/bump-release-action", "github.com"],
        ["git@git.example.com:org/repo", "org/repo", "git.example.com"],
        ["ssh://git@git.example.com/org/repo.git", "org/repo", "git.example.com"],
    ])("parses %s", (url, expectedRepo, expectedBaseURL) => {
        expect(parseGitRemoteRepository(url)).toEqual({
            repository: expectedRepo,
            baseURL: expectedBaseURL,
        });
    });

    test("returns null for empty, local file://, multi-segment, or invalid remote URLs", () => {
        expect(parseGitRemoteRepository("")).toBeNull();
        expect(parseGitRemoteRepository("not-a-url")).toBeNull();
        expect(parseGitRemoteRepository("https://github.com/only-owner")).toBeNull();
        expect(parseGitRemoteRepository("https://github.com/org/repo/extra")).toBeNull();
        expect(parseGitRemoteRepository("file:///tmp/repo")).toBeNull();
    });
});

describe("resolveRepository", () => {
    beforeEach(() => {
        mockExecGit.mockReset();
    });

    test("prefers explicit repo and normalized baseURL without calling git", async () => {
        const result = await resolveRepository("owner/repo", "https://git.example.com/", {
            GITHUB_REPOSITORY: "env/repo",
            GITHUB_SERVER_URL: "https://ignored.example.com",
        });

        expect(result).toEqual({ repository: "owner/repo", baseURL: "git.example.com" });
        expect(mockExecGit).not.toHaveBeenCalled();
    });

    test("falls back to GITHUB_REPOSITORY and GITHUB_SERVER_URL when explicit flags are omitted or empty", async () => {
        const result = await resolveRepository("", undefined, {
            GITHUB_REPOSITORY: "env/repo",
            GITHUB_SERVER_URL: "https://ghe.example.com/",
        });

        expect(result).toEqual({ repository: "env/repo", baseURL: "ghe.example.com" });
        expect(mockExecGit).not.toHaveBeenCalled();
    });

    test("falls back to git origin remote URL and allows explicitBaseUrl override", async () => {
        mockExecGit.mockResolvedValueOnce({
            exitCode: 0,
            stdout: "git@git.example.com:org/app.git\n",
            stderr: "",
        });

        const detected = await resolveRepository(undefined, undefined, {});
        expect(detected).toEqual({ repository: "org/app", baseURL: "git.example.com" });
        expect(mockExecGit).toHaveBeenCalledWith(["remote", "get-url", "origin"], { ignoreReturnCode: true });

        mockExecGit.mockResolvedValueOnce({
            exitCode: 0,
            stdout: "git@git.example.com:org/app.git\n",
            stderr: "",
        });
        const overridden = await resolveRepository(undefined, "https://override.example.com/", {});
        expect(overridden).toEqual({ repository: "org/app", baseURL: "override.example.com" });
    });

    test("throws when repository cannot be resolved, remote URL is unparseable, or format is invalid", async () => {
        mockExecGit.mockResolvedValueOnce({ exitCode: 1, stdout: "", stderr: "no origin" });
        await expect(resolveRepository(undefined, undefined, {})).rejects.toThrow(/Could not resolve repository/);

        mockExecGit.mockResolvedValueOnce({ exitCode: 0, stdout: "file:///tmp/local-repo\n", stderr: "" });
        await expect(resolveRepository(undefined, undefined, {})).rejects.toThrow(/Could not resolve repository/);

        await expect(resolveRepository("invalid-repo", undefined, {})).rejects.toThrow(/Could not resolve repository/);
    });
});

describe("resolveGitHubToken", () => {
    test("prefers explicit token over GITHUB_TOKEN over GH_TOKEN and trims whitespace", () => {
        expect(resolveGitHubToken("  cli-tok  ", { GITHUB_TOKEN: "gh-env", GH_TOKEN: "gh-cli" })).toBe("cli-tok");
        expect(resolveGitHubToken(undefined, { GITHUB_TOKEN: "  gh-env ", GH_TOKEN: "gh-cli" })).toBe("gh-env");
        expect(resolveGitHubToken(undefined, { GITHUB_TOKEN: "   ", GH_TOKEN: " gh-cli " })).toBe("gh-cli");
    });

    test("throws when no non-empty token is available", () => {
        expect(() => resolveGitHubToken(undefined, {})).toThrow(/Missing GitHub token/);
        expect(() => resolveGitHubToken("   ", { GITHUB_TOKEN: "  ", GH_TOKEN: "" })).toThrow(/Missing GitHub token/);
    });
});

describe("resolveGitUser", () => {
    beforeEach(() => {
        mockExecGit.mockReset();
    });

    test("prefers explicit user/email without invoking git", async () => {
        const result = await resolveGitUser("alice", "alice@example.com");

        expect(result).toEqual({ commitUser: "alice", commitEmail: "alice@example.com" });
        expect(mockExecGit).not.toHaveBeenCalled();
    });

    test("reads only missing git config fields and passes exact git config arguments", async () => {
        mockExecGit.mockResolvedValueOnce({ exitCode: 0, stdout: "alice@example.com\n", stderr: "" });
        expect(await resolveGitUser("Alice", undefined)).toEqual({
            commitUser: "Alice",
            commitEmail: "alice@example.com",
        });
        expect(mockExecGit).toHaveBeenCalledTimes(1);
        expect(mockExecGit).toHaveBeenCalledWith(["config", "--get", "user.email"], { ignoreReturnCode: true });

        mockExecGit.mockReset();
        mockExecGit.mockResolvedValueOnce({ exitCode: 0, stdout: "Bob\n", stderr: "" });
        expect(await resolveGitUser(undefined, "bob@example.com")).toEqual({
            commitUser: "Bob",
            commitEmail: "bob@example.com",
        });
        expect(mockExecGit).toHaveBeenCalledTimes(1);
        expect(mockExecGit).toHaveBeenCalledWith(["config", "--get", "user.name"], { ignoreReturnCode: true });
    });

    test("falls back to defaults when git config user.name/user.email are unset", async () => {
        mockExecGit
            .mockResolvedValueOnce({ exitCode: 1, stdout: "", stderr: "" })
            .mockResolvedValueOnce({ exitCode: 1, stdout: "", stderr: "" });

        expect(await resolveGitUser(undefined, undefined)).toEqual({
            commitUser: DEFAULT_COMMIT_USER,
            commitEmail: DEFAULT_COMMIT_EMAIL,
        });
        expect(mockExecGit).toHaveBeenNthCalledWith(1, ["config", "--get", "user.name"], { ignoreReturnCode: true });
        expect(mockExecGit).toHaveBeenNthCalledWith(2, ["config", "--get", "user.email"], { ignoreReturnCode: true });
    });
});
