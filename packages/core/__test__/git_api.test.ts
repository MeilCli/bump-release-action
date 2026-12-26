import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterEach, beforeEach, describe, expect, jest, test } from "@jest/globals";
import type { GitHubClient } from "../src/github.js";
import { normalizeRepoFilePath, pushBaseBranchViaGitHubApi, pushVersionBranchViaGitHubApi } from "../src/git_api.js";
import { createConfig, createOption } from "./helpers/fixtures.js";

function createMockClient() {
    const getRefMock = jest.fn<(params: unknown) => Promise<unknown>>();
    const createRefMock = jest.fn<(params: unknown) => Promise<unknown>>();
    const mergeMock = jest.fn<(params: unknown) => Promise<unknown>>();
    const requestMock = jest.fn<(route: string, options?: unknown) => Promise<unknown>>();

    const client = {
        rest: {
            git: {
                getRef: getRefMock,
                createRef: createRefMock,
            },
            repos: {
                merge: mergeMock,
            },
        },
        request: requestMock,
    } as unknown as GitHubClient;

    return { client, getRefMock, createRefMock, mergeMock, requestMock };
}

describe("normalizeRepoFilePath", () => {
    test("canonicalizes relative paths, repeated ./, //, trailing slashes, backslashes, and absolute paths inside baseDir", () => {
        expect(normalizeRepoFilePath("./package.json", "/repo")).toBe("package.json");
        expect(normalizeRepoFilePath("././a/./b//version.txt", "/repo")).toBe("a/b/version.txt");
        expect(normalizeRepoFilePath("sub/dir/", "/repo")).toBe("sub/dir");
        expect(normalizeRepoFilePath("sub/dir///", "/repo")).toBe("sub/dir");
        expect(normalizeRepoFilePath("packages\\core\\package.json", "/repo")).toBe("packages/core/package.json");
        expect(normalizeRepoFilePath("/repo/src/version.txt", "/repo")).toBe("src/version.txt");
    });

    test("rejects paths escaping the repository root, traversal segments, dot-only, or empty paths", () => {
        expect(() => normalizeRepoFilePath("../outside.txt", "/repo")).toThrow(/Invalid repository-relative file path/);
        expect(() => normalizeRepoFilePath("sub/../file.txt", "/repo")).toThrow(
            /Invalid repository-relative file path/,
        );
        expect(() => normalizeRepoFilePath("sub/..", "/repo")).toThrow(/Invalid repository-relative file path/);
        expect(() => normalizeRepoFilePath("..", "/repo")).toThrow(/Invalid repository-relative file path/);
        expect(() => normalizeRepoFilePath(".", "/repo")).toThrow(/Invalid repository-relative file path/);
        expect(() => normalizeRepoFilePath("./", "/repo")).toThrow(/Invalid repository-relative file path/);
        expect(() => normalizeRepoFilePath("/other/file.txt", "/repo")).toThrow(
            /Invalid repository-relative file path/,
        );
        expect(() => normalizeRepoFilePath("", "/repo")).toThrow(/Invalid repository-relative file path/);
    });
});

describe("pushBaseBranchViaGitHubApi", () => {
    let tempDir: string;
    let savedGraphqlUrl: string | undefined;

    beforeEach(() => {
        tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "bump-release-git-api-"));
        savedGraphqlUrl = process.env.GITHUB_GRAPHQL_URL;
        delete process.env.GITHUB_GRAPHQL_URL;
    });

    afterEach(() => {
        if (savedGraphqlUrl === undefined) {
            delete process.env.GITHUB_GRAPHQL_URL;
        } else {
            process.env.GITHUB_GRAPHQL_URL = savedGraphqlUrl;
        }
        fs.rmSync(tempDir, { recursive: true, force: true });
    });

    test("performs no API calls and returns undefined when dryRun is true", async () => {
        const { client, getRefMock, requestMock } = createMockClient();

        const oid = await pushBaseBranchViaGitHubApi(client, createOption({ dryRun: true }), createConfig(), "1.2.3");

        expect(oid).toBeUndefined();
        expect(getRefMock).not.toHaveBeenCalled();
        expect(requestMock).not.toHaveBeenCalled();
    });

    test("creates a verified commit via GraphQL using expectedHeadOid, baseDir-relative paths, normalized dedup, and multiline headline/body", async () => {
        const fileA = path.join(tempDir, "package.json");
        const fileB = path.join(tempDir, "sub", "version.txt");
        fs.mkdirSync(path.dirname(fileB), { recursive: true });
        fs.writeFileSync(fileA, '{"version":"2.1.0"}\n', "utf8");
        fs.writeFileSync(fileB, "2.1.0\n", "utf8");

        const { client, getRefMock, requestMock } = createMockClient();
        requestMock.mockResolvedValueOnce({
            status: 200,
            data: { data: { createCommitOnBranch: { commit: { oid: "verified-commit-oid" } } } },
        });

        const option = createOption({
            repository: "owner/repo",
            baseURL: "git.example.com",
            dryRun: false,
        });
        const config = createConfig({
            branch: {
                baseBranch: "main",
                bumpVersionCommitPrefix: "v",
                bumpVersionCommitPostfix: "-release\n\n[skip ci]",
                commitStrategy: "github-api",
            },
            files: [
                { filePath: "package.json", line: 1, start: undefined },
                { filePath: "./package.json", line: 2, start: undefined },
                { filePath: fileB, line: 1, start: undefined },
            ],
        });

        const oid = await pushBaseBranchViaGitHubApi(client, option, config, "2.1.0", "local-head-oid", tempDir);

        expect(oid).toBe("verified-commit-oid");
        expect(getRefMock).not.toHaveBeenCalled();
        expect(requestMock).toHaveBeenCalledWith(
            "POST https://git.example.com/api/graphql",
            expect.objectContaining({
                query: expect.stringContaining("createCommitOnBranch"),
                variables: {
                    input: {
                        branch: {
                            repositoryNameWithOwner: "owner/repo",
                            branchName: "main",
                        },
                        expectedHeadOid: "local-head-oid",
                        message: { headline: "v2.1.0-release", body: "\n[skip ci]" },
                        fileChanges: {
                            additions: [
                                {
                                    path: "package.json",
                                    contents: Buffer.from('{"version":"2.1.0"}\n').toString("base64"),
                                },
                                {
                                    path: "sub/version.txt",
                                    contents: Buffer.from("2.1.0\n").toString("base64"),
                                },
                            ],
                        },
                    },
                },
            }),
        );
    });

    test("fetches expectedHeadOid via git.getRef when omitted or empty and handles single-line, trailing-newline, and CRLF messages", async () => {
        const fileA = path.join(tempDir, "a.txt");
        fs.writeFileSync(fileA, "1.0.1\n", "utf8");

        const { client, getRefMock, requestMock } = createMockClient();
        getRefMock.mockResolvedValue({ status: 200, data: { object: { sha: "remote-head-oid" } } });
        requestMock.mockResolvedValue({
            status: 200,
            data: { data: { createCommitOnBranch: { commit: { oid: "new-oid" } } } },
        });

        const config = createConfig({
            files: [{ filePath: "a.txt", line: 1, start: undefined }],
        });

        const oid = await pushBaseBranchViaGitHubApi(
            client,
            createOption({ repository: "owner/repo" }),
            config,
            "1.0.1",
            undefined,
            tempDir,
        );

        expect(oid).toBe("new-oid");
        expect(getRefMock).toHaveBeenCalledWith({ owner: "owner", repo: "repo", ref: "heads/master" });
        expect(requestMock).toHaveBeenCalledWith(
            "POST https://api.github.com/graphql",
            expect.objectContaining({
                variables: expect.objectContaining({
                    input: expect.objectContaining({
                        expectedHeadOid: "remote-head-oid",
                        message: { headline: "1.0.1" },
                    }),
                }),
            }),
        );

        // Empty string expectedHeadOid also falls back to getRef, and trailing newline omits empty body.
        const trailingNewlineConfig = createConfig({
            branch: { bumpVersionCommitPostfix: "\n" },
            files: [{ filePath: "a.txt", line: 1, start: undefined }],
        });
        await pushBaseBranchViaGitHubApi(
            client,
            createOption({ repository: "owner/repo" }),
            trailingNewlineConfig,
            "1.0.2",
            "",
            tempDir,
        );
        expect(getRefMock).toHaveBeenCalledTimes(2);
        expect(requestMock).toHaveBeenLastCalledWith(
            "POST https://api.github.com/graphql",
            expect.objectContaining({
                variables: expect.objectContaining({
                    input: expect.objectContaining({
                        expectedHeadOid: "remote-head-oid",
                        message: { headline: "1.0.2" },
                    }),
                }),
            }),
        );

        // CRLF splits headline cleanly without trailing \r.
        const crlfConfig = createConfig({
            branch: { bumpVersionCommitPostfix: "\r\nbody line" },
            files: [{ filePath: "a.txt", line: 1, start: undefined }],
        });
        await pushBaseBranchViaGitHubApi(
            client,
            createOption({ repository: "owner/repo" }),
            crlfConfig,
            "1.0.3",
            "explicit-oid",
            tempDir,
        );
        expect(requestMock).toHaveBeenLastCalledWith(
            "POST https://api.github.com/graphql",
            expect.objectContaining({
                variables: expect.objectContaining({
                    input: expect.objectContaining({
                        expectedHeadOid: "explicit-oid",
                        message: { headline: "1.0.3", body: "body line" },
                    }),
                }),
            }),
        );
    });

    test("throws when getRef fails, HTTP status >= 400, GraphQL returns single or multiple errors, or commit oid is missing/empty", async () => {
        const fileA = path.join(tempDir, "a.txt");
        fs.writeFileSync(fileA, "1.0.0\n", "utf8");
        const config = createConfig({ files: [{ filePath: fileA, line: 1, start: undefined }] });
        const option = createOption({ dryRun: false });

        const c1 = createMockClient();
        c1.getRefMock.mockResolvedValueOnce({ status: 404, data: {} });
        await expect(
            pushBaseBranchViaGitHubApi(c1.client, option, config, "1.0.1", undefined, tempDir),
        ).rejects.toThrow("cannot get ref heads/master");

        const c2 = createMockClient();
        c2.requestMock.mockResolvedValueOnce({ status: 500, data: {} });
        await expect(
            pushBaseBranchViaGitHubApi(c2.client, option, config, "1.0.1", "head-sha", tempDir),
        ).rejects.toThrow("cannot create verified commit on master");

        const c3 = createMockClient();
        c3.requestMock.mockResolvedValueOnce({
            status: 200,
            data: { errors: [{ message: "Head oid mismatch" }, { message: "Protected branch" }] },
        });
        await expect(
            pushBaseBranchViaGitHubApi(c3.client, option, config, "1.0.1", "head-sha", tempDir),
        ).rejects.toThrow("Head oid mismatch; Protected branch");

        const c4 = createMockClient();
        c4.requestMock.mockResolvedValueOnce({
            status: 200,
            data: { data: { createCommitOnBranch: { commit: null } } },
        });
        await expect(
            pushBaseBranchViaGitHubApi(c4.client, option, config, "1.0.1", "head-sha", tempDir),
        ).rejects.toThrow("missing commit oid");

        const c5 = createMockClient();
        c5.requestMock.mockResolvedValueOnce({
            status: 200,
            data: { data: { createCommitOnBranch: { commit: { oid: "" } } } },
        });
        await expect(
            pushBaseBranchViaGitHubApi(c5.client, option, config, "1.0.1", "head-sha", tempDir),
        ).rejects.toThrow("missing commit oid");
    });
});

describe("pushVersionBranchViaGitHubApi", () => {
    test("skips API calls when dryRun is true or both version branch flags are disabled", async () => {
        const { client, getRefMock, createRefMock, mergeMock } = createMockClient();

        await pushVersionBranchViaGitHubApi(client, createOption({ dryRun: true }), createConfig(), "2.3.4");
        await pushVersionBranchViaGitHubApi(
            client,
            createOption({ dryRun: false }),
            createConfig({ branch: { createMajorVersionBranch: false, createMinorVersionBranch: false } }),
            "2.3.4",
        );

        expect(getRefMock).not.toHaveBeenCalled();
        expect(createRefMock).not.toHaveBeenCalled();
        expect(mergeMock).not.toHaveBeenCalled();
    });

    test("creates missing version branch via createRef and merges into existing version branch with prefix/postfix via repos.merge", async () => {
        const { client, getRefMock, createRefMock, mergeMock } = createMockClient();
        getRefMock
            .mockRejectedValueOnce(Object.assign(new Error("Not Found"), { status: 404 }))
            .mockResolvedValueOnce({ status: 200, data: { object: { sha: "existing-minor-sha" } } });
        createRefMock.mockResolvedValueOnce({ status: 201, data: {} });
        mergeMock.mockResolvedValueOnce({ status: 201, data: {} });

        const config = createConfig({
            branch: {
                baseBranch: "master",
                versionBranchPrefix: "v",
                versionBranchPostfix: "-stable",
                createMajorVersionBranch: true,
                createMinorVersionBranch: true,
                commitStrategy: "github-api",
            },
        });

        await pushVersionBranchViaGitHubApi(
            client,
            createOption({ repository: "owner/repo", dryRun: false }),
            config,
            "2.3.4",
            "verified-base-sha",
        );

        expect(createRefMock).toHaveBeenCalledWith({
            owner: "owner",
            repo: "repo",
            ref: "refs/heads/v2-stable",
            sha: "verified-base-sha",
        });
        expect(mergeMock).toHaveBeenCalledWith({
            owner: "owner",
            repo: "repo",
            base: "v2.3-stable",
            head: "verified-base-sha",
        });
    });

    test("handles non-throwing 404 from getRef as missing branch and throws on non-404 status or rejected non-404 error", async () => {
        const config = createConfig({
            branch: {
                baseBranch: "main",
                versionBranchPrefix: "v",
                createMajorVersionBranch: true,
                createMinorVersionBranch: false,
            },
        });
        const option = createOption({ repository: "owner/repo" });

        // Non-throwing 404 creates branch
        const c1 = createMockClient();
        c1.getRefMock.mockResolvedValueOnce({ status: 404, data: {} });
        c1.createRefMock.mockResolvedValueOnce({ status: 201, data: {} });
        await pushVersionBranchViaGitHubApi(c1.client, option, config, "2.0.0", "base-sha");
        expect(c1.createRefMock).toHaveBeenCalledTimes(1);

        // Non-throwing 403 throws instead of creating ref
        const c2 = createMockClient();
        c2.getRefMock.mockResolvedValueOnce({ status: 403, data: {} });
        await expect(pushVersionBranchViaGitHubApi(c2.client, option, config, "2.0.0", "base-sha")).rejects.toThrow(
            "cannot get ref heads/v2",
        );
        expect(c2.createRefMock).not.toHaveBeenCalled();
        expect(c2.mergeMock).not.toHaveBeenCalled();

        // Rejected 500 rethrows instead of creating ref
        const c3 = createMockClient();
        c3.getRefMock.mockRejectedValueOnce(Object.assign(new Error("Server Error"), { status: 500 }));
        await expect(pushVersionBranchViaGitHubApi(c3.client, option, config, "2.0.0", "base-sha")).rejects.toThrow(
            "Server Error",
        );
        expect(c3.createRefMock).not.toHaveBeenCalled();
        expect(c3.mergeMock).not.toHaveBeenCalled();
    });

    test("throws when base branch getRef, createRef, or repos.merge fails", async () => {
        const config = createConfig({
            branch: {
                baseBranch: "main",
                versionBranchPrefix: "v",
                createMajorVersionBranch: true,
                createMinorVersionBranch: false,
            },
        });
        const option = createOption({ repository: "owner/repo" });

        // Base branch getRef failure when baseCommitSha is omitted
        const c1 = createMockClient();
        c1.getRefMock.mockResolvedValueOnce({ status: 404, data: {} });
        await expect(pushVersionBranchViaGitHubApi(c1.client, option, config, "2.0.0")).rejects.toThrow(
            "cannot get ref heads/main",
        );

        // createRef failure
        const c2 = createMockClient();
        c2.getRefMock.mockRejectedValueOnce(Object.assign(new Error("Not Found"), { status: 404 }));
        c2.createRefMock.mockResolvedValueOnce({ status: 422, data: {} });
        await expect(pushVersionBranchViaGitHubApi(c2.client, option, config, "2.0.0", "base-sha")).rejects.toThrow(
            "cannot create branch v2",
        );

        // repos.merge failure after fetching base branch ref
        const c3 = createMockClient();
        c3.getRefMock
            .mockResolvedValueOnce({ status: 200, data: { object: { sha: "fetched-base-sha" } } })
            .mockResolvedValueOnce({ status: 200, data: { object: { sha: "existing-major-sha" } } });
        c3.mergeMock.mockResolvedValueOnce({ status: 409, data: {} });
        await expect(pushVersionBranchViaGitHubApi(c3.client, option, config, "2.0.0")).rejects.toThrow(
            "failed merge branch",
        );
        expect(c3.getRefMock).toHaveBeenNthCalledWith(1, { owner: "owner", repo: "repo", ref: "heads/main" });
        expect(c3.mergeMock).toHaveBeenCalledWith({
            owner: "owner",
            repo: "repo",
            base: "v2",
            head: "fetched-base-sha",
        });
    });
});
