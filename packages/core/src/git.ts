import * as semver from "semver";
import { Option } from "./option.js";
import { Config } from "./config.js";
import { execGit } from "./exec.js";

function assertSafeBranchRef(branch: string): string {
    if (branch.startsWith("--")) {
        throw new Error(`invalid branch name: ${branch}`);
    }
    if (branch.length === 0 || branch.startsWith("-")) {
        throw new Error(`invalid branch name: ${branch}`);
    }
    for (let i = 0; i < branch.length; i++) {
        const code = branch.charCodeAt(i);
        if (code <= 0x1f || code === 0x7f || /\s/.test(branch[i])) {
            throw new Error(`invalid branch name: ${branch}`);
        }
    }
    return branch;
}

export async function getGitRemoteOriginUrl(): Promise<string | null> {
    const result = await execGit(["remote", "get-url", "origin"], { ignoreReturnCode: true });
    if (result.exitCode !== 0) {
        return null;
    }
    return result.stdout.trim();
}

export async function getGitConfigUserValue(key: "user.name" | "user.email"): Promise<string | null> {
    let configKey: "user.name" | "user.email";
    if (key === "user.name") {
        configKey = "user.name";
    } else if (key === "user.email") {
        configKey = "user.email";
    } else {
        throw new Error(`unsupported git config key: ${String(key)}`);
    }
    const result = await execGit(["config", "--get", configKey], { ignoreReturnCode: true });
    if (result.exitCode !== 0) {
        return null;
    }
    return result.stdout.trim();
}

export async function echoCurrentBranch(): Promise<string> {
    const result = await execGit(["symbolic-ref", "--short", "HEAD"], { ignoreReturnCode: true });
    return result.stdout.trim();
}

export async function checkoutBranch(branch: string, create: boolean): Promise<void> {
    const safeBranch = assertSafeBranchRef(branch);
    if (create) {
        await execGit(["checkout", "-b", safeBranch]);
    } else {
        await execGit(["checkout", safeBranch]);
    }
}

export async function checkoutTargetBranch(branch: string, create: boolean, hasRemote: boolean): Promise<void> {
    const safeBranch = assertSafeBranchRef(branch);
    if (create) {
        if (hasRemote) {
            await execGit(["checkout", "--track", `origin/${safeBranch}`]);
        } else {
            await execGit(["checkout", "-b", safeBranch]);
        }
    } else {
        await execGit(["checkout", safeBranch]);
    }
}

export async function pushBaseBranch(option: Option, config: Config, version: string): Promise<void> {
    if (option.dryRun) {
        return;
    }
    const baseBranch = assertSafeBranchRef(config.branch.baseBranch);
    const pullRef = baseBranch.startsWith("refs/heads/")
        ? `refs/heads/${baseBranch.slice("refs/heads/".length)}`
        : `refs/heads/${baseBranch}`;
    if (!pullRef.startsWith("refs/heads/")) {
        throw new Error(`invalid branch name: ${baseBranch}`);
    }
    await execGit(["config", "--local", "--", "user.name", option.commitUser]);
    await execGit(["config", "--local", "--", "user.email", option.commitEmail]);
    await execGit(["config", "pull.ff", "only"]);
    await checkoutBranch(baseBranch, false);
    await execGit(["pull", "origin", pullRef]);

    for (const file of config.files) {
        await execGit(["add", "--", file.filePath]);
    }
    const messagePrefix = `${config.branch.bumpVersionCommitPrefix ?? ""}`;
    const messagePostfix = `${config.branch.bumpVersionCommitPostfix ?? ""}`;
    const message = `${messagePrefix}${version}${messagePostfix}`;
    await execGit(["commit", "--no-edit", "-m", message]);

    const remote = `https://x-access-token:${option.githubToken}@${option.baseURL}/${option.repository}.git`;
    await execGit(["push", remote, `HEAD:${baseBranch}`]);
}

export async function pushVersionBranch(option: Option, config: Config, version: string): Promise<void> {
    if (option.dryRun) {
        return;
    }
    if (config.branch.createMajorVersionBranch == false && config.branch.createMinorVersionBranch == false) {
        return;
    }
    const baseBranch = assertSafeBranchRef(config.branch.baseBranch);
    await execGit(["config", "--local", "--", "user.name", option.commitUser]);
    await execGit(["config", "--local", "--", "user.email", option.commitEmail]);

    const remote = `https://x-access-token:${option.githubToken}@${option.baseURL}/${option.repository}.git`;
    if (config.branch.createMajorVersionBranch) {
        const major = semver.major(version);
        const branchPrefix = `${config.branch.versionBranchPrefix ?? ""}`;
        const branchPostfix = `${config.branch.versionBranchPostfix ?? ""}`;
        const branch = assertSafeBranchRef(`${branchPrefix}${major}${branchPostfix}`);
        await execGit(["fetch", "-p"]);
        const hasRemote = await hasRemoteBranch(branch);
        const has = await hasBranch(branch);
        await checkoutTargetBranch(branch, has == false, hasRemote);
        await mergeBranch(baseBranch);
        await execGit(["push", remote, `HEAD:${branch}`]);
        await checkoutBranch(baseBranch, false);
    }
    if (config.branch.createMinorVersionBranch) {
        const major = semver.major(version);
        const minor = semver.minor(version);
        const branchPrefix = `${config.branch.versionBranchPrefix ?? ""}`;
        const branchPostfix = `${config.branch.versionBranchPostfix ?? ""}`;
        const branch = assertSafeBranchRef(`${branchPrefix}${major}.${minor}${branchPostfix}`);
        await execGit(["fetch", "-p"]);
        const hasRemote = await hasRemoteBranch(branch);
        const has = await hasBranch(branch);
        await checkoutTargetBranch(branch, has == false, hasRemote);
        await mergeBranch(baseBranch);
        await execGit(["push", remote, `HEAD:${branch}`]);
        await checkoutBranch(baseBranch, false);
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
    const safeBranch = assertSafeBranchRef(branch);
    const result = await execGit(["merge", "--no-edit", safeBranch], { ignoreReturnCode: true });
    const output = `${result.stdout}${result.stderr}`;

    if (0 <= output.indexOf("merge failed") || result.exitCode !== 0) {
        await execGit(["merge", "--abort"], { ignoreReturnCode: true });
        throw new Error("failed merge branch");
    }
}
