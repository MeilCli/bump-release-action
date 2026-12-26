import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const RESERVED_PR_LABELS = new Set(["Action", "Question"]);
const DISALLOWED_PACKAGE_MANAGERS = new Set(["npm", "npx", "yarn"]);
const GIT_GLOBAL_FLAGS_WITH_VALUE = new Set([
    "-C",
    "-c",
    "--git-dir",
    "--work-tree",
    "--namespace",
    "--super-prefix",
    "--config-env",
]);
const GH_PR_CREATE_FLAGS_WITH_VALUE = new Set([
    "-B",
    "--base",
    "-H",
    "--head",
    "-b",
    "--body",
    "-F",
    "--body-file",
    "-t",
    "--title",
    "-l",
    "--label",
    "-a",
    "--assignee",
    "-r",
    "--reviewer",
    "-m",
    "--milestone",
    "-p",
    "--project",
    "-T",
    "--template",
    "-R",
    "--repo",
    "--recover",
]);

function readStdin() {
    try {
        return fs.readFileSync(0, "utf8");
    } catch {
        return "";
    }
}

function allow() {
    process.stdout.write(JSON.stringify({ decision: "allow" }));
}

function deny(reason) {
    process.stdout.write(JSON.stringify({ decision: "deny", reason }));
}

function ask(reason) {
    process.stdout.write(JSON.stringify({ decision: "ask", reason }));
}

function runGit(cwd, args) {
    try {
        return execFileSync("git", ["-C", cwd, ...args], {
            encoding: "utf8",
            stdio: ["ignore", "pipe", "ignore"],
        }).trim();
    } catch {
        return "";
    }
}

function splitIntoSegmentTokens(command) {
    const segments = [];
    let tokens = [];
    let current = "";
    let hasToken = false;
    let quote = null;
    let subshellDepth = 0;

    const flushToken = () => {
        if (hasToken) {
            tokens.push(current);
            current = "";
            hasToken = false;
        }
    };

    const flushSegment = () => {
        flushToken();
        if (tokens.length > 0) {
            segments.push(tokens);
            tokens = [];
        }
    };

    for (let i = 0; i < command.length; i++) {
        const ch = command[i];

        if (subshellDepth > 0) {
            current += ch;
            hasToken = true;
            if (ch === "\\" && i + 1 < command.length) {
                current += command[++i];
                continue;
            }
            if (ch === "(") {
                subshellDepth++;
                continue;
            }
            if (ch === ")") {
                subshellDepth--;
            }
            continue;
        }

        if (quote === "'") {
            if (ch === "'") {
                quote = null;
            } else {
                current += ch;
                hasToken = true;
            }
            continue;
        }

        if (quote === '"') {
            if (ch === '"') {
                quote = null;
                continue;
            }
            if (ch === "\\" && i + 1 < command.length) {
                const next = command[i + 1];
                if (next === '"' || next === "\\" || next === "$" || next === "`" || next === "\n") {
                    current += next;
                    hasToken = true;
                    i++;
                    continue;
                }
            }
            if (ch === "$" && command[i + 1] === "(") {
                subshellDepth = 1;
                current += "$(";
                hasToken = true;
                i++;
                continue;
            }
            current += ch;
            hasToken = true;
            continue;
        }

        if (ch === "\\" && i + 1 < command.length) {
            current += command[++i];
            hasToken = true;
            continue;
        }

        if (ch === "'" || ch === '"') {
            quote = ch;
            hasToken = true;
            continue;
        }

        if (ch === "$" && command[i + 1] === "(") {
            subshellDepth = 1;
            current += "$(";
            hasToken = true;
            i++;
            continue;
        }

        if (ch === ";" || ch === "\n") {
            flushSegment();
            continue;
        }

        if ((ch === "&" && command[i + 1] === "&") || (ch === "|" && command[i + 1] === "|")) {
            flushSegment();
            i++;
            continue;
        }

        if (ch === "|") {
            flushSegment();
            continue;
        }

        if (/\s/.test(ch)) {
            flushToken();
            continue;
        }

        current += ch;
        hasToken = true;
    }

    flushSegment();
    return segments;
}

function unwrapCommand(tokens) {
    let i = 0;
    while (i < tokens.length) {
        const token = tokens[i];
        if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(token)) {
            i++;
            continue;
        }
        if (token === "env" || token === "sudo" || token === "command") {
            i++;
            while (i < tokens.length && tokens[i].startsWith("-")) {
                i++;
            }
            continue;
        }
        break;
    }
    if (i >= tokens.length) {
        return { exe: "", args: [] };
    }
    return {
        exe: path.basename(tokens[i]),
        args: tokens.slice(i + 1),
    };
}

function parseGitCommand(args, defaultCwd) {
    let cwd = defaultCwd;
    let i = 0;

    while (i < args.length) {
        const token = args[i];
        if (token === "--") {
            i++;
            break;
        }
        if (token === "-C" && i + 1 < args.length) {
            cwd = path.resolve(cwd, args[i + 1]);
            i += 2;
            continue;
        }
        if (token.startsWith("-C") && token.length > 2) {
            cwd = path.resolve(cwd, token.slice(2));
            i++;
            continue;
        }
        if (GIT_GLOBAL_FLAGS_WITH_VALUE.has(token) && i + 1 < args.length) {
            i += 2;
            continue;
        }
        if (token.startsWith("-")) {
            i++;
            continue;
        }
        break;
    }

    return {
        cwd,
        subcommand: args[i] ?? "",
        subArgs: args.slice(i + 1),
    };
}

function normalizeArtifactPath(filePath) {
    let normalized = filePath.replace(/\\/g, "/");
    while (normalized.startsWith("./")) {
        normalized = normalized.slice(2);
    }
    return normalized;
}

function hasGeneratedArtifact(files) {
    return files.some((file) => {
        const normalized = normalizeArtifactPath(file);
        return normalized === "eslint_report.json" || normalized === "dist" || normalized.startsWith("dist/");
    });
}

function getNewBranchSwitchTarget(subcommand, subArgs) {
    if (subcommand === "checkout") {
        for (let i = 0; i < subArgs.length; i++) {
            const arg = subArgs[i];
            if (arg === "-b" || arg === "-B") {
                return subArgs[i + 1] ?? null;
            }
        }
    }
    if (subcommand === "switch") {
        for (let i = 0; i < subArgs.length; i++) {
            const arg = subArgs[i];
            if (arg === "-c" || arg === "-C") {
                return subArgs[i + 1] ?? null;
            }
        }
    }
    return null;
}

function extractGhPrCreateFlags(subArgs) {
    const titles = [];
    const labels = [];

    for (let i = 0; i < subArgs.length; i++) {
        const token = subArgs[i];
        if (token === "--") {
            break;
        }

        if (token === "--title" || token === "-t") {
            if (i + 1 < subArgs.length) {
                titles.push(subArgs[++i]);
            }
            continue;
        }
        if (token.startsWith("--title=")) {
            titles.push(token.slice("--title=".length));
            continue;
        }
        if (token.startsWith("-t=")) {
            titles.push(token.slice("-t=".length));
            continue;
        }

        if (token === "--label" || token === "-l") {
            if (i + 1 < subArgs.length) {
                labels.push(subArgs[++i]);
            }
            continue;
        }
        if (token.startsWith("--label=")) {
            labels.push(token.slice("--label=".length));
            continue;
        }
        if (token.startsWith("-l=")) {
            labels.push(token.slice("-l=".length));
            continue;
        }

        if (GH_PR_CREATE_FLAGS_WITH_VALUE.has(token)) {
            i++;
        }
    }

    return {
        titles,
        labels: labels.flatMap((entry) =>
            entry
                .split(",")
                .map((item) => item.trim())
                .filter(Boolean),
        ),
    };
}

function isMasterRefspec(token) {
    const target = token.includes(":") ? token.slice(token.lastIndexOf(":") + 1) : token;
    const stripped = target.startsWith("+") ? target.slice(1) : target;
    return stripped === "master" || stripped === "refs/heads/master";
}

function main() {
    const raw = readStdin();
    if (!raw.trim()) {
        allow();
        return;
    }

    let payload;
    try {
        payload = JSON.parse(raw);
    } catch {
        allow();
        return;
    }

    const command = payload?.toolCall?.args?.CommandLine ?? "";
    if (!command) {
        allow();
        return;
    }

    const segments = splitIntoSegmentTokens(command);
    const defaultCwd = payload?.toolCall?.args?.Cwd || payload?.cwd || path.resolve(import.meta.dirname, "..", "..");
    let switchedToNonMasterBranch = false;
    let askReason = null;

    for (const segTokens of segments) {
        const { exe, args } = unwrapCommand(segTokens);
        if (!exe) {
            continue;
        }

        // 1. Block npm/npx/yarn commands in favor of pnpm.
        if (DISALLOWED_PACKAGE_MANAGERS.has(exe)) {
            deny(`Do not use "${exe}" in this repository. Use "pnpm" (or "pnpm exec") exclusively.`);
            return;
        }

        if (exe === "git") {
            const { cwd: segCwd, subcommand, subArgs } = parseGitCommand(args, defaultCwd);

            const switchTarget = getNewBranchSwitchTarget(subcommand, subArgs);
            if (switchTarget !== null) {
                switchedToNonMasterBranch = switchTarget !== "master";
                continue;
            }

            // 2. Block staging dist/ or eslint_report.json explicitly.
            if (subcommand === "add") {
                const pathArgs = [];
                let afterDoubleDash = false;
                for (const arg of subArgs) {
                    if (!afterDoubleDash && arg === "--") {
                        afterDoubleDash = true;
                        continue;
                    }
                    if (!afterDoubleDash && arg.startsWith("-")) {
                        continue;
                    }
                    pathArgs.push(arg);
                }
                if (hasGeneratedArtifact(pathArgs)) {
                    deny(
                        "Do not stage dist/ or eslint_report.json. CI-Master builds and updates dist/ automatically via the update/action PR.",
                    );
                    return;
                }
                continue;
            }

            // 3. Guard git commit against direct commits to master or committing dist/ / eslint_report.json.
            if (subcommand === "commit" && !subArgs.includes("--dry-run")) {
                const currentBranch = runGit(segCwd, ["rev-parse", "--abbrev-ref", "HEAD"]);
                if (currentBranch === "master" && !switchedToNonMasterBranch) {
                    deny("Do not commit directly to master. Create a feature/fix/change branch from master first.");
                    return;
                }

                const stagedFiles = runGit(segCwd, ["diff", "--cached", "--name-only"]).split("\n").filter(Boolean);
                const includeAllTracked = subArgs.some((arg) => arg === "--all" || /^-[A-Za-z]*a[A-Za-z]*$/.test(arg));
                const unstagedFiles = includeAllTracked
                    ? runGit(segCwd, ["diff", "--name-only"]).split("\n").filter(Boolean)
                    : [];

                if (hasGeneratedArtifact([...stagedFiles, ...unstagedFiles])) {
                    deny(
                        "Refusing to commit dist/ or eslint_report.json. Restore dist/ with `git checkout -- dist/` and remove eslint_report.json before committing.",
                    );
                    return;
                }
                continue;
            }

            // 4. Block pushing directly to master and guard force-pushes.
            if (subcommand === "push" && !subArgs.includes("--dry-run")) {
                const positional = [];
                let afterDoubleDash = false;
                let hasDestructiveForce = false;
                let hasForceWithLease = false;

                for (let i = 0; i < subArgs.length; i++) {
                    const arg = subArgs[i];
                    if (!afterDoubleDash && arg === "--") {
                        afterDoubleDash = true;
                        continue;
                    }
                    if (!afterDoubleDash && arg.startsWith("-")) {
                        if (arg === "--force" || /^-[A-Za-z]*f[A-Za-z]*$/.test(arg)) {
                            hasDestructiveForce = true;
                        } else if (arg === "--force-with-lease" || arg.startsWith("--force-with-lease=")) {
                            hasForceWithLease = true;
                        } else if (arg === "-o" || arg === "--push-option" || arg === "--repo") {
                            i++;
                        }
                        continue;
                    }
                    positional.push(arg);
                }

                const refspecs = positional.length >= 2 ? positional.slice(1) : positional;
                const pushesMasterExplicitly = refspecs.some((ref) => isMasterRefspec(ref));
                const currentBranch = runGit(segCwd, ["rev-parse", "--abbrev-ref", "HEAD"]);
                if (pushesMasterExplicitly || (currentBranch === "master" && !switchedToNonMasterBranch)) {
                    deny("Do not push directly to master. Push a working branch and open a pull request instead.");
                    return;
                }

                if (hasDestructiveForce || refspecs.some((ref) => ref.startsWith("+"))) {
                    deny(
                        "Refusing destructive force push (`--force` / `-f` / `+refspec`). Use `--force-with-lease` only when explicitly requested.",
                    );
                    return;
                }

                if (hasForceWithLease && askReason === null) {
                    askReason =
                        "Confirm before running `git push --force-with-lease` to rewrite remote branch history.";
                }
                continue;
            }
        }

        if (exe === "gh" && args[0] === "pr") {
            // 5. Require confirmation before merging a PR.
            if (args[1] === "merge") {
                if (askReason === null) {
                    askReason = "Confirm with the user before merging a pull request.";
                }
                continue;
            }

            // 6. Enforce PR creation rules from .github/bump.yml and ci-base-merge.yml.
            if (args[1] === "create") {
                const { titles, labels } = extractGhPrCreateFlags(args.slice(2));
                if (titles.some((title) => title.trim() === "update actions")) {
                    deny(
                        'PR title "update actions" is reserved for CI-Master and triggers auto-merge in .github/workflows/ci-base-merge.yml.',
                    );
                    return;
                }

                if (labels.length === 0) {
                    deny(
                        "Missing --label on `gh pr create`. Attach a release label matching .github/bump.yml (BreakingChange, Feature, Bug, Maintenance, Documentation, or Dependencies).",
                    );
                    return;
                }

                const forbidden = labels.find((label) => RESERVED_PR_LABELS.has(label));
                if (forbidden) {
                    deny(`Label "${forbidden}" is reserved and must not be attached to normal pull requests.`);
                    return;
                }
            }
        }
    }

    if (askReason !== null) {
        ask(askReason);
        return;
    }

    allow();
}

main();
