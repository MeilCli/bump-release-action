import type { Changes } from "../../src/calculate.js";
import type { Commit } from "../../src/commit.js";
import {
    defaultBaseBranch,
    defaultBodyTitle,
    defaultBodyWhenEmptyChanges,
    defaultBump,
    defaultCommitStrategy,
    defaultCreateMajorVersionBranch,
    defaultCreateMinorVersionBranch,
    defaultInitialVersion,
    defaultSortBy,
    defaultSortDirection,
} from "../../src/config.js";
import type {
    Config,
    ConfigBranch,
    ConfigBumpVersion,
    ConfigCategory,
    ConfigFile,
    ConfigRelease,
} from "../../src/config.js";
import type { Option } from "../../src/option.js";
import type { PullRequest } from "../../src/pull_request.js";
import type { Release } from "../../src/release.js";
import type { Version } from "../../src/version.js";

export interface ConfigOverrides {
    release?: Partial<ConfigRelease>;
    branch?: Partial<ConfigBranch>;
    categories?: ConfigCategory[];
    bump?: {
        default?: Version;
        major?: Partial<ConfigBumpVersion>;
        minor?: Partial<ConfigBumpVersion>;
        patch?: Partial<ConfigBumpVersion>;
    };
    files?: ConfigFile[];
}

export function createOption(overrides: Partial<Option> = {}): Option {
    return {
        githubToken: "test-token",
        commitUser: "github-action",
        commitEmail: "github-action@example.com",
        repository: "MeilCli/bump-release-action",
        baseURL: "github.com",
        configPath: ".github/bump.yml",
        bump: null,
        dryRun: false,
        preRelease: false,
        draft: false,
        ...overrides,
    };
}

export function createConfig(overrides: ConfigOverrides = {}): Config {
    return {
        release: {
            titlePrefix: undefined,
            titlePostfix: undefined,
            bodyTitle: defaultBodyTitle,
            bodyWhenEmptyChanges: defaultBodyWhenEmptyChanges,
            initialVersion: defaultInitialVersion,
            tagPrefix: undefined,
            tagPostfix: undefined,
            sortBy: defaultSortBy,
            sortDirection: defaultSortDirection,
            commitNoteReplacers: [],
            pullRequestCommit: "exclude",
            nestedPullRequest: {
                mode: "exclude",
                labels: [],
                branches: [],
                maxDepth: 1,
            },
            ...overrides.release,
        },
        branch: {
            baseBranch: defaultBaseBranch,
            versionBranchPrefix: undefined,
            versionBranchPostfix: undefined,
            createMajorVersionBranch: defaultCreateMajorVersionBranch,
            createMinorVersionBranch: defaultCreateMinorVersionBranch,
            bumpVersionCommitPrefix: undefined,
            bumpVersionCommitPostfix: undefined,
            commitStrategy: defaultCommitStrategy,
            ...overrides.branch,
        },
        categories: overrides.categories ?? [],
        bump: {
            default: overrides.bump?.default ?? defaultBump,
            major: {
                labels: [],
                commits: [],
                ...overrides.bump?.major,
            },
            minor: {
                labels: [],
                commits: [],
                ...overrides.bump?.minor,
            },
            patch: {
                labels: [],
                commits: [],
                ...overrides.bump?.patch,
            },
        },
        files: overrides.files ?? [],
    };
}

export function createCommit(overrides: Partial<Commit> = {}): Commit {
    return {
        sha: "abcdef1234567890",
        unixTime: 1700000000,
        message: "change: sample commit",
        ...overrides,
    };
}

export function createPullRequest(overrides: Partial<PullRequest> = {}): PullRequest {
    const number = overrides.number ?? 1;
    return {
        htmlUrl: `https://github.com/MeilCli/bump-release-action/pull/${number}`,
        number,
        title: `Pull Request #${number}`,
        user: { login: "MeilCli" },
        labels: [],
        mergeCommitSha: `merge-sha-${number}`,
        commits: [],
        ...overrides,
    };
}

export function createRelease(overrides: Partial<Release> = {}): Release {
    return {
        tagName: "v1.0.0",
        commitSha: "release-commit-sha",
        ...overrides,
    };
}

export function createCommitChange(overrides: Partial<Commit> = {}): Changes {
    const commit = createCommit(overrides);
    return {
        type: "commit",
        unixTime: commit.unixTime,
        value: commit,
    };
}

export function createPullRequestChange(overrides: Partial<PullRequest> = {}, unixTime = 1700000000): Changes {
    const pullRequest = createPullRequest(overrides);
    return {
        type: "pull_request",
        unixTime,
        value: pullRequest,
    };
}
