import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import { getOption } from "../src/option.js";

const REQUIRED_INPUTS: Record<string, string> = {
    INPUT_REPOSITORY: "MeilCli/bump-release-action",
    INPUT_GITHUB_TOKEN: "test-token",
    INPUT_COMMIT_USER: "github-action",
    INPUT_COMMIT_EMAIL: "github-action@example.com",
    INPUT_CONFIG_PATH: ".github/bump.yml",
};

describe("getOption", () => {
    let originalEnv: NodeJS.ProcessEnv;

    beforeEach(() => {
        originalEnv = { ...process.env };
        for (const key of Object.keys(process.env)) {
            if (key.startsWith("INPUT_")) {
                delete process.env[key];
            }
        }
        Object.assign(process.env, REQUIRED_INPUTS);
    });

    afterEach(() => {
        for (const key of Object.keys(process.env)) {
            if (!(key in originalEnv)) {
                delete process.env[key];
            }
        }
        Object.assign(process.env, originalEnv);
    });

    test("parses required inputs and applies default values when optional inputs are omitted", () => {
        expect(getOption()).toEqual({
            repository: "MeilCli/bump-release-action",
            baseURL: "github.com",
            githubToken: "test-token",
            commitUser: "github-action",
            commitEmail: "github-action@example.com",
            configPath: ".github/bump.yml",
            bump: null,
            version: null,
            dryRun: false,
            preRelease: false,
            draft: false,
            validateOnly: false,
            expectedVersion: null,
            skipBranchCheck: false,
            skipFileUpdate: false,
            skipGitPush: false,
            skipVersionBranch: false,
            skipRelease: false,
            releaseMode: "create",
            targetTag: null,
            baseBranch: null,
        });
    });

    test("uses custom base_url when provided and falls back to github.com when empty", () => {
        process.env.INPUT_BASE_URL = "git.example.com";
        expect(getOption().baseURL).toBe("git.example.com");

        process.env.INPUT_BASE_URL = "";
        expect(getOption().baseURL).toBe("github.com");
    });

    test("parses validate_only, expected_version, skip_branch_check, version, skip_*, release_mode, target_tag, and base_branch inputs", () => {
        process.env.INPUT_VALIDATE_ONLY = "true";
        process.env.INPUT_EXPECTED_VERSION = "1.2.3";
        process.env.INPUT_SKIP_BRANCH_CHECK = "true";
        process.env.INPUT_VERSION = "v2.0.0";
        process.env.INPUT_SKIP_FILE_UPDATE = "true";
        process.env.INPUT_SKIP_GIT_PUSH = "true";
        process.env.INPUT_SKIP_VERSION_BRANCH = "true";
        process.env.INPUT_SKIP_RELEASE = "true";
        process.env.INPUT_RELEASE_MODE = "upsert";
        process.env.INPUT_TARGET_TAG = "v1.2.3";
        process.env.INPUT_BASE_BRANCH = "epic/v2";

        const option = getOption();
        expect(option.validateOnly).toBe(true);
        expect(option.expectedVersion).toBe("1.2.3");
        expect(option.skipBranchCheck).toBe(true);
        expect(option.version).toBe("v2.0.0");
        expect(option.skipFileUpdate).toBe(true);
        expect(option.skipGitPush).toBe(true);
        expect(option.skipVersionBranch).toBe(true);
        expect(option.skipRelease).toBe(true);
        expect(option.releaseMode).toBe("upsert");
        expect(option.targetTag).toBe("v1.2.3");
        expect(option.baseBranch).toBe("epic/v2");

        process.env.INPUT_EXPECTED_VERSION = "";
        process.env.INPUT_VERSION = "";
        process.env.INPUT_TARGET_TAG = "";
        process.env.INPUT_BASE_BRANCH = "";
        expect(getOption().expectedVersion).toBeNull();
        expect(getOption().version).toBeNull();
        expect(getOption().targetTag).toBeNull();
        expect(getOption().baseBranch).toBeNull();
    });

    test.each([
        ["create", "create"],
        ["update", "update"],
        ["upsert", "upsert"],
        ["", "create"],
    ] as const)("parses release_mode input '%s' as '%s'", (input, expected) => {
        process.env.INPUT_RELEASE_MODE = input;
        expect(getOption().releaseMode).toBe(expected);
    });

    test.each(["invalid", "UPDATE", "upate"])("throws when release_mode input '%s' is invalid", (input) => {
        process.env.INPUT_RELEASE_MODE = input;
        expect(() => getOption()).toThrow(
            `Invalid release_mode value "${input}". Expected one of: create, update, upsert.`,
        );
    });

    test("does not require repository, github_token, commit_user, or commit_email when validate_only is true", () => {
        delete process.env.INPUT_REPOSITORY;
        delete process.env.INPUT_GITHUB_TOKEN;
        delete process.env.INPUT_COMMIT_USER;
        delete process.env.INPUT_COMMIT_EMAIL;
        process.env.INPUT_VALIDATE_ONLY = "true";

        expect(getOption()).toMatchObject({
            repository: "",
            githubToken: "",
            commitUser: "",
            commitEmail: "",
            configPath: ".github/bump.yml",
            validateOnly: true,
        });
    });

    test.each([
        ["major", "major"],
        ["minor", "minor"],
        ["patch", "patch"],
        ["", null],
        ["MAJOR", null],
        ["invalid", null],
    ] as const)("parses bump input '%s' as %s", (input, expected) => {
        process.env.INPUT_BUMP = input;

        expect(getOption().bump).toBe(expected);
    });

    test.each([
        ["true", true],
        ["false", false],
        ["", false],
        ["TRUE", false],
        ["1", false],
    ] as const)("parses boolean flag input '%s' as %s", (input, expected) => {
        process.env.INPUT_DRY_RUN = input;
        process.env.INPUT_PRE_RELEASE = input;
        process.env.INPUT_DRAFT = input;
        process.env.INPUT_VALIDATE_ONLY = input;
        process.env.INPUT_SKIP_BRANCH_CHECK = input;
        process.env.INPUT_SKIP_FILE_UPDATE = input;
        process.env.INPUT_SKIP_GIT_PUSH = input;
        process.env.INPUT_SKIP_VERSION_BRANCH = input;
        process.env.INPUT_SKIP_RELEASE = input;

        const option = getOption();

        expect(option.dryRun).toBe(expected);
        expect(option.preRelease).toBe(expected);
        expect(option.draft).toBe(expected);
        expect(option.validateOnly).toBe(expected);
        expect(option.skipBranchCheck).toBe(expected);
        expect(option.skipFileUpdate).toBe(expected);
        expect(option.skipGitPush).toBe(expected);
        expect(option.skipVersionBranch).toBe(expected);
        expect(option.skipRelease).toBe(expected);
    });

    test.each([
        ["INPUT_DRY_RUN", "dryRun"],
        ["INPUT_PRE_RELEASE", "preRelease"],
        ["INPUT_DRAFT", "draft"],
        ["INPUT_VALIDATE_ONLY", "validateOnly"],
        ["INPUT_SKIP_BRANCH_CHECK", "skipBranchCheck"],
        ["INPUT_SKIP_FILE_UPDATE", "skipFileUpdate"],
        ["INPUT_SKIP_GIT_PUSH", "skipGitPush"],
        ["INPUT_SKIP_VERSION_BRANCH", "skipVersionBranch"],
        ["INPUT_SKIP_RELEASE", "skipRelease"],
    ] as const)("maps %s independently to option.%s", (envKey, optionKey) => {
        process.env[envKey] = "true";

        const option = getOption();

        expect(option.dryRun).toBe(optionKey === "dryRun");
        expect(option.preRelease).toBe(optionKey === "preRelease");
        expect(option.draft).toBe(optionKey === "draft");
        expect(option.validateOnly).toBe(optionKey === "validateOnly");
        expect(option.skipBranchCheck).toBe(optionKey === "skipBranchCheck");
        expect(option.skipFileUpdate).toBe(optionKey === "skipFileUpdate");
        expect(option.skipGitPush).toBe(optionKey === "skipGitPush");
        expect(option.skipVersionBranch).toBe(optionKey === "skipVersionBranch");
        expect(option.skipRelease).toBe(optionKey === "skipRelease");
    });

    test.each([
        "INPUT_REPOSITORY",
        "INPUT_GITHUB_TOKEN",
        "INPUT_COMMIT_USER",
        "INPUT_COMMIT_EMAIL",
        "INPUT_CONFIG_PATH",
    ])("throws when required input %s is missing", (envKey) => {
        delete process.env[envKey];

        expect(() => getOption()).toThrow(/Input required and not supplied/);
    });
});
