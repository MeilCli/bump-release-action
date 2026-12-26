import { describe, expect, jest, test } from "@jest/globals";
import type { GitHub } from "@actions/github/lib/utils";
import { listPullRequests } from "../src/pull_request.js";
import { createCommit, createConfig, createOption } from "./helpers/fixtures.js";

interface MockPullResponseItem {
    html_url: string;
    number: number;
    title: string;
    user: { login: string } | null;
    labels: { name?: string }[];
    merged_at: string | null;
    merge_commit_sha: string | null;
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
    } as unknown as InstanceType<typeof GitHub>;

    return { client, pullsListMock, pullsListCommitsMock };
}

describe("listPullRequests", () => {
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

        // 40 matched + 10 unmatched on page 1 (unmatched == 10 does not trigger 10 < unmatched)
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

        // 39 matched + 11 unmatched on page 1 -> 10 < 11 triggers early break
        const commits = Array.from({ length: 39 }, (_, idx) => createCommit({ sha: `sha-${idx + 1}` }));

        const result = await listPullRequests(client, createOption(), createConfig(), commits);

        expect(pullsListMock).toHaveBeenCalledTimes(1);
        expect(result).toHaveLength(39);
        expect(result.every(([, pr]) => pr !== null)).toBe(true);
    });

    test("paginates pulls.listCommits across multiple pages and caps at 5 pages (250 commits)", async () => {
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
        expect(pullsListCommitsMock).toHaveBeenNthCalledWith(5, expect.objectContaining({ pull_number: 7, page: 5 }));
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
