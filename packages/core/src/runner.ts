import { Option, ReleaseMode } from "./option.js";
import { Config, getConfigFromFile } from "./config.js";
import { createGitHubClient, GitHubClient } from "./github.js";
import { Commit, listCommits } from "./commit.js";
import {
    createRelease,
    ExistingRelease,
    getLatestDraftRelease,
    getLatestRelease,
    getPreviousRelease,
    getReleaseByTag,
    Release,
    updateRelease,
} from "./release.js";
import { listPullRequests } from "./pull_request.js";
import { calculateChanges, Changes } from "./calculate.js";
import { calculateNextVersion, calculateCurrentVersion, cleanTagName } from "./version.js";
import { echoCurrentBranch, pushVersionBranch, pushBaseBranch } from "./git.js";
import { pushBaseBranchViaGitHubApi, pushVersionBranchViaGitHubApi } from "./git_api.js";
import { replaceVersions } from "./file.js";
import { Logger, noopLogger } from "./logger.js";
import { formatValidationResult, validateConfigAndFiles } from "./validate.js";

export interface VersionSummary {
    currentVersion: string;
    nextVersion: string;
    latestRelease: Release | null;
    changes: Changes[];
    config: Config;
    headCommitSha?: string;
}

export interface RunResult {
    currentVersion: string;
    nextVersion: string;
    release: string;
}

export interface RunDependencies {
    logger?: Logger;
    client?: GitHubClient;
}

async function calculateVersionSummaryWithContext(
    option: Option,
    config: Config,
    client: GitHubClient,
    logger: Logger,
    commitRef?: string,
): Promise<VersionSummary> {
    let commits =
        commitRef === undefined ? await listCommits(config, logger) : await listCommits(config, logger, commitRef);
    const headCommitSha = commits[0]?.sha;
    const latestRelease = await getLatestRelease(client, option);
    let sinceUnixTime: number | undefined;
    if (latestRelease != null) {
        const index = commits.map((x) => x.sha).indexOf(latestRelease.commitSha);
        if (0 <= index) {
            sinceUnixTime = commits[index].unixTime;
            commits = commits.slice(0, index);
        }
    }
    const useNestedSince = (config.release.nestedPullRequest?.mode ?? "exclude") !== "exclude";
    const commitAndPullRequests =
        useNestedSince && sinceUnixTime !== undefined
            ? await listPullRequests(client, option, config, commits, sinceUnixTime)
            : await listPullRequests(client, option, config, commits);
    const changes = calculateChanges(config, commitAndPullRequests);
    const currentVersion = calculateCurrentVersion(config, latestRelease);
    const nextVersion = calculateNextVersion(option, config, latestRelease, changes);

    return {
        currentVersion,
        nextVersion,
        latestRelease,
        changes,
        config,
        headCommitSha,
    };
}

function isInvalidBranchName(branch: string): boolean {
    if (branch.length === 0 || branch.startsWith("-")) {
        return true;
    }
    for (let i = 0; i < branch.length; i++) {
        const code = branch.charCodeAt(i);
        if (code <= 0x1f || code === 0x7f || /\s/.test(branch[i])) {
            return true;
        }
    }
    return false;
}

function resolveRuntimeConfig(option: Option): Config {
    const config = getConfigFromFile(option.configPath);
    const overrideBaseBranch = option.baseBranch?.trim();
    const resolvedBaseBranch =
        overrideBaseBranch != null && overrideBaseBranch.length > 0 ? overrideBaseBranch : config.branch.baseBranch;
    if (isInvalidBranchName(resolvedBaseBranch)) {
        throw new Error(`invalid baseBranch: ${resolvedBaseBranch}`);
    }
    if (resolvedBaseBranch !== config.branch.baseBranch) {
        return {
            ...config,
            branch: {
                ...config.branch,
                baseBranch: resolvedBaseBranch,
            },
        };
    }
    return config;
}

export async function calculateVersionSummary(option: Option, deps: RunDependencies = {}): Promise<VersionSummary> {
    const logger = deps.logger ?? noopLogger;
    const config = resolveRuntimeConfig(option);
    const client = deps.client ?? createGitHubClient(option.githubToken, option.baseURL);

    return calculateVersionSummaryWithContext(
        option,
        config,
        client,
        logger,
        option.skipBranchCheck ? "HEAD" : undefined,
    );
}

export async function executeRelease(option: Option, deps: RunDependencies = {}): Promise<RunResult> {
    const logger = deps.logger ?? noopLogger;

    if (option.validateOnly) {
        const validation = validateConfigAndFiles(option.configPath, {
            expectedVersion: option.expectedVersion ?? undefined,
        });
        const lines = formatValidationResult(validation);
        for (const line of lines) {
            logger.info(line);
        }
        if (!validation.valid) {
            throw new Error(lines.join("\n"));
        }
        return {
            currentVersion: "",
            nextVersion: "",
            release: "",
        };
    }

    const config = resolveRuntimeConfig(option);
    const client = deps.client ?? createGitHubClient(option.githubToken, option.baseURL);
    const releaseMode: ReleaseMode = option.releaseMode ?? "create";
    const targetTag = option.targetTag?.trim() || null;

    if (targetTag != null && releaseMode === "create") {
        throw new Error("targetTag can only be used when releaseMode is 'update' or 'upsert'");
    }

    // Regenerating an existing published tag performs no git or file mutations.
    if (targetTag != null) {
        return executeTargetTagRelease(option, config, client, logger, releaseMode, targetTag);
    }

    const skipsAllGitMutations = Boolean(option.skipFileUpdate && (option.skipGitPush || option.skipVersionBranch));
    let commitRef: string | undefined;
    if (option.skipBranchCheck) {
        if (!option.dryRun && !skipsAllGitMutations) {
            throw new Error("skipBranchCheck can only be used when dryRun is true or git mutations are skipped");
        }
        commitRef = "HEAD";
    } else {
        const currentBranch = await echoCurrentBranch();
        if (currentBranch != config.branch.baseBranch) {
            throw new Error(`current branch(${currentBranch}) is not base branch(${config.branch.baseBranch})`);
        }
    }

    const { currentVersion, nextVersion, latestRelease, changes, headCommitSha } =
        await calculateVersionSummaryWithContext(option, config, client, logger, commitRef);

    const nextTag = `${config.release.tagPrefix ?? ""}${nextVersion}${config.release.tagPostfix ?? ""}`;
    let existingRelease: ExistingRelease | null = null;
    if (!option.skipRelease && (releaseMode === "update" || releaseMode === "upsert")) {
        existingRelease = await getLatestDraftRelease(client, option);
        if (existingRelease == null) {
            existingRelease = await getReleaseByTag(client, option, nextTag);
        }
        if (releaseMode === "update" && existingRelease == null) {
            throw new Error(`no existing release found to update (checked draft releases and tag ${nextTag})`);
        }
        // Avoid overwriting an already-published latest release with empty commits on idempotent re-runs.
        if (
            existingRelease != null &&
            !existingRelease.draft &&
            latestRelease != null &&
            existingRelease.commitSha === latestRelease.commitSha
        ) {
            return executeTargetTagRelease(
                option,
                config,
                client,
                logger,
                releaseMode,
                existingRelease.tagName,
                existingRelease,
            );
        }
    }

    const hasChanges = option.skipFileUpdate ? false : replaceVersions(option, config, nextVersion, logger);
    let verifiedBaseSha: string | undefined;
    if (hasChanges && !option.skipGitPush) {
        if (config.branch.commitStrategy === "github-api") {
            verifiedBaseSha = await pushBaseBranchViaGitHubApi(client, option, config, nextVersion, headCommitSha);
        } else {
            await pushBaseBranch(option, config, nextVersion);
        }
    }
    if (!option.skipVersionBranch && !option.skipGitPush) {
        if (config.branch.commitStrategy === "github-api") {
            await pushVersionBranchViaGitHubApi(client, option, config, nextVersion, verifiedBaseSha);
        } else {
            await pushVersionBranch(option, config, nextVersion);
        }
    }

    const targetCommitish = option.skipBranchCheck ? headCommitSha : verifiedBaseSha;
    let releaseJson = "";
    if (!option.skipRelease) {
        if (existingRelease != null) {
            const updateCommitish = existingRelease.draft ? (targetCommitish ?? config.branch.baseBranch) : undefined;
            releaseJson = await updateRelease(
                client,
                option,
                config,
                existingRelease,
                nextVersion,
                changes,
                logger,
                updateCommitish,
            );
        } else {
            releaseJson =
                targetCommitish === undefined
                    ? await createRelease(client, option, config, nextVersion, changes, logger)
                    : await createRelease(client, option, config, nextVersion, changes, logger, targetCommitish);
        }
    }

    logResultSummary(logger, option.dryRun, currentVersion, nextVersion);

    return {
        currentVersion,
        nextVersion,
        release: releaseJson,
    };
}

async function executeTargetTagRelease(
    option: Option,
    config: Config,
    client: GitHubClient,
    logger: Logger,
    releaseMode: ReleaseMode,
    targetTag: string,
    prefetchedRelease?: ExistingRelease | null,
): Promise<RunResult> {
    const existingRelease =
        prefetchedRelease !== undefined ? prefetchedRelease : await getReleaseByTag(client, option, targetTag);
    if (releaseMode === "update" && existingRelease == null) {
        throw new Error(`release not found for tag: ${targetTag}`);
    }

    const hasExplicitVersion = option.version != null && option.version.trim().length > 0;
    const resolvedVersion = hasExplicitVersion
        ? cleanTagName(config, option.version!.trim())
        : cleanTagName(config, targetTag);

    let allCommits: Commit[];
    let scopedCommits: Commit[];
    let currentVersion = resolvedVersion;
    let sinceUnixTime: number | undefined;
    const isPublishedTarget = existingRelease != null && !existingRelease.draft;

    if (isPublishedTarget) {
        if (existingRelease.commitSha.length === 0) {
            throw new Error(`cannot resolve commit sha for published release tag: ${targetTag}`);
        }
        // Walk history directly from the tag's commit SHA so every commit is a true ancestor
        // and detached tag checkouts or release branches work without a local baseBranch ref.
        allCommits = await listCommits(config, logger, existingRelease.commitSha);
        if (allCommits.length === 0 || allCommits[0].sha !== existingRelease.commitSha) {
            throw new Error(
                `commit(${existingRelease.commitSha}) for tag(${targetTag}) was not found in git history; ensure full history is fetched`,
            );
        }
        const previousRelease = await getPreviousRelease(
            client,
            option,
            targetTag,
            allCommits,
            0,
            existingRelease.prerelease,
        );
        if (previousRelease != null) {
            currentVersion = calculateCurrentVersion(config, previousRelease);
            const prevIndex = allCommits.map((x) => x.sha).indexOf(previousRelease.commitSha);
            if (prevIndex > 0) {
                sinceUnixTime = allCommits[prevIndex].unixTime;
                scopedCommits = allCommits.slice(0, prevIndex);
            } else {
                scopedCommits = allCommits;
            }
        } else {
            scopedCommits = allCommits;
        }
    } else {
        const commitRef = option.skipBranchCheck ? "HEAD" : undefined;
        allCommits =
            commitRef === undefined ? await listCommits(config, logger) : await listCommits(config, logger, commitRef);
        scopedCommits = allCommits;
        const latestRelease = await getLatestRelease(client, option);
        currentVersion = calculateCurrentVersion(config, latestRelease);
        if (latestRelease != null) {
            const index = allCommits.map((x) => x.sha).indexOf(latestRelease.commitSha);
            if (0 <= index) {
                sinceUnixTime = allCommits[index].unixTime;
                scopedCommits = allCommits.slice(0, index);
            }
        }
    }

    const useNestedSince = (config.release.nestedPullRequest?.mode ?? "exclude") !== "exclude";
    const effectiveSinceUnixTime = useNestedSince ? sinceUnixTime : undefined;
    const untilUnixTime = isPublishedTarget ? scopedCommits[0]?.unixTime : undefined;
    const commitAndPullRequests =
        untilUnixTime !== undefined
            ? await listPullRequests(client, option, config, scopedCommits, effectiveSinceUnixTime, untilUnixTime)
            : effectiveSinceUnixTime !== undefined
              ? await listPullRequests(client, option, config, scopedCommits, effectiveSinceUnixTime)
              : await listPullRequests(client, option, config, scopedCommits);
    const changes = calculateChanges(config, commitAndPullRequests);

    let releaseJson = "";
    if (!option.skipRelease) {
        if (existingRelease != null) {
            const updateCommitish = existingRelease.draft
                ? option.skipBranchCheck
                    ? allCommits[0]?.sha
                    : config.branch.baseBranch
                : undefined;
            const preservedTagName = !hasExplicitVersion ? existingRelease.tagName : undefined;
            releaseJson = await updateRelease(
                client,
                option,
                config,
                existingRelease,
                resolvedVersion,
                changes,
                logger,
                updateCommitish,
                preservedTagName,
            );
        } else {
            const createCommitish = option.skipBranchCheck ? allCommits[0]?.sha : undefined;
            const customTagName = !hasExplicitVersion ? targetTag : undefined;
            releaseJson =
                createCommitish === undefined && customTagName === undefined
                    ? await createRelease(client, option, config, resolvedVersion, changes, logger)
                    : await createRelease(
                          client,
                          option,
                          config,
                          resolvedVersion,
                          changes,
                          logger,
                          createCommitish,
                          customTagName,
                      );
        }
    }

    logResultSummary(logger, option.dryRun, currentVersion, resolvedVersion);

    return {
        currentVersion,
        nextVersion: resolvedVersion,
        release: releaseJson,
    };
}

function logResultSummary(logger: Logger, dryRun: boolean, currentVersion: string, nextVersion: string): void {
    logger.info("");
    if (dryRun) {
        logger.info("--- Dry Run Result ---");
    } else {
        logger.info("--- Result ---");
    }
    logger.info(`current version: ${currentVersion}`);
    logger.info(`next version: ${nextVersion}`);
}
