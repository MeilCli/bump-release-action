import { GitHubClient } from "./github.js";
import { Option } from "./option.js";
import {
    Config,
    ConfigReleaseNestedPullRequest,
    defaultNestedPullRequestMaxDepth,
    defaultNestedPullRequestMode,
} from "./config.js";
import { Commit, listMergeCommitBranchCommits } from "./commit.js";

export interface PullRequest {
    htmlUrl: string;
    number: number;
    title: string;
    user: {
        login: string;
    };
    labels: {
        name: string;
    }[];
    mergeCommitSha: string;
    commits: Commit[];
    headRef?: string;
    baseRef?: string;
    mergedAtUnixTime?: number;
    childPullRequests?: PullRequest[];
}

declare type PullsListResponseData = {
    html_url: string;
    number: number;
    title: string;
    user: {
        login: string;
    };
    labels: {
        name?: string;
    }[];
    merge_commit_sha: string;
    merged_at: string;
    head?: {
        ref?: string;
        repo?: {
            full_name?: string;
        } | null;
    };
    base?: {
        ref?: string;
        repo?: {
            full_name?: string;
        } | null;
    };
};

interface ResolvedPullRequest {
    pullRequest: PullRequest;
    mergedAtMs: number;
    headRef?: string;
    baseRef?: string;
    isCrossRepo: boolean;
    usedLocalMergeCommits: boolean;
}

declare type PullsListCommitsResponseData = {
    sha: string;
    commit: {
        message: string;
    };
};

export function matchBranchPattern(branchName: string, pattern: string): boolean {
    let b = 0;
    let p = 0;
    let starIdx = -1;
    let matchIdx = 0;

    while (b < branchName.length) {
        if (p < pattern.length && (pattern[p] === "?" || pattern[p] === branchName[b])) {
            b++;
            p++;
        } else if (p < pattern.length && pattern[p] === "*") {
            starIdx = p;
            matchIdx = b;
            p++;
        } else if (starIdx !== -1) {
            p = starIdx + 1;
            matchIdx++;
            b = matchIdx;
        } else {
            return false;
        }
    }
    while (p < pattern.length && pattern[p] === "*") {
        p++;
    }
    return p === pattern.length;
}

export function shouldExpandNestedPullRequest(
    pullRequest: Pick<PullRequest, "labels">,
    nestedConfig: ConfigReleaseNestedPullRequest,
    headRef?: string,
    baseRef?: string,
    isCrossRepo = false,
): boolean {
    if (nestedConfig.mode === "exclude") {
        return false;
    }
    if (isCrossRepo || headRef == null || headRef.length === 0 || headRef === baseRef) {
        return false;
    }
    if (nestedConfig.labels.length === 0 && nestedConfig.branches.length === 0) {
        return true;
    }
    const labelNames = pullRequest.labels.map((x) => x.name);
    if (nestedConfig.labels.some((label) => labelNames.includes(label))) {
        return true;
    }
    if (nestedConfig.branches.some((pattern) => matchBranchPattern(headRef, pattern))) {
        return true;
    }
    return false;
}

export async function listPullRequests(
    client: GitHubClient,
    option: Option,
    config: Config,
    commits: Commit[],
    sinceUnixTime?: number,
    untilUnixTime?: number,
): Promise<[Commit, PullRequest | null][]> {
    const owner = option.repository.split("/")[0];
    const repository = option.repository.split("/")[1];
    const nestedConfig: ConfigReleaseNestedPullRequest = config.release.nestedPullRequest ?? {
        mode: defaultNestedPullRequestMode,
        labels: [],
        branches: [],
        maxDepth: defaultNestedPullRequestMaxDepth,
    };

    const selector = (data: PullsListResponseData, prCommits: Commit[], includeMergedAt: boolean): PullRequest => {
        const parsedMergedAt = Date.parse(data.merged_at);
        return {
            htmlUrl: data.html_url,
            number: data.number,
            title: data.title,
            user: data.user,
            labels: data.labels.filter((x) => x.name != undefined) as { name: string }[],
            mergeCommitSha: data.merge_commit_sha,
            commits: prCommits,
            ...(data.head?.ref ? { headRef: data.head.ref } : {}),
            ...(data.base?.ref ? { baseRef: data.base.ref } : {}),
            ...(includeMergedAt && !Number.isNaN(parsedMergedAt)
                ? { mergedAtUnixTime: Math.floor(parsedMergedAt / 1000) }
                : {}),
        };
    };

    const fetchRawMergedPage = async (
        base: string,
        page: number,
    ): Promise<{ rawCount: number; items: PullsListResponseData[] }> => {
        const response = await client.rest.pulls.list({
            owner: owner,
            repo: repository,
            state: "closed",
            sort: "updated",
            direction: "desc",
            base: base,
            per_page: 50,
            page: page,
        });
        if (400 <= response.status) {
            throw new Error(`cannot get pull requests`);
        }

        const items: PullsListResponseData[] = [];
        for (const data of response.data) {
            if (data.merged_at == null || data.merge_commit_sha == null || data.user == null) {
                continue;
            }
            items.push({
                html_url: data.html_url,
                number: data.number,
                title: data.title,
                user: data.user,
                labels: data.labels,
                merge_commit_sha: data.merge_commit_sha,
                merged_at: data.merged_at,
                head: data.head,
                base: data.base,
            });
        }
        return { rawCount: response.data.length, items };
    };

    const resolvePullRequestItem = async (
        data: PullsListResponseData,
        includeMergedAt: boolean,
    ): Promise<ResolvedPullRequest> => {
        const headRef = data.head?.ref;
        const baseRef = data.base?.ref;
        const headRepoFullName = data.head?.repo?.full_name;
        const baseRepoFullName = data.base?.repo?.full_name;
        const isCrossRepo =
            data.head?.repo === null ||
            (headRepoFullName != null &&
                baseRepoFullName != null &&
                headRepoFullName.toLowerCase() !== baseRepoFullName.toLowerCase());

        const normalizedLabels = data.labels.filter((x) => x.name != undefined) as { name: string }[];
        const willExpand = shouldExpandNestedPullRequest(
            { labels: normalizedLabels },
            nestedConfig,
            headRef,
            baseRef,
            isCrossRepo,
        );

        const { commits: prCommits, usedLocalMergeCommits } = await fetchPullRequestCommits(
            client,
            owner,
            repository,
            data.number,
            data.merge_commit_sha,
            willExpand,
        );

        const pullRequest = selector(data, prCommits, includeMergedAt);

        return {
            pullRequest,
            mergedAtMs: Date.parse(data.merged_at),
            headRef,
            baseRef,
            isCrossRepo,
            usedLocalMergeCommits,
        };
    };

    const find: (commits: Commit[], sha: string) => Commit | null = (targetCommits, sha) => {
        for (const commit of targetCommits) {
            if (commit.sha == sha) {
                return commit;
            }
        }
        return null;
    };

    const untilMs = untilUnixTime !== undefined ? untilUnixTime * 1000 : undefined;
    const map = new Map<string, ResolvedPullRequest>();
    for (let i = 1; i < 100; i++) {
        const { rawCount, items } = await fetchRawMergedPage(config.branch.baseBranch, i);
        let unmatched = 0;
        for (const item of items) {
            const foundCommit = find(commits, item.merge_commit_sha);
            if (foundCommit == null) {
                const mergedAtMs = Date.parse(item.merged_at);
                const isNewerThanTarget = untilMs !== undefined && !Number.isNaN(mergedAtMs) && mergedAtMs > untilMs;
                if (!isNewerThanTarget) {
                    unmatched += 1;
                }
                continue;
            }
            map.set(foundCommit.sha, await resolvePullRequestItem(item, false));
        }
        if (rawCount < 50) {
            break;
        }
        if (10 < unmatched) {
            break;
        }
    }

    if (nestedConfig.mode !== "exclude") {
        for (const resolved of map.values()) {
            const visitedPrNumbers = new Set<number>([resolved.pullRequest.number]);
            const visitedBranches = new Set<string>([config.branch.baseBranch]);
            await expandNestedPullRequests(
                resolved,
                nestedConfig,
                0,
                visitedPrNumbers,
                visitedBranches,
                sinceUnixTime,
                fetchRawMergedPage,
                resolvePullRequestItem,
            );
        }
    }

    const result: [Commit, PullRequest | null][] = [];

    for (const commit of commits) {
        result.push([commit, map.get(commit.sha)?.pullRequest ?? null]);
    }

    return result;
}

async function expandNestedPullRequests(
    parent: ResolvedPullRequest,
    nestedConfig: ConfigReleaseNestedPullRequest,
    depth: number,
    visitedPrNumbers: Set<number>,
    visitedBranches: Set<string>,
    windowStartUnixTime: number | undefined,
    fetchRawMergedPage: (base: string, page: number) => Promise<{ rawCount: number; items: PullsListResponseData[] }>,
    resolvePullRequestItem: (data: PullsListResponseData, includeMergedAt: boolean) => Promise<ResolvedPullRequest>,
): Promise<void> {
    if (depth >= nestedConfig.maxDepth) {
        return;
    }
    if (
        !shouldExpandNestedPullRequest(
            parent.pullRequest,
            nestedConfig,
            parent.headRef,
            parent.baseRef,
            parent.isCrossRepo,
        )
    ) {
        return;
    }
    const targetBaseBranch = parent.headRef!;
    if (visitedBranches.has(targetBaseBranch)) {
        return;
    }
    visitedBranches.add(targetBaseBranch);

    const parentCommitShas = new Set(parent.pullRequest.commits.map((x) => x.sha));
    // Primary matching checks whether the child PR's merge commit is in the parent PR's commit list.
    // Only fall back to merged_at window matching when a squash/rebase parent hit GitHub's 250-commit cap.
    const useTimeWindowFallback = !parent.usedLocalMergeCommits && parent.pullRequest.commits.length >= 250;

    const matchedChildren: ResolvedPullRequest[] = [];
    for (let page = 1; page <= 5; page++) {
        const { rawCount, items } = await fetchRawMergedPage(targetBaseBranch, page);
        let unmatched = 0;
        for (const item of items) {
            if (visitedPrNumbers.has(item.number)) {
                continue;
            }
            const candidateMergedAtMs = Date.parse(item.merged_at);
            const matchedBySha = parentCommitShas.has(item.merge_commit_sha);
            const matchedByTime =
                useTimeWindowFallback &&
                !Number.isNaN(candidateMergedAtMs) &&
                !Number.isNaN(parent.mergedAtMs) &&
                candidateMergedAtMs <= parent.mergedAtMs &&
                (windowStartUnixTime === undefined || candidateMergedAtMs >= windowStartUnixTime * 1000);

            if (!matchedBySha && !matchedByTime) {
                const isNewerThanParent =
                    !Number.isNaN(candidateMergedAtMs) &&
                    !Number.isNaN(parent.mergedAtMs) &&
                    candidateMergedAtMs > parent.mergedAtMs;
                if (!isNewerThanParent) {
                    unmatched += 1;
                }
                continue;
            }

            visitedPrNumbers.add(item.number);
            matchedChildren.push(await resolvePullRequestItem(item, true));
        }
        if (rawCount < 50 || 10 < unmatched) {
            break;
        }
    }

    if (matchedChildren.length > 0) {
        for (const child of matchedChildren) {
            await expandNestedPullRequests(
                child,
                nestedConfig,
                depth + 1,
                visitedPrNumbers,
                visitedBranches,
                windowStartUnixTime,
                fetchRawMergedPage,
                resolvePullRequestItem,
            );
        }
        parent.pullRequest.childPullRequests = matchedChildren.map((x) => x.pullRequest);
    }

    visitedBranches.delete(targetBaseBranch);
}

async function fetchPullRequestCommits(
    client: GitHubClient,
    owner: string,
    repository: string,
    number: number,
    mergeCommitSha: string,
    preferLocalMergeCommits: boolean,
): Promise<{ commits: Commit[]; usedLocalMergeCommits: boolean }> {
    if (preferLocalMergeCommits) {
        const localCommits = await listMergeCommitBranchCommits(mergeCommitSha);
        if (localCommits != null) {
            return { commits: localCommits, usedLocalMergeCommits: true };
        }
    }

    const apiCommits = await listCommits(client, owner, repository, number);
    if (!preferLocalMergeCommits && apiCommits.length >= 250) {
        const localCommits = await listMergeCommitBranchCommits(mergeCommitSha);
        if (localCommits != null) {
            return { commits: localCommits, usedLocalMergeCommits: true };
        }
    }

    return { commits: apiCommits, usedLocalMergeCommits: false };
}

async function listCommits(client: GitHubClient, owner: string, repository: string, number: number): Promise<Commit[]> {
    let commits: Commit[] = [];

    const selector: (data: PullsListCommitsResponseData) => Commit = (data) => {
        return {
            sha: data.sha,
            unixTime: 0,
            message: data.commit.message,
        };
    };
    const get: (page: number) => Promise<Commit[]> = async (page) => {
        const response = await client.rest.pulls.listCommits({
            owner: owner,
            repo: repository,
            pull_number: number,
            per_page: 50,
            page: page,
        });
        if (400 <= response.status) {
            throw new Error(`cannot get commits of #${number}`);
        }
        return response.data.map((x) => selector(x));
    };

    // can get max: 250
    for (const i of [1, 2, 3, 4, 5]) {
        const response = await get(i);
        commits = commits.concat(response);
        if (response.length < 50) {
            break;
        }
    }

    return commits;
}
