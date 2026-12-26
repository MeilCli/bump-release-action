import { Option } from "./option.js";
import { getConfigFromFile } from "./config.js";
import { createGitHubClient, GitHubClient } from "./github.js";
import { listCommits } from "./commit.js";
import { getLatestRelease, createRelease } from "./release.js";
import { listPullRequests } from "./pull_request.js";
import { calculateChanges } from "./calculate.js";
import { calculateNextVersion, calculateCurrentVersion } from "./version.js";
import { echoCurrentBranch, pushVersionBranch, pushBaseBranch } from "./git.js";
import { replaceVersions } from "./file.js";
import { Logger, noopLogger } from "./logger.js";

export interface RunResult {
    currentVersion: string;
    nextVersion: string;
    release: string;
}

export interface RunDependencies {
    logger?: Logger;
    client?: GitHubClient;
}

export async function executeRelease(option: Option, deps: RunDependencies = {}): Promise<RunResult> {
    const logger = deps.logger ?? noopLogger;
    const config = getConfigFromFile(option.configPath);
    const client = deps.client ?? createGitHubClient(option.githubToken, option.baseURL);

    const currentBranch = await echoCurrentBranch();
    if (currentBranch != config.branch.baseBranch) {
        throw new Error(`current branch(${currentBranch}) is not base branch(${config.branch.baseBranch})`);
    }

    let commits = await listCommits(config, logger);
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

    const hasChanges = replaceVersions(option, config, nextVersion, logger);
    if (hasChanges) {
        await pushBaseBranch(option, config, nextVersion);
    }
    await pushVersionBranch(option, config, nextVersion);
    const createdReleaseJson = await createRelease(client, option, config, nextVersion, changes, logger);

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
