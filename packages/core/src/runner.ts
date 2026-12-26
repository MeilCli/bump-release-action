import { Option } from "./option.js";
import { Config, getConfigFromFile } from "./config.js";
import { createGitHubClient, GitHubClient } from "./github.js";
import { listCommits } from "./commit.js";
import { getLatestRelease, createRelease, Release } from "./release.js";
import { listPullRequests } from "./pull_request.js";
import { calculateChanges, Changes } from "./calculate.js";
import { calculateNextVersion, calculateCurrentVersion } from "./version.js";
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
    if (latestRelease != null) {
        const index = commits.map((x) => x.sha).indexOf(latestRelease.commitSha);
        if (0 <= index) {
            commits = commits.slice(0, index);
        }
    }
    const commitAndPullRequests = await listPullRequests(client, option, config, commits);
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

export async function calculateVersionSummary(option: Option, deps: RunDependencies = {}): Promise<VersionSummary> {
    const logger = deps.logger ?? noopLogger;
    const config = getConfigFromFile(option.configPath);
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

    const config = getConfigFromFile(option.configPath);
    const client = deps.client ?? createGitHubClient(option.githubToken, option.baseURL);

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

    const { currentVersion, nextVersion, changes, headCommitSha } = await calculateVersionSummaryWithContext(
        option,
        config,
        client,
        logger,
        commitRef,
    );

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
    const createdReleaseJson = option.skipRelease
        ? ""
        : targetCommitish === undefined
          ? await createRelease(client, option, config, nextVersion, changes, logger)
          : await createRelease(client, option, config, nextVersion, changes, logger, targetCommitish);

    logger.info("");
    if (option.dryRun) {
        logger.info("--- Dry Run Result ---");
    } else {
        logger.info("--- Result ---");
    }
    logger.info(`current version: ${currentVersion}`);
    logger.info(`next version: ${nextVersion}`);

    return {
        currentVersion,
        nextVersion,
        release: createdReleaseJson,
    };
}
