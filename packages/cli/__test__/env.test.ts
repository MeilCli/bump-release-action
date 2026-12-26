import { beforeEach, describe, expect, jest, test } from "@jest/globals";

const mockGetGitRemoteOriginUrl = jest.fn<() => Promise<string | null>>();
const mockGetGitConfigUserValue = jest.fn<(key: "user.name" | "user.email") => Promise<string | null>>();

jest.unstable_mockModule("@meilcli/bump-release-core", () => ({
    getGitRemoteOriginUrl: mockGetGitRemoteOriginUrl,
    getGitConfigUserValue: mockGetGitConfigUserValue,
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
        ["https://github.com/MeilCli/bump-release-action/", "MeilCli/bump-release-action", "github.com"],
        ["https://github.com/MeilCli/bump-release-action.git///", "MeilCli/bump-release-action", "github.com"],
        ["https://x-access-token:secret@github.com/MeilCli/demo.git", "MeilCli/demo", "github.com"],
        ["http://git.example.com/org/repo.git", "org/repo", "git.example.com"],
        ["git://git.example.com/org/repo.git", "org/repo", "git.example.com"],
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

    test("returns null for empty, local file://, multi-segment, .git-only, or invalid remote URLs", () => {
        expect(parseGitRemoteRepository("")).toBeNull();
        expect(parseGitRemoteRepository("not-a-url")).toBeNull();
        expect(parseGitRemoteRepository("https://github.com/only-owner")).toBeNull();
        expect(parseGitRemoteRepository("https://github.com/owner/.git")).toBeNull();
        expect(parseGitRemoteRepository("https://github.com/org/repo/extra")).toBeNull();
        expect(parseGitRemoteRepository("file:///tmp/repo")).toBeNull();
    });
});

describe("resolveRepository", () => {
    beforeEach(() => {
        mockGetGitRemoteOriginUrl.mockReset();
    });

    test("prefers explicit repo and normalized baseURL (or defaults to github.com) without calling git", async () => {
        const result = await resolveRepository("owner/repo", "https://git.example.com/", {
            GITHUB_REPOSITORY: "env/repo",
            GITHUB_SERVER_URL: "https://ignored.example.com",
        });

        expect(result).toEqual({ repository: "owner/repo", baseURL: "git.example.com" });
        await expect(resolveRepository("owner/repo", undefined, {})).resolves.toEqual({
            repository: "owner/repo",
            baseURL: "github.com",
        });
        expect(mockGetGitRemoteOriginUrl).not.toHaveBeenCalled();
    });

    test("falls back to GITHUB_REPOSITORY and GITHUB_SERVER_URL when explicit flags are omitted or empty", async () => {
        const result = await resolveRepository("", undefined, {
            GITHUB_REPOSITORY: "env/repo",
            GITHUB_SERVER_URL: "https://ghe.example.com/",
        });

        expect(result).toEqual({ repository: "env/repo", baseURL: "ghe.example.com" });
        expect(mockGetGitRemoteOriginUrl).not.toHaveBeenCalled();
    });

    test("falls back to git origin remote URL and allows explicitBaseUrl override", async () => {
        mockGetGitRemoteOriginUrl.mockResolvedValueOnce("git@git.example.com:org/app.git");

        const detected = await resolveRepository(undefined, undefined, {});
        expect(detected).toEqual({ repository: "org/app", baseURL: "git.example.com" });
        expect(mockGetGitRemoteOriginUrl).toHaveBeenCalledTimes(1);

        mockGetGitRemoteOriginUrl.mockResolvedValueOnce("git@git.example.com:org/app.git");
        const overridden = await resolveRepository(undefined, "https://override.example.com/", {});
        expect(overridden).toEqual({ repository: "org/app", baseURL: "override.example.com" });
    });

    test("throws when repository cannot be resolved, remote URL is unparseable, or format is invalid", async () => {
        mockGetGitRemoteOriginUrl.mockResolvedValueOnce(null);
        await expect(resolveRepository(undefined, undefined, {})).rejects.toThrow(/Could not resolve repository/);

        mockGetGitRemoteOriginUrl.mockResolvedValueOnce("file:///tmp/local-repo");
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
        mockGetGitConfigUserValue.mockReset();
    });

    test("prefers explicit user/email without invoking git", async () => {
        const result = await resolveGitUser("alice", "alice@example.com");

        expect(result).toEqual({ commitUser: "alice", commitEmail: "alice@example.com" });
        expect(mockGetGitConfigUserValue).not.toHaveBeenCalled();
    });

    test("reads only missing git config fields and passes exact git config keys", async () => {
        mockGetGitConfigUserValue.mockResolvedValueOnce("alice@example.com");
        expect(await resolveGitUser("Alice", undefined)).toEqual({
            commitUser: "Alice",
            commitEmail: "alice@example.com",
        });
        expect(mockGetGitConfigUserValue).toHaveBeenCalledTimes(1);
        expect(mockGetGitConfigUserValue).toHaveBeenCalledWith("user.email");

        mockGetGitConfigUserValue.mockReset();
        mockGetGitConfigUserValue.mockResolvedValueOnce("Bob");
        expect(await resolveGitUser(undefined, "bob@example.com")).toEqual({
            commitUser: "Bob",
            commitEmail: "bob@example.com",
        });
        expect(mockGetGitConfigUserValue).toHaveBeenCalledTimes(1);
        expect(mockGetGitConfigUserValue).toHaveBeenCalledWith("user.name");
    });

    test("falls back to defaults when git config user.name/user.email are unset", async () => {
        mockGetGitConfigUserValue.mockResolvedValueOnce(null).mockResolvedValueOnce(null);

        expect(await resolveGitUser(undefined, undefined)).toEqual({
            commitUser: DEFAULT_COMMIT_USER,
            commitEmail: DEFAULT_COMMIT_EMAIL,
        });
        expect(mockGetGitConfigUserValue).toHaveBeenNthCalledWith(1, "user.name");
        expect(mockGetGitConfigUserValue).toHaveBeenNthCalledWith(2, "user.email");
    });
});
