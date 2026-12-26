import * as semver from "semver";
import { Option } from "./option.js";
import { Config } from "./config.js";
import { execGit } from "./exec.js";

export async function echoCurrentBranch(): Promise<string> {
    const result = await execGit(["symbolic-ref", "--short", "HEAD"], { ignoreReturnCode: true });
    return result.stdout.trim();
}

export async function checkoutBranch(branch: string, create: boolean): Promise<void> {
    if (create) {
        await execGit(["checkout", "-b", branch]);
    } else {
        await execGit(["checkout", branch]);
    }
}

export async function checkoutTargetBranch(branch: string, create: boolean, hasRemote: boolean): Promise<void> {
    if (create) {
        if (hasRemote) {
            await execGit(["checkout", "--track", `origin/${branch}`]);
        } else {
            await execGit(["checkout", "-b", branch]);
        }
    } else {
        await execGit(["checkout", branch]);
    }
}

export async function pushBaseBranch(option: Option, config: Config, version: string): Promise<void> {
    if (option.dryRun) {
        return;
    }
    await execGit(["config", "--local", "user.name", option.commitUser]);
    await execGit(["config", "--local", "user.email", option.commitEmail]);
    await execGit(["config", "pull.ff", "only"]);
    await checkoutBranch(config.branch.baseBranch, false);
    await execGit(["pull", "origin", config.branch.baseBranch]);

    for (const file of config.files) {
        await execGit(["add", "--", file.filePath]);
    }
    const messagePrefix = `${config.branch.bumpVersionCommitPrefix ?? ""}`;
    const messagePostfix = `${config.branch.bumpVersionCommitPostfix ?? ""}`;
    const message = `${messagePrefix}${version}${messagePostfix}`;
    await execGit(["commit", "--no-edit", "-m", message]);

    const remote = `https://x-access-token:${option.githubToken}@${option.baseURL}/${option.repository}.git`;
    await execGit(["push", remote, `HEAD:${config.branch.baseBranch}`]);
}

export async function pushVersionBranch(option: Option, config: Config, version: string): Promise<void> {
    if (option.dryRun) {
        return;
    }
    if (config.branch.createMajorVersionBranch == false && config.branch.createMinorVersionBranch == false) {
        return;
    }
    await execGit(["config", "--local", "user.name", option.commitUser]);
    await execGit(["config", "--local", "user.email", option.commitEmail]);

    const remote = `https://x-access-token:${option.githubToken}@${option.baseURL}/${option.repository}.git`;
    if (config.branch.createMajorVersionBranch) {
        const major = semver.major(version);
        const branchPrefix = `${config.branch.versionBranchPrefix ?? ""}`;
        const branchPostfix = `${config.branch.versionBranchPostfix ?? ""}`;
        const branch = `${branchPrefix}${major}${branchPostfix}`;
        await execGit(["fetch", "-p"]);
        const hasRemote = await hasRemoteBranch(branch);
        const has = await hasBranch(branch);
        await checkoutTargetBranch(branch, has == false, hasRemote);
        await mergeBranch(config.branch.baseBranch);
        await execGit(["push", remote, `HEAD:${branch}`]);
        await checkoutBranch(config.branch.baseBranch, false);
    }
    if (config.branch.createMinorVersionBranch) {
        const major = semver.major(version);
        const minor = semver.minor(version);
        const branchPrefix = `${config.branch.versionBranchPrefix ?? ""}`;
        const branchPostfix = `${config.branch.versionBranchPostfix ?? ""}`;
        const branch = `${branchPrefix}${major}.${minor}${branchPostfix}`;
        await execGit(["fetch", "-p"]);
        const hasRemote = await hasRemoteBranch(branch);
        const has = await hasBranch(branch);
        await checkoutTargetBranch(branch, has == false, hasRemote);
        await mergeBranch(config.branch.baseBranch);
        await execGit(["push", remote, `HEAD:${branch}`]);
        await checkoutBranch(config.branch.baseBranch, false);
    }
}

async function hasBranch(branch: string): Promise<boolean> {
    const result = await execGit(["branch"], { ignoreReturnCode: true });

    return (
        0 <=
        result.stdout
            .split(/\s+/)
            .map((x) => x.trim())
            .indexOf(branch)
    );
}

async function hasRemoteBranch(branch: string): Promise<boolean> {
    const result = await execGit(["branch", "-r"], { ignoreReturnCode: true });

    return (
        0 <=
        result.stdout
            .split(/\s+/)
            .map((x) => x.trim())
            .indexOf(`origin/${branch}`)
    );
}

async function mergeBranch(branch: string): Promise<void> {
    const result = await execGit(["merge", "--no-edit", branch], { ignoreReturnCode: true });
    const output = `${result.stdout}${result.stderr}`;

    if (0 <= output.indexOf("merge failed") || result.exitCode !== 0) {
        await execGit(["merge", "--abort"], { ignoreReturnCode: true });
        throw new Error("failed merge branch");
    }
}
