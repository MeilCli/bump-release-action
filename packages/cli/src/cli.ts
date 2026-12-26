import * as fs from "node:fs";
import {
    calculateVersionSummary,
    executeRelease,
    formatValidationResult,
    Logger,
    Option,
    validateConfigAndFiles,
} from "@meilcli/bump-release-core";
import { formatHelpText, parseCliArgs } from "./args.js";
import {
    DEFAULT_COMMIT_EMAIL,
    DEFAULT_COMMIT_USER,
    resolveGitHubToken,
    resolveGitUser,
    resolveRepository,
} from "./env.js";

function loadCliVersion(): string {
    try {
        const pkgJson = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
            version?: string;
        };
        return pkgJson.version ?? "0.0.0";
    } catch {
        return "0.0.0";
    }
}

export const CLI_VERSION = loadCliVersion();

export interface CliIo {
    stdout: (line: string) => void;
    stderr: (line: string) => void;
    env?: NodeJS.ProcessEnv;
}

const defaultIo: CliIo = {
    stdout: (line: string) => {
        process.stdout.write(`${line}\n`);
    },
    stderr: (line: string) => {
        process.stderr.write(`${line}\n`);
    },
};

function createCliLogger(io: CliIo, jsonMode: boolean): Logger {
    const infoWriter = jsonMode ? io.stderr : io.stdout;
    return {
        info: (message: string) => infoWriter(message),
        warning: (message: string) => io.stderr(`warning: ${message}`),
        error: (message: string) => io.stderr(`error: ${message}`),
    };
}

export async function runCli(argv: string[], io: CliIo = defaultIo): Promise<number> {
    try {
        const parsed = parseCliArgs(argv);

        if (parsed.showVersion) {
            io.stdout(CLI_VERSION);
            return 0;
        }

        if (parsed.command === "help") {
            io.stdout(formatHelpText());
            return 0;
        }

        if (parsed.command === "validate") {
            const validation = validateConfigAndFiles(parsed.configPath, {
                expectedVersion: parsed.expectedVersion,
            });
            if (parsed.json) {
                io.stdout(JSON.stringify(validation));
            } else {
                const writer = validation.valid ? io.stdout : io.stderr;
                for (const line of formatValidationResult(validation)) {
                    writer(line);
                }
            }
            return validation.valid ? 0 : 1;
        }

        const env = io.env ?? process.env;
        const { repository, baseURL } = await resolveRepository(parsed.repository, parsed.baseURL, env);
        const githubToken = resolveGitHubToken(parsed.token, env);
        const logger = createCliLogger(io, parsed.json);

        if (parsed.command === "version") {
            const option: Option = {
                repository,
                baseURL,
                githubToken,
                commitUser: DEFAULT_COMMIT_USER,
                commitEmail: DEFAULT_COMMIT_EMAIL,
                configPath: parsed.configPath,
                bump: parsed.bump,
                version: parsed.releaseVersion ?? null,
                dryRun: true,
                draft: false,
                preRelease: false,
                skipBranchCheck: parsed.skipBranchCheck,
                baseBranch: parsed.baseBranch ?? null,
            };
            const summary = await calculateVersionSummary(option);
            if (parsed.json) {
                io.stdout(
                    JSON.stringify({
                        currentVersion: summary.currentVersion,
                        nextVersion: summary.nextVersion,
                    }),
                );
            } else {
                io.stdout(`current version: ${summary.currentVersion}`);
                io.stdout(`next version: ${summary.nextVersion}`);
            }
            return 0;
        }

        const isReleaseOnly = parsed.command === "release";
        const skipFileUpdate = isReleaseOnly || parsed.skipFileUpdate;
        const skipGitPush = isReleaseOnly || parsed.skipGitPush;
        const skipVersionBranch = isReleaseOnly || parsed.skipVersionBranch;
        const hasTargetTag = parsed.targetTag != undefined && parsed.targetTag.trim().length > 0;

        const { commitUser, commitEmail } =
            hasTargetTag || skipGitPush || (skipFileUpdate && skipVersionBranch)
                ? { commitUser: DEFAULT_COMMIT_USER, commitEmail: DEFAULT_COMMIT_EMAIL }
                : await resolveGitUser(parsed.commitUser, parsed.commitEmail);

        const option: Option = {
            repository,
            baseURL,
            githubToken,
            commitUser,
            commitEmail,
            configPath: parsed.configPath,
            bump: parsed.bump,
            version: parsed.releaseVersion ?? null,
            releaseMode: parsed.releaseMode,
            targetTag: parsed.targetTag ?? null,
            baseBranch: parsed.baseBranch ?? null,
            dryRun: parsed.dryRun,
            draft: parsed.draft,
            preRelease: parsed.preRelease,
            skipBranchCheck: parsed.skipBranchCheck,
            skipFileUpdate,
            skipGitPush,
            skipVersionBranch,
            skipRelease: parsed.skipRelease,
        };

        const result = await executeRelease(option, { logger });
        if (parsed.json) {
            io.stdout(JSON.stringify(result));
        }
        return 0;
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        io.stderr(`Error: ${message}`);
        return 1;
    }
}
