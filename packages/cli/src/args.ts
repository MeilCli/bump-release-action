import { parseArgs } from "node:util";
import { ReleaseMode, releaseModeList, Version, versionList } from "@meilcli/bump-release-core";

export type CliCommand = "run" | "release" | "version" | "validate" | "help";

export interface ParsedCliArgs {
    command: CliCommand;
    showVersion: boolean;
    configPath: string;
    repository?: string;
    token?: string;
    baseURL?: string;
    baseBranch?: string;
    commitUser?: string;
    commitEmail?: string;
    bump: Version | null;
    releaseVersion?: string;
    releaseMode: ReleaseMode;
    targetTag?: string;
    dryRun: boolean;
    draft: boolean;
    preRelease: boolean;
    expectedVersion?: string;
    skipBranchCheck: boolean;
    skipFileUpdate: boolean;
    skipGitPush: boolean;
    skipVersionBranch: boolean;
    skipRelease: boolean;
    json: boolean;
}

const VALID_COMMANDS = new Set<string>(["run", "release", "version", "validate", "help"]);

export function parseCliArgs(argv: string[]): ParsedCliArgs {
    const { values, positionals } = parseArgs({
        args: argv,
        allowPositionals: true,
        strict: true,
        options: {
            config: { type: "string", short: "c", default: ".github/bump.yml" },
            repo: { type: "string", short: "r" },
            token: { type: "string", short: "t" },
            "base-url": { type: "string" },
            "base-branch": { type: "string" },
            "commit-user": { type: "string" },
            "commit-email": { type: "string" },
            bump: { type: "string" },
            "release-version": { type: "string" },
            "release-mode": { type: "string", default: "create" },
            "target-tag": { type: "string" },
            "dry-run": { type: "boolean", default: false },
            draft: { type: "boolean", default: false },
            "pre-release": { type: "boolean", default: false },
            "expected-version": { type: "string" },
            "skip-branch-check": { type: "boolean", default: false },
            "skip-file-update": { type: "boolean", default: false },
            "skip-git-push": { type: "boolean", default: false },
            "skip-version-branch": { type: "boolean", default: false },
            "skip-release": { type: "boolean", default: false },
            json: { type: "boolean", default: false },
            help: { type: "boolean", short: "h", default: false },
            version: { type: "boolean", short: "V", default: false },
        },
    });

    if (values.help) {
        return {
            command: "help",
            showVersion: false,
            configPath: values.config,
            bump: null,
            releaseMode: "create",
            dryRun: false,
            draft: false,
            preRelease: false,
            skipBranchCheck: false,
            skipFileUpdate: false,
            skipGitPush: false,
            skipVersionBranch: false,
            skipRelease: false,
            json: false,
        };
    }

    if (values.version) {
        return {
            command: "help",
            showVersion: true,
            configPath: values.config,
            bump: null,
            releaseMode: "create",
            dryRun: false,
            draft: false,
            preRelease: false,
            skipBranchCheck: false,
            skipFileUpdate: false,
            skipGitPush: false,
            skipVersionBranch: false,
            skipRelease: false,
            json: false,
        };
    }

    if (positionals.length > 1) {
        throw new Error(`Unexpected extra arguments: ${positionals.slice(1).join(" ")}`);
    }

    let command: CliCommand = "run";
    if (positionals.length === 1) {
        const candidate = positionals[0];
        if (!VALID_COMMANDS.has(candidate)) {
            throw new Error(`Unknown command: ${candidate}. Expected one of: run, release, version, validate, help.`);
        }
        command = candidate as CliCommand;
    }

    let bump: Version | null = null;
    if (values.bump !== undefined && values.bump !== "") {
        const matched = versionList.find((v) => v === values.bump);
        if (matched == undefined) {
            throw new Error(`Invalid --bump value "${values.bump}". Expected one of: major, minor, patch.`);
        }
        bump = matched;
    }

    let releaseMode: ReleaseMode = "create";
    if (values["release-mode"] !== "") {
        const matchedMode = releaseModeList.find((m) => m === values["release-mode"]);
        if (matchedMode == undefined) {
            throw new Error(
                `Invalid --release-mode value "${values["release-mode"]}". Expected one of: create, update, upsert.`,
            );
        }
        releaseMode = matchedMode;
    }

    return {
        command,
        showVersion: false,
        configPath: values.config,
        repository: values.repo,
        token: values.token,
        baseURL: values["base-url"],
        baseBranch: values["base-branch"],
        commitUser: values["commit-user"],
        commitEmail: values["commit-email"],
        bump,
        releaseVersion: values["release-version"],
        releaseMode,
        targetTag: values["target-tag"],
        dryRun: values["dry-run"],
        draft: values.draft,
        preRelease: values["pre-release"],
        expectedVersion: values["expected-version"],
        skipBranchCheck: values["skip-branch-check"],
        skipFileUpdate: values["skip-file-update"],
        skipGitPush: values["skip-git-push"],
        skipVersionBranch: values["skip-version-branch"],
        skipRelease: values["skip-release"],
        json: values.json,
    };
}

export function formatHelpText(): string {
    return [
        "Usage: bump-release [command] [options]",
        "",
        "Commands:",
        "  run       Calculate next version, update files, push branches, and publish release (default)",
        "  release   Publish or update GitHub Release only (skips file updates and git pushes)",
        "  version   Calculate current and next version without mutating files or GitHub",
        "  validate  Validate bump.yml and configured file version targets offline (no token required)",
        "  help      Show this help message",
        "",
        "Options:",
        "  -c, --config <path>            Path to bump.yml config file (default: .github/bump.yml)",
        "  -r, --repo <owner/repo>        Target repository (defaults to GITHUB_REPOSITORY or git origin)",
        "  -t, --token <token>            GitHub token (defaults to GITHUB_TOKEN or GH_TOKEN)",
        "      --base-url <host>          GitHub hostname (default: github.com or git origin host)",
        "      --base-branch <branch>     Override branch.base-branch from bump.yml at runtime",
        "      --commit-user <name>       Git commit author name",
        "      --commit-email <email>     Git commit author email",
        "      --bump <level>             Manual bump override: major, minor, or patch",
        "      --release-version <ver>    Explicit version to release (skips automatic bump calculation)",
        "      --release-mode <mode>      Release mode: create (default), update, or upsert",
        "      --target-tag <tag>         Existing release tag to regenerate or update (update/upsert)",
        "      --dry-run                  Preview changes without mutating files, git, or releases",
        "      --draft                    Create or keep GitHub Release as a draft",
        "      --pre-release              Mark GitHub Release as a prerelease",
        "      --expected-version <ver>   Assert every configured file target matches this version (validate)",
        "      --skip-branch-check        Skip base-branch check and read commits from HEAD",
        "      --skip-file-update         Skip updating configured files and committing version bumps",
        "      --skip-git-push            Skip pushing commits and version branches",
        "      --skip-version-branch      Skip creating or updating major/minor version branches",
        "      --skip-release             Skip creating or updating the GitHub Release",
        "      --json                     Emit structured JSON result to stdout",
        "  -h, --help                     Show help",
        "  -V, --version                  Show CLI version",
    ].join("\n");
}
