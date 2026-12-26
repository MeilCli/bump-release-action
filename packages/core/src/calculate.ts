import { Config, ConfigReleaseNestedPullRequestMode, defaultNestedPullRequestMode } from "./config.js";
import { PullRequest } from "./pull_request.js";
import { Commit } from "./commit.js";

export interface Changes {
    type: "commit" | "pull_request";
    unixTime: number;
    value: Commit | PullRequest;
}

export function calculateChanges(config: Config, commitAndPullRequests: [Commit, PullRequest | null][]): Changes[] {
    const result: Changes[] = [];
    const skipCommitShas = new Set<string>();
    const emittedPrNumbers = new Set<number>();
    const commitUnixTimeMap = new Map<string, number>();
    for (const [commit] of commitAndPullRequests) {
        commitUnixTimeMap.set(commit.sha, commit.unixTime);
    }

    const nestedMode: ConfigReleaseNestedPullRequestMode =
        config.release.nestedPullRequest?.mode ?? defaultNestedPullRequestMode;

    for (const [commit, pullRequest] of commitAndPullRequests) {
        if (pullRequest != null) {
            emitPullRequestChanges(
                pullRequest,
                nestedMode,
                commit.unixTime,
                commitUnixTimeMap,
                emittedPrNumbers,
                result,
            );
            collectPullRequestCommitShas(pullRequest, skipCommitShas);
            if (
                config.release.pullRequestCommit == "exclude" ||
                config.release.pullRequestCommit == "include_branch_commit_only"
            ) {
                continue;
            }
        }
        if (skipCommitShas.has(commit.sha)) {
            if (
                config.release.pullRequestCommit == "exclude" ||
                config.release.pullRequestCommit == "include_merge_commit_only"
            ) {
                continue;
            }
        }
        result.push({ type: "commit", unixTime: commit.unixTime, value: commit });
    }

    return result;
}

function collectPullRequestCommitShas(pullRequest: PullRequest, target: Set<string>): void {
    for (const commit of pullRequest.commits) {
        target.add(commit.sha);
    }
    if (pullRequest.childPullRequests == null) {
        return;
    }
    for (const child of pullRequest.childPullRequests) {
        if (child.mergeCommitSha.length > 0) {
            target.add(child.mergeCommitSha);
        }
        collectPullRequestCommitShas(child, target);
    }
}

function emitPullRequestChanges(
    pullRequest: PullRequest,
    nestedMode: ConfigReleaseNestedPullRequestMode,
    fallbackUnixTime: number,
    commitUnixTimeMap: Map<string, number>,
    emittedPrNumbers: Set<number>,
    result: Changes[],
): void {
    const children = pullRequest.childPullRequests ?? [];
    const hasChildren = nestedMode !== "exclude" && children.length > 0;
    const prUnixTime =
        commitUnixTimeMap.get(pullRequest.mergeCommitSha) ?? pullRequest.mergedAtUnixTime ?? fallbackUnixTime;

    if (nestedMode === "replace" && hasChildren) {
        for (const child of children) {
            emitPullRequestChanges(child, nestedMode, prUnixTime, commitUnixTimeMap, emittedPrNumbers, result);
        }
        return;
    }

    if (!emittedPrNumbers.has(pullRequest.number)) {
        emittedPrNumbers.add(pullRequest.number);
        result.push({
            type: "pull_request",
            unixTime: prUnixTime,
            value: pullRequest,
        });
    }

    if (nestedMode === "include" && hasChildren) {
        for (const child of children) {
            emitPullRequestChanges(child, nestedMode, prUnixTime, commitUnixTimeMap, emittedPrNumbers, result);
        }
    }
}
