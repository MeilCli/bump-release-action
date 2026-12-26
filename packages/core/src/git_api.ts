import * as fs from "fs";
import * as path from "path";
import * as semver from "semver";
import { Config } from "./config.js";
import { GitHubClient, resolveGitHubGraphqlUrl } from "./github.js";
import { Option } from "./option.js";

const CREATE_COMMIT_ON_BRANCH_MUTATION = `
mutation CreateCommitOnBranch($input: CreateCommitOnBranchInput!) {
  createCommitOnBranch(input: $input) {
    commit {
      oid
    }
  }
}
`;

interface GraphqlCommitResponse {
    data?: {
        createCommitOnBranch?: {
            commit?: {
                oid?: string;
            } | null;
        } | null;
    } | null;
    errors?: { message: string }[];
}

export function normalizeRepoFilePath(filePath: string, baseDir: string = process.cwd()): string {
    const trimmed = filePath.trim();
    if (trimmed.length === 0) {
        throw new Error(`Invalid repository-relative file path for GitHub API commit: ${filePath}`);
    }
    const relative = path.isAbsolute(trimmed) ? path.relative(baseDir, trimmed) : trimmed;
    const posixInput = relative.replace(/\\/g, "/");
    if (posixInput.split("/").includes("..")) {
        throw new Error(`Invalid repository-relative file path for GitHub API commit: ${filePath}`);
    }
    const rawNormalized = path.posix.normalize(posixInput);
    let start = 0;
    while (start < rawNormalized.length && rawNormalized.charCodeAt(start) === 47) {
        start++;
    }
    let end = rawNormalized.length;
    while (end > start && rawNormalized.charCodeAt(end - 1) === 47) {
        end--;
    }
    const normalized = rawNormalized.slice(start, end);
    if (
        normalized.length === 0 ||
        normalized === "." ||
        normalized === ".." ||
        normalized.startsWith("../") ||
        normalized.includes("/../")
    ) {
        throw new Error(`Invalid repository-relative file path for GitHub API commit: ${filePath}`);
    }
    return normalized;
}

function splitCommitMessage(fullMessage: string): { headline: string; body?: string } {
    const match = fullMessage.match(/\r?\n/);
    if (match == null || match.index == undefined) {
        return { headline: fullMessage };
    }
    const headline = fullMessage.slice(0, match.index);
    const body = fullMessage.slice(match.index + match[0].length);
    return body.length > 0 ? { headline, body } : { headline };
}

export async function pushBaseBranchViaGitHubApi(
    client: GitHubClient,
    option: Option,
    config: Config,
    version: string,
    expectedHeadOid?: string,
    baseDir: string = process.cwd(),
): Promise<string | undefined> {
    if (option.dryRun) {
        return undefined;
    }

    const [owner, repo] = option.repository.split("/");
    let headOid = expectedHeadOid;
    if (headOid == undefined || headOid.length === 0) {
        const refResponse = await client.rest.git.getRef({
            owner,
            repo,
            ref: `heads/${config.branch.baseBranch}`,
        });
        if (400 <= refResponse.status) {
            throw new Error(`cannot get ref heads/${config.branch.baseBranch}`);
        }
        headOid = refResponse.data.object.sha;
    }

    const normalizedMap = new Map<string, string>();
    for (const file of config.files) {
        const repoPath = normalizeRepoFilePath(file.filePath, baseDir);
        if (!normalizedMap.has(repoPath)) {
            const diskPath = path.isAbsolute(file.filePath) ? file.filePath : path.resolve(baseDir, file.filePath);
            normalizedMap.set(repoPath, diskPath);
        }
    }

    const additions = Array.from(normalizedMap.entries()).map(([repoPath, diskPath]) => ({
        path: repoPath,
        contents: fs.readFileSync(diskPath).toString("base64"),
    }));

    const messagePrefix = `${config.branch.bumpVersionCommitPrefix ?? ""}`;
    const messagePostfix = `${config.branch.bumpVersionCommitPostfix ?? ""}`;
    const message = splitCommitMessage(`${messagePrefix}${version}${messagePostfix}`);

    const graphqlUrl = resolveGitHubGraphqlUrl(option.baseURL);
    const response = (await client.request(`POST ${graphqlUrl}`, {
        query: CREATE_COMMIT_ON_BRANCH_MUTATION,
        variables: {
            input: {
                branch: {
                    repositoryNameWithOwner: option.repository,
                    branchName: config.branch.baseBranch,
                },
                expectedHeadOid: headOid,
                message,
                fileChanges: {
                    additions,
                },
            },
        },
    })) as { status: number; data: GraphqlCommitResponse };

    if (400 <= response.status) {
        throw new Error(`cannot create verified commit on ${config.branch.baseBranch}`);
    }
    if (response.data?.errors != null && response.data.errors.length > 0) {
        throw new Error(
            `cannot create verified commit on ${config.branch.baseBranch}: ${response.data.errors.map((e) => e.message).join("; ")}`,
        );
    }
    const commitOid = response.data?.data?.createCommitOnBranch?.commit?.oid;
    if (commitOid == undefined || commitOid.length === 0) {
        throw new Error(`cannot create verified commit on ${config.branch.baseBranch}: missing commit oid`);
    }

    return commitOid;
}

export async function pushVersionBranchViaGitHubApi(
    client: GitHubClient,
    option: Option,
    config: Config,
    version: string,
    baseCommitSha?: string,
): Promise<void> {
    if (option.dryRun) {
        return;
    }
    if (config.branch.createMajorVersionBranch == false && config.branch.createMinorVersionBranch == false) {
        return;
    }

    const [owner, repo] = option.repository.split("/");
    let targetSha = baseCommitSha;
    if (targetSha == undefined || targetSha.length === 0) {
        const refResponse = await client.rest.git.getRef({
            owner,
            repo,
            ref: `heads/${config.branch.baseBranch}`,
        });
        if (400 <= refResponse.status) {
            throw new Error(`cannot get ref heads/${config.branch.baseBranch}`);
        }
        targetSha = refResponse.data.object.sha;
    }

    const branches: string[] = [];
    const branchPrefix = `${config.branch.versionBranchPrefix ?? ""}`;
    const branchPostfix = `${config.branch.versionBranchPostfix ?? ""}`;
    if (config.branch.createMajorVersionBranch) {
        branches.push(`${branchPrefix}${semver.major(version)}${branchPostfix}`);
    }
    if (config.branch.createMinorVersionBranch) {
        branches.push(`${branchPrefix}${semver.major(version)}.${semver.minor(version)}${branchPostfix}`);
    }

    for (const branch of branches) {
        const exists = await hasRemoteBranchViaApi(client, owner, repo, branch);
        if (!exists) {
            const createRes = await client.rest.git.createRef({
                owner,
                repo,
                ref: `refs/heads/${branch}`,
                sha: targetSha,
            });
            if (400 <= createRes.status) {
                throw new Error(`cannot create branch ${branch}`);
            }
            continue;
        }

        const mergeRes = await client.rest.repos.merge({
            owner,
            repo,
            base: branch,
            head: targetSha,
        });
        if (400 <= mergeRes.status) {
            throw new Error("failed merge branch");
        }
    }
}

async function hasRemoteBranchViaApi(
    client: GitHubClient,
    owner: string,
    repo: string,
    branch: string,
): Promise<boolean> {
    try {
        const response = await client.rest.git.getRef({
            owner,
            repo,
            ref: `heads/${branch}`,
        });
        const status: number = response.status;
        if (status === 404) {
            return false;
        }
        if (400 <= status) {
            throw new Error(`cannot get ref heads/${branch}`);
        }
        return true;
    } catch (error) {
        const status = (error as { status?: number } | null)?.status;
        if (status === 404) {
            return false;
        }
        throw error;
    }
}
