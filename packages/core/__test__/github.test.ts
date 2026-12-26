import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import { createGitHubClient, resolveGitHubApiUrl, resolveGitHubGraphqlUrl } from "../src/github.js";

let originalApiUrl: string | undefined;
let originalGraphqlUrl: string | undefined;

beforeEach(() => {
    originalApiUrl = process.env.GITHUB_API_URL;
    originalGraphqlUrl = process.env.GITHUB_GRAPHQL_URL;
    delete process.env.GITHUB_API_URL;
    delete process.env.GITHUB_GRAPHQL_URL;
});

afterEach(() => {
    if (originalApiUrl === undefined) {
        delete process.env.GITHUB_API_URL;
    } else {
        process.env.GITHUB_API_URL = originalApiUrl;
    }
    if (originalGraphqlUrl === undefined) {
        delete process.env.GITHUB_GRAPHQL_URL;
    } else {
        process.env.GITHUB_GRAPHQL_URL = originalGraphqlUrl;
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

describe("resolveGitHubGraphqlUrl", () => {
    test("returns api.github.com/graphql by default, respects GITHUB_GRAPHQL_URL, and lets custom baseURL override it", () => {
        expect(resolveGitHubGraphqlUrl()).toBe("https://api.github.com/graphql");
        expect(resolveGitHubGraphqlUrl("github.com")).toBe("https://api.github.com/graphql");
        expect(resolveGitHubGraphqlUrl("https://github.com/")).toBe("https://api.github.com/graphql");
        expect(resolveGitHubGraphqlUrl("https://")).toBe("https://api.github.com/graphql");
        expect(resolveGitHubGraphqlUrl("   ")).toBe("https://api.github.com/graphql");

        process.env.GITHUB_GRAPHQL_URL = "https://ghe.example.com/api/graphql";
        expect(resolveGitHubGraphqlUrl()).toBe("https://ghe.example.com/api/graphql");
        expect(resolveGitHubGraphqlUrl("github.com")).toBe("https://ghe.example.com/api/graphql");
        expect(resolveGitHubGraphqlUrl("https://github.com/")).toBe("https://ghe.example.com/api/graphql");
        expect(resolveGitHubGraphqlUrl("custom.example.com")).toBe("https://custom.example.com/api/graphql");
    });

    test("builds GHES and *.ghe.com GraphQL URLs", () => {
        expect(resolveGitHubGraphqlUrl("git.example.com")).toBe("https://git.example.com/api/graphql");
        expect(resolveGitHubGraphqlUrl("https://git.example.com/")).toBe("https://git.example.com/api/graphql");
        expect(resolveGitHubGraphqlUrl("myorg.ghe.com")).toBe("https://api.myorg.ghe.com/graphql");
        expect(resolveGitHubGraphqlUrl("https://myorg.ghe.com/")).toBe("https://api.myorg.ghe.com/graphql");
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
