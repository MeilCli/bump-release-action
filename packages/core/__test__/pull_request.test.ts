import { beforeEach, describe, expect, jest, test } from "@jest/globals";
import type { Commit } from "../src/commit.js";
import type { GitHubClient } from "../src/github.js";

const mockListMergeCommitBranchCommits = jest.fn<(sha: string) => Promise<Commit[] | null>>();

jest.unstable_mockModule("../src/commit.js", () => ({
    listMergeCommitBranchCommits: mockListMergeCommitBranchCommits,
}));

const { createCommit, createConfig, createOption } = await import("./helpers/fixtures.js");
const { listPullRequests, matchBranchPattern, shouldExpandNestedPullRequest } = await import("../src/pull_request.js");

interface MockPullResponseItem {
    html_url: string;
    number: number;
    title: string;
    user: { login: string } | null;
    labels: { name?: string }[];
    merged_at: string | null;
    merge_commit_sha: string | null;
    head?: {
        ref?: string;
        repo?: { full_name?: string } | null;
    };
    base?: {
        ref?: string;
        repo?: { full_name?: string } | null;
    };
}

function createMockPullItem(overrides: Partial<MockPullResponseItem> = {}): MockPullResponseItem {
    const number = overrides.number ?? 1;
    return {
        html_url: `https://github.com/owner/repo/pull/${number}`,
        number,
        title: `PR #${number}`,
        user: { login: "MeilCli" },
        labels: [{ name: "Feature" }],
        merged_at: "2026-01-01T00:00:00Z",
        merge_commit_sha: `merge-sha-${number}`,
        ...overrides,
    };
}

function createMockClient() {
    const pullsListMock = jest.fn<(params: unknown) => Promise<unknown>>();
    const pullsListCommitsMock = jest.fn<(params: unknown) => Promise<unknown>>();

    const client = {
        rest: {
            pulls: {
                list: pullsListMock,
                listCommits: pullsListCommitsMock,
            },
        },
    } as unknown as GitHubClient;

    return { client, pullsListMock, pullsListCommitsMock };
}

describe("matchBranchPattern", () => {
    test("matches exact strings, *, and ? wildcards safely without regex issues", () => {
        expect(matchBranchPattern("develop", "develop")).toBe(true);
        expect(matchBranchPattern("develop", "main")).toBe(false);
        expect(matchBranchPattern("epic/auth", "epic/*")).toBe(true);
        expect(matchBranchPattern("epic/v2/auth", "epic/*")).toBe(true);
        expect(matchBranchPattern("epic/a/b/a", "epic/*/a")).toBe(true);
        expect(matchBranchPattern("epic/a/b", "epic/*/a")).toBe(false);
        expect(matchBranchPattern("feature/auth", "epic/*")).toBe(false);
        expect(matchBranchPattern("release-1", "release-?")).toBe(true);
        expect(matchBranchPattern("release-12", "release-?")).toBe(false);
        expect(matchBranchPattern("epic/a+b.c(1)", "epic/a+b.c(?)")).toBe(true);
    });
});

describe("shouldExpandNestedPullRequest", () => {
    test("respects mode, label/branch filters, cross-repo fork guard, and self-branch guard", () => {
        const pr = { labels: [{ name: "Epic" }] };
        expect(
            shouldExpandNestedPullRequest(
                pr,
                { mode: "exclude", labels: [], branches: [], maxDepth: 1 },
                "epic/a",
                "master",
            ),
        ).toBe(false);
        expect(
            shouldExpandNestedPullRequest(
                pr,
                { mode: "replace", labels: [], branches: [], maxDepth: 1 },
                "epic/a",
                "master",
            ),
        ).toBe(true);
        expect(
            shouldExpandNestedPullRequest(
                pr,
                { mode: "replace", labels: ["Epic"], branches: ["develop"], maxDepth: 1 },
                "feature/x",
                "master",
            ),
        ).toBe(true);
        expect(
            shouldExpandNestedPullRequest(
                { labels: [{ name: "Feature" }] },
                { mode: "replace", labels: ["Epic"], branches: ["epic/*"], maxDepth: 1 },
                "epic/v2",
                "master",
            ),
        ).toBe(true);
        expect(
            shouldExpandNestedPullRequest(
                { labels: [{ name: "Feature" }] },
                { mode: "replace", labels: ["Epic"], branches: ["epic/*"], maxDepth: 1 },
                "feature/x",
                "master",
            ),
        ).toBe(false);
        // Cross-repo fork PRs and same-branch PRs are never expanded
        expect(
            shouldExpandNestedPullRequest(
                pr,
                { mode: "replace", labels: [], branches: [], maxDepth: 1 },
                "master",
                "master",
            ),
        ).toBe(false);
        expect(
            shouldExpandNestedPullRequest(
                pr,
                { mode: "replace", labels: [], branches: [], maxDepth: 1 },
                "epic/a",
                "master",
                true,
            ),
        ).toBe(false);
    });
});

describe("listPullRequests", () => {
    beforeEach(() => {
        mockListMergeCommitBranchCommits.mockReset().mockResolvedValue(null);
    });

    test("matches merged PRs by merge_commit_sha, preserves input commit order, and filters undefined label names", async () => {
        const { client, pullsListMock, pullsListCommitsMock } = createMockClient();
        pullsListMock.mockResolvedValueOnce({
            status: 200,
            data: [
                createMockPullItem({
                    number: 10,
                    title: "Add feature",
                    merge_commit_sha: "sha-2",
                    labels: [{ name: "Feature" }, { name: undefined }, { name: "Bug" }],
                }),
            ],
        });
        pullsListCommitsMock.mockResolvedValueOnce({
            status: 200,
            data: [{ sha: "branch-sha-1", commit: { message: "feature: branch work" } }],
        });

        const c1 = createCommit({ sha: "sha-1", unixTime: 300, message: "direct commit" });
        const c2 = createCommit({ sha: "sha-2", unixTime: 200, message: "Merge pull request #10" });
        const c3 = createCommit({ sha: "branch-sha-1", unixTime: 100, message: "feature: branch work" });

        const option = createOption({ repository: "owner/repo" });
        const config = createConfig({ branch: { baseBranch: "main" } });

        const result = await listPullRequests(client, option, config, [c1, c2, c3]);

        expect(pullsListMock).toHaveBeenCalledTimes(1);
        expect(pullsListMock).toHaveBeenCalledWith({
            owner: "owner",
            repo: "repo",
            state: "closed",
            sort: "updated",
            direction: "desc",
            base: "main",
            per_page: 50,
            page: 1,
        });
        expect(pullsListCommitsMock).toHaveBeenCalledWith({
            owner: "owner",
            repo: "repo",
            pull_number: 10,
            per_page: 50,
            page: 1,
        });
        expect(result).toEqual([
            [c1, null],
            [
                c2,
                {
                    htmlUrl: "https://github.com/owner/repo/pull/10",
                    number: 10,
                    title: "Add feature",
                    user: { login: "MeilCli" },
                    labels: [{ name: "Feature" }, { name: "Bug" }],
                    mergeCommitSha: "sha-2",
                    commits: [{ sha: "branch-sha-1", unixTime: 0, message: "feature: branch work" }],
                },
            ],
            [c3, null],
        ]);
    });

    test("skips PRs with null merged_at, merge_commit_sha, or user without fetching their commits", async () => {
        const { client, pullsListMock, pullsListCommitsMock } = createMockClient();
        pullsListMock.mockResolvedValueOnce({
            status: 200,
            data: [
                createMockPullItem({ number: 1, merged_at: null, merge_commit_sha: "sha-1" }),
                createMockPullItem({ number: 2, merge_commit_sha: null }),
                createMockPullItem({ number: 3, user: null, merge_commit_sha: "sha-3" }),
                createMockPullItem({ number: 4, merge_commit_sha: "sha-4" }),
            ],
        });
        pullsListCommitsMock.mockResolvedValueOnce({ status: 200, data: [] });

        const commits = [
            createCommit({ sha: "sha-1" }),
            createCommit({ sha: "sha-3" }),
            createCommit({ sha: "sha-4" }),
        ];

        const result = await listPullRequests(client, createOption(), createConfig(), commits);

        expect(pullsListCommitsMock).toHaveBeenCalledTimes(1);
        expect(pullsListCommitsMock).toHaveBeenCalledWith(expect.objectContaining({ pull_number: 4 }));
        expect(result[0][1]).toBeNull();
        expect(result[1][1]).toBeNull();
        expect(result[2][1]?.number).toBe(4);
    });

    test("paginates pulls.list when a full page of 50 merged PRs has <= 10 unmatched entries", async () => {
        const { client, pullsListMock, pullsListCommitsMock } = createMockClient();
        const page1Items = Array.from({ length: 50 }, (_, idx) =>
            createMockPullItem({ number: idx + 1, merge_commit_sha: `sha-${idx + 1}` }),
        );
        const page2Items = [createMockPullItem({ number: 51, merge_commit_sha: "sha-51" })];

        pullsListMock.mockResolvedValueOnce({ status: 200, data: page1Items });
        pullsListMock.mockResolvedValueOnce({ status: 200, data: page2Items });
        pullsListCommitsMock.mockResolvedValue({ status: 200, data: [] });

        const commits = [
            ...Array.from({ length: 40 }, (_, idx) => createCommit({ sha: `sha-${idx + 1}` })),
            createCommit({ sha: "sha-51" }),
        ];

        const result = await listPullRequests(client, createOption(), createConfig(), commits);

        expect(pullsListMock).toHaveBeenCalledTimes(2);
        expect(pullsListMock).toHaveBeenNthCalledWith(1, expect.objectContaining({ page: 1 }));
        expect(pullsListMock).toHaveBeenNthCalledWith(2, expect.objectContaining({ page: 2 }));
        expect(result[result.length - 1][1]?.number).toBe(51);
    });

    test("stops paginating pulls.list early when unmatched PRs on a full page exceed 10", async () => {
        const { client, pullsListMock, pullsListCommitsMock } = createMockClient();
        const page1Items = Array.from({ length: 50 }, (_, idx) =>
            createMockPullItem({ number: idx + 1, merge_commit_sha: `sha-${idx + 1}` }),
        );

        pullsListMock.mockResolvedValueOnce({ status: 200, data: page1Items });
        pullsListCommitsMock.mockResolvedValue({ status: 200, data: [] });

        const commits = Array.from({ length: 39 }, (_, idx) => createCommit({ sha: `sha-${idx + 1}` }));

        const result = await listPullRequests(client, createOption(), createConfig(), commits);

        expect(pullsListMock).toHaveBeenCalledTimes(1);
        expect(result).toHaveLength(39);
        expect(result.every(([, pr]) => pr !== null)).toBe(true);
    });

    test("paginates pulls.listCommits across multiple pages and upgrades to local merge commits when >= 250 commits", async () => {
        const { client, pullsListMock, pullsListCommitsMock } = createMockClient();
        const bigMergeSha = "a".repeat(40);
        pullsListMock.mockResolvedValueOnce({
            status: 200,
            data: [createMockPullItem({ number: 7, merge_commit_sha: bigMergeSha })],
        });
        for (let page = 1; page <= 5; page++) {
            const pageCommits = Array.from({ length: 50 }, (_, idx) => ({
                sha: `p${page}-c${idx + 1}`,
                commit: { message: `commit ${page}-${idx + 1}` },
            }));
            pullsListCommitsMock.mockResolvedValueOnce({ status: 200, data: pageCommits });
        }
        const localCommits = Array.from({ length: 300 }, (_, idx) =>
            createCommit({ sha: `local-${idx + 1}`, unixTime: idx + 1 }),
        );
        mockListMergeCommitBranchCommits.mockResolvedValueOnce(localCommits);

        const result = await listPullRequests(client, createOption(), createConfig(), [
            createCommit({ sha: bigMergeSha }),
        ]);

        expect(pullsListCommitsMock).toHaveBeenCalledTimes(5);
        expect(mockListMergeCommitBranchCommits).toHaveBeenCalledWith(bigMergeSha);
        expect(result[0][1]?.commits).toHaveLength(300);
    });

    test("keeps 250 API commits when local merge commit lookup returns null", async () => {
        const { client, pullsListMock, pullsListCommitsMock } = createMockClient();
        pullsListMock.mockResolvedValueOnce({
            status: 200,
            data: [createMockPullItem({ number: 7, merge_commit_sha: "sha-7" })],
        });
        for (let page = 1; page <= 5; page++) {
            const pageCommits = Array.from({ length: 50 }, (_, idx) => ({
                sha: `p${page}-c${idx + 1}`,
                commit: { message: `commit ${page}-${idx + 1}` },
            }));
            pullsListCommitsMock.mockResolvedValueOnce({ status: 200, data: pageCommits });
        }

        const result = await listPullRequests(client, createOption(), createConfig(), [createCommit({ sha: "sha-7" })]);

        expect(pullsListCommitsMock).toHaveBeenCalledTimes(5);
        expect(result[0][1]?.commits).toHaveLength(250);
    });

    test("stops paginating pulls.listCommits when a page returns fewer than 50 commits", async () => {
        const { client, pullsListMock, pullsListCommitsMock } = createMockClient();
        pullsListMock.mockResolvedValueOnce({
            status: 200,
            data: [createMockPullItem({ number: 8, merge_commit_sha: "sha-8" })],
        });
        pullsListCommitsMock.mockResolvedValueOnce({
            status: 200,
            data: Array.from({ length: 50 }, (_, idx) => ({
                sha: `p1-c${idx + 1}`,
                commit: { message: `msg ${idx + 1}` },
            })),
        });
        pullsListCommitsMock.mockResolvedValueOnce({
            status: 200,
            data: [{ sha: "p2-c1", commit: { message: "final commit" } }],
        });

        const result = await listPullRequests(client, createOption(), createConfig(), [createCommit({ sha: "sha-8" })]);

        expect(pullsListCommitsMock).toHaveBeenCalledTimes(2);
        expect(result[0][1]?.commits).toHaveLength(51);
        expect(result[0][1]?.commits[50]).toEqual({ sha: "p2-c1", unixTime: 0, message: "final commit" });
    });

    test("expands nested child PRs recursively up to maxDepth, skips unmatched children without fetching their commits, and prefers local merge commits", async () => {
        const { client, pullsListMock, pullsListCommitsMock } = createMockClient();
        const epicMergeSha = "c".repeat(40);
        const subEpicMergeSha = "d".repeat(40);
        const grandChildMergeSha = "f".repeat(40);

        mockListMergeCommitBranchCommits.mockImplementation(async (sha) => {
            if (sha === epicMergeSha) {
                return [
                    createCommit({ sha: subEpicMergeSha, unixTime: 200 }),
                    createCommit({ sha: "child-direct-sha", unixTime: 180 }),
                ];
            }
            if (sha === subEpicMergeSha) {
                return [createCommit({ sha: grandChildMergeSha, unixTime: 150 })];
            }
            if (sha === grandChildMergeSha) {
                return [createCommit({ sha: "depth-3-sha", unixTime: 120 })];
            }
            return null;
        });

        pullsListMock.mockImplementation(async (params) => {
            const base = (params as { base: string }).base;
            if (base === "master") {
                return {
                    status: 200,
                    data: [
                        createMockPullItem({
                            number: 100,
                            title: "Develop release",
                            merge_commit_sha: epicMergeSha,
                            merged_at: "2026-02-01T00:00:00Z",
                            head: { ref: "develop", repo: { full_name: "owner/repo" } },
                            base: { ref: "master", repo: { full_name: "owner/repo" } },
                        }),
                    ],
                };
            }
            if (base === "develop") {
                return {
                    status: 200,
                    data: [
                        createMockPullItem({
                            number: 101,
                            title: "Sub-epic PR",
                            merge_commit_sha: subEpicMergeSha,
                            merged_at: "2026-01-20T00:00:00Z",
                            head: { ref: "epic/auth", repo: { full_name: "owner/repo" } },
                            base: { ref: "develop", repo: { full_name: "owner/repo" } },
                        }),
                        createMockPullItem({
                            number: 102,
                            title: "Direct feature PR",
                            merge_commit_sha: "child-direct-sha",
                            merged_at: "2026-01-19T00:00:00Z",
                            head: { ref: "feature/ui", repo: { full_name: "owner/repo" } },
                            base: { ref: "develop", repo: { full_name: "owner/repo" } },
                        }),
                        createMockPullItem({
                            number: 99,
                            title: "Stale PR from previous release",
                            merge_commit_sha: "stale-old-sha",
                            merged_at: "2025-12-01T00:00:00Z",
                            head: { ref: "feature/old", repo: { full_name: "owner/repo" } },
                            base: { ref: "develop", repo: { full_name: "owner/repo" } },
                        }),
                    ],
                };
            }
            if (base === "epic/auth") {
                return {
                    status: 200,
                    data: [
                        createMockPullItem({
                            number: 103,
                            title: "Expandable grandchild PR (stopped by maxDepth)",
                            merge_commit_sha: grandChildMergeSha,
                            merged_at: "2026-01-15T00:00:00Z",
                            head: { ref: "epic/oauth", repo: { full_name: "owner/repo" } },
                            base: { ref: "epic/auth", repo: { full_name: "owner/repo" } },
                        }),
                    ],
                };
            }
            if (base === "epic/oauth") {
                return {
                    status: 200,
                    data: [
                        createMockPullItem({
                            number: 104,
                            title: "Depth 3 PR that must not be fetched",
                            merge_commit_sha: "depth-3-sha",
                            merged_at: "2026-01-10T00:00:00Z",
                            head: { ref: "feature/token", repo: { full_name: "owner/repo" } },
                            base: { ref: "epic/oauth", repo: { full_name: "owner/repo" } },
                        }),
                    ],
                };
            }
            return { status: 200, data: [] };
        });

        pullsListCommitsMock.mockResolvedValue({ status: 200, data: [] });

        const config = createConfig({
            branch: { baseBranch: "master" },
            release: {
                nestedPullRequest: {
                    mode: "replace",
                    labels: [],
                    branches: ["develop", "epic/*"],
                    maxDepth: 2,
                },
            },
        });

        const result = await listPullRequests(client, createOption({ repository: "owner/repo" }), config, [
            createCommit({ sha: epicMergeSha, unixTime: 300 }),
        ]);

        const parentPr = result[0][1]!;
        expect(parentPr.number).toBe(100);
        expect(parentPr.childPullRequests?.map((x) => x.number)).toEqual([101, 102]);
        expect(parentPr.childPullRequests?.[0].mergedAtUnixTime).toBe(
            Math.floor(Date.parse("2026-01-20T00:00:00Z") / 1000),
        );
        expect(parentPr.childPullRequests?.[0].childPullRequests?.map((x) => x.number)).toEqual([103]);
        expect(parentPr.childPullRequests?.[0].childPullRequests?.[0].childPullRequests).toBeUndefined();
        expect(parentPr.childPullRequests?.[1].childPullRequests).toBeUndefined();
        // Local merge commits were used for #100, #101, and #103 without calling pulls.listCommits
        expect(pullsListCommitsMock).not.toHaveBeenCalledWith(expect.objectContaining({ pull_number: 100 }));
        expect(pullsListCommitsMock).not.toHaveBeenCalledWith(expect.objectContaining({ pull_number: 101 }));
        // Unmatched stale PR #99 must NOT trigger pulls.listCommits
        expect(pullsListCommitsMock).not.toHaveBeenCalledWith(expect.objectContaining({ pull_number: 99 }));
        // Non-matching feature/ui branch and depth-capped epic/oauth branch must NOT trigger pulls.list
        expect(pullsListMock).not.toHaveBeenCalledWith(expect.objectContaining({ base: "feature/ui" }));
        expect(pullsListMock).not.toHaveBeenCalledWith(expect.objectContaining({ base: "epic/oauth" }));
    });

    test("prevents infinite loops on branch cycles, deduplicates visited PRs, and skips deleted-fork / cross-repo PRs", async () => {
        const { client, pullsListMock, pullsListCommitsMock } = createMockClient();
        const epicASha = "1".repeat(40);
        const epicBSha = "2".repeat(40);
        const deletedForkSha = "3".repeat(40);
        const crossRepoSha = "4".repeat(40);

        mockListMergeCommitBranchCommits.mockImplementation(async (sha) => {
            if (sha === epicASha) {
                return [createCommit({ sha: epicBSha }), createCommit({ sha: "back-merge-master" })];
            }
            if (sha === epicBSha) {
                return [createCommit({ sha: "back-to-a" }), createCommit({ sha: "dup-sha" })];
            }
            return null;
        });

        pullsListMock.mockImplementation(async (params) => {
            const base = (params as { base: string }).base;
            if (base === "master") {
                return {
                    status: 200,
                    data: [
                        createMockPullItem({
                            number: 300,
                            merge_commit_sha: epicASha,
                            head: { ref: "epic/a", repo: { full_name: "owner/repo" } },
                            base: { ref: "master", repo: { full_name: "owner/repo" } },
                        }),
                        createMockPullItem({
                            number: 301,
                            merge_commit_sha: deletedForkSha,
                            head: { ref: "epic/deleted-fork", repo: null },
                            base: { ref: "master", repo: { full_name: "owner/repo" } },
                        }),
                        createMockPullItem({
                            number: 302,
                            merge_commit_sha: crossRepoSha,
                            head: { ref: "epic/from-fork", repo: { full_name: "other/repo" } },
                            base: { ref: "master", repo: { full_name: "owner/repo" } },
                        }),
                    ],
                };
            }
            if (base === "epic/a") {
                return {
                    status: 200,
                    data: [
                        createMockPullItem({
                            number: 303,
                            merge_commit_sha: epicBSha,
                            head: { ref: "epic/b", repo: { full_name: "owner/repo" } },
                            base: { ref: "epic/a", repo: { full_name: "owner/repo" } },
                        }),
                        createMockPullItem({
                            number: 304,
                            merge_commit_sha: "back-merge-master",
                            head: { ref: "master", repo: { full_name: "owner/repo" } },
                            base: { ref: "epic/a", repo: { full_name: "owner/repo" } },
                        }),
                    ],
                };
            }
            if (base === "epic/b") {
                return {
                    status: 200,
                    data: [
                        createMockPullItem({
                            number: 305,
                            merge_commit_sha: "back-to-a",
                            head: { ref: "epic/a", repo: { full_name: "owner/repo" } },
                            base: { ref: "epic/b", repo: { full_name: "owner/repo" } },
                        }),
                        // Duplicate PR #303 must be skipped by visitedPrNumbers
                        createMockPullItem({
                            number: 303,
                            merge_commit_sha: "dup-sha",
                            head: { ref: "epic/other", repo: { full_name: "owner/repo" } },
                            base: { ref: "epic/b", repo: { full_name: "owner/repo" } },
                        }),
                    ],
                };
            }
            return { status: 200, data: [] };
        });

        pullsListCommitsMock.mockResolvedValue({ status: 200, data: [] });

        const config = createConfig({
            branch: { baseBranch: "master" },
            release: {
                nestedPullRequest: {
                    mode: "replace",
                    labels: [],
                    branches: [],
                    maxDepth: 5,
                },
            },
        });

        const result = await listPullRequests(client, createOption({ repository: "owner/repo" }), config, [
            createCommit({ sha: epicASha, unixTime: 300 }),
            createCommit({ sha: deletedForkSha, unixTime: 200 }),
            createCommit({ sha: crossRepoSha, unixTime: 100 }),
        ]);

        // Cycle epic/a -> epic/b -> epic/a and master back-merge terminate cleanly
        const pr300 = result[0][1]!;
        expect(pr300.childPullRequests?.map((x) => x.number)).toEqual([303, 304]);
        expect(pr300.childPullRequests?.[0].childPullRequests?.map((x) => x.number)).toEqual([305]);
        expect(pr300.childPullRequests?.[0].childPullRequests?.[0].childPullRequests).toBeUndefined();
        // Deleted fork (#301) and cross-repo fork (#302) must NOT be expanded
        expect(result[1][1]?.childPullRequests).toBeUndefined();
        expect(result[2][1]?.childPullRequests).toBeUndefined();
        expect(pullsListMock).not.toHaveBeenCalledWith(expect.objectContaining({ base: "epic/deleted-fork" }));
        expect(pullsListMock).not.toHaveBeenCalledWith(expect.objectContaining({ base: "epic/from-fork" }));
        // Base branch "master" was only queried once (never re-queried from back-merge #304)
        expect(pullsListMock.mock.calls.filter((c) => (c[0] as { base: string }).base === "master")).toHaveLength(1);
    });

    test("falls back to sinceUnixTime merged_at window for >250-commit squash epics and excludes pre-window, post-parent, and local-merge false matches", async () => {
        const { client, pullsListMock, pullsListCommitsMock } = createMockClient();
        const squashSha = "e".repeat(40);
        const squashMergedAtUnix = Math.floor(Date.parse("2026-02-10T00:00:00Z") / 1000);
        const sinceUnixTime = Math.floor(Date.parse("2026-02-01T00:00:00Z") / 1000);

        pullsListMock.mockImplementation(async (params) => {
            const base = (params as { base: string }).base;
            if (base === "master") {
                return {
                    status: 200,
                    data: [
                        createMockPullItem({
                            number: 200,
                            title: "Squashed Epic",
                            merge_commit_sha: squashSha,
                            merged_at: "2026-02-10T00:00:00Z",
                            labels: [{ name: "Epic" }],
                            head: { ref: "epic/huge", repo: { full_name: "owner/repo" } },
                            base: { ref: "master", repo: { full_name: "owner/repo" } },
                        }),
                    ],
                };
            }
            if (base === "epic/huge") {
                return {
                    status: 200,
                    data: [
                        createMockPullItem({
                            number: 202,
                            title: "After-parent child",
                            merge_commit_sha: "after-sha",
                            merged_at: "2026-02-15T00:00:00Z",
                            head: { ref: "feature/b", repo: { full_name: "owner/repo" } },
                            base: { ref: "epic/huge", repo: { full_name: "owner/repo" } },
                        }),
                        createMockPullItem({
                            number: 201,
                            title: "In-window child",
                            merge_commit_sha: "not-in-first-250",
                            merged_at: "2026-02-05T00:00:00Z",
                            head: { ref: "feature/a", repo: { full_name: "owner/repo" } },
                            base: { ref: "epic/huge", repo: { full_name: "owner/repo" } },
                        }),
                        createMockPullItem({
                            number: 203,
                            title: "Pre-window child from earlier release",
                            merge_commit_sha: "before-since-sha",
                            merged_at: "2026-01-15T00:00:00Z",
                            head: { ref: "feature/old", repo: { full_name: "owner/repo" } },
                            base: { ref: "epic/huge", repo: { full_name: "owner/repo" } },
                        }),
                    ],
                };
            }
            return { status: 200, data: [] };
        });

        pullsListCommitsMock.mockImplementation(async (params) => {
            const pullNumber = (params as { pull_number: number }).pull_number;
            if (pullNumber === 200) {
                return {
                    status: 200,
                    data: Array.from({ length: 50 }, (_, idx) => ({
                        sha: `epic-c-${idx}`,
                        commit: { message: `msg ${idx}` },
                    })),
                };
            }
            return { status: 200, data: [] };
        });

        const config = createConfig({
            branch: { baseBranch: "master" },
            release: {
                nestedPullRequest: {
                    mode: "replace",
                    labels: ["Epic"],
                    branches: [],
                    maxDepth: 1,
                },
            },
        });

        // Notice squashSha.unixTime === squashMergedAtUnix (real GitHub squash behavior);
        // sinceUnixTime provides the true lower bound from the previous release.
        const squashResult = await listPullRequests(
            client,
            createOption({ repository: "owner/repo" }),
            config,
            [createCommit({ sha: squashSha, unixTime: squashMergedAtUnix })],
            sinceUnixTime,
        );
        expect(squashResult[0][1]?.childPullRequests?.map((x) => x.number)).toEqual([201]);

        // When local merge commits succeed with >= 250 commits (usedLocalMergeCommits = true),
        // time-window fallback stays disabled so unmatched SHAs do NOT falsely match by timestamp.
        mockListMergeCommitBranchCommits.mockResolvedValueOnce(
            Array.from({ length: 260 }, (_, idx) => createCommit({ sha: `local-c-${idx}` })),
        );
        const localMergeResult = await listPullRequests(
            client,
            createOption({ repository: "owner/repo" }),
            config,
            [createCommit({ sha: squashSha, unixTime: squashMergedAtUnix })],
            sinceUnixTime,
        );
        expect(localMergeResult[0][1]?.childPullRequests).toBeUndefined();
    });

    test("paginates nested child PRs past >10 newer PRs (isNewerThanParent guard) and early-stops on >10 older unmatched PRs", async () => {
        const { client, pullsListMock, pullsListCommitsMock } = createMockClient();
        const epicMergeSha = "e".repeat(40);
        const childMatchSha = "f".repeat(40);

        pullsListMock.mockImplementation(async (params: unknown) => {
            const { base, page } = params as { base: string; page: number };
            if (base === "master") {
                return {
                    status: 200,
                    data: [
                        createMockPullItem({
                            number: 500,
                            title: "Release develop",
                            merge_commit_sha: epicMergeSha,
                            merged_at: "2024-06-01T00:00:00Z",
                            head: { ref: "develop", repo: { full_name: "Owner/Repo" } },
                            base: { ref: "master", repo: { full_name: "owner/repo" } },
                        }),
                    ],
                };
            }
            if (base === "develop" && page === 1) {
                // 50 PRs on page 1, all merged AFTER parent (2024-06-01) -> must NOT trigger unmatched > 10 break.
                return {
                    status: 200,
                    data: Array.from({ length: 50 }, (_, idx) =>
                        createMockPullItem({
                            number: 600 + idx,
                            merge_commit_sha: `newer-${idx}`,
                            merged_at: "2024-07-01T00:00:00Z",
                            head: { ref: `feat/newer-${idx}`, repo: { full_name: "owner/repo" } },
                            base: { ref: "develop", repo: { full_name: "owner/repo" } },
                        }),
                    ),
                };
            }
            if (base === "develop" && page === 2) {
                return {
                    status: 200,
                    data: [
                        createMockPullItem({
                            number: 450,
                            title: "Matched child on page 2",
                            merge_commit_sha: childMatchSha,
                            merged_at: "2024-05-15T00:00:00Z",
                            head: { ref: "feat/old-match", repo: { full_name: "owner/repo" } },
                            base: { ref: "develop", repo: { full_name: "owner/repo" } },
                        }),
                    ],
                };
            }
            return { status: 200, data: [] };
        });

        pullsListCommitsMock.mockImplementation(async (params: unknown) => {
            const { pull_number } = params as { pull_number: number };
            if (pull_number === 500) {
                return { status: 200, data: [{ sha: childMatchSha, commit: { message: "child" } }] };
            }
            return { status: 200, data: [] };
        });

        const config = createConfig({
            release: {
                nestedPullRequest: { mode: "replace", labels: [], branches: ["develop"], maxDepth: 1 },
            },
        });

        const result = await listPullRequests(client, createOption({ repository: "owner/repo" }), config, [
            createCommit({ sha: epicMergeSha, unixTime: 1717200000 }),
        ]);

        // Case-insensitive Owner/Repo === owner/repo matched, and page 2 of develop was fetched past 50 newer PRs.
        expect(result[0][1]?.childPullRequests?.map((x) => x.number)).toEqual([450]);
        expect(pullsListMock).toHaveBeenCalledWith(expect.objectContaining({ base: "develop", page: 2 }));

        // Companion case: >10 older unmatched PRs on page 1 trigger early stop before page 2.
        pullsListMock.mockClear();
        pullsListMock.mockImplementation(async (params: unknown) => {
            const { base, page } = params as { base: string; page: number };
            if (base === "master") {
                return {
                    status: 200,
                    data: [
                        createMockPullItem({
                            number: 501,
                            merge_commit_sha: epicMergeSha,
                            merged_at: "2024-06-01T00:00:00Z",
                            head: { ref: "develop", repo: { full_name: "owner/repo" } },
                            base: { ref: "master", repo: { full_name: "owner/repo" } },
                        }),
                    ],
                };
            }
            if (base === "develop" && page === 1) {
                return {
                    status: 200,
                    data: Array.from({ length: 50 }, (_, idx) =>
                        createMockPullItem({
                            number: 300 + idx,
                            merge_commit_sha: `older-unmatched-${idx}`,
                            merged_at: "2024-04-01T00:00:00Z",
                            head: { ref: `feat/older-${idx}`, repo: { full_name: "owner/repo" } },
                            base: { ref: "develop", repo: { full_name: "owner/repo" } },
                        }),
                    ),
                };
            }
            return { status: 200, data: [] };
        });

        const earlyStopRes = await listPullRequests(client, createOption({ repository: "owner/repo" }), config, [
            createCommit({ sha: epicMergeSha, unixTime: 1717200000 }),
        ]);
        expect(earlyStopRes[0][1]?.childPullRequests).toBeUndefined();
        expect(pullsListMock).not.toHaveBeenCalledWith(expect.objectContaining({ base: "develop", page: 2 }));
    });

    test("supports sibling epic PRs from the same branch (backtracking) and top-level untilUnixTime pagination guard", async () => {
        const { client, pullsListMock, pullsListCommitsMock } = createMockClient();
        const targetTime = Math.floor(Date.parse("2024-06-01T00:00:00Z") / 1000);

        pullsListMock.mockImplementation(async (params: unknown) => {
            const { base, page } = params as { base: string; page: number };
            if (base === "master" && page === 1) {
                // 50 PRs merged AFTER targetTime -> top-level untilUnixTime guard allows reaching page 2.
                return {
                    status: 200,
                    data: Array.from({ length: 50 }, (_, idx) =>
                        createMockPullItem({
                            number: 900 + idx,
                            merge_commit_sha: `future-${idx}`,
                            merged_at: "2024-08-01T00:00:00Z",
                        }),
                    ),
                };
            }
            if (base === "master" && page === 2) {
                // Two sibling PRs both merged from 'develop' in the same release.
                return {
                    status: 200,
                    data: [
                        createMockPullItem({
                            number: 10,
                            merge_commit_sha: "merge-10",
                            merged_at: "2024-06-01T00:00:00Z",
                            head: { ref: "develop", repo: { full_name: "owner/repo" } },
                            base: { ref: "master", repo: { full_name: "owner/repo" } },
                        }),
                        createMockPullItem({
                            number: 11,
                            merge_commit_sha: "merge-11",
                            merged_at: "2024-05-20T00:00:00Z",
                            head: { ref: "develop", repo: { full_name: "owner/repo" } },
                            base: { ref: "master", repo: { full_name: "owner/repo" } },
                        }),
                    ],
                };
            }
            if (base === "develop") {
                return {
                    status: 200,
                    data: [
                        createMockPullItem({
                            number: 101,
                            merge_commit_sha: "child-10",
                            merged_at: "2024-05-30T00:00:00Z",
                            head: { ref: "feat/a", repo: { full_name: "owner/repo" } },
                            base: { ref: "develop", repo: { full_name: "owner/repo" } },
                        }),
                        createMockPullItem({
                            number: 102,
                            merge_commit_sha: "child-11",
                            merged_at: "2024-05-15T00:00:00Z",
                            head: { ref: "feat/b", repo: { full_name: "owner/repo" } },
                            base: { ref: "develop", repo: { full_name: "owner/repo" } },
                        }),
                    ],
                };
            }
            return { status: 200, data: [] };
        });

        pullsListCommitsMock.mockImplementation(async (params: unknown) => {
            const { pull_number } = params as { pull_number: number };
            if (pull_number === 10) {
                return { status: 200, data: [{ sha: "child-10", commit: { message: "a" } }] };
            }
            if (pull_number === 11) {
                return { status: 200, data: [{ sha: "child-11", commit: { message: "b" } }] };
            }
            return { status: 200, data: [] };
        });

        const config = createConfig({
            release: { nestedPullRequest: { mode: "replace", labels: [], branches: ["develop"], maxDepth: 1 } },
        });
        const commits = [
            createCommit({ sha: "merge-10", unixTime: targetTime }),
            createCommit({ sha: "merge-11", unixTime: targetTime - 86400 }),
        ];

        const result = await listPullRequests(
            client,
            createOption({ repository: "owner/repo" }),
            config,
            commits,
            undefined,
            targetTime,
        );

        expect(result[0][1]?.childPullRequests?.map((x) => x.number)).toEqual([101]);
        expect(result[1][1]?.childPullRequests?.map((x) => x.number)).toEqual([102]);
    });

    test("throws when pulls.list returns status >= 400", async () => {
        const { client, pullsListMock } = createMockClient();
        pullsListMock.mockResolvedValueOnce({ status: 500, data: [] });

        await expect(listPullRequests(client, createOption(), createConfig(), [])).rejects.toThrow(
            "cannot get pull requests",
        );
    });

    test("throws when pulls.listCommits returns status >= 400", async () => {
        const { client, pullsListMock, pullsListCommitsMock } = createMockClient();
        pullsListMock.mockResolvedValueOnce({
            status: 200,
            data: [createMockPullItem({ number: 42, merge_commit_sha: "sha-42" })],
        });
        pullsListCommitsMock.mockResolvedValueOnce({ status: 403, data: [] });

        await expect(
            listPullRequests(client, createOption(), createConfig(), [createCommit({ sha: "sha-42" })]),
        ).rejects.toThrow("cannot get commits of #42");
    });
});
