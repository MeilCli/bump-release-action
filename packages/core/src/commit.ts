import { Config } from "./config.js";
import { execGit } from "./exec.js";
import { Logger, noopLogger } from "./logger.js";

export interface Commit {
    sha: string;
    unixTime: number;
    message: string;
}

const FULL_SHA_PATTERN = /^[0-9a-f]{40}$/i;

export async function listCommits(config: Config, logger: Logger = noopLogger, ref?: string): Promise<Commit[]> {
    const targetRef = ref ?? config.branch.baseBranch;
    if (targetRef.length === 0 || targetRef.startsWith("-")) {
        throw new Error(`invalid git ref: ${targetRef}`);
    }
    let result = await execGit(["--no-pager", "log", targetRef, "--pretty=format:%H %at %s"], {
        ignoreReturnCode: true,
    });

    if (
        result.exitCode !== 0 &&
        result.stdout.trim().length === 0 &&
        targetRef !== "HEAD" &&
        !FULL_SHA_PATTERN.test(targetRef) &&
        !targetRef.startsWith("origin/") &&
        !targetRef.startsWith("refs/")
    ) {
        const remoteResult = await execGit(["--no-pager", "log", `origin/${targetRef}`, "--pretty=format:%H %at %s"], {
            ignoreReturnCode: true,
        });
        if (remoteResult.exitCode === 0) {
            result = remoteResult;
        }
    }

    // write line break
    logger.info("");

    return parseCommits(result.stdout);
}

export async function listMergeCommitBranchCommits(mergeCommitSha: string): Promise<Commit[] | null> {
    if (!FULL_SHA_PATTERN.test(mergeCommitSha)) {
        return null;
    }
    try {
        const result = await execGit(
            ["--no-pager", "log", `${mergeCommitSha}^1..${mergeCommitSha}^2`, "--pretty=format:%H %at %s"],
            { ignoreReturnCode: true },
        );
        if (result.exitCode !== 0) {
            return null;
        }
        return parseCommits(result.stdout);
    } catch {
        return null;
    }
}

export function parseCommits(text: string): Commit[] {
    const commitCreator: (line: string) => Commit = (line) => {
        const value = line.trim();
        const spaceIndex1 = value.indexOf(" ");
        const spaceIndex2 = value.indexOf(" ", spaceIndex1 + 1);
        const sha = value.slice(0, spaceIndex1);
        const unixTime = parseInt(value.slice(spaceIndex1 + 1, spaceIndex2));
        const message = value.slice(spaceIndex2 + 1, value.length);
        return { sha, unixTime, message };
    };

    return text
        .split(/[\r\n]/)
        .map((x) => x.trim())
        .filter((x) => 0 < x.length)
        .map(commitCreator);
}
