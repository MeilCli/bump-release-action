import { describe, expect, jest, test } from "@jest/globals";
import type { GitHubClient } from "../src/github.js";
import type { Config, ConfigCategory, ConfigReleaseCommitNoteReplacer } from "../src/config.js";
import type { Logger } from "../src/logger.js";
import {
    createRelease,
    createReleaseBody,
    getLatestDraftRelease,
    getLatestRelease,
    getPreviousRelease,
    getReleaseByTag,
    updateRelease,
} from "../src/release.js";
import type { ExistingRelease, ReleaseSortBy, ReleaseSortDirection } from "../src/release.js";
import { createCommitChange, createConfig, createOption, createPullRequestChange } from "./helpers/fixtures.js";

function createMockLogger(): { logger: Logger; mockInfo: jest.Mock<(message: string) => void> } {
    const mockInfo = jest.fn<(message: string) => void>();
    return {
        logger: {
            info: mockInfo,
            warning: jest.fn(),
            error: jest.fn(),
        },
        mockInfo,
    };
}

function createDefaultCategories(): ConfigCategory[] {
    return [
        {
            title: "Feature",
            labels: ["feature"],
            skipLabel: "skip",
            commits: ["feature:"],
            changesPrefix: undefined,
            changesPostfix: undefined,
        },
        {
            title: "Feature",
            labels: ["f"],
            skipLabel: "skip",
            commits: ["f:"],
            changesPrefix: undefined,
            changesPostfix: undefined,
        },
        {
            title: "Bug Fix",
            labels: ["bug"],
            skipLabel: "skip",
            commits: ["bug:"],
            changesPrefix: undefined,
            changesPostfix: undefined,
        },
        {
            title: "Empty",
            labels: ["empty"],
            skipLabel: "skip",
            commits: ["empty:"],
            changesPrefix: undefined,
            changesPostfix: undefined,
        },
    ];
}

function createReleaseConfig(options?: {
    sortBy?: ReleaseSortBy;
    sortDirection?: ReleaseSortDirection;
    commitNoteReplacers?: ConfigReleaseCommitNoteReplacer[];
    categories?: ConfigCategory[];
    bodyWhenEmptyChanges?: string;
}): Config {
    return createConfig({
        release: {
            bodyTitle: "Title",
            bodyWhenEmptyChanges: options?.bodyWhenEmptyChanges ?? "No changes",
            sortBy: options?.sortBy ?? "commit_at",
            sortDirection: options?.sortDirection ?? "descending",
            commitNoteReplacers: options?.commitNoteReplacers ?? [],
        },
        categories: options?.categories ?? createDefaultCategories(),
    });
}

function createMockClient() {
    const getLatestReleaseMock = jest.fn<(params: unknown) => Promise<unknown>>();
    const listReleasesMock = jest.fn<(params: unknown) => Promise<unknown>>();
    const getReleaseByTagMock = jest.fn<(params: unknown) => Promise<unknown>>();
    const createReleaseMock = jest.fn<(params: unknown) => Promise<unknown>>();
    const updateReleaseMock = jest.fn<(params: unknown) => Promise<unknown>>();
    const getRefMock = jest.fn<(params: unknown) => Promise<unknown>>();
    const getTagMock = jest.fn<(params: unknown) => Promise<unknown>>();

    const client = {
        rest: {
            repos: {
                getLatestRelease: getLatestReleaseMock,
                listReleases: listReleasesMock,
                getReleaseByTag: getReleaseByTagMock,
                createRelease: createReleaseMock,
                updateRelease: updateReleaseMock,
            },
            git: {
                getRef: getRefMock,
                getTag: getTagMock,
            },
        },
    } as unknown as GitHubClient;

    return {
        client,
        getLatestReleaseMock,
        listReleasesMock,
        getReleaseByTagMock,
        createReleaseMock,
        updateReleaseMock,
        getRefMock,
        getTagMock,
    };
}

describe("createReleaseBody", () => {
    test("returns bodyWhenEmptyChanges when there are no changes, no categories, or no matching changes", () => {
        const option = createOption();
        const config = createReleaseConfig({ bodyWhenEmptyChanges: "Nothing changed" });

        expect(createReleaseBody(option, config, [])).toBe("Nothing changed");
        expect(
            createReleaseBody(option, createReleaseConfig({ categories: [], bodyWhenEmptyChanges: "Nothing" }), [
                createCommitChange({ message: "feature: ignored" }),
            ]),
        ).toBe("Nothing");
        expect(
            createReleaseBody(option, config, [
                createCommitChange({ message: "chore: unmatched" }),
                createPullRequestChange({ labels: [{ name: "unrelated" }] }),
            ]),
        ).toBe("Nothing changed");
    });

    test("formats PRs and commits, merges categories with the same title, and omits empty categories", () => {
        const option = createOption();
        const config = createReleaseConfig();
        const changes = [
            createCommitChange({ sha: "sha-bug", unixTime: 100, message: "bug: fix crash" }),
            createPullRequestChange(
                { number: 1, title: "Add menu", labels: [{ name: "feature" }], user: { login: "alice" } },
                90,
            ),
            createPullRequestChange(
                { number: 2, title: "Add shortcut", labels: [{ name: "f" }], user: { login: "bob" } },
                80,
            ),
            createPullRequestChange(
                { number: 3, title: "Fix typo", labels: [{ name: "bug" }], user: { login: "carol" } },
                70,
            ),
            createCommitChange({ sha: "sha-feat", unixTime: 60, message: "feature: add api" }),
            createCommitChange({ sha: "sha-f", unixTime: 50, message: "f: add helper" }),
        ];

        const body = createReleaseBody(option, config, changes);

        expect(body).toBe(
            [
                "## Title",
                "### Feature",
                "- Add menu ([#1](https://github.com/MeilCli/bump-release-action/pull/1)) @alice",
                "- Add shortcut ([#2](https://github.com/MeilCli/bump-release-action/pull/2)) @bob",
                "- feature: add api (https://github.com/MeilCli/bump-release-action/commit/sha-feat)",
                "- f: add helper (https://github.com/MeilCli/bump-release-action/commit/sha-f)",
                "### Bug Fix",
                "- bug: fix crash (https://github.com/MeilCli/bump-release-action/commit/sha-bug)",
                "- Fix typo ([#3](https://github.com/MeilCli/bump-release-action/pull/3)) @carol",
            ].join("\n"),
        );
    });

    test.each<[ReleaseSortBy, ReleaseSortDirection, string[]]>([
        [
            "commit_at",
            "descending",
            [
                "## Title",
                "### Feature",
                "- Beta PR ([#2](https://github.com/MeilCli/bump-release-action/pull/2)) @MeilCli",
                "- Alpha PR ([#1](https://github.com/MeilCli/bump-release-action/pull/1)) @MeilCli",
                "- feature: zebra (https://github.com/MeilCli/bump-release-action/commit/sha-z)",
                "- f: apple (https://github.com/MeilCli/bump-release-action/commit/sha-a)",
            ],
        ],
        [
            "commit_at",
            "ascending",
            [
                "## Title",
                "### Feature",
                "- f: apple (https://github.com/MeilCli/bump-release-action/commit/sha-a)",
                "- feature: zebra (https://github.com/MeilCli/bump-release-action/commit/sha-z)",
                "- Alpha PR ([#1](https://github.com/MeilCli/bump-release-action/pull/1)) @MeilCli",
                "- Beta PR ([#2](https://github.com/MeilCli/bump-release-action/pull/2)) @MeilCli",
            ],
        ],
        [
            "note",
            "descending",
            [
                "## Title",
                "### Feature",
                "- feature: zebra (https://github.com/MeilCli/bump-release-action/commit/sha-z)",
                "- f: apple (https://github.com/MeilCli/bump-release-action/commit/sha-a)",
                "- Beta PR ([#2](https://github.com/MeilCli/bump-release-action/pull/2)) @MeilCli",
                "- Alpha PR ([#1](https://github.com/MeilCli/bump-release-action/pull/1)) @MeilCli",
            ],
        ],
        [
            "note",
            "ascending",
            [
                "## Title",
                "### Feature",
                "- Alpha PR ([#1](https://github.com/MeilCli/bump-release-action/pull/1)) @MeilCli",
                "- Beta PR ([#2](https://github.com/MeilCli/bump-release-action/pull/2)) @MeilCli",
                "- f: apple (https://github.com/MeilCli/bump-release-action/commit/sha-a)",
                "- feature: zebra (https://github.com/MeilCli/bump-release-action/commit/sha-z)",
            ],
        ],
    ])("sorts notes by %s %s", (sortBy, sortDirection, expectedLines) => {
        const option = createOption();
        const config = createReleaseConfig({ sortBy, sortDirection });
        const changes = [
            createPullRequestChange({ number: 2, title: "Beta PR", labels: [{ name: "feature" }] }, 400),
            createPullRequestChange({ number: 1, title: "Alpha PR", labels: [{ name: "f" }] }, 300),
            createCommitChange({ sha: "sha-z", unixTime: 200, message: "feature: zebra" }),
            createCommitChange({ sha: "sha-a", unixTime: 100, message: "f: apple" }),
        ];

        expect(createReleaseBody(option, config, changes)).toBe(expectedLines.join("\n"));
    });

    test("applies changesPrefix and changesPostfix to both PR and commit notes", () => {
        const option = createOption();
        const config = createReleaseConfig({
            categories: [
                {
                    title: "Features",
                    labels: ["feature"],
                    skipLabel: undefined,
                    commits: ["feature:"],
                    changesPrefix: ":gift: ",
                    changesPostfix: "!",
                },
            ],
        });
        const changes = [
            createPullRequestChange({ number: 5, title: "New UI", labels: [{ name: "feature" }] }, 200),
            createCommitChange({ sha: "sha-1", unixTime: 100, message: "feature: cli flag" }),
        ];

        expect(createReleaseBody(option, config, changes)).toBe(
            [
                "## Title",
                "### Features",
                "- :gift: New UI ([#5](https://github.com/MeilCli/bump-release-action/pull/5)) @MeilCli!",
                "- :gift: feature: cli flag (https://github.com/MeilCli/bump-release-action/commit/sha-1)!",
            ].join("\n"),
        );
    });

    test("places each change only in the first matching category", () => {
        const option = createOption();
        const config = createReleaseConfig({
            categories: [
                {
                    title: "Primary",
                    labels: ["feature"],
                    skipLabel: undefined,
                    commits: ["feature:"],
                    changesPrefix: undefined,
                    changesPostfix: undefined,
                },
                {
                    title: "Secondary",
                    labels: ["bug"],
                    skipLabel: undefined,
                    commits: ["feature"],
                    changesPrefix: undefined,
                    changesPostfix: undefined,
                },
            ],
        });
        const changes = [
            createPullRequestChange(
                { number: 10, title: "Dual label PR", labels: [{ name: "feature" }, { name: "bug" }] },
                200,
            ),
            createCommitChange({ sha: "sha-1", unixTime: 100, message: "feature: overlapping prefix" }),
        ];

        expect(createReleaseBody(option, config, changes)).toBe(
            [
                "## Title",
                "### Primary",
                "- Dual label PR ([#10](https://github.com/MeilCli/bump-release-action/pull/10)) @MeilCli",
                "- feature: overlapping prefix (https://github.com/MeilCli/bump-release-action/commit/sha-1)",
            ].join("\n"),
        );
    });

    test("skips PR from a category when skipLabel is present, and allows matching a later category without that skipLabel", () => {
        const option = createOption();
        const config = createReleaseConfig({
            categories: [
                {
                    title: "Dependencies",
                    labels: ["deps"],
                    skipLabel: "dev",
                    commits: [],
                    changesPrefix: undefined,
                    changesPostfix: undefined,
                },
                {
                    title: "Other",
                    labels: ["other"],
                    skipLabel: undefined,
                    commits: [],
                    changesPrefix: undefined,
                    changesPostfix: undefined,
                },
            ],
        });
        const changes = [
            createPullRequestChange(
                { number: 1, title: "Skipped dev dep", labels: [{ name: "deps" }, { name: "dev" }] },
                300,
            ),
            createPullRequestChange(
                {
                    number: 2,
                    title: "Falls through to other",
                    labels: [{ name: "deps" }, { name: "dev" }, { name: "other" }],
                },
                200,
            ),
            createPullRequestChange({ number: 3, title: "Prod dep", labels: [{ name: "deps" }] }, 100),
        ];

        expect(createReleaseBody(option, config, changes)).toBe(
            [
                "## Title",
                "### Dependencies",
                "- Prod dep ([#3](https://github.com/MeilCli/bump-release-action/pull/3)) @MeilCli",
                "### Other",
                "- Falls through to other ([#2](https://github.com/MeilCli/bump-release-action/pull/2)) @MeilCli",
            ].join("\n"),
        );
    });

    test("applies only the first matching commitNoteReplacer and uses custom option.baseURL for commit links", () => {
        const option = createOption({ baseURL: "git.example.com", repository: "org/repo" });
        const config = createReleaseConfig({
            commitNoteReplacers: [
                { replacePrefix: "feature: ", newPrefix: "feat: " },
                { replacePrefix: "feat: ", newPrefix: "SHOULD_NOT_APPLY: " },
                { replacePrefix: "bug: ", newPrefix: "" },
            ],
        });
        const changes = [
            createCommitChange({ sha: "sha-1", unixTime: 300, message: "feature: add widget" }),
            createCommitChange({ sha: "sha-2", unixTime: 200, message: "bug: fix crash" }),
            createCommitChange({ sha: "sha-3", unixTime: 100, message: "f: untouched prefix" }),
        ];

        expect(createReleaseBody(option, config, changes)).toBe(
            [
                "## Title",
                "### Feature",
                "- feat: add widget (https://git.example.com/org/repo/commit/sha-1)",
                "- f: untouched prefix (https://git.example.com/org/repo/commit/sha-3)",
                "### Bug Fix",
                "- fix crash (https://git.example.com/org/repo/commit/sha-2)",
            ].join("\n"),
        );
    });
});

describe("getLatestRelease", () => {
    test("returns tagName and commitSha from latest release and tag ref", async () => {
        const { client, getLatestReleaseMock, getRefMock } = createMockClient();
        getLatestReleaseMock.mockResolvedValueOnce({ status: 200, data: { tag_name: "v1.2.3" } });
        getRefMock.mockResolvedValueOnce({ status: 200, data: { object: { sha: "abc123" } } });

        const result = await getLatestRelease(client, createOption({ repository: "owner/repo" }));

        expect(getLatestReleaseMock).toHaveBeenCalledWith({ owner: "owner", repo: "repo" });
        expect(getRefMock).toHaveBeenCalledWith({ owner: "owner", repo: "repo", ref: "tags/v1.2.3" });
        expect(result).toEqual({ tagName: "v1.2.3", commitSha: "abc123" });
    });

    test("returns null when getLatestRelease responds with status >= 400", async () => {
        const { client, getLatestReleaseMock, getRefMock } = createMockClient();
        getLatestReleaseMock.mockResolvedValueOnce({ status: 404, data: {} });

        const result = await getLatestRelease(client, createOption());

        expect(result).toBeNull();
        expect(getRefMock).not.toHaveBeenCalled();
    });

    test("returns null when getLatestRelease throws an error", async () => {
        const { client, getLatestReleaseMock } = createMockClient();
        getLatestReleaseMock.mockRejectedValueOnce(new Error("Not Found"));

        const result = await getLatestRelease(client, createOption());

        expect(result).toBeNull();
    });

    test("returns null when git.getRef responds with status >= 400 or throws", async () => {
        const { client, getLatestReleaseMock, getRefMock } = createMockClient();
        getLatestReleaseMock.mockResolvedValueOnce({ status: 200, data: { tag_name: "v1.0.0" } });
        getRefMock.mockResolvedValueOnce({ status: 404, data: {} });

        expect(await getLatestRelease(client, createOption())).toBeNull();

        getLatestReleaseMock.mockResolvedValueOnce({ status: 200, data: { tag_name: "v1.0.0" } });
        getRefMock.mockRejectedValueOnce(new Error("Ref missing"));

        expect(await getLatestRelease(client, createOption())).toBeNull();
    });
});

describe("createRelease", () => {
    test("logs release details, skips API call, and returns empty string when dryRun is true", async () => {
        const { client, createReleaseMock } = createMockClient();
        const { logger, mockInfo } = createMockLogger();
        const option = createOption({ dryRun: true, draft: true, preRelease: true });
        const config = createConfig({
            release: {
                titlePrefix: "Release ",
                titlePostfix: "!",
                tagPrefix: "v",
                tagPostfix: "-rc",
                bodyWhenEmptyChanges: "Empty body",
            },
        });

        const result = await createRelease(client, option, config, "2.0.0", [], logger);

        expect(result).toBe("");
        expect(createReleaseMock).not.toHaveBeenCalled();
        expect(mockInfo).toHaveBeenCalledWith("--- Dry Run Create Release ---");
        expect(mockInfo).toHaveBeenCalledWith("draft: true");
        expect(mockInfo).toHaveBeenCalledWith("preRelease: true");
        expect(mockInfo).toHaveBeenCalledWith("title: Release 2.0.0!");
        expect(mockInfo).toHaveBeenCalledWith("tag: v2.0.0-rc");
        expect(mockInfo).toHaveBeenCalledWith("body:");
        expect(mockInfo).toHaveBeenCalledWith("Empty body");
    });

    test("creates a GitHub release with formatted title/tag/body and returns serialized response data", async () => {
        const { client, createReleaseMock } = createMockClient();
        const responseData = {
            id: 42,
            tag_name: "v2.0.0-stable",
            html_url: "https://github.com/owner/repo/releases/42",
        };
        createReleaseMock.mockResolvedValueOnce({ status: 201, data: responseData });

        const option = createOption({ repository: "owner/repo", dryRun: false, draft: false, preRelease: true });
        const config = createConfig({
            release: {
                titlePrefix: "v",
                titlePostfix: " Released",
                tagPrefix: "v",
                tagPostfix: "-stable",
                bodyWhenEmptyChanges: "No changes",
            },
            branch: { baseBranch: "main" },
        });

        const result = await createRelease(client, option, config, "2.0.0", []);

        expect(createReleaseMock).toHaveBeenCalledWith({
            owner: "owner",
            repo: "repo",
            name: "v2.0.0 Released",
            body: "No changes",
            tag_name: "v2.0.0-stable",
            target_commitish: "main",
            draft: false,
            prerelease: true,
        });
        expect(result).toBe(JSON.stringify(responseData));
    });

    test("throws when GitHub API returns status >= 400 and defaults undefined prefixes/postfixes to empty strings", async () => {
        const { client, createReleaseMock } = createMockClient();
        createReleaseMock.mockResolvedValueOnce({ status: 422, data: {} });

        await expect(createRelease(client, createOption(), createConfig(), "1.0.1", [])).rejects.toThrow(
            "cannot create release",
        );
        expect(createReleaseMock).toHaveBeenCalledWith(
            expect.objectContaining({
                name: "1.0.1",
                tag_name: "1.0.1",
            }),
        );
    });

    test("uses explicit targetCommitish when provided instead of config.branch.baseBranch", async () => {
        const { client, createReleaseMock } = createMockClient();
        createReleaseMock.mockResolvedValueOnce({ status: 201, data: { id: 7 } });

        await createRelease(
            client,
            createOption(),
            createConfig({ branch: { baseBranch: "master" } }),
            "1.2.3",
            [],
            undefined,
            "deadbeef1234",
        );

        expect(createReleaseMock).toHaveBeenCalledWith(
            expect.objectContaining({
                target_commitish: "deadbeef1234",
            }),
        );
    });

    test("honors explicit tagNameOverride when provided", async () => {
        const { client, createReleaseMock } = createMockClient();
        createReleaseMock.mockResolvedValueOnce({ status: 201, data: { id: 99, tag_name: "custom-2.0.0" } });

        await createRelease(
            client,
            createOption({ repository: "owner/repo", dryRun: false }),
            createConfig({ release: { tagPrefix: "v", bodyWhenEmptyChanges: "Empty" } }),
            "2.0.0",
            [],
            undefined,
            "head-sha",
            "custom-2.0.0",
        );

        expect(createReleaseMock).toHaveBeenCalledWith(
            expect.objectContaining({
                tag_name: "custom-2.0.0",
                target_commitish: "head-sha",
            }),
        );
    });
});

describe("getLatestDraftRelease", () => {
    test("returns the first draft release across pages", async () => {
        const { client, listReleasesMock } = createMockClient();
        const page1 = Array.from({ length: 50 }, (_, idx) => ({
            id: idx + 1,
            tag_name: `v1.0.${idx}`,
            draft: false,
            prerelease: false,
        }));
        listReleasesMock.mockResolvedValueOnce({ status: 200, data: page1 }).mockResolvedValueOnce({
            status: 200,
            data: [
                { id: 101, tag_name: "v1.1.0", draft: true, prerelease: true },
                { id: 102, tag_name: "v1.0.99", draft: true, prerelease: false },
            ],
        });

        const result = await getLatestDraftRelease(client, createOption({ repository: "owner/repo" }));

        expect(listReleasesMock).toHaveBeenNthCalledWith(1, { owner: "owner", repo: "repo", per_page: 50, page: 1 });
        expect(listReleasesMock).toHaveBeenNthCalledWith(2, { owner: "owner", repo: "repo", per_page: 50, page: 2 });
        expect(result).toEqual({
            id: 101,
            tagName: "v1.1.0",
            commitSha: "",
            draft: true,
            prerelease: true,
        });
    });

    test("returns null when no draft release exists or API returns status >= 400", async () => {
        const { client, listReleasesMock } = createMockClient();
        listReleasesMock.mockResolvedValueOnce({
            status: 200,
            data: [{ id: 1, tag_name: "v1.0.0", draft: false, prerelease: false }],
        });
        expect(await getLatestDraftRelease(client, createOption())).toBeNull();

        listReleasesMock.mockResolvedValueOnce({ status: 500, data: [] });
        expect(await getLatestDraftRelease(client, createOption())).toBeNull();
    });
});

describe("getReleaseByTag", () => {
    test("returns published release with tag commit SHA (including dereferencing annotated tags) when getReleaseByTag succeeds", async () => {
        const { client, getReleaseByTagMock, getRefMock, getTagMock, listReleasesMock } = createMockClient();
        getReleaseByTagMock.mockResolvedValueOnce({
            status: 200,
            data: { id: 12, tag_name: "v1.2.3", draft: false, prerelease: true },
        });
        getRefMock.mockResolvedValueOnce({
            status: 200,
            data: { object: { sha: "tag-obj-sha", type: "tag" } },
        });
        getTagMock.mockResolvedValueOnce({
            status: 200,
            data: { object: { sha: "commit-sha-123", type: "commit" } },
        });

        const result = await getReleaseByTag(client, createOption({ repository: "owner/repo" }), "v1.2.3");

        expect(getReleaseByTagMock).toHaveBeenCalledWith({ owner: "owner", repo: "repo", tag: "v1.2.3" });
        expect(getRefMock).toHaveBeenCalledWith({ owner: "owner", repo: "repo", ref: "tags/v1.2.3" });
        expect(getTagMock).toHaveBeenCalledWith({ owner: "owner", repo: "repo", tag_sha: "tag-obj-sha" });
        expect(result).toEqual({
            id: 12,
            tagName: "v1.2.3",
            commitSha: "commit-sha-123",
            draft: false,
            prerelease: true,
        });
        expect(listReleasesMock).not.toHaveBeenCalled();
    });

    test("falls back to listReleases to find draft release when getReleaseByTag throws 404", async () => {
        const { client, getReleaseByTagMock, listReleasesMock } = createMockClient();
        const notFound = Object.assign(new Error("Not Found"), { status: 404 });
        getReleaseByTagMock.mockRejectedValueOnce(notFound);
        listReleasesMock.mockResolvedValueOnce({
            status: 200,
            data: [
                { id: 1, tag_name: "v1.0.0", draft: false, prerelease: false },
                { id: 2, tag_name: "v2.0.0", draft: true, prerelease: false },
            ],
        });

        const result = await getReleaseByTag(client, createOption({ repository: "owner/repo" }), "v2.0.0");

        expect(result).toEqual({
            id: 2,
            tagName: "v2.0.0",
            commitSha: "",
            draft: true,
            prerelease: false,
        });
    });

    test("returns null when tag does not exist in published or draft releases and rethrows non-404 errors", async () => {
        const { client, getReleaseByTagMock, listReleasesMock } = createMockClient();
        getReleaseByTagMock.mockRejectedValueOnce(Object.assign(new Error("Not Found"), { status: 404 }));
        listReleasesMock.mockResolvedValueOnce({ status: 200, data: [] });

        expect(await getReleaseByTag(client, createOption(), "v9.9.9")).toBeNull();

        getReleaseByTagMock.mockRejectedValueOnce(Object.assign(new Error("Forbidden"), { status: 403 }));
        await expect(getReleaseByTag(client, createOption(), "v1.0.0")).rejects.toThrow("Forbidden");
    });
});

describe("getPreviousRelease", () => {
    test("finds the closest ancestor published release, skips prereleases for stable targets, and handles ref failures", async () => {
        const { client, listReleasesMock, getRefMock } = createMockClient();
        const commits = [
            { sha: "sha-target", unixTime: 400, message: "v2.0.0" },
            { sha: "sha-rc", unixTime: 350, message: "v2.0.0-rc.1" },
            { sha: "sha-mid", unixTime: 300, message: "feat" },
            { sha: "sha-prev", unixTime: 200, message: "v1.1.0" },
            { sha: "sha-older", unixTime: 100, message: "v1.0.0" },
        ];
        const releases = [
            { id: 6, tag_name: "v3.0.0", draft: true, prerelease: false },
            { id: 5, tag_name: "v2.0.0", draft: false, prerelease: false },
            { id: 4, tag_name: "v2.0.0-rc.1", draft: false, prerelease: true },
            { id: 3, tag_name: "v1.2.0-broken", draft: false, prerelease: false },
            { id: 2, tag_name: "v1.0.0", draft: false, prerelease: false },
            { id: 1, tag_name: "v1.1.0", draft: false, prerelease: false },
        ];
        const tagShas: Record<string, string> = {
            "tags/v2.0.0-rc.1": "sha-rc",
            "tags/v1.1.0": "sha-prev",
            "tags/v1.0.0": "sha-older",
        };
        getRefMock.mockImplementation(async (params) => {
            const ref = (params as { ref: string }).ref;
            if (ref in tagShas) {
                return { status: 200, data: { object: { sha: tagShas[ref], type: "commit" } } };
            }
            throw new Error("Ref missing");
        });

        listReleasesMock.mockResolvedValueOnce({ status: 200, data: releases });
        expect(
            await getPreviousRelease(client, createOption({ repository: "owner/repo" }), "v2.0.0", commits, 0, false),
        ).toEqual({ tagName: "v1.1.0", commitSha: "sha-prev" });

        listReleasesMock.mockResolvedValueOnce({ status: 200, data: releases });
        expect(
            await getPreviousRelease(client, createOption({ repository: "owner/repo" }), "v2.0.0", commits, 0, true),
        ).toEqual({ tagName: "v2.0.0-rc.1", commitSha: "sha-rc" });
    });

    test("returns null when no earlier published release exists in git log, ignores releases at <= targetIndex, and handles getTag failure/hop-limit", async () => {
        const { client, listReleasesMock, getRefMock, getTagMock } = createMockClient();
        const commits = [
            { sha: "sha-newer", unixTime: 300, message: "v2.0.0" },
            { sha: "sha-target", unixTime: 200, message: "v1.1.0" },
            { sha: "sha-prev", unixTime: 100, message: "v1.0.0" },
        ];
        listReleasesMock.mockResolvedValueOnce({
            status: 200,
            data: [{ id: 1, tag_name: "v1.0.0", draft: false, prerelease: false }],
        });

        expect(await getPreviousRelease(client, createOption(), "v1.0.0", [commits[2]], 0)).toBeNull();
        expect(getRefMock).not.toHaveBeenCalled();

        // With targetIndex = 1 (sha-target), v2.0.0 (idx 0 <= 1) is ignored; v1.0.0 (idx 2 > 1) matches.
        listReleasesMock.mockResolvedValueOnce({
            status: 200,
            data: [
                { id: 3, tag_name: "v2.0.0", draft: false, prerelease: false },
                { id: 2, tag_name: "v1.1.0", draft: false, prerelease: false },
                { id: 1, tag_name: "v1.0.0", draft: false, prerelease: false },
            ],
        });
        getRefMock
            .mockResolvedValueOnce({ status: 200, data: { object: { sha: "sha-newer", type: "commit" } } })
            .mockResolvedValueOnce({ status: 200, data: { object: { sha: "sha-prev", type: "commit" } } });
        expect(await getPreviousRelease(client, createOption(), "v1.1.0", commits, 1)).toEqual({
            tagName: "v1.0.0",
            commitSha: "sha-prev",
        });

        // Tag object failing getTag (>= 400) or exceeding 5-hop tag chain returns null safely.
        listReleasesMock.mockResolvedValueOnce({
            status: 200,
            data: [
                { id: 10, tag_name: "v1.0.1", draft: false, prerelease: false },
                { id: 9, tag_name: "v1.0.0", draft: false, prerelease: false },
            ],
        });
        getRefMock
            .mockResolvedValueOnce({ status: 200, data: { object: { sha: "tag-bad", type: "tag" } } })
            .mockResolvedValueOnce({ status: 200, data: { object: { sha: "tag-loop", type: "tag" } } });
        getTagMock
            .mockResolvedValueOnce({ status: 500, data: {} })
            .mockResolvedValue({ status: 200, data: { object: { sha: "tag-loop", type: "tag" } } });
        expect(await getPreviousRelease(client, createOption(), "v1.1.0", commits, 0)).toBeNull();
    });
});

describe("updateRelease", () => {
    const draftRelease: ExistingRelease = {
        id: 55,
        tagName: "v1.0.0",
        commitSha: "",
        draft: true,
        prerelease: false,
    };
    const publishedPrerelease: ExistingRelease = {
        id: 77,
        tagName: "v1.2.0-beta.1",
        commitSha: "abc123",
        draft: false,
        prerelease: true,
    };

    test("logs dry-run details and skips API call when dryRun is true (for both draft and published releases)", async () => {
        const { client, updateReleaseMock } = createMockClient();
        const { logger, mockInfo } = createMockLogger();

        const result = await updateRelease(
            client,
            createOption({ dryRun: true, draft: true, preRelease: false }),
            createConfig({ release: { titlePrefix: "Release ", tagPrefix: "v", bodyWhenEmptyChanges: "No changes" } }),
            draftRelease,
            "1.1.0",
            [],
            logger,
        );

        expect(result).toBe("");
        expect(updateReleaseMock).not.toHaveBeenCalled();
        expect(mockInfo).toHaveBeenCalledWith("--- Dry Run Update Release ---");
        expect(mockInfo).toHaveBeenCalledWith("releaseId: 55");
        expect(mockInfo).toHaveBeenCalledWith("draft: true");
        expect(mockInfo).toHaveBeenCalledWith("preRelease: false");
        expect(mockInfo).toHaveBeenCalledWith("title: Release 1.1.0");
        expect(mockInfo).toHaveBeenCalledWith("tag: v1.1.0");

        mockInfo.mockClear();
        await updateRelease(
            client,
            createOption({ dryRun: true, draft: false, preRelease: false }),
            createConfig({ release: { tagPrefix: "v", bodyWhenEmptyChanges: "No changes" } }),
            publishedPrerelease,
            "1.2.0-beta.1",
            [],
            logger,
        );
        expect(mockInfo).toHaveBeenCalledWith("draft: false");
        expect(mockInfo).toHaveBeenCalledWith("preRelease: true");
    });

    test("updates a draft release with new tag, target_commitish, and explicit draft/prerelease flags", async () => {
        const { client, updateReleaseMock } = createMockClient();
        updateReleaseMock.mockResolvedValueOnce({ status: 200, data: { id: 55, tag_name: "v2.0.0" } });

        const result = await updateRelease(
            client,
            createOption({ repository: "owner/repo", draft: false, preRelease: true }),
            createConfig({ release: { tagPrefix: "v", bodyWhenEmptyChanges: "No changes" } }),
            draftRelease,
            "2.0.0",
            [],
            undefined,
            "master",
        );

        expect(updateReleaseMock).toHaveBeenCalledWith({
            owner: "owner",
            repo: "repo",
            release_id: 55,
            name: "2.0.0",
            body: "No changes",
            tag_name: "v2.0.0",
            target_commitish: "master",
            draft: false,
            prerelease: true,
        });
        expect(result).toBe(JSON.stringify({ id: 55, tag_name: "v2.0.0" }));
    });

    test("preserves published release draft/prerelease flags by default and allows explicitly enabling them", async () => {
        const { client, updateReleaseMock } = createMockClient();
        updateReleaseMock.mockResolvedValue({ status: 200, data: { id: 77 } });

        await updateRelease(
            client,
            createOption({ repository: "owner/repo", draft: false, preRelease: false }),
            createConfig({ release: { tagPrefix: "v", bodyWhenEmptyChanges: "Empty" } }),
            publishedPrerelease,
            "1.2.0-beta.1",
            [],
            undefined,
            undefined,
            "legacy-1.2.0-beta.1",
        );

        expect(updateReleaseMock).toHaveBeenLastCalledWith({
            owner: "owner",
            repo: "repo",
            release_id: 77,
            name: "1.2.0-beta.1",
            body: "Empty",
            tag_name: "legacy-1.2.0-beta.1",
        });

        await updateRelease(
            client,
            createOption({ repository: "owner/repo", draft: true, preRelease: true }),
            createConfig({ release: { tagPrefix: "v", bodyWhenEmptyChanges: "Empty" } }),
            publishedPrerelease,
            "1.2.0-beta.1",
            [],
        );

        expect(updateReleaseMock).toHaveBeenLastCalledWith({
            owner: "owner",
            repo: "repo",
            release_id: 77,
            name: "1.2.0-beta.1",
            body: "Empty",
            tag_name: "v1.2.0-beta.1",
            draft: true,
            prerelease: true,
        });
    });

    test("throws when GitHub API returns status >= 400", async () => {
        const { client, updateReleaseMock } = createMockClient();
        updateReleaseMock.mockResolvedValueOnce({ status: 422, data: {} });

        await expect(updateRelease(client, createOption(), createConfig(), draftRelease, "1.1.0", [])).rejects.toThrow(
            "cannot update release",
        );
    });
});
