import { execFile } from "node:child_process";

export interface ExecGitOptions {
    cwd?: string;
    ignoreReturnCode?: boolean;
    maxBuffer?: number;
}

export interface ExecGitResult {
    exitCode: number;
    stdout: string;
    stderr: string;
}

const DEFAULT_MAX_BUFFER = 64 * 1024 * 1024;

export function sanitizeGitSecrets(text: string): string {
    return text.replace(/x-access-token:[^@\s]+@/g, "x-access-token:***@");
}

export function execGit(args: string[], options: ExecGitOptions = {}): Promise<ExecGitResult> {
    const { cwd, ignoreReturnCode = false, maxBuffer = DEFAULT_MAX_BUFFER } = options;

    return new Promise((resolve, reject) => {
        execFile(
            "git",
            args,
            {
                cwd,
                maxBuffer,
                encoding: "utf8",
            },
            (error, stdout, stderr) => {
                if (error == null) {
                    resolve({ exitCode: 0, stdout, stderr });
                    return;
                }

                const isExitCode = typeof error.code === "number";
                const exitCode = typeof error.code === "number" ? error.code : 1;
                if (ignoreReturnCode && isExitCode) {
                    resolve({ exitCode, stdout, stderr });
                    return;
                }

                const safeArgs = args.map((arg) => sanitizeGitSecrets(arg)).join(" ");
                const safeStderr = sanitizeGitSecrets(stderr.trim());
                const fallback = safeStderr.length > 0 ? safeStderr : sanitizeGitSecrets((error.message ?? "").trim());
                const detail = fallback.length > 0 ? `: ${fallback}` : "";
                reject(new Error(`git ${safeArgs} failed with exit code ${exitCode}${detail}`));
            },
        );
    });
}
