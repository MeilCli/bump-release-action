import { describe, expect, test } from "@jest/globals";
import { formatHelpText, parseCliArgs } from "../src/args.js";

describe("parseCliArgs", () => {
    test("defaults to run command and .github/bump.yml when called with no arguments", () => {
        expect(parseCliArgs([])).toEqual({
            command: "run",
            showVersion: false,
            configPath: ".github/bump.yml",
            repository: undefined,
            token: undefined,
            baseURL: undefined,
            baseBranch: undefined,
            commitUser: undefined,
            commitEmail: undefined,
            bump: null,
            releaseVersion: undefined,
            dryRun: false,
            draft: false,
            preRelease: false,
            expectedVersion: undefined,
            skipBranchCheck: false,
            skipFileUpdate: false,
            skipGitPush: false,
            skipVersionBranch: false,
            skipRelease: false,
            releaseMode: "create",
            targetTag: undefined,
            json: false,
        });
    });

    test("parses subcommands and all flags", () => {
        const parsed = parseCliArgs([
            "release",
            "-c",
            "custom/bump.yml",
            "-r",
            "MeilCli/demo",
            "-t",
            "ghp_123",
            "--base-url",
            "git.example.com",
            "--base-branch",
            "epic/v2",
            "--commit-user",
            "release-bot",
            "--commit-email",
            "bot@example.com",
            "--bump",
            "minor",
            "--release-version",
            "2.0.0",
            "--dry-run",
            "--draft",
            "--pre-release",
            "--expected-version",
            "1.2.3",
            "--skip-branch-check",
            "--skip-file-update",
            "--skip-git-push",
            "--skip-version-branch",
            "--skip-release",
            "--release-mode",
            "upsert",
            "--target-tag",
            "v2.0.0",
            "--json",
        ]);

        expect(parsed).toEqual({
            command: "release",
            showVersion: false,
            configPath: "custom/bump.yml",
            repository: "MeilCli/demo",
            token: "ghp_123",
            baseURL: "git.example.com",
            baseBranch: "epic/v2",
            commitUser: "release-bot",
            commitEmail: "bot@example.com",
            bump: "minor",
            releaseVersion: "2.0.0",
            dryRun: true,
            draft: true,
            preRelease: true,
            expectedVersion: "1.2.3",
            skipBranchCheck: true,
            skipFileUpdate: true,
            skipGitPush: true,
            skipVersionBranch: true,
            skipRelease: true,
            releaseMode: "upsert",
            targetTag: "v2.0.0",
            json: true,
        });
    });

    test.each(["run", "release", "version", "validate", "help"] as const)("parses '%s' subcommand", (command) => {
        expect(parseCliArgs([command]).command).toBe(command);
    });

    test("treats empty --bump string as null and empty --release-mode as create", () => {
        expect(parseCliArgs(["--bump", ""]).bump).toBeNull();
        expect(parseCliArgs(["--release-mode", ""]).releaseMode).toBe("create");
    });

    test("handles --help, --version, and --help precedence over subcommands and --version", () => {
        expect(parseCliArgs(["--help"]).command).toBe("help");
        expect(parseCliArgs(["-h"]).command).toBe("help");
        expect(parseCliArgs(["help"]).command).toBe("help");
        expect(parseCliArgs(["run", "--help"])).toMatchObject({ command: "help", showVersion: false });
        expect(parseCliArgs(["--help", "--version"])).toMatchObject({ command: "help", showVersion: false });
        expect(parseCliArgs(["--version"]).showVersion).toBe(true);
        expect(parseCliArgs(["-V"]).showVersion).toBe(true);
    });

    test("rejects unknown commands, unknown flags, extra positionals, invalid --bump, and invalid --release-mode values", () => {
        expect(() => parseCliArgs(["unknown"])).toThrow(/Unknown command: unknown/);
        expect(() => parseCliArgs(["--unknown"])).toThrow(/Unknown option/);
        expect(() => parseCliArgs(["run", "extra"])).toThrow(/Unexpected extra arguments: extra/);
        expect(() => parseCliArgs(["--bump", "invalid"])).toThrow(/Invalid --bump value "invalid"/);
        expect(() => parseCliArgs(["--release-mode", "invalid"])).toThrow(/Invalid --release-mode value "invalid"/);
    });
});

describe("formatHelpText", () => {
    test("includes usage, commands, and key flags", () => {
        const help = formatHelpText();
        expect(help).toContain("Usage: bump-release [command] [options]");
        expect(help).toContain("run");
        expect(help).toContain("release");
        expect(help).toContain("version");
        expect(help).toContain("validate");
        expect(help).toContain("--base-branch");
        expect(help).toContain("--release-version");
        expect(help).toContain("--release-mode");
        expect(help).toContain("--target-tag");
        expect(help).toContain("--skip-file-update");
        expect(help).toContain("--skip-git-push");
        expect(help).toContain("--skip-version-branch");
        expect(help).toContain("--skip-release");
    });
});
