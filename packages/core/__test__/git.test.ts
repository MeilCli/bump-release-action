import { beforeEach, describe, expect, jest, test } from "@jest/globals";
import type { ExecGitOptions, ExecGitResult } from "../src/exec.js";

const mockExecGit = jest.fn<(args: string[], options?: ExecGitOptions) => Promise<ExecGitResult>>();

jest.unstable_mockModule("../src/exec.js", () => ({
    execGit: mockExecGit,
}));

const { createConfig, createOption } = await import("./helpers/fixtures.js");
const {
    checkoutBranch,
    checkoutTargetBranch,
    echoCurrentBranch,
    getGitConfigUserValue,
    getGitRemoteOriginUrl,
    pushBaseBranch,
    pushVersionBranch,
} = await import("../src/git.js");

function executedArgLists(): string[][] {
    return mockExecGit.mock.calls.map(([args]) => args);
}

const INVALID_BRANCH_NAMES = [
    "",
    "-main",
    "--upload-pack=evil",
    "bad branch",
    "main\tfoo",
    "main\x00",
    "main\x1f",
    "main\x7f",
];

describe("git", () => {
    beforeEach(() => {
        mockExecGit.mockReset();
        mockExecGit.mockResolvedValue({ exitCode: 0, stdout: "", stderr: "" });
    });

    describe("getGitRemoteOriginUrl", () => {
        test("returns trimmed remote origin URL on success and null on non-zero exit code", async () => {
            mockExecGit.mockResolvedValueOnce({
                exitCode: 0,
                stdout: "  https://github.com/MeilCli/bump-release-action.git \n",
                stderr: "",
            });

            await expect(getGitRemoteOriginUrl()).resolves.toBe("https://github.com/MeilCli/bump-release-action.git");
            expect(mockExecGit).toHaveBeenCalledWith(["remote", "get-url", "origin"], { ignoreReturnCode: true });

            mockExecGit.mockResolvedValueOnce({ exitCode: 2, stdout: "", stderr: "error: No such remote 'origin'" });
            await expect(getGitRemoteOriginUrl()).resolves.toBeNull();
        });
    });

    describe("getGitConfigUserValue", () => {
        test("returns trimmed user.name and user.email values and null on non-zero exit code", async () => {
            mockExecGit.mockResolvedValueOnce({ exitCode: 0, stdout: "  Octocat \n", stderr: "" });
            await expect(getGitConfigUserValue("user.name")).resolves.toBe("Octocat");
            expect(mockExecGit).toHaveBeenCalledWith(["config", "--get", "user.name"], { ignoreReturnCode: true });

            mockExecGit.mockResolvedValueOnce({ exitCode: 0, stdout: "  octo@example.com \n", stderr: "" });
            await expect(getGitConfigUserValue("user.email")).resolves.toBe("octo@example.com");
            expect(mockExecGit).toHaveBeenCalledWith(["config", "--get", "user.email"], { ignoreReturnCode: true });

            mockExecGit.mockResolvedValueOnce({ exitCode: 1, stdout: "", stderr: "" });
            await expect(getGitConfigUserValue("user.email")).resolves.toBeNull();
        });

        test("rejects unsupported runtime git config keys without invoking git", async () => {
            await expect(getGitConfigUserValue("core.editor" as unknown as "user.name")).rejects.toThrow(
                "unsupported git config key",
            );
            expect(mockExecGit).not.toHaveBeenCalled();
        });
    });

    describe("echoCurrentBranch", () => {
        test("captures stdout from git symbolic-ref and returns trimmed branch name", async () => {
            mockExecGit.mockResolvedValueOnce({
                exitCode: 0,
                stdout: "  feat/topic \n",
                stderr: "",
            });

            const branch = await echoCurrentBranch();

            expect(branch).toBe("feat/topic");
            expect(mockExecGit).toHaveBeenCalledWith(["symbolic-ref", "--short", "HEAD"], {
                ignoreReturnCode: true,
            });
        });
    });

    describe("checkoutBranch", () => {
        test("runs git checkout -b when create is true", async () => {
            await checkoutBranch("v1", true);

            expect(executedArgLists()).toEqual([["checkout", "-b", "v1"]]);
        });

        test("runs git checkout without -b when create is false", async () => {
            await checkoutBranch("master", false);

            expect(executedArgLists()).toEqual([["checkout", "master"]]);
        });

        test.each(INVALID_BRANCH_NAMES)("rejects invalid branch name %j before invoking git", async (invalidBranch) => {
            await expect(checkoutBranch(invalidBranch, false)).rejects.toThrow("invalid branch name");
            await expect(checkoutBranch(invalidBranch, true)).rejects.toThrow("invalid branch name");
            expect(mockExecGit).not.toHaveBeenCalled();
        });
    });

    describe("checkoutTargetBranch", () => {
        test("tracks origin branch when create is true and hasRemote is true", async () => {
            await checkoutTargetBranch("v1", true, true);

            expect(executedArgLists()).toEqual([["checkout", "--track", "origin/v1"]]);
        });

        test("creates a new local branch when create is true and hasRemote is false", async () => {
            await checkoutTargetBranch("v1", true, false);

            expect(executedArgLists()).toEqual([["checkout", "-b", "v1"]]);
        });

        test.each([true, false])(
            "checks out existing local branch when create is false (hasRemote=%s)",
            async (hasRemote) => {
                await checkoutTargetBranch("v1", false, hasRemote);

                expect(executedArgLists()).toEqual([["checkout", "v1"]]);
            },
        );

        test.each(INVALID_BRANCH_NAMES)("rejects invalid branch name %j before invoking git", async (invalidBranch) => {
            await expect(checkoutTargetBranch(invalidBranch, true, true)).rejects.toThrow("invalid branch name");
            await expect(checkoutTargetBranch(invalidBranch, false, false)).rejects.toThrow("invalid branch name");
            expect(mockExecGit).not.toHaveBeenCalled();
        });
    });

    describe("pushBaseBranch", () => {
        test("executes no git commands when dryRun is true", async () => {
            const option = createOption({ dryRun: true });
            const config = createConfig({
                files: [{ filePath: "package.json", line: 3, start: undefined }],
            });

            await pushBaseBranch(option, config, "1.2.3");

            expect(mockExecGit).not.toHaveBeenCalled();
        });

        test("configures git, stages configured files, commits with prefix/postfix, and pushes to base branch", async () => {
            const option = createOption({
                dryRun: false,
                commitUser: "release-bot",
                commitEmail: "bot@example.com",
                githubToken: "dummy-token",
                baseURL: "git.example.com",
                repository: "owner/repo",
            });
            const config = createConfig({
                branch: {
                    baseBranch: "main",
                    bumpVersionCommitPrefix: "v",
                    bumpVersionCommitPostfix: "-release",
                },
                files: [
                    { filePath: "package.json", line: 3, start: undefined },
                    { filePath: "version.txt", line: 1, start: undefined },
                ],
            });

            await pushBaseBranch(option, config, "2.1.0");

            expect(executedArgLists()).toEqual([
                ["config", "--local", "--", "user.name", "release-bot"],
                ["config", "--local", "--", "user.email", "bot@example.com"],
                ["config", "pull.ff", "only"],
                ["checkout", "main"],
                ["pull", "origin", "refs/heads/main"],
                ["add", "--", "package.json"],
                ["add", "--", "version.txt"],
                ["commit", "--no-edit", "-m", "v2.1.0-release"],
                ["push", "https://x-access-token:dummy-token@git.example.com/owner/repo.git", "HEAD:main"],
            ]);
        });

        test("does not double-prefix refs/heads/ when baseBranch already starts with refs/heads/", async () => {
            const option = createOption({
                dryRun: false,
                githubToken: "dummy-token",
                baseURL: "github.com",
                repository: "owner/repo",
            });
            const config = createConfig({
                branch: { baseBranch: "refs/heads/main" },
                files: [{ filePath: "package.json", line: 3, start: undefined }],
            });

            await pushBaseBranch(option, config, "1.0.1");

            expect(executedArgLists()).toContainEqual(["checkout", "refs/heads/main"]);
            expect(executedArgLists()).toContainEqual(["pull", "origin", "refs/heads/main"]);
            expect(executedArgLists()).toContainEqual([
                "push",
                "https://x-access-token:dummy-token@github.com/owner/repo.git",
                "HEAD:refs/heads/main",
            ]);
        });

        test.each(INVALID_BRANCH_NAMES)("rejects invalid baseBranch %j before invoking git", async (invalidBranch) => {
            const option = createOption({ dryRun: false });
            await expect(
                pushBaseBranch(option, createConfig({ branch: { baseBranch: invalidBranch } }), "1.0.1"),
            ).rejects.toThrow("invalid branch name");
            expect(mockExecGit).not.toHaveBeenCalled();
        });

        test("uses bare version as commit message when commit prefix and postfix are undefined", async () => {
            const option = createOption({ dryRun: false });
            const config = createConfig({
                branch: {
                    baseBranch: "master",
                    bumpVersionCommitPrefix: undefined,
                    bumpVersionCommitPostfix: undefined,
                },
                files: [{ filePath: "package.json", line: 3, start: undefined }],
            });

            await pushBaseBranch(option, config, "1.0.1");

            expect(executedArgLists()).toContainEqual(["commit", "--no-edit", "-m", "1.0.1"]);
        });
    });

    describe("pushVersionBranch", () => {
        test("executes no git commands when dryRun is true", async () => {
            const option = createOption({ dryRun: true });
            const config = createConfig({
                branch: { createMajorVersionBranch: true, createMinorVersionBranch: true },
            });

            await pushVersionBranch(option, config, "2.3.4");

            expect(mockExecGit).not.toHaveBeenCalled();
        });

        test("executes no git commands when both major and minor version branches are disabled", async () => {
            const option = createOption({ dryRun: false });
            const config = createConfig({
                branch: { createMajorVersionBranch: false, createMinorVersionBranch: false },
            });

            await pushVersionBranch(option, config, "2.3.4");

            expect(mockExecGit).not.toHaveBeenCalled();
        });

        test("creates a new major version branch when neither remote nor local branch exists", async () => {
            mockExecGit.mockImplementation(async (args) => {
                if (args[0] === "branch" && args[1] === "-r") {
                    return { exitCode: 0, stdout: "  origin/master\n", stderr: "" };
                }
                if (args[0] === "branch" && args.length === 1) {
                    return { exitCode: 0, stdout: "* master\n", stderr: "" };
                }
                return { exitCode: 0, stdout: "", stderr: "" };
            });

            const option = createOption({
                dryRun: false,
                commitUser: "bot",
                commitEmail: "bot@example.com",
                githubToken: "dummy-token",
                baseURL: "github.com",
                repository: "owner/repo",
            });
            const config = createConfig({
                branch: {
                    baseBranch: "master",
                    versionBranchPrefix: "v",
                    versionBranchPostfix: "-stable",
                    createMajorVersionBranch: true,
                    createMinorVersionBranch: false,
                },
            });

            await pushVersionBranch(option, config, "2.3.4");

            expect(executedArgLists()).toEqual([
                ["config", "--local", "--", "user.name", "bot"],
                ["config", "--local", "--", "user.email", "bot@example.com"],
                ["fetch", "-p"],
                ["branch", "-r"],
                ["branch"],
                ["checkout", "-b", "v2-stable"],
                ["merge", "--no-edit", "master"],
                ["push", "https://x-access-token:dummy-token@github.com/owner/repo.git", "HEAD:v2-stable"],
                ["checkout", "master"],
            ]);
        });

        test("tracks remote major branch when remote exists and local does not", async () => {
            mockExecGit.mockImplementation(async (args) => {
                if (args[0] === "branch" && args[1] === "-r") {
                    return { exitCode: 0, stdout: "  origin/master\n  origin/v2\n", stderr: "" };
                }
                if (args[0] === "branch" && args.length === 1) {
                    return { exitCode: 0, stdout: "* master\n", stderr: "" };
                }
                return { exitCode: 0, stdout: "", stderr: "" };
            });

            const config = createConfig({
                branch: {
                    baseBranch: "master",
                    versionBranchPrefix: "v",
                    createMajorVersionBranch: true,
                    createMinorVersionBranch: false,
                },
            });

            await pushVersionBranch(createOption({ dryRun: false }), config, "2.3.4");

            expect(executedArgLists()).toContainEqual(["checkout", "--track", "origin/v2"]);
        });

        test("checks out existing local major branch when local branch already exists", async () => {
            mockExecGit.mockImplementation(async (args) => {
                if (args[0] === "branch" && args[1] === "-r") {
                    return { exitCode: 0, stdout: "  origin/master\n  origin/v2\n", stderr: "" };
                }
                if (args[0] === "branch" && args.length === 1) {
                    return { exitCode: 0, stdout: "* master\n  v2\n", stderr: "" };
                }
                return { exitCode: 0, stdout: "", stderr: "" };
            });

            const config = createConfig({
                branch: {
                    baseBranch: "master",
                    versionBranchPrefix: "v",
                    createMajorVersionBranch: true,
                    createMinorVersionBranch: false,
                },
            });

            await pushVersionBranch(createOption({ dryRun: false }), config, "2.3.4");

            expect(executedArgLists()).toContainEqual(["checkout", "v2"]);
            expect(executedArgLists()).not.toContainEqual(["checkout", "-b", "v2"]);
            expect(executedArgLists()).not.toContainEqual(["checkout", "--track", "origin/v2"]);
        });

        test("creates and pushes only the minor version branch when major is disabled and minor is enabled", async () => {
            mockExecGit.mockImplementation(async (args) => {
                if (args[0] === "branch" && args[1] === "-r") {
                    return { exitCode: 0, stdout: "  origin/master\n", stderr: "" };
                }
                if (args[0] === "branch" && args.length === 1) {
                    return { exitCode: 0, stdout: "* master\n", stderr: "" };
                }
                return { exitCode: 0, stdout: "", stderr: "" };
            });

            const option = createOption({
                dryRun: false,
                githubToken: "dummy-token",
                baseURL: "github.com",
                repository: "owner/repo",
            });
            const config = createConfig({
                branch: {
                    baseBranch: "main",
                    versionBranchPrefix: "v",
                    versionBranchPostfix: "-stable",
                    createMajorVersionBranch: false,
                    createMinorVersionBranch: true,
                },
            });

            await pushVersionBranch(option, config, "2.3.4");

            expect(executedArgLists()).toEqual([
                ["config", "--local", "--", "user.name", "github-action"],
                ["config", "--local", "--", "user.email", "github-action@example.com"],
                ["fetch", "-p"],
                ["branch", "-r"],
                ["branch"],
                ["checkout", "-b", "v2.3-stable"],
                ["merge", "--no-edit", "main"],
                ["push", "https://x-access-token:dummy-token@github.com/owner/repo.git", "HEAD:v2.3-stable"],
                ["checkout", "main"],
            ]);
        });

        test("pushes both major and minor version branches when both flags are enabled", async () => {
            mockExecGit.mockImplementation(async (args) => {
                if (args[0] === "branch" && args[1] === "-r") {
                    return { exitCode: 0, stdout: "  origin/master\n", stderr: "" };
                }
                if (args[0] === "branch" && args.length === 1) {
                    return { exitCode: 0, stdout: "* master\n", stderr: "" };
                }
                return { exitCode: 0, stdout: "", stderr: "" };
            });

            const option = createOption({
                dryRun: false,
                githubToken: "dummy-token",
                baseURL: "github.com",
                repository: "owner/repo",
            });
            const config = createConfig({
                branch: {
                    baseBranch: "main",
                    versionBranchPrefix: "v",
                    createMajorVersionBranch: true,
                    createMinorVersionBranch: true,
                },
            });

            await pushVersionBranch(option, config, "2.3.4");

            expect(executedArgLists()).toEqual([
                ["config", "--local", "--", "user.name", "github-action"],
                ["config", "--local", "--", "user.email", "github-action@example.com"],
                ["fetch", "-p"],
                ["branch", "-r"],
                ["branch"],
                ["checkout", "-b", "v2"],
                ["merge", "--no-edit", "main"],
                ["push", "https://x-access-token:dummy-token@github.com/owner/repo.git", "HEAD:v2"],
                ["checkout", "main"],
                ["fetch", "-p"],
                ["branch", "-r"],
                ["branch"],
                ["checkout", "-b", "v2.3"],
                ["merge", "--no-edit", "main"],
                ["push", "https://x-access-token:dummy-token@github.com/owner/repo.git", "HEAD:v2.3"],
                ["checkout", "main"],
            ]);
        });

        test.each(["stdout", "stderr"] as const)(
            "aborts merge and throws when git merge reports 'merge failed' on %s even with exit code 0",
            async (stream) => {
                mockExecGit.mockImplementation(async (args) => {
                    if (args[0] === "branch" && args[1] === "-r") {
                        return { exitCode: 0, stdout: "  origin/master\n", stderr: "" };
                    }
                    if (args[0] === "branch" && args.length === 1) {
                        return { exitCode: 0, stdout: "* master\n", stderr: "" };
                    }
                    if (args[0] === "merge" && args[1] === "--no-edit") {
                        return {
                            exitCode: 0,
                            stdout: stream === "stdout" ? "Automatic merge failed; fix conflicts" : "",
                            stderr: stream === "stderr" ? "Automatic merge failed; fix conflicts" : "",
                        };
                    }
                    return { exitCode: 0, stdout: "", stderr: "" };
                });

                const config = createConfig({
                    branch: {
                        baseBranch: "master",
                        versionBranchPrefix: "v",
                        createMajorVersionBranch: true,
                        createMinorVersionBranch: false,
                    },
                });

                await expect(pushVersionBranch(createOption({ dryRun: false }), config, "2.3.4")).rejects.toThrow(
                    "failed merge branch",
                );

                expect(executedArgLists()).toContainEqual(["merge", "--abort"]);
                expect(executedArgLists().some((args) => args[0] === "push")).toBe(false);
            },
        );

        test("aborts merge and throws when git merge exits with non-zero code without 'merge failed' text", async () => {
            mockExecGit.mockImplementation(async (args) => {
                if (args[0] === "branch" && args[1] === "-r") {
                    return { exitCode: 0, stdout: "  origin/master\n", stderr: "" };
                }
                if (args[0] === "branch" && args.length === 1) {
                    return { exitCode: 0, stdout: "* master\n", stderr: "" };
                }
                if (args[0] === "merge" && args[1] === "--no-edit") {
                    return {
                        exitCode: 1,
                        stdout: "",
                        stderr: "fatal: refusing to merge unrelated histories",
                    };
                }
                return { exitCode: 0, stdout: "", stderr: "" };
            });

            const config = createConfig({
                branch: {
                    baseBranch: "master",
                    versionBranchPrefix: "v",
                    createMajorVersionBranch: true,
                    createMinorVersionBranch: false,
                },
            });

            await expect(pushVersionBranch(createOption({ dryRun: false }), config, "2.3.4")).rejects.toThrow(
                "failed merge branch",
            );

            expect(executedArgLists()).toContainEqual(["merge", "--abort"]);
            expect(executedArgLists().some((args) => args[0] === "push")).toBe(false);
        });

        test.each(INVALID_BRANCH_NAMES)(
            "rejects invalid baseBranch %j before invoking git when version branches are enabled",
            async (invalidBranch) => {
                const config = createConfig({
                    branch: {
                        baseBranch: invalidBranch,
                        createMajorVersionBranch: true,
                        createMinorVersionBranch: false,
                    },
                });

                await expect(pushVersionBranch(createOption({ dryRun: false }), config, "2.3.4")).rejects.toThrow(
                    "invalid branch name",
                );
                expect(mockExecGit).not.toHaveBeenCalled();
            },
        );

        test.each([
            { versionBranchPrefix: "-v", versionBranchPostfix: "", major: true, minor: false },
            { versionBranchPrefix: "v", versionBranchPostfix: "\x7f", major: true, minor: false },
            { versionBranchPrefix: "bad prefix ", versionBranchPostfix: "", major: false, minor: true },
            { versionBranchPrefix: "v", versionBranchPostfix: "\n", major: false, minor: true },
        ])(
            "rejects invalid constructed version branch (prefix=$versionBranchPrefix, postfix=$versionBranchPostfix) before fetch/checkout/merge/push",
            async ({ versionBranchPrefix, versionBranchPostfix, major, minor }) => {
                const config = createConfig({
                    branch: {
                        baseBranch: "master",
                        versionBranchPrefix,
                        versionBranchPostfix,
                        createMajorVersionBranch: major,
                        createMinorVersionBranch: minor,
                    },
                });

                await expect(pushVersionBranch(createOption({ dryRun: false }), config, "2.3.4")).rejects.toThrow(
                    "invalid branch name",
                );
                expect(
                    executedArgLists().some((args) => ["fetch", "checkout", "merge", "push"].includes(args[0])),
                ).toBe(false);
            },
        );
    });
});
