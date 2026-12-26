import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const RESERVED_PR_LABELS = new Set(["Action", "Question"]);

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

function extractFlagValues(command, flags) {
    const values = [];
    for (const flag of flags) {
        const escaped = flag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const regex = new RegExp(`(?:^|\\s)${escaped}(?:=|\\s+)(?:"([^"]*)"|'([^']*)'|(\\S+))`, "g");
        let match;
        while ((match = regex.exec(command)) !== null) {
            const value = match[1] ?? match[2] ?? match[3] ?? "";
            if (value) {
                values.push(value);
            }
        }
    }
    return values;
}

function hasGeneratedArtifact(files) {
    return files.some((file) => file === "eslint_report.json" || file === "dist" || file.startsWith("dist/"));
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

    const targetCwd = payload?.toolCall?.args?.Cwd || payload?.cwd || path.resolve(import.meta.dirname, "..", "..");
    const switchesToNewBranch = /\bgit\s+(?:checkout\s+-[bB]|switch\s+-[cC])\b/.test(command);

    // 1. Block staging dist/ or eslint_report.json explicitly.
    if (/\bgit\s+add\b/.test(command) && /(?:^|\s)(?:\.\/)?(?:dist(?:\/|\b)|eslint_report\.json\b)/.test(command)) {
        deny(
            "Do not stage dist/ or eslint_report.json. CI-Master builds and updates dist/ automatically via the update/action PR.",
        );
        return;
    }

    // 2. Guard git commit against direct commits to master or committing dist/ / eslint_report.json.
    if (/\bgit\s+commit\b/.test(command) && !/--dry-run\b/.test(command)) {
        const currentBranch = runGit(targetCwd, ["rev-parse", "--abbrev-ref", "HEAD"]);
        if (currentBranch === "master" && !switchesToNewBranch) {
            deny("Do not commit directly to master. Create a feature/fix/change branch from master first.");
            return;
        }

        const stagedFiles = runGit(targetCwd, ["diff", "--cached", "--name-only"]).split("\n").filter(Boolean);
        const includeAllTracked = /\bgit\s+commit\b[^|&;]*(?:\s-[^\s]*a|\s--all\b)/.test(command);
        const unstagedFiles = includeAllTracked
            ? runGit(targetCwd, ["diff", "--name-only"]).split("\n").filter(Boolean)
            : [];

        if (hasGeneratedArtifact([...stagedFiles, ...unstagedFiles])) {
            deny(
                "Refusing to commit dist/ or eslint_report.json. Restore dist/ with `git checkout -- dist/` and remove eslint_report.json before committing.",
            );
            return;
        }
    }

    // 3. Block pushing directly to master.
    if (/\bgit\s+push\b/.test(command) && !/--dry-run\b/.test(command)) {
        const pushesMasterExplicitly = /\bgit\s+push\b[^|&;]*(?:\s|:)master(?:\s|$|&|;|\|)/.test(command);
        const currentBranch = runGit(targetCwd, ["rev-parse", "--abbrev-ref", "HEAD"]);
        if (pushesMasterExplicitly || (currentBranch === "master" && !switchesToNewBranch)) {
            deny("Do not push directly to master. Push a working branch and open a pull request instead.");
            return;
        }
    }

    // 4. Enforce PR creation rules from .github/bump.yml and ci-base-merge.yml.
    if (/\bgh\s+pr\s+create\b/.test(command)) {
        const titles = extractFlagValues(command, ["--title", "-t"]);
        if (titles.some((title) => title.trim() === "update actions")) {
            deny(
                'PR title "update actions" is reserved for CI-Master and triggers auto-merge in .github/workflows/ci-base-merge.yml.',
            );
            return;
        }

        const labels = extractFlagValues(command, ["--label", "-l"]).flatMap((entry) =>
            entry
                .split(",")
                .map((item) => item.trim())
                .filter(Boolean),
        );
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

    allow();
}

main();
