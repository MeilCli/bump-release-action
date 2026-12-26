import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import { createGitHubClient, resolveGitHubApiUrl } from "../src/github.js";

let originalApiUrl: string | undefined;

beforeEach(() => {
    originalApiUrl = process.env.GITHUB_API_URL;
    delete process.env.GITHUB_API_URL;
});

afterEach(() => {
    if (originalApiUrl === undefined) {
        delete process.env.GITHUB_API_URL;
    } else {
        process.env.GITHUB_API_URL = originalApiUrl;
    }
});

describe("resolveGitHubApiUrl", () => {
    test("returns api.github.com by default when baseURL is omitted, blank, or github.com", () => {
        expect(resolveGitHubApiUrl()).toBe("https://api.github.com");
        expect(resolveGitHubApiUrl("")).toBe("https://api.github.com");
        expect(resolveGitHubApiUrl("   ")).toBe("https://api.github.com");
        expect(resolveGitHubApiUrl("https://")).toBe("https://api.github.com");
        expect(resolveGitHubApiUrl("github.com")).toBe("https://api.github.com");
        expect(resolveGitHubApiUrl("GITHUB.COM")).toBe("https://api.github.com");
        expect(resolveGitHubApiUrl("https://github.com/")).toBe("https://api.github.com");
    });

    test("respects GITHUB_API_URL when baseURL is github.com or omitted, while custom baseURL overrides it", () => {
        process.env.GITHUB_API_URL = "https://enterprise.example.com/api/v3";

        expect(resolveGitHubApiUrl()).toBe("https://enterprise.example.com/api/v3");
        expect(resolveGitHubApiUrl("github.com")).toBe("https://enterprise.example.com/api/v3");
        expect(resolveGitHubApiUrl("https://github.com/")).toBe("https://enterprise.example.com/api/v3");
        expect(resolveGitHubApiUrl("custom.example.com")).toBe("https://custom.example.com/api/v3");
    });

    test("builds GitHub Enterprise Server and Data Residency (*.ghe.com) API URLs", () => {
        expect(resolveGitHubApiUrl("git.example.com")).toBe("https://git.example.com/api/v3");
        expect(resolveGitHubApiUrl("https://git.example.com/")).toBe("https://git.example.com/api/v3");
        expect(resolveGitHubApiUrl("http://git.example.com//")).toBe("https://git.example.com/api/v3");
        expect(resolveGitHubApiUrl("myorg.ghe.com")).toBe("https://api.myorg.ghe.com");
        expect(resolveGitHubApiUrl("https://myorg.ghe.com/")).toBe("https://api.myorg.ghe.com");
    });
});

describe("createGitHubClient", () => {
    test("creates an Octokit instance configured with resolved baseUrl", () => {
        const defaultClient = createGitHubClient("test-token");
        expect(defaultClient.request.endpoint.DEFAULTS.baseUrl).toBe("https://api.github.com");

        const gheClient = createGitHubClient("test-token", "git.example.com");
        expect(gheClient.request.endpoint.DEFAULTS.baseUrl).toBe("https://git.example.com/api/v3");
    });
});
