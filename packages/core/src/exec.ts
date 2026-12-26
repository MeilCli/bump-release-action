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
    const prefix = "x-access-token:";
    let result = "";
    let cursor = 0;

    while (cursor < text.length) {
        const start = text.indexOf(prefix, cursor);
        if (start < 0) {
            result += text.slice(cursor);
            break;
        }
        const tokenStart = start + prefix.length;
        let end = tokenStart;
        while (end < text.length) {
            const ch = text[end];
            if (ch === "@" || ch === " " || ch === "\t" || ch === "\r" || ch === "\n" || ch === "\f" || ch === "\v") {
                break;
            }
            end++;
        }
        if (end > tokenStart && end < text.length && text[end] === "@") {
            result += `${text.slice(cursor, tokenStart)}***@`;
            cursor = end + 1;
        } else {
            result += text.slice(cursor, end);
            cursor = end;
        }
    }

    return result;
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
