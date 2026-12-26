import { Octokit } from "@octokit/rest";

export type GitHubClient = Octokit;

function normalizeHost(baseURL: string): string {
    const withoutScheme = baseURL.trim().replace(/^https?:\/\//i, "");
    let end = withoutScheme.length;
    while (end > 0 && withoutScheme.charCodeAt(end - 1) === 47) {
        end--;
    }
    return withoutScheme.slice(0, end);
}

export function resolveGitHubApiUrl(baseURL?: string): string {
    if (baseURL == undefined || baseURL.trim().length === 0) {
        return process.env.GITHUB_API_URL || "https://api.github.com";
    }
    const normalized = normalizeHost(baseURL);
    if (normalized.length === 0 || normalized.toLowerCase() === "github.com") {
        return process.env.GITHUB_API_URL || "https://api.github.com";
    }
    if (normalized.toLowerCase().endsWith(".ghe.com")) {
        return `https://api.${normalized}`;
    }
    return `https://${normalized}/api/v3`;
}

export function resolveGitHubGraphqlUrl(baseURL?: string): string {
    if (baseURL == undefined || baseURL.trim().length === 0) {
        return process.env.GITHUB_GRAPHQL_URL || "https://api.github.com/graphql";
    }
    const normalized = normalizeHost(baseURL);
    if (normalized.length === 0 || normalized.toLowerCase() === "github.com") {
        return process.env.GITHUB_GRAPHQL_URL || "https://api.github.com/graphql";
    }
    if (normalized.toLowerCase().endsWith(".ghe.com")) {
        return `https://api.${normalized}/graphql`;
    }
    return `https://${normalized}/api/graphql`;
}

export function createGitHubClient(token: string, baseURL?: string): GitHubClient {
    return new Octokit({
        auth: token,
        baseUrl: resolveGitHubApiUrl(baseURL),
    });
}
