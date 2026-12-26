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
            commitUser: undefined,
            commitEmail: undefined,
            bump: null,
            dryRun: false,
            draft: false,
            preRelease: false,
            json: false,
        });
    });

    test("parses subcommands and all flags", () => {
        const parsed = parseCliArgs([
            "version",
            "-c",
            "custom/bump.yml",
            "-r",
            "MeilCli/demo",
            "-t",
            "ghp_123",
            "--base-url",
            "git.example.com",
            "--commit-user",
            "release-bot",
            "--commit-email",
            "bot@example.com",
            "--bump",
            "minor",
            "--dry-run",
            "--draft",
            "--pre-release",
            "--json",
        ]);

        expect(parsed).toEqual({
            command: "version",
            showVersion: false,
            configPath: "custom/bump.yml",
            repository: "MeilCli/demo",
            token: "ghp_123",
            baseURL: "git.example.com",
            commitUser: "release-bot",
            commitEmail: "bot@example.com",
            bump: "minor",
            dryRun: true,
            draft: true,
            preRelease: true,
            json: true,
        });
    });

    test("treats empty --bump string as null", () => {
        expect(parseCliArgs(["--bump", ""]).bump).toBeNull();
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

    test("rejects unknown commands, unknown flags, extra positionals, and invalid --bump values", () => {
        expect(() => parseCliArgs(["unknown"])).toThrow(/Unknown command: unknown/);
        expect(() => parseCliArgs(["--unknown"])).toThrow(/Unknown option/);
        expect(() => parseCliArgs(["run", "extra"])).toThrow(/Unexpected extra arguments: extra/);
        expect(() => parseCliArgs(["--bump", "invalid"])).toThrow(/Invalid --bump value "invalid"/);
    });
});

describe("formatHelpText", () => {
    test("includes usage, commands, and key flags", () => {
        const help = formatHelpText();
        expect(help).toContain("Usage: bump-release [command] [options]");
        expect(help).toContain("run");
        expect(help).toContain("version");
        expect(help).toContain("--dry-run");
        expect(help).toContain("--json");
    });
});
