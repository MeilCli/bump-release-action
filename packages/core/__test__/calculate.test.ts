import { describe, expect, test } from "@jest/globals";
import { calculateChanges, Changes } from "../src/calculate.js";
import { Commit } from "../src/commit.js";
import { ConfigReleasePullRequestCommit } from "../src/config.js";
import { PullRequest } from "../src/pull_request.js";
import { createCommit, createConfig, createPullRequest } from "./helpers/fixtures.js";

function summarize(changes: Changes[]): Array<{ type: Changes["type"]; unixTime: number; id: string }> {
    return changes.map((change) => ({
        type: change.type,
        unixTime: change.unixTime,
        id:
            change.type === "pull_request"
                ? (change.value as PullRequest).mergeCommitSha
                : (change.value as Commit).sha,
    }));
}

function createMixedHistory(): [Commit, PullRequest | null][] {
    const pr1Branch1 = createCommit({ sha: "c1-1", unixTime: 1 });
    const pr1Branch2 = createCommit({ sha: "c1-2", unixTime: 2 });
    const pr1Branch3 = createCommit({ sha: "c1-3", unixTime: 3 });
    const pr1Merge = createCommit({ sha: "c1", unixTime: 0 });
    const pr1 = createPullRequest({
        number: 1,
        mergeCommitSha: "c1",
        commits: [pr1Branch1, pr1Branch2, pr1Branch3],
    });

    const standalone1 = createCommit({ sha: "c2", unixTime: 4 });

    const pr2Branch1 = createCommit({ sha: "c3-1", unixTime: 6 });
    const pr2Branch2 = createCommit({ sha: "c3-2", unixTime: 7 });
    const pr2Merge = createCommit({ sha: "c3", unixTime: 5 });
    const pr2 = createPullRequest({
        number: 2,
        mergeCommitSha: "c3",
        commits: [pr2Branch1, pr2Branch2],
    });

    const standalone2 = createCommit({ sha: "c4", unixTime: 8 });
    const standalone3 = createCommit({ sha: "c5", unixTime: 9 });

    return [
        [pr1Merge, pr1],
        [pr1Branch1, null],
        [pr1Branch2, null],
        [pr1Branch3, null],
        [standalone1, null],
        [pr2Merge, pr2],
        [pr2Branch1, null],
        [pr2Branch2, null],
        [standalone2, null],
        [standalone3, null],
    ];
}

describe("calculateChanges", () => {
    test("returns an empty array when given no commits", () => {
        const config = createConfig();

        expect(calculateChanges(config, [])).toEqual([]);
    });

    test("returns only pull requests when history consists exclusively of pull requests under exclude", () => {
        const config = createConfig({ release: { pullRequestCommit: "exclude" } });
        const b1 = createCommit({ sha: "c1-1", unixTime: 1 });
        const b2 = createCommit({ sha: "c2-1", unixTime: 3 });
        const m1 = createCommit({ sha: "c1", unixTime: 0 });
        const m2 = createCommit({ sha: "c2", unixTime: 2 });

        const changes = calculateChanges(config, [
            [m1, createPullRequest({ number: 1, mergeCommitSha: "c1", commits: [b1] })],
            [b1, null],
            [m2, createPullRequest({ number: 2, mergeCommitSha: "c2", commits: [b2] })],
            [b2, null],
        ]);

        expect(summarize(changes)).toEqual([
            { type: "pull_request", unixTime: 0, id: "c1" },
            { type: "pull_request", unixTime: 2, id: "c2" },
        ]);
    });

    test("returns all commits when there are no associated pull requests", () => {
        const config = createConfig({ release: { pullRequestCommit: "exclude" } });
        const c1 = createCommit({ sha: "c1", unixTime: 10 });
        const c2 = createCommit({ sha: "c2", unixTime: 20 });
        const c3 = createCommit({ sha: "c3", unixTime: 30 });

        const changes = calculateChanges(config, [
            [c1, null],
            [c2, null],
            [c3, null],
        ]);

        expect(summarize(changes)).toEqual([
            { type: "commit", unixTime: 10, id: "c1" },
            { type: "commit", unixTime: 20, id: "c2" },
            { type: "commit", unixTime: 30, id: "c3" },
        ]);
    });

    test("excludes merge commits and PR branch commits when pullRequestCommit is 'exclude'", () => {
        const config = createConfig({ release: { pullRequestCommit: "exclude" } });

        const changes = calculateChanges(config, createMixedHistory());

        expect(summarize(changes)).toEqual([
            { type: "pull_request", unixTime: 0, id: "c1" },
            { type: "commit", unixTime: 4, id: "c2" },
            { type: "pull_request", unixTime: 5, id: "c3" },
            { type: "commit", unixTime: 8, id: "c4" },
            { type: "commit", unixTime: 9, id: "c5" },
        ]);
    });

    test("includes PR entries, merge commits, and PR branch commits when pullRequestCommit is 'include'", () => {
        const config = createConfig({ release: { pullRequestCommit: "include" } });

        const changes = calculateChanges(config, createMixedHistory());

        expect(summarize(changes)).toEqual([
            { type: "pull_request", unixTime: 0, id: "c1" },
            { type: "commit", unixTime: 0, id: "c1" },
            { type: "commit", unixTime: 1, id: "c1-1" },
            { type: "commit", unixTime: 2, id: "c1-2" },
            { type: "commit", unixTime: 3, id: "c1-3" },
            { type: "commit", unixTime: 4, id: "c2" },
            { type: "pull_request", unixTime: 5, id: "c3" },
            { type: "commit", unixTime: 5, id: "c3" },
            { type: "commit", unixTime: 6, id: "c3-1" },
            { type: "commit", unixTime: 7, id: "c3-2" },
            { type: "commit", unixTime: 8, id: "c4" },
            { type: "commit", unixTime: 9, id: "c5" },
        ]);
    });

    test("includes merge commits but excludes PR branch commits when pullRequestCommit is 'include_merge_commit_only'", () => {
        const config = createConfig({ release: { pullRequestCommit: "include_merge_commit_only" } });

        const changes = calculateChanges(config, createMixedHistory());

        expect(summarize(changes)).toEqual([
            { type: "pull_request", unixTime: 0, id: "c1" },
            { type: "commit", unixTime: 0, id: "c1" },
            { type: "commit", unixTime: 4, id: "c2" },
            { type: "pull_request", unixTime: 5, id: "c3" },
            { type: "commit", unixTime: 5, id: "c3" },
            { type: "commit", unixTime: 8, id: "c4" },
            { type: "commit", unixTime: 9, id: "c5" },
        ]);
    });

    test("includes PR branch commits but excludes merge commits when pullRequestCommit is 'include_branch_commit_only'", () => {
        const config = createConfig({ release: { pullRequestCommit: "include_branch_commit_only" } });

        const changes = calculateChanges(config, createMixedHistory());

        expect(summarize(changes)).toEqual([
            { type: "pull_request", unixTime: 0, id: "c1" },
            { type: "commit", unixTime: 1, id: "c1-1" },
            { type: "commit", unixTime: 2, id: "c1-2" },
            { type: "commit", unixTime: 3, id: "c1-3" },
            { type: "commit", unixTime: 4, id: "c2" },
            { type: "pull_request", unixTime: 5, id: "c3" },
            { type: "commit", unixTime: 6, id: "c3-1" },
            { type: "commit", unixTime: 7, id: "c3-2" },
            { type: "commit", unixTime: 8, id: "c4" },
            { type: "commit", unixTime: 9, id: "c5" },
        ]);
    });

    test.each<[ConfigReleasePullRequestCommit, Array<{ type: Changes["type"]; unixTime: number; id: string }>]>([
        ["exclude", [{ type: "pull_request", unixTime: 100, id: "squash-sha" }]],
        [
            "include",
            [
                { type: "pull_request", unixTime: 100, id: "squash-sha" },
                { type: "commit", unixTime: 100, id: "squash-sha" },
            ],
        ],
        [
            "include_merge_commit_only",
            [
                { type: "pull_request", unixTime: 100, id: "squash-sha" },
                { type: "commit", unixTime: 100, id: "squash-sha" },
            ],
        ],
        ["include_branch_commit_only", [{ type: "pull_request", unixTime: 100, id: "squash-sha" }]],
    ])("handles a pull request with zero branch commits under '%s'", (strategy, expected) => {
        const config = createConfig({ release: { pullRequestCommit: strategy } });
        const mergeCommit = createCommit({ sha: "squash-sha", unixTime: 100 });
        const pr = createPullRequest({ number: 10, mergeCommitSha: "squash-sha", commits: [] });

        const changes = calculateChanges(config, [[mergeCommit, pr]]);

        expect(summarize(changes)).toEqual(expected);
    });

    test("tracks PR branch commits even when interleaved with standalone commits in git log order", () => {
        const config = createConfig({ release: { pullRequestCommit: "exclude" } });
        const prBranchCommit = createCommit({ sha: "pr-branch-1", unixTime: 50 });
        const standaloneCommit = createCommit({ sha: "direct-1", unixTime: 60 });
        const mergeCommit = createCommit({ sha: "merge-1", unixTime: 70 });
        const pr = createPullRequest({ number: 5, mergeCommitSha: "merge-1", commits: [prBranchCommit] });

        const changes = calculateChanges(config, [
            [mergeCommit, pr],
            [standaloneCommit, null],
            [prBranchCommit, null],
        ]);

        expect(summarize(changes)).toEqual([
            { type: "pull_request", unixTime: 70, id: "merge-1" },
            { type: "commit", unixTime: 60, id: "direct-1" },
        ]);
    });

    test("replaces parent PR with nested child PRs (recursively), excludes child commits, and keeps parent when it has no children", () => {
        const config = createConfig({
            release: {
                pullRequestCommit: "exclude",
                nestedPullRequest: { mode: "replace", labels: [], branches: [], maxDepth: 2 },
            },
        });
        const grandChildCommit = createCommit({ sha: "gc-work", unixTime: 10 });
        const grandChildMerge = createCommit({ sha: "gc-merge", unixTime: 20 });
        const child2Commit = createCommit({ sha: "c2-work", unixTime: 30 });
        const child2Merge = createCommit({ sha: "c2-merge", unixTime: 40 });
        const epicMerge = createCommit({ sha: "epic-merge", unixTime: 50 });
        const leafMerge = createCommit({ sha: "leaf-merge", unixTime: 60 });

        const grandChildPr = createPullRequest({
            number: 101,
            mergeCommitSha: "gc-merge",
            mergedAtUnixTime: 25,
            commits: [grandChildCommit],
        });
        const child1Pr = createPullRequest({
            number: 100,
            mergeCommitSha: "c1-merge",
            mergedAtUnixTime: 35,
            commits: [grandChildMerge, grandChildCommit],
            childPullRequests: [grandChildPr],
        });
        const child2Pr = createPullRequest({
            number: 102,
            mergeCommitSha: "c2-merge",
            mergedAtUnixTime: 45,
            commits: [child2Commit],
        });
        const epicPr = createPullRequest({
            number: 10,
            mergeCommitSha: "epic-merge",
            commits: [child2Merge, child2Commit, grandChildMerge, grandChildCommit],
            childPullRequests: [child1Pr, child2Pr],
        });
        const leafPr = createPullRequest({
            number: 11,
            mergeCommitSha: "leaf-merge",
            commits: [],
        });

        const changes = calculateChanges(config, [
            [leafMerge, leafPr],
            [epicMerge, epicPr],
            [child2Merge, null],
            [child2Commit, null],
            [grandChildMerge, null],
            [grandChildCommit, null],
        ]);

        expect(summarize(changes)).toEqual([
            { type: "pull_request", unixTime: 60, id: "leaf-merge" },
            { type: "pull_request", unixTime: 20, id: "gc-merge" },
            { type: "pull_request", unixTime: 40, id: "c2-merge" },
        ]);
    });

    test("includes both parent and child PRs without duplicates under nestedPullRequest mode 'include' and ignores children under 'exclude'", () => {
        const childCommit = createCommit({ sha: "child-work", unixTime: 10 });
        const epicMerge = createCommit({ sha: "epic-merge", unixTime: 50 });
        const childPr = createPullRequest({
            number: 20,
            mergeCommitSha: "child-squash-sha",
            mergedAtUnixTime: 30,
            commits: [childCommit],
        });
        const epicPr = createPullRequest({
            number: 10,
            mergeCommitSha: "epic-merge",
            commits: [childCommit],
            childPullRequests: [childPr, childPr],
        });

        const included = calculateChanges(
            createConfig({
                release: {
                    pullRequestCommit: "exclude",
                    nestedPullRequest: { mode: "include", labels: [], branches: [], maxDepth: 1 },
                },
            }),
            [
                [epicMerge, epicPr],
                [childCommit, null],
            ],
        );
        expect(summarize(included)).toEqual([
            { type: "pull_request", unixTime: 50, id: "epic-merge" },
            { type: "pull_request", unixTime: 30, id: "child-squash-sha" },
        ]);

        const excluded = calculateChanges(
            createConfig({
                release: {
                    pullRequestCommit: "exclude",
                    nestedPullRequest: { mode: "exclude", labels: [], branches: [], maxDepth: 1 },
                },
            }),
            [
                [epicMerge, epicPr],
                [childCommit, null],
            ],
        );
        expect(summarize(excluded)).toEqual([{ type: "pull_request", unixTime: 50, id: "epic-merge" }]);

        const childWithoutTime = createPullRequest({
            number: 21,
            mergeCommitSha: "missing-from-map",
            commits: [],
        });
        const parentWithTimelessChild = createPullRequest({
            number: 12,
            mergeCommitSha: "epic-merge",
            commits: [],
            childPullRequests: [childWithoutTime],
        });
        const fallbackRes = calculateChanges(
            createConfig({
                release: {
                    pullRequestCommit: "exclude",
                    nestedPullRequest: { mode: "replace", labels: [], branches: [], maxDepth: 1 },
                },
            }),
            [[epicMerge, parentWithTimelessChild]],
        );
        expect(summarize(fallbackRes)).toEqual([{ type: "pull_request", unixTime: 50, id: "missing-from-map" }]);
    });

    test("combines nestedPullRequest with pullRequestCommit include/merge_only/branch_only and deduplicates shared children across parents", () => {
        const epicMergeA = createCommit({ sha: "epic-a", unixTime: 80 });
        const epicMergeB = createCommit({ sha: "epic-b", unixTime: 70 });
        const childCommit = createCommit({ sha: "child-c", unixTime: 40 });
        const sharedChild = createPullRequest({
            number: 30,
            mergeCommitSha: "child-squash",
            mergedAtUnixTime: 45,
            commits: [childCommit],
        });
        const epicA = createPullRequest({
            number: 1,
            mergeCommitSha: "epic-a",
            commits: [childCommit],
            childPullRequests: [sharedChild],
        });
        const epicB = createPullRequest({
            number: 2,
            mergeCommitSha: "epic-b",
            commits: [childCommit],
            childPullRequests: [sharedChild],
        });

        const includeRes = calculateChanges(
            createConfig({
                release: {
                    pullRequestCommit: "include",
                    nestedPullRequest: { mode: "replace", labels: [], branches: [], maxDepth: 1 },
                },
            }),
            [
                [epicMergeA, epicA],
                [epicMergeB, epicB],
                [childCommit, null],
            ],
        );
        expect(summarize(includeRes)).toEqual([
            { type: "pull_request", unixTime: 45, id: "child-squash" },
            { type: "commit", unixTime: 80, id: "epic-a" },
            { type: "commit", unixTime: 70, id: "epic-b" },
            { type: "commit", unixTime: 40, id: "child-c" },
        ]);

        const mergeOnlyRes = calculateChanges(
            createConfig({
                release: {
                    pullRequestCommit: "include_merge_commit_only",
                    nestedPullRequest: { mode: "replace", labels: [], branches: [], maxDepth: 1 },
                },
            }),
            [
                [epicMergeA, epicA],
                [childCommit, null],
            ],
        );
        expect(summarize(mergeOnlyRes)).toEqual([
            { type: "pull_request", unixTime: 45, id: "child-squash" },
            { type: "commit", unixTime: 80, id: "epic-a" },
        ]);

        const branchOnlyRes = calculateChanges(
            createConfig({
                release: {
                    pullRequestCommit: "include_branch_commit_only",
                    nestedPullRequest: { mode: "replace", labels: [], branches: [], maxDepth: 1 },
                },
            }),
            [
                [epicMergeA, epicA],
                [childCommit, null],
            ],
        );
        expect(summarize(branchOnlyRes)).toEqual([
            { type: "pull_request", unixTime: 45, id: "child-squash" },
            { type: "commit", unixTime: 40, id: "child-c" },
        ]);
    });
});
