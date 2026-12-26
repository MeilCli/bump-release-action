import * as fs from "node:fs";
import { beforeEach, describe, expect, jest, test } from "@jest/globals";
import type {
    Option,
    RunDependencies,
    RunResult,
    ValidateOptions,
    ValidationResult,
    VersionSummary,
} from "@meilcli/bump-release-core";

const mockExecuteRelease = jest.fn<(option: Option, deps?: RunDependencies) => Promise<RunResult>>();
const mockCalculateVersionSummary = jest.fn<(option: Option, deps?: RunDependencies) => Promise<VersionSummary>>();
const mockValidateConfigAndFiles = jest.fn<(configPath: string, options?: ValidateOptions) => ValidationResult>();
const mockFormatValidationResult = jest.fn<(result: ValidationResult) => string[]>();
const mockGetGitRemoteOriginUrl = jest.fn<() => Promise<string | null>>();
const mockGetGitConfigUserValue = jest.fn<(key: "user.name" | "user.email") => Promise<string | null>>();

jest.unstable_mockModule("@meilcli/bump-release-core", () => ({
    executeRelease: mockExecuteRelease,
    calculateVersionSummary: mockCalculateVersionSummary,
    validateConfigAndFiles: mockValidateConfigAndFiles,
    formatValidationResult: mockFormatValidationResult,
    getGitRemoteOriginUrl: mockGetGitRemoteOriginUrl,
    getGitConfigUserValue: mockGetGitConfigUserValue,
    versionList: ["major", "minor", "patch"],
    releaseModeList: ["create", "update", "upsert"],
}));

const { CLI_VERSION, runCli } = await import("../src/cli.js");

function createCaptureIo(env: NodeJS.ProcessEnv = {}) {
    const stdoutLines: string[] = [];
    const stderrLines: string[] = [];
    return {
        io: {
            stdout: (line: string) => stdoutLines.push(line),
            stderr: (line: string) => stderrLines.push(line),
            env,
        },
        stdoutLines,
        stderrLines,
    };
}

describe("runCli", () => {
    beforeEach(() => {
        mockExecuteRelease.mockReset();
        mockCalculateVersionSummary.mockReset();
        mockValidateConfigAndFiles.mockReset();
        mockFormatValidationResult.mockReset();
        mockGetGitRemoteOriginUrl.mockReset().mockResolvedValue(null);
        mockGetGitConfigUserValue.mockReset().mockResolvedValue(null);
    });

    test("prints help text and returns 0 on --help", async () => {
        const { io, stdoutLines, stderrLines } = createCaptureIo();

        const code = await runCli(["--help"], io);

        expect(code).toBe(0);
        expect(stdoutLines.join("\n")).toContain("Usage: bump-release");
        expect(stderrLines).toEqual([]);
    });

    test("prints CLI version matching packages/cli/package.json and returns 0 on --version", async () => {
        const pkgJson = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
            version: string;
        };
        const { io, stdoutLines } = createCaptureIo();

        const code = await runCli(["--version"], io);

        expect(code).toBe(0);
        expect(CLI_VERSION).toBe(pkgJson.version);
        expect(stdoutLines).toEqual([pkgJson.version]);
    });

    test("executes validate command offline without token or repo in text and JSON modes", async () => {
        const passing: ValidationResult = {
            valid: true,
            configPath: ".github/bump.yml",
            checkedFiles: 2,
            issues: [],
        };
        mockValidateConfigAndFiles.mockReturnValueOnce(passing);
        mockFormatValidationResult.mockReturnValueOnce(["Validation passed"]);

        const passCapture = createCaptureIo({});
        expect(await runCli(["validate", "--expected-version", "1.2.3"], passCapture.io)).toBe(0);
        expect(mockValidateConfigAndFiles).toHaveBeenCalledWith(".github/bump.yml", { expectedVersion: "1.2.3" });
        expect(passCapture.stdoutLines).toEqual(["Validation passed"]);
        expect(passCapture.stderrLines).toEqual([]);
        expect(mockGetGitRemoteOriginUrl).not.toHaveBeenCalled();
        expect(mockGetGitConfigUserValue).not.toHaveBeenCalled();

        mockValidateConfigAndFiles.mockReturnValueOnce(passing);
        const passJsonCapture = createCaptureIo({});
        expect(await runCli(["validate", "--json"], passJsonCapture.io)).toBe(0);
        expect(passJsonCapture.stdoutLines).toEqual([JSON.stringify(passing)]);
        expect(passJsonCapture.stderrLines).toEqual([]);

        const failing: ValidationResult = {
            valid: false,
            configPath: "custom.yml",
            checkedFiles: 1,
            issues: [{ kind: "missing_file", filePath: "a.txt", message: "missing a.txt" }],
        };
        mockValidateConfigAndFiles.mockReturnValueOnce(failing);
        mockFormatValidationResult.mockReturnValueOnce(["Validation failed", "- [missing_file] missing a.txt"]);

        const failCapture = createCaptureIo({});
        expect(await runCli(["validate", "-c", "custom.yml"], failCapture.io)).toBe(1);
        expect(failCapture.stdoutLines).toEqual([]);
        expect(failCapture.stderrLines).toEqual(["Validation failed", "- [missing_file] missing a.txt"]);

        mockValidateConfigAndFiles.mockReturnValueOnce(failing);
        const jsonFailCapture = createCaptureIo({});
        expect(await runCli(["validate", "-c", "custom.yml", "--json"], jsonFailCapture.io)).toBe(1);
        expect(jsonFailCapture.stdoutLines).toEqual([JSON.stringify(failing)]);
        expect(jsonFailCapture.stderrLines).toEqual([]);
    });

    test("executes run command, forwards parsed options including skipBranchCheck, and routes warning/error logger calls to stderr", async () => {
        const { io, stdoutLines, stderrLines } = createCaptureIo({
            GITHUB_REPOSITORY: "MeilCli/demo",
            GITHUB_TOKEN: "ghp_test",
        });
        mockExecuteRelease.mockImplementationOnce(async (_option, deps) => {
            deps?.logger?.info("release log");
            deps?.logger?.warning("deprecated option");
            deps?.logger?.error("minor issue");
            return { currentVersion: "1.0.0", nextVersion: "1.1.0", release: '{"id":1}' };
        });

        const code = await runCli(["run", "--dry-run", "--bump", "minor", "--draft", "--skip-branch-check"], io);

        expect(code).toBe(0);
        expect(mockExecuteRelease).toHaveBeenCalledWith(
            expect.objectContaining({
                repository: "MeilCli/demo",
                baseURL: "github.com",
                githubToken: "ghp_test",
                configPath: ".github/bump.yml",
                bump: "minor",
                dryRun: true,
                draft: true,
                preRelease: false,
                skipBranchCheck: true,
            }),
            expect.objectContaining({ logger: expect.anything() }),
        );
        expect(stdoutLines).toEqual(["release log"]);
        expect(stderrLines).toEqual(["warning: deprecated option", "error: minor issue"]);
    });

    test("routes info/warning/error logs to stderr and emits pure JSON on stdout when --json is set", async () => {
        const { io, stdoutLines, stderrLines } = createCaptureIo({
            GITHUB_REPOSITORY: "MeilCli/demo",
            GITHUB_TOKEN: "ghp_test",
        });
        mockExecuteRelease.mockImplementationOnce(async (_option, deps) => {
            deps?.logger?.info("diagnostic log");
            deps?.logger?.warning("careful");
            deps?.logger?.error("problem");
            return { currentVersion: "1.0.0", nextVersion: "1.0.1", release: "" };
        });

        const code = await runCli(["--dry-run", "--json"], io);

        expect(code).toBe(0);
        expect(stderrLines).toEqual(["diagnostic log", "warning: careful", "error: problem"]);
        expect(stdoutLines).toEqual([JSON.stringify({ currentVersion: "1.0.0", nextVersion: "1.0.1", release: "" })]);
    });

    test("executes release subcommand with git mutations skipped and forwards --release-version without invoking git config", async () => {
        const { io, stdoutLines } = createCaptureIo({
            GITHUB_REPOSITORY: "MeilCli/demo",
            GITHUB_TOKEN: "ghp_test",
        });
        mockExecuteRelease.mockResolvedValueOnce({
            currentVersion: "1.0.0",
            nextVersion: "2.0.0",
            release: '{"id":99}',
        });

        const code = await runCli(["release", "--release-version", "2.0.0", "--skip-branch-check", "--json"], io);

        expect(code).toBe(0);
        expect(mockGetGitRemoteOriginUrl).not.toHaveBeenCalled();
        expect(mockGetGitConfigUserValue).not.toHaveBeenCalled();
        expect(mockExecuteRelease).toHaveBeenCalledWith(
            expect.objectContaining({
                commitUser: "github-action",
                commitEmail: "41898282+github-actions[bot]@users.noreply.github.com",
                version: "2.0.0",
                skipBranchCheck: true,
                skipFileUpdate: true,
                skipGitPush: true,
                skipVersionBranch: true,
                skipRelease: false,
            }),
            expect.objectContaining({ logger: expect.anything() }),
        );
        expect(stdoutLines).toEqual([
            JSON.stringify({ currentVersion: "1.0.0", nextVersion: "2.0.0", release: '{"id":99}' }),
        ]);
    });

    test("forwards --release-version and --skip-* flags on run and skips git config only when no git push can occur", async () => {
        const env = { GITHUB_REPOSITORY: "MeilCli/demo", GITHUB_TOKEN: "ghp_test" };
        mockExecuteRelease.mockResolvedValue({
            currentVersion: "1.0.0",
            nextVersion: "3.0.0",
            release: "",
        });

        const skipAllCapture = createCaptureIo(env);
        expect(
            await runCli(
                [
                    "run",
                    "--release-version",
                    "3.0.0",
                    "--skip-file-update",
                    "--skip-git-push",
                    "--skip-version-branch",
                    "--skip-release",
                ],
                skipAllCapture.io,
            ),
        ).toBe(0);
        expect(mockGetGitRemoteOriginUrl).not.toHaveBeenCalled();
        expect(mockGetGitConfigUserValue).not.toHaveBeenCalled();
        expect(mockExecuteRelease).toHaveBeenLastCalledWith(
            expect.objectContaining({
                version: "3.0.0",
                skipFileUpdate: true,
                skipGitPush: true,
                skipVersionBranch: true,
                skipRelease: true,
            }),
            expect.anything(),
        );

        const skipPushOnlyCapture = createCaptureIo(env);
        expect(await runCli(["run", "--skip-git-push"], skipPushOnlyCapture.io)).toBe(0);
        expect(mockGetGitRemoteOriginUrl).not.toHaveBeenCalled();
        expect(mockGetGitConfigUserValue).not.toHaveBeenCalled();

        const partialSkipCapture = createCaptureIo(env);
        expect(await runCli(["run", "--skip-release"], partialSkipCapture.io)).toBe(0);
        expect(mockGetGitConfigUserValue).toHaveBeenCalledWith("user.name");
        expect(mockExecuteRelease).toHaveBeenLastCalledWith(
            expect.objectContaining({
                version: null,
                skipFileUpdate: false,
                skipGitPush: false,
                skipVersionBranch: false,
                skipRelease: true,
            }),
            expect.anything(),
        );
    });

    test("forwards --release-mode, --target-tag, and --base-branch and skips git config when --target-tag is set", async () => {
        const env = { GITHUB_REPOSITORY: "MeilCli/demo", GITHUB_TOKEN: "ghp_test" };
        mockExecuteRelease.mockResolvedValueOnce({
            currentVersion: "1.0.0",
            nextVersion: "1.1.0",
            release: '{"id":7}',
        });

        const { io } = createCaptureIo(env);
        const code = await runCli(
            ["run", "--release-mode", "update", "--target-tag", "v1.1.0", "--base-branch", "epic/v2"],
            io,
        );

        expect(code).toBe(0);
        expect(mockGetGitRemoteOriginUrl).not.toHaveBeenCalled();
        expect(mockGetGitConfigUserValue).not.toHaveBeenCalled();
        expect(mockExecuteRelease).toHaveBeenCalledWith(
            expect.objectContaining({
                releaseMode: "update",
                targetTag: "v1.1.0",
                baseBranch: "epic/v2",
            }),
            expect.anything(),
        );
    });

    test("executes version command in text and JSON modes without invoking executeRelease or git config", async () => {
        const env = { GITHUB_REPOSITORY: "MeilCli/demo", GITHUB_TOKEN: "ghp_test" };
        mockCalculateVersionSummary.mockResolvedValue({
            currentVersion: "2.0.0",
            nextVersion: "2.1.0",
            latestRelease: null,
            changes: [],
            config: {} as VersionSummary["config"],
        });

        const textCapture = createCaptureIo(env);
        expect(
            await runCli(
                ["version", "--bump", "minor", "--skip-branch-check", "--base-branch", "epic/v2"],
                textCapture.io,
            ),
        ).toBe(0);
        expect(textCapture.stdoutLines).toEqual(["current version: 2.0.0", "next version: 2.1.0"]);
        expect(textCapture.stderrLines).toEqual([]);
        expect(mockCalculateVersionSummary).toHaveBeenCalledWith(
            expect.objectContaining({
                repository: "MeilCli/demo",
                bump: "minor",
                version: null,
                dryRun: true,
                skipBranchCheck: true,
                baseBranch: "epic/v2",
            }),
        );
        expect(mockExecuteRelease).not.toHaveBeenCalled();
        expect(mockGetGitRemoteOriginUrl).not.toHaveBeenCalled();
        expect(mockGetGitConfigUserValue).not.toHaveBeenCalled();

        const jsonCapture = createCaptureIo(env);
        expect(await runCli(["version", "--release-version", "4.0.0", "--json"], jsonCapture.io)).toBe(0);
        expect(mockCalculateVersionSummary).toHaveBeenLastCalledWith(
            expect.objectContaining({
                version: "4.0.0",
                baseBranch: null,
            }),
        );
        expect(jsonCapture.stdoutLines).toEqual([JSON.stringify({ currentVersion: "2.0.0", nextVersion: "2.1.0" })]);
        expect(jsonCapture.stderrLines).toEqual([]);
    });

    test("returns exit code 1 and prints error to stderr on invalid arguments, Error throws, and non-Error throws", async () => {
        const invalidCapture = createCaptureIo();
        expect(await runCli(["unknown-cmd"], invalidCapture.io)).toBe(1);
        expect(invalidCapture.stderrLines[0]).toMatch(/Error: Unknown command: unknown-cmd/);

        const failCapture = createCaptureIo({ GITHUB_REPOSITORY: "MeilCli/demo", GITHUB_TOKEN: "ghp_test" });
        mockExecuteRelease.mockRejectedValueOnce(new Error("boom"));
        expect(await runCli(["run"], failCapture.io)).toBe(1);
        expect(failCapture.stderrLines).toContain("Error: boom");

        const nonErrorCapture = createCaptureIo({ GITHUB_REPOSITORY: "MeilCli/demo", GITHUB_TOKEN: "ghp_test" });
        mockExecuteRelease.mockRejectedValueOnce("string failure");
        expect(await runCli(["run"], nonErrorCapture.io)).toBe(1);
        expect(nonErrorCapture.stderrLines).toContain("Error: string failure");
    });
});
