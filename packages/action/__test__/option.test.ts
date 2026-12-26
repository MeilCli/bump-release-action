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
            dryRun: false,
            preRelease: false,
            draft: false,
            validateOnly: false,
            expectedVersion: null,
            skipBranchCheck: false,
        });
    });

    test("uses custom base_url when provided and falls back to github.com when empty", () => {
        process.env.INPUT_BASE_URL = "git.example.com";
        expect(getOption().baseURL).toBe("git.example.com");

        process.env.INPUT_BASE_URL = "";
        expect(getOption().baseURL).toBe("github.com");
    });

    test("parses validate_only, expected_version, and skip_branch_check inputs", () => {
        process.env.INPUT_VALIDATE_ONLY = "true";
        process.env.INPUT_EXPECTED_VERSION = "1.2.3";
        process.env.INPUT_SKIP_BRANCH_CHECK = "true";

        const option = getOption();
        expect(option.validateOnly).toBe(true);
        expect(option.expectedVersion).toBe("1.2.3");
        expect(option.skipBranchCheck).toBe(true);

        process.env.INPUT_EXPECTED_VERSION = "";
        expect(getOption().expectedVersion).toBeNull();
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

        const option = getOption();

        expect(option.dryRun).toBe(expected);
        expect(option.preRelease).toBe(expected);
        expect(option.draft).toBe(expected);
        expect(option.validateOnly).toBe(expected);
        expect(option.skipBranchCheck).toBe(expected);
    });

    test.each([
        ["INPUT_DRY_RUN", "dryRun"],
        ["INPUT_PRE_RELEASE", "preRelease"],
        ["INPUT_DRAFT", "draft"],
        ["INPUT_VALIDATE_ONLY", "validateOnly"],
        ["INPUT_SKIP_BRANCH_CHECK", "skipBranchCheck"],
    ] as const)("maps %s independently to option.%s", (envKey, optionKey) => {
        process.env[envKey] = "true";

        const option = getOption();

        expect(option.dryRun).toBe(optionKey === "dryRun");
        expect(option.preRelease).toBe(optionKey === "preRelease");
        expect(option.draft).toBe(optionKey === "draft");
        expect(option.validateOnly).toBe(optionKey === "validateOnly");
        expect(option.skipBranchCheck).toBe(optionKey === "skipBranchCheck");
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
