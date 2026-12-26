import * as fs from "fs";
import * as yaml from "js-yaml";
import { Version, versionList } from "./version.js";
import { ReleaseSortBy, ReleaseSortDirection, releaseSortByList, releaseSortDirectionList } from "./release.js";

export const defaultBodyTitle = "What's Changed";
export const defaultBodyWhenEmptyChanges = "This release has no changes";
export const defaultInitialVersion = "1.0.0";
export const defaultSortBy = "commit_at";
export const defaultSortDirection = "descending";
export const defaultBaseBranch = "master";
export const defaultCreateMajorVersionBranch = true;
export const defaultCreateMinorVersionBranch = false;
export const defaultCommitStrategy: ConfigBranchCommitStrategy = "git";
export const defaultNestedPullRequestMode: ConfigReleaseNestedPullRequestMode = "exclude";
export const defaultNestedPullRequestMaxDepth = 1;
export const maxNestedPullRequestDepth = 10;
export const defaultCategoryTitle = "Changes";
export const defaultBump = "patch";

export const nestedPullRequestModeList = ["exclude", "replace", "include"] as const;

export type ConfigReleaseNestedPullRequestMode = (typeof nestedPullRequestModeList)[number];

export interface ConfigReleaseNestedPullRequest {
    mode: ConfigReleaseNestedPullRequestMode;
    labels: string[];
    branches: string[];
    maxDepth: number;
}

export interface Config {
    release: ConfigRelease;
    branch: ConfigBranch;
    categories: ConfigCategory[];
    bump: ConfigBump;
    files: ConfigFile[];
}

export interface ConfigRelease {
    titlePrefix: string | undefined;
    titlePostfix: string | undefined;
    bodyTitle: string;
    bodyWhenEmptyChanges: string;
    initialVersion: string;
    tagPrefix: string | undefined;
    tagPostfix: string | undefined;
    sortBy: ReleaseSortBy;
    sortDirection: ReleaseSortDirection;
    commitNoteReplacers: ConfigReleaseCommitNoteReplacer[];
    pullRequestCommit: ConfigReleasePullRequestCommit;
    nestedPullRequest?: ConfigReleaseNestedPullRequest;
}

export type ConfigReleasePullRequestCommit =
    "exclude" | "include" | "include_merge_commit_only" | "include_branch_commit_only";

export type ConfigBranchCommitStrategy = "git" | "github-api";

export interface ConfigReleaseCommitNoteReplacer {
    replacePrefix: string;
    newPrefix: string;
}

export interface ConfigBranch {
    baseBranch: string;
    versionBranchPrefix: string | undefined;
    versionBranchPostfix: string | undefined;
    createMajorVersionBranch: boolean;
    createMinorVersionBranch: boolean;
    bumpVersionCommitPrefix: string | undefined;
    bumpVersionCommitPostfix: string | undefined;
    commitStrategy: ConfigBranchCommitStrategy;
}

export interface ConfigCategory {
    title: string;
    labels: string[];
    skipLabel: string | undefined;
    commits: string[];
    changesPrefix: string | undefined;
    changesPostfix: string | undefined;
}

export interface ConfigBump {
    default: Version;
    major: ConfigBumpVersion;
    minor: ConfigBumpVersion;
    patch: ConfigBumpVersion;
}

export interface ConfigFile {
    filePath: string;
    line: number;
    start: number | undefined;
}

export interface ConfigBumpVersion {
    labels: string[];
    commits: string[];
}

interface YamlRoot {
    release: YamlRelease | undefined;
    branch: YamlBranch | undefined;
    categories: YamlCategory[] | undefined;
    bump: YamlBump | undefined;
    files: YamlFile[] | undefined;
}

interface YamlRelease {
    "title-prefix": string | undefined;
    "title-postfix": string | undefined;
    "body-title": string | undefined;
    "body-when-empty-changes": string | undefined;
    "initial-version": string | undefined;
    "tag-prefix": string | undefined;
    "tag-postfix": string | undefined;
    "sort-by": string | undefined;
    "sort-direction": string | undefined;
    "commit-note-replacers": YamlReleaseCommitNoteReplacer[] | undefined;
    "pull-request-commit": string | undefined;
    "nested-pull-request": YamlReleaseNestedPullRequest | undefined;
}

interface YamlReleaseNestedPullRequest {
    mode: string | undefined;
    labels: string[] | undefined;
    branches: string[] | undefined;
    "max-depth": number | undefined;
}

interface YamlReleaseCommitNoteReplacer {
    "replace-prefix": string | undefined;
    "new-prefix": string | undefined;
}

interface YamlBranch {
    "base-branch": string | undefined;
    "version-branch-prefix": string | undefined;
    "version-branch-postfix": string | undefined;
    "create-major-version-branch": boolean | undefined;
    "create-minor-version-branch": boolean | undefined;
    "bump-version-commit-prefix": string | undefined;
    "bump-version-commit-postfix": string | undefined;
    "commit-strategy": string | undefined;
}

interface YamlCategory {
    title: string | undefined;
    labels: string[] | undefined;
    "skip-label": string | undefined;
    commits: string[] | undefined;
    "changes-prefix": string | undefined;
    "changes-postfix": string | undefined;
}

interface YamlBump {
    default: string | undefined;
    major: YamlBumpVersion | undefined;
    minor: YamlBumpVersion | undefined;
    patch: YamlBumpVersion | undefined;
}

interface YamlFile {
    "file-path": string | undefined;
    line: number | undefined;
    start: number | undefined;
}

interface YamlBumpVersion {
    labels: string[] | undefined;
    commits: string[] | undefined;
}

export function getConfigFromFile(filePath: string): Config {
    const text = fs.readFileSync(filePath).toString();
    return getConfigFromYaml(text);
}

export function getConfigFromYaml(text: string): Config {
    const root = text && text.trim() !== "" ? (yaml.load(text) as YamlRoot) : ({} as YamlRoot);
    let sortBy: ReleaseSortBy = defaultSortBy;
    for (const releaseSortBy of releaseSortByList) {
        if (releaseSortBy == root?.release?.["sort-by"]) {
            sortBy = releaseSortBy;
            break;
        }
    }
    let sortDirection: ReleaseSortDirection = defaultSortDirection;
    for (const releaseSortDirection of releaseSortDirectionList) {
        if (releaseSortDirection == root?.release?.["sort-direction"]) {
            sortDirection = releaseSortDirection;
            break;
        }
    }
    const commitNoteReplacers: ConfigReleaseCommitNoteReplacer[] = [];
    if (root?.release?.["commit-note-replacers"] != undefined) {
        for (const replacer of root.release["commit-note-replacers"]) {
            if (replacer["replace-prefix"] != undefined && replacer["new-prefix"] != undefined) {
                commitNoteReplacers.push({
                    replacePrefix: replacer["replace-prefix"],
                    newPrefix: replacer["new-prefix"],
                });
            }
        }
    }
    let pullRequestCommit: ConfigReleasePullRequestCommit = "exclude";
    switch (root?.release?.["pull-request-commit"]) {
        case "include":
            pullRequestCommit = "include";
            break;
        case "include_merge_commit_only":
            pullRequestCommit = "include_merge_commit_only";
            break;
        case "include_branch_commit_only":
            pullRequestCommit = "include_branch_commit_only";
            break;
    }
    const rawNested = root?.release?.["nested-pull-request"];
    let nestedMode: ConfigReleaseNestedPullRequestMode = defaultNestedPullRequestMode;
    for (const candidateMode of nestedPullRequestModeList) {
        if (candidateMode === rawNested?.mode) {
            nestedMode = candidateMode;
            break;
        }
    }
    const nestedLabels = Array.isArray(rawNested?.labels)
        ? rawNested.labels.filter((x): x is string => typeof x === "string" && x.length > 0)
        : [];
    const nestedBranches = Array.isArray(rawNested?.branches)
        ? rawNested.branches.filter((x): x is string => typeof x === "string" && x.length > 0)
        : [];
    const rawMaxDepth = rawNested?.["max-depth"];
    const nestedMaxDepth =
        typeof rawMaxDepth === "number" && Number.isInteger(rawMaxDepth) && rawMaxDepth >= 1
            ? Math.min(rawMaxDepth, maxNestedPullRequestDepth)
            : defaultNestedPullRequestMaxDepth;
    const nestedPullRequest: ConfigReleaseNestedPullRequest = {
        mode: nestedMode,
        labels: nestedLabels,
        branches: nestedBranches,
        maxDepth: nestedMaxDepth,
    };
    const release: ConfigRelease = {
        titlePrefix: root?.release?.["title-prefix"],
        titlePostfix: root?.release?.["title-postfix"],
        bodyTitle: root?.release?.["body-title"] ?? defaultBodyTitle,
        bodyWhenEmptyChanges: root?.release?.["body-when-empty-changes"] ?? defaultBodyWhenEmptyChanges,
        initialVersion: root?.release?.["initial-version"] ?? defaultInitialVersion,
        tagPrefix: root?.release?.["tag-prefix"],
        tagPostfix: root?.release?.["tag-postfix"],
        sortBy: sortBy,
        sortDirection: sortDirection,
        commitNoteReplacers: commitNoteReplacers,
        pullRequestCommit: pullRequestCommit,
        nestedPullRequest: nestedPullRequest,
    };
    let commitStrategy: ConfigBranchCommitStrategy = defaultCommitStrategy;
    if (root?.branch?.["commit-strategy"] === "github-api") {
        commitStrategy = "github-api";
    }
    const branch: ConfigBranch = {
        baseBranch: root?.branch?.["base-branch"] ?? defaultBaseBranch,
        versionBranchPrefix: root?.branch?.["version-branch-prefix"],
        versionBranchPostfix: root?.branch?.["version-branch-postfix"],
        createMajorVersionBranch: root?.branch?.["create-major-version-branch"] ?? defaultCreateMajorVersionBranch,
        createMinorVersionBranch: root?.branch?.["create-minor-version-branch"] ?? defaultCreateMinorVersionBranch,
        bumpVersionCommitPrefix: root?.branch?.["bump-version-commit-prefix"],
        bumpVersionCommitPostfix: root?.branch?.["bump-version-commit-postfix"],
        commitStrategy: commitStrategy,
    };
    const categories: ConfigCategory[] = [];
    if (root?.categories != undefined) {
        for (const category of root.categories) {
            categories.push({
                title: category.title ?? defaultCategoryTitle,
                labels: category.labels ?? [],
                skipLabel: category["skip-label"],
                commits: category.commits ?? [],
                changesPrefix: category["changes-prefix"],
                changesPostfix: category["changes-postfix"],
            });
        }
    }
    const major: ConfigBumpVersion = {
        labels: root?.bump?.major?.labels ?? [],
        commits: root?.bump?.major?.commits ?? [],
    };
    const minor: ConfigBumpVersion = {
        labels: root?.bump?.minor?.labels ?? [],
        commits: root?.bump?.minor?.commits ?? [],
    };
    const patch: ConfigBumpVersion = {
        labels: root?.bump?.patch?.labels ?? [],
        commits: root?.bump?.patch?.commits ?? [],
    };
    let bumpDefault: Version = defaultBump;
    for (const version of versionList) {
        if (version == root?.bump?.default) {
            bumpDefault = version;
            break;
        }
    }
    const bump: ConfigBump = {
        default: bumpDefault,
        major: major,
        minor: minor,
        patch: patch,
    };
    const files: ConfigFile[] = [];
    if (Array.isArray(root?.files)) {
        for (const file of root.files) {
            if (file == null || file["file-path"] == undefined || file.line == undefined) {
                continue;
            }
            files.push({
                filePath: file["file-path"],
                line: file.line,
                start: file.start,
            });
        }
    }
    return {
        release: release,
        branch: branch,
        categories: categories,
        bump: bump,
        files: files,
    };
}
