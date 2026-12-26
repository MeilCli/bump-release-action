import { beforeEach, describe, expect, jest, test } from "@jest/globals";
import type * as exec from "@actions/exec";

const mockExec = jest.fn<(commandLine: string, args?: string[], options?: exec.ExecOptions) => Promise<number>>();

jest.unstable_mockModule("@actions/exec", () => ({
    exec: mockExec,
}));

const { createConfig, createOption } = await import("./helpers/fixtures.js");
const { checkoutBranch, checkoutTargetBranch, echoCurrentBranch, pushBaseBranch, pushVersionBranch } =
    await import("../src/git.js");

function executedCommands(): string[] {
    return mockExec.mock.calls.map(([command]) => command);
}

describe("git", () => {
    beforeEach(() => {
        mockExec.mockReset();
        mockExec.mockResolvedValue(0);
    });

    describe("echoCurrentBranch", () => {
        test("captures stdout chunks from git symbolic-ref and returns trimmed branch name", async () => {
            mockExec.mockImplementationOnce(async (_command, _args, options) => {
                options?.listeners?.stdout?.(Buffer.from("  feat/"));
                options?.listeners?.stdout?.(Buffer.from("topic \n"));
                return 0;
            });

            const branch = await echoCurrentBranch();

            expect(branch).toBe("feat/topic");
            expect(mockExec).toHaveBeenCalledWith(
                "git symbolic-ref --short HEAD",
                undefined,
                expect.objectContaining({
                    ignoreReturnCode: true,
                    listeners: expect.objectContaining({ stdout: expect.any(Function) }),
                }),
            );
        });
    });

    describe("checkoutBranch", () => {
        test("runs git checkout -b when create is true", async () => {
            await checkoutBranch("v1", true);

            expect(executedCommands()).toEqual(["git checkout -b v1"]);
        });

        test("runs git checkout without -b when create is false", async () => {
            await checkoutBranch("master", false);

            expect(executedCommands()).toEqual(["git checkout master"]);
        });
    });

    describe("checkoutTargetBranch", () => {
        test("tracks origin branch when create is true and hasRemote is true", async () => {
            await checkoutTargetBranch("v1", true, true);

            expect(executedCommands()).toEqual(["git checkout --track origin/v1"]);
        });

        test("creates a new local branch when create is true and hasRemote is false", async () => {
            await checkoutTargetBranch("v1", true, false);

            expect(executedCommands()).toEqual(["git checkout -b v1"]);
        });

        test.each([true, false])(
            "checks out existing local branch when create is false (hasRemote=%s)",
            async (hasRemote) => {
                await checkoutTargetBranch("v1", false, hasRemote);

                expect(executedCommands()).toEqual(["git checkout v1"]);
            },
        );
    });

    describe("pushBaseBranch", () => {
        test("executes no git commands when dryRun is true", async () => {
            const option = createOption({ dryRun: true });
            const config = createConfig({
                files: [{ filePath: "package.json", line: 3, start: undefined }],
            });

            await pushBaseBranch(option, config, "1.2.3");

            expect(mockExec).not.toHaveBeenCalled();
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

            expect(executedCommands()).toEqual([
                "git config --local user.name release-bot",
                "git config --local user.email bot@example.com",
                "git config pull.ff only",
                "git checkout main",
                "git pull origin main",
                "git add package.json",
                "git add version.txt",
                "git commit --no-edit -m v2.1.0-release",
                "git push https://x-access-token:dummy-token@git.example.com/owner/repo.git HEAD:main",
            ]);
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

            expect(executedCommands()).toContain("git commit --no-edit -m 1.0.1");
        });
    });

    describe("pushVersionBranch", () => {
        test("executes no git commands when dryRun is true", async () => {
            const option = createOption({ dryRun: true });
            const config = createConfig({
                branch: { createMajorVersionBranch: true, createMinorVersionBranch: true },
            });

            await pushVersionBranch(option, config, "2.3.4");

            expect(mockExec).not.toHaveBeenCalled();
        });

        test("executes no git commands when both major and minor version branches are disabled", async () => {
            const option = createOption({ dryRun: false });
            const config = createConfig({
                branch: { createMajorVersionBranch: false, createMinorVersionBranch: false },
            });

            await pushVersionBranch(option, config, "2.3.4");

            expect(mockExec).not.toHaveBeenCalled();
        });

        test("creates a new major version branch when neither remote nor local branch exists", async () => {
            mockExec.mockImplementation(async (command, _args, options) => {
                if (command === "git branch -r") {
                    options?.listeners?.stdout?.(Buffer.from("  origin/master\n"));
                } else if (command === "git branch") {
                    options?.listeners?.stdout?.(Buffer.from("* master\n"));
                }
                return 0;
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

            expect(executedCommands()).toEqual([
                "git config --local user.name bot",
                "git config --local user.email bot@example.com",
                "git fetch -p",
                "git branch -r",
                "git branch",
                "git checkout -b v2-stable",
                "git merge --no-edit master",
                "git push https://x-access-token:dummy-token@github.com/owner/repo.git HEAD:v2-stable",
                "git checkout master",
            ]);
        });

        test("tracks remote major branch when remote exists and local does not", async () => {
            mockExec.mockImplementation(async (command, _args, options) => {
                if (command === "git branch -r") {
                    options?.listeners?.stdout?.(Buffer.from("  origin/master\n  origin/v2\n"));
                } else if (command === "git branch") {
                    options?.listeners?.stdout?.(Buffer.from("* master\n"));
                }
                return 0;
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

            expect(executedCommands()).toContain("git checkout --track origin/v2");
        });

        test("checks out existing local major branch when local branch already exists", async () => {
            mockExec.mockImplementation(async (command, _args, options) => {
                if (command === "git branch -r") {
                    options?.listeners?.stdout?.(Buffer.from("  origin/master\n  origin/v2\n"));
                } else if (command === "git branch") {
                    options?.listeners?.stdout?.(Buffer.from("* master\n  v2\n"));
                }
                return 0;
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

            expect(executedCommands()).toContain("git checkout v2");
            expect(executedCommands()).not.toContain("git checkout -b v2");
            expect(executedCommands()).not.toContain("git checkout --track origin/v2");
        });

        test("creates and pushes only the minor version branch when major is disabled and minor is enabled", async () => {
            mockExec.mockImplementation(async (command, _args, options) => {
                if (command === "git branch -r") {
                    options?.listeners?.stdout?.(Buffer.from("  origin/master\n"));
                } else if (command === "git branch") {
                    options?.listeners?.stdout?.(Buffer.from("* master\n"));
                }
                return 0;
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

            expect(executedCommands()).toEqual([
                "git config --local user.name github-action",
                "git config --local user.email github-action@example.com",
                "git fetch -p",
                "git branch -r",
                "git branch",
                "git checkout -b v2.3-stable",
                "git merge --no-edit main",
                "git push https://x-access-token:dummy-token@github.com/owner/repo.git HEAD:v2.3-stable",
                "git checkout main",
            ]);
        });

        test("pushes both major and minor version branches when both flags are enabled", async () => {
            mockExec.mockImplementation(async (command, _args, options) => {
                if (command === "git branch -r") {
                    options?.listeners?.stdout?.(Buffer.from("  origin/master\n"));
                } else if (command === "git branch") {
                    options?.listeners?.stdout?.(Buffer.from("* master\n"));
                }
                return 0;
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

            expect(executedCommands()).toEqual([
                "git config --local user.name github-action",
                "git config --local user.email github-action@example.com",
                "git fetch -p",
                "git branch -r",
                "git branch",
                "git checkout -b v2",
                "git merge --no-edit main",
                "git push https://x-access-token:dummy-token@github.com/owner/repo.git HEAD:v2",
                "git checkout main",
                "git fetch -p",
                "git branch -r",
                "git branch",
                "git checkout -b v2.3",
                "git merge --no-edit main",
                "git push https://x-access-token:dummy-token@github.com/owner/repo.git HEAD:v2.3",
                "git checkout main",
            ]);
        });

        test.each(["stdout", "stderr"] as const)(
            "aborts merge and throws when git merge reports 'merge failed' on %s",
            async (stream) => {
                mockExec.mockImplementation(async (command, _args, options) => {
                    if (command === "git branch -r") {
                        options?.listeners?.stdout?.(Buffer.from("  origin/master\n"));
                    } else if (command === "git branch") {
                        options?.listeners?.stdout?.(Buffer.from("* master\n"));
                    } else if (command.startsWith("git merge --no-edit")) {
                        options?.listeners?.[stream]?.(Buffer.from("Automatic merge failed; fix conflicts"));
                        return 1;
                    }
                    return 0;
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

                expect(executedCommands()).toContain("git merge --abort");
                expect(executedCommands().some((cmd) => cmd.startsWith("git push"))).toBe(false);
            },
        );
    });
});
