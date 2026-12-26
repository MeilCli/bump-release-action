import { GitHubClient } from "./github.js";
import { Option } from "./option.js";
import { Config, ConfigCategory } from "./config.js";
import { Changes } from "./calculate.js";
import { PullRequest } from "./pull_request.js";
import { Commit } from "./commit.js";
import { Logger, noopLogger } from "./logger.js";

export const releaseSortByList = ["note", "commit_at"] as const;
export const releaseSortDirectionList = ["ascending", "descending"] as const;

export type ReleaseSortBy = (typeof releaseSortByList)[number];

export type ReleaseSortDirection = (typeof releaseSortDirectionList)[number];

export interface Release {
    tagName: string;
    commitSha: string;
}

export interface ExistingRelease extends Release {
    id: number;
    draft: boolean;
    prerelease: boolean;
}

export async function getLatestRelease(client: GitHubClient, option: Option): Promise<Release | null> {
    try {
        const owner = option.repository.split("/")[0];
        const repository = option.repository.split("/")[1];
        const response = await client.rest.repos.getLatestRelease({ owner: owner, repo: repository });
        if (400 <= response.status) {
            return null;
        }
        const tagName = response.data.tag_name;
        const commitSha = await getTagCommitSha(client, owner, repository, tagName);
        if (commitSha == null) {
            return null;
        }
        return {
            tagName,
            commitSha,
        };
    } catch {
        return null;
    }
}

export async function getLatestDraftRelease(client: GitHubClient, option: Option): Promise<ExistingRelease | null> {
    const [owner, repo] = option.repository.split("/");

    for (let page = 1; page <= 5; page++) {
        const response = await client.rest.repos.listReleases({
            owner,
            repo,
            per_page: 50,
            page,
        });
        if (400 <= response.status) {
            return null;
        }
        for (const item of response.data) {
            if (item.draft) {
                return {
                    id: item.id,
                    tagName: item.tag_name,
                    commitSha: "",
                    draft: true,
                    prerelease: item.prerelease,
                };
            }
        }
        if (response.data.length < 50) {
            break;
        }
    }

    return null;
}

export async function getReleaseByTag(
    client: GitHubClient,
    option: Option,
    tagName: string,
): Promise<ExistingRelease | null> {
    const [owner, repo] = option.repository.split("/");

    try {
        const response = await client.rest.repos.getReleaseByTag({
            owner,
            repo,
            tag: tagName,
        });
        if (response.status < 400) {
            const commitSha = (await safeGetTagCommitSha(client, owner, repo, response.data.tag_name)) ?? "";
            return {
                id: response.data.id,
                tagName: response.data.tag_name,
                commitSha,
                draft: response.data.draft,
                prerelease: response.data.prerelease,
            };
        }
    } catch (error) {
        const status = (error as { status?: number } | null)?.status;
        if (status !== 404) {
            throw error;
        }
    }

    // Draft releases are not returned by getReleaseByTag; scan listReleases for matching draft tag_name.
    for (let page = 1; page <= 5; page++) {
        const response = await client.rest.repos.listReleases({
            owner,
            repo,
            per_page: 50,
            page,
        });
        if (400 <= response.status) {
            return null;
        }
        for (const item of response.data) {
            if (item.draft && item.tag_name === tagName) {
                return {
                    id: item.id,
                    tagName: item.tag_name,
                    commitSha: "",
                    draft: true,
                    prerelease: item.prerelease,
                };
            }
        }
        if (response.data.length < 50) {
            break;
        }
    }

    return null;
}

export async function getPreviousRelease(
    client: GitHubClient,
    option: Option,
    targetTag: string,
    commits: Commit[],
    targetIndex: number,
    includePrerelease: boolean = false,
): Promise<Release | null> {
    const [owner, repo] = option.repository.split("/");
    const shaToIndex = new Map<string, number>();
    commits.forEach((commit, idx) => {
        if (!shaToIndex.has(commit.sha)) {
            shaToIndex.set(commit.sha, idx);
        }
    });

    let closestRelease: Release | null = null;
    let closestIndex = Number.POSITIVE_INFINITY;

    for (let page = 1; page <= 5; page++) {
        const response = await client.rest.repos.listReleases({
            owner,
            repo,
            per_page: 50,
            page,
        });
        if (400 <= response.status) {
            break;
        }
        for (const item of response.data) {
            if (item.draft || item.tag_name === targetTag) {
                continue;
            }
            if (!includePrerelease && item.prerelease) {
                continue;
            }
            const commitSha = await safeGetTagCommitSha(client, owner, repo, item.tag_name);
            if (commitSha == null) {
                continue;
            }
            const idx = shaToIndex.get(commitSha);
            if (idx !== undefined && idx > targetIndex && idx < closestIndex) {
                closestIndex = idx;
                closestRelease = { tagName: item.tag_name, commitSha };
            }
        }
        if (response.data.length < 50) {
            break;
        }
    }

    return closestRelease;
}

async function safeGetTagCommitSha(
    client: GitHubClient,
    owner: string,
    repository: string,
    tagName: string,
): Promise<string | null> {
    try {
        return await getTagCommitSha(client, owner, repository, tagName);
    } catch {
        return null;
    }
}

async function getTagCommitSha(
    client: GitHubClient,
    owner: string,
    repository: string,
    tagName: string,
): Promise<string | null> {
    const response = await client.rest.git.getRef({ owner: owner, repo: repository, ref: `tags/${tagName}` });
    if (400 <= response.status) {
        return null;
    }
    let sha = response.data.object.sha;
    let type = response.data.object.type;

    // Dereference annotated/signed tag objects to the underlying commit SHA.
    for (let depth = 0; type === "tag" && depth < 5; depth++) {
        const tagResponse = await client.rest.git.getTag({
            owner: owner,
            repo: repository,
            tag_sha: sha,
        });
        if (400 <= tagResponse.status) {
            return null;
        }
        sha = tagResponse.data.object.sha;
        type = tagResponse.data.object.type;
    }
    if (type === "tag") {
        return null;
    }

    return sha;
}

export async function createRelease(
    client: GitHubClient,
    option: Option,
    config: Config,
    nextVersion: string,
    changes: Changes[],
    logger: Logger = noopLogger,
    targetCommitish?: string,
    tagNameOverride?: string,
): Promise<string> {
    const owner = option.repository.split("/")[0];
    const repository = option.repository.split("/")[1];
    const title = `${config.release.titlePrefix ?? ""}${nextVersion}${config.release.titlePostfix ?? ""}`;
    const body = createReleaseBody(option, config, changes);
    const tag = tagNameOverride ?? `${config.release.tagPrefix ?? ""}${nextVersion}${config.release.tagPostfix ?? ""}`;
    if (option.dryRun) {
        logger.info("");
        logger.info("--- Dry Run Create Release ---");
        logger.info(`draft: ${option.draft}`);
        logger.info(`preRelease: ${option.preRelease}`);
        logger.info(`title: ${title}`);
        logger.info(`tag: ${tag}`);
        logger.info("body:");
        logger.info(body);
        return "";
    }
    const response = await client.rest.repos.createRelease({
        owner: owner,
        repo: repository,
        name: title,
        body: body,
        tag_name: tag,
        target_commitish: targetCommitish ?? config.branch.baseBranch,
        draft: option.draft,
        prerelease: option.preRelease,
    });

    if (400 <= response.status) {
        throw new Error("cannot create release");
    }
    return JSON.stringify(response.data);
}

export async function updateRelease(
    client: GitHubClient,
    option: Option,
    config: Config,
    existingRelease: ExistingRelease,
    nextVersion: string,
    changes: Changes[],
    logger: Logger = noopLogger,
    targetCommitish?: string,
    tagName?: string,
): Promise<string> {
    const [owner, repository] = option.repository.split("/");
    const title = `${config.release.titlePrefix ?? ""}${nextVersion}${config.release.titlePostfix ?? ""}`;
    const body = createReleaseBody(option, config, changes);
    const tag = tagName ?? `${config.release.tagPrefix ?? ""}${nextVersion}${config.release.tagPostfix ?? ""}`;

    // Preserve published release draft/prerelease flags unless explicitly enabled; allow promoting/keeping drafts.
    const nextDraft = existingRelease.draft ? option.draft : option.draft ? true : undefined;
    const nextPrerelease = existingRelease.draft ? option.preRelease : option.preRelease ? true : undefined;

    if (option.dryRun) {
        logger.info("");
        logger.info("--- Dry Run Update Release ---");
        logger.info(`releaseId: ${existingRelease.id}`);
        logger.info(`draft: ${nextDraft ?? existingRelease.draft}`);
        logger.info(`preRelease: ${nextPrerelease ?? existingRelease.prerelease}`);
        logger.info(`title: ${title}`);
        logger.info(`tag: ${tag}`);
        logger.info("body:");
        logger.info(body);
        return "";
    }

    const response = await client.rest.repos.updateRelease({
        owner,
        repo: repository,
        release_id: existingRelease.id,
        name: title,
        body,
        tag_name: tag,
        ...(targetCommitish !== undefined ? { target_commitish: targetCommitish } : {}),
        ...(nextDraft !== undefined ? { draft: nextDraft } : {}),
        ...(nextPrerelease !== undefined ? { prerelease: nextPrerelease } : {}),
    });

    if (400 <= response.status) {
        throw new Error("cannot update release");
    }
    return JSON.stringify(response.data);
}

export function createReleaseBody(option: Option, config: Config, changes: Changes[]): string {
    const categories = aggregateCategories(config, changes);

    if (categories.length == 0 || categories.map((x) => x[1].length).reduce((sum, current) => sum + current, 0) == 0) {
        return config.release.bodyWhenEmptyChanges;
    }

    const releaseNotes = aggregateReleaseNotes(option, config, categories);
    let result = `## ${config.release.bodyTitle}\n`;
    for (const releaseNote of releaseNotes) {
        if (releaseNote[1].length == 0) {
            continue;
        }
        result += `### ${releaseNote[0]}\n`;
        for (const note of releaseNote[1]) {
            result += `- ${note}\n`;
        }
    }

    if (result.endsWith("\n")) {
        result = result.slice(0, result.length - 1);
    }

    return result;
}

function aggregateCategories(config: Config, changes: Changes[]): [ConfigCategory, Changes[]][] {
    const categories: [ConfigCategory, Changes[]][] = [];
    for (const category of config.categories) {
        categories.push([category, []]);
    }

    for (const change of changes) {
        for (const category of categories) {
            let found = false;
            if (change.type == "pull_request") {
                const pullRequest = change.value as PullRequest;
                if (
                    category[0].skipLabel != undefined &&
                    pullRequest.labels.map((x) => x.name).includes(category[0].skipLabel)
                ) {
                    continue;
                }
                for (const label of pullRequest.labels.map((x) => x.name)) {
                    if (category[0].labels.includes(label)) {
                        category[1].push(change);
                        found = true;
                        break;
                    }
                }
            } else if (change.type == "commit") {
                const commit = change.value as Commit;
                for (const prefix of category[0].commits) {
                    if (commit.message.startsWith(prefix)) {
                        category[1].push(change);
                        found = true;
                        break;
                    }
                }
            }
            if (found) {
                break;
            }
        }
    }

    return categories;
}

function aggregateReleaseNotes(
    option: Option,
    config: Config,
    categories: [ConfigCategory, Changes[]][],
): [string, string[]][] {
    const releaseNotes: [string, [string, number][]][] = [];

    for (const category of categories) {
        let releaseNoteRoot: [string, [string, number][]] = [category[0].title, []];
        const findReleaseNoteRoot = releaseNotes.find((x) => x[0] == category[0].title);
        if (findReleaseNoteRoot == undefined) {
            releaseNotes.push(releaseNoteRoot);
        } else {
            releaseNoteRoot = findReleaseNoteRoot;
        }
        const changes = category[1];
        for (const change of changes) {
            const releaseNotePrefix = category[0].changesPrefix ?? "";
            const releaseNotePostfix = category[0].changesPostfix ?? "";
            releaseNoteRoot[1].push([
                `${releaseNotePrefix}${createReleaseNote(option, config, change)}${releaseNotePostfix}`,
                change.unixTime,
            ]);
        }
    }

    return releaseNotes.map((x) => {
        const notes: [string, number][] = x[1];

        if (config.release.sortBy == "commit_at") {
            if (config.release.sortDirection == "descending") {
                notes.sort((a, b) => b[1] - a[1]);
            }
            if (config.release.sortDirection == "ascending") {
                notes.sort((a, b) => a[1] - b[1]);
            }
        }
        if (config.release.sortBy == "note") {
            if (config.release.sortDirection == "descending") {
                notes.sort((a, b) => b[0].localeCompare(a[0]));
            }
            if (config.release.sortDirection == "ascending") {
                notes.sort((a, b) => a[0].localeCompare(b[0]));
            }
        }

        return [x[0], notes.map((y) => y[0])];
    });
}

function createReleaseNote(option: Option, config: Config, change: Changes): string {
    if (change.type == "pull_request") {
        const pullRequest = change.value as PullRequest;
        return `${pullRequest.title} ([#${pullRequest.number}](${pullRequest.htmlUrl})) @${pullRequest.user.login}`;
    }
    if (change.type == "commit") {
        const commit = change.value as Commit;
        let commitMessage = commit.message;
        for (const replacer of config.release.commitNoteReplacers) {
            const replacePrefix = replacer.replacePrefix;
            if (commitMessage.startsWith(replacePrefix)) {
                commitMessage = replacer.newPrefix + commitMessage.slice(replacePrefix.length, commitMessage.length);
                break;
            }
        }
        return `${commitMessage} (https://${option.baseURL}/${option.repository}/commit/${commit.sha})`;
    }
    return "";
}
