import { describe, expect, jest, test } from "@jest/globals";
import type { GitHubClient } from "../src/github.js";
import type { Config, ConfigCategory, ConfigReleaseCommitNoteReplacer } from "../src/config.js";
import type { Logger } from "../src/logger.js";
import { createRelease, createReleaseBody, getLatestRelease } from "../src/release.js";
import type { ReleaseSortBy, ReleaseSortDirection } from "../src/release.js";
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
    const createReleaseMock = jest.fn<(params: unknown) => Promise<unknown>>();
    const getRefMock = jest.fn<(params: unknown) => Promise<unknown>>();

    const client = {
        rest: {
            repos: {
                getLatestRelease: getLatestReleaseMock,
                createRelease: createReleaseMock,
            },
            git: {
                getRef: getRefMock,
            },
        },
    } as unknown as GitHubClient;

    return { client, getLatestReleaseMock, createReleaseMock, getRefMock };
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
});
