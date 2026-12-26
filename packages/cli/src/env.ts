import { getGitConfigUserValue, getGitRemoteOriginUrl } from "@meilcli/bump-release-core";

export const DEFAULT_COMMIT_USER = "github-action";
export const DEFAULT_COMMIT_EMAIL = "41898282+github-actions[bot]@users.noreply.github.com";

const ALLOWED_REMOTE_PROTOCOLS = new Set(["http:", "https:", "ssh:", "git:"]);

export interface ResolvedRepository {
    repository: string;
    baseURL: string;
}

function stripLeadingSlashes(value: string): string {
    let start = 0;
    while (start < value.length && value.charCodeAt(start) === 47) {
        start++;
    }
    return value.slice(start);
}

function stripTrailingSlashes(value: string): string {
    let end = value.length;
    while (end > 0 && value.charCodeAt(end - 1) === 47) {
        end--;
    }
    return value.slice(0, end);
}

export function normalizeBaseUrl(rawBaseUrl: string | undefined): string | null {
    if (rawBaseUrl == undefined) {
        return null;
    }
    const normalized = stripTrailingSlashes(rawBaseUrl.trim().replace(/^https?:\/\//i, ""));
    return normalized.length > 0 ? normalized : null;
}

export function parseGitRemoteRepository(remoteUrl: string): ResolvedRepository | null {
    const trimmed = remoteUrl.trim();
    if (trimmed.length === 0) {
        return null;
    }

    // SCP-style SSH URL: git@github.com:owner/repo.git
    const scpMatch = trimmed.match(/^[^@\s]+@([^:\s/]+):([^/\s]+\/[^/\s]+?)(?:\.git)?\/?$/);
    if (scpMatch != null) {
        return {
            baseURL: scpMatch[1],
            repository: scpMatch[2],
        };
    }

    // Standard URL: https://github.com/owner/repo.git or ssh://git@github.com/owner/repo.git
    try {
        const parsed = new URL(trimmed);
        if (!ALLOWED_REMOTE_PROTOCOLS.has(parsed.protocol) || parsed.hostname.length === 0) {
            return null;
        }
        const cleanedPath = stripTrailingSlashes(stripLeadingSlashes(parsed.pathname));
        const withoutGitSuffix = cleanedPath.endsWith(".git") ? cleanedPath.slice(0, -4) : cleanedPath;
        const pathParts = withoutGitSuffix.split("/");
        if (pathParts.length === 2 && pathParts[0].length > 0 && pathParts[1].length > 0) {
            return {
                baseURL: parsed.hostname,
                repository: `${pathParts[0]}/${pathParts[1]}`,
            };
        }
    } catch {
        return null;
    }

    return null;
}

export async function resolveRepository(
    explicitRepo: string | undefined,
    explicitBaseUrl: string | undefined,
    env: NodeJS.ProcessEnv = process.env,
): Promise<ResolvedRepository> {
    const candidateRepo = explicitRepo?.trim() || env.GITHUB_REPOSITORY?.trim() || "";
    let detectedFromGit: ResolvedRepository | null = null;

    if (candidateRepo.length === 0) {
        const remoteUrl = await getGitRemoteOriginUrl();
        if (remoteUrl != null) {
            detectedFromGit = parseGitRemoteRepository(remoteUrl);
        }
    }

    const repository = (candidateRepo || detectedFromGit?.repository || "").trim();
    if (!/^[^/\s]+\/[^/\s]+$/.test(repository)) {
        throw new Error("Could not resolve repository. Provide --repo <owner/repo> or set GITHUB_REPOSITORY.");
    }

    const baseURL =
        normalizeBaseUrl(explicitBaseUrl) ??
        normalizeBaseUrl(env.GITHUB_SERVER_URL) ??
        normalizeBaseUrl(detectedFromGit?.baseURL) ??
        "github.com";

    return { repository, baseURL };
}

export function resolveGitHubToken(explicitToken: string | undefined, env: NodeJS.ProcessEnv = process.env): string {
    const token = explicitToken?.trim() || env.GITHUB_TOKEN?.trim() || env.GH_TOKEN?.trim() || "";
    if (token.length === 0) {
        throw new Error("Missing GitHub token. Provide --token or set GITHUB_TOKEN / GH_TOKEN.");
    }
    return token;
}

export async function resolveGitUser(
    explicitUser: string | undefined,
    explicitEmail: string | undefined,
): Promise<{ commitUser: string; commitEmail: string }> {
    let commitUser = explicitUser?.trim() || "";
    let commitEmail = explicitEmail?.trim() || "";

    if (commitUser.length === 0) {
        commitUser = (await getGitConfigUserValue("user.name")) ?? "";
    }
    if (commitEmail.length === 0) {
        commitEmail = (await getGitConfigUserValue("user.email")) ?? "";
    }

    return {
        commitUser: commitUser || DEFAULT_COMMIT_USER,
        commitEmail: commitEmail || DEFAULT_COMMIT_EMAIL,
    };
}
