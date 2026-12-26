import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";

const HOOK_SCRIPT = path.resolve(import.meta.dirname, "guard-git-and-pr.mjs");
const AGENTS_DIR = path.resolve(import.meta.dirname, "..");
const ISOLATED_GIT_ENV = {
    ...process.env,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
};
delete ISOLATED_GIT_ENV.GIT_DIR;
delete ISOLATED_GIT_ENV.GIT_WORK_TREE;
delete ISOLATED_GIT_ENV.GIT_INDEX_FILE;

function runHook(command, cwd = os.tmpdir(), { usePayloadCwdOnly = false } = {}) {
    const args = usePayloadCwdOnly ? { CommandLine: command } : { CommandLine: command, Cwd: cwd };
    const input = JSON.stringify({
        hookEventName: "PreToolUse",
        cwd,
        toolCall: {
            id: "test-tool-call",
            name: "run_command",
            args,
        },
    });
    const stdout = execFileSync("node", [HOOK_SCRIPT], {
        cwd: AGENTS_DIR,
        env: ISOLATED_GIT_ENV,
        input,
        encoding: "utf8",
    });
    return JSON.parse(stdout);
}

function createTempRepo(branchName = "master") {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bump-release-hook-test-"));
    const opts = { cwd: dir, env: ISOLATED_GIT_ENV, stdio: "ignore" };
    execFileSync("git", ["init", "-b", branchName], opts);
    execFileSync("git", ["config", "user.name", "Test User"], opts);
    execFileSync("git", ["config", "user.email", "test@example.com"], opts);
    fs.writeFileSync(path.join(dir, "README.md"), "init\n");
    execFileSync("git", ["add", "README.md"], opts);
    execFileSync("git", ["commit", "-m", "change: initial commit"], opts);
    return dir;
}

describe("guard-git-and-pr hook", () => {
    test("allows normal commands and malformed/empty payloads (fail-open)", () => {
        assert.equal(runHook("pnpm run check").decision, "allow");
        assert.equal(runHook("git status --short").decision, "allow");
        assert.equal(runHook("gh pr view 1949").decision, "allow");

        for (const rawInput of ["", "{not-json", "{}"]) {
            const out = execFileSync("node", [HOOK_SCRIPT], {
                cwd: AGENTS_DIR,
                input: rawInput,
                encoding: "utf8",
            });
            assert.equal(JSON.parse(out).decision, "allow");
        }
    });

    test("blocks npm, npx, and yarn across wrappers and separators while allowing pnpm and quoted mentions", () => {
        for (const cmd of [
            "npm install",
            "npm run build",
            "npx prettier --check .",
            "yarn test",
            "NODE_ENV=test npm ci",
            "env FOO=1 /usr/bin/npm test",
            "pnpm run build && npm test",
            "pnpm run build; yarn lint",
            "false || npx tsc",
        ]) {
            const res = runHook(cmd);
            assert.equal(res.decision, "deny", `expected deny for: ${cmd}`);
            assert.match(res.reason, /pnpm/);
        }

        const repo = createTempRepo("change/docs");
        try {
            assert.equal(runHook('git commit -m "document: replace npm with pnpm"', repo).decision, "allow");
            assert.equal(runHook('echo "use pnpm instead of npm or yarn"', repo).decision, "allow");
        } finally {
            fs.rmSync(repo, { recursive: true, force: true });
        }
    });

    test("blocks staging dist/ or eslint_report.json including quoted paths and git -C", () => {
        for (const cmd of [
            "git add dist/index.js",
            'git add "dist/index.js"',
            "git add './dist'",
            "git add eslint_report.json",
            "git add 'eslint_report.json'",
            "git -C /tmp add dist/index.js",
        ]) {
            const res = runHook(cmd);
            assert.equal(res.decision, "deny", `expected deny for: ${cmd}`);
            assert.match(res.reason, /dist\/|eslint_report\.json/);
        }
        assert.equal(runHook("git add src/main.ts").decision, "allow");
    });

    test("blocks direct commits and pushes on master with proper segment ordering and git -C support", () => {
        const repo = createTempRepo("master");
        try {
            const directCommit = runHook('git commit -m "change: direct"', repo);
            assert.equal(directCommit.decision, "deny");
            assert.match(directCommit.reason, /master/);

            const fallbackCwdCommit = runHook('git commit -m "change: direct"', repo, { usePayloadCwdOnly: true });
            assert.equal(fallbackCwdCommit.decision, "deny");
            assert.match(fallbackCwdCommit.reason, /master/);

            const gitCCommit = runHook(`git -C "${repo}" commit -m "change: direct"`, os.tmpdir());
            assert.equal(gitCCommit.decision, "deny");
            assert.match(gitCCommit.reason, /master/);

            const directPush = runHook("git push origin", repo);
            assert.equal(directPush.decision, "deny");
            assert.match(directPush.reason, /master/);

            // Commit BEFORE branching must still be denied.
            const wrongOrder = runHook('git commit -m "change: direct" && git checkout -b fix/later', repo);
            assert.equal(wrongOrder.decision, "deny");

            // Switching to master explicitly must not bypass the guard.
            const branchMaster = runHook('git checkout -b master && git commit -m "change: direct"', repo);
            assert.equal(branchMaster.decision, "deny");

            // Branching to a non-master branch BEFORE commit/push is allowed.
            assert.equal(runHook('git checkout -b fix/test && git commit -m "fix: test"', repo).decision, "allow");
            assert.equal(
                runHook('git switch -c fix/test && git commit -m "fix: test" && git push -u origin fix/test', repo)
                    .decision,
                "allow",
            );
            assert.equal(runHook("git commit --dry-run", repo).decision, "allow");
        } finally {
            fs.rmSync(repo, { recursive: true, force: true });
        }
    });

    test("blocks committing staged dist/ or eslint_report.json and handles -a/--all without matching --amend", () => {
        const repo = createTempRepo("feature/test");
        const opts = { cwd: repo, env: ISOLATED_GIT_ENV, stdio: "ignore" };
        try {
            // 1. Staged dist/index.js
            fs.mkdirSync(path.join(repo, "dist"), { recursive: true });
            fs.writeFileSync(path.join(repo, "dist", "index.js"), "console.log(1);\n");
            execFileSync("git", ["add", "dist/index.js"], opts);
            const stagedDist = runHook('git commit -m "feature: add code"', repo);
            assert.equal(stagedDist.decision, "deny");
            assert.match(stagedDist.reason, /dist\//);

            // Commit dist/index.js directly via git to simulate pre-existing tracked dist/
            execFileSync("git", ["commit", "-m", "change: seed tracked dist"], opts);

            // 2. Staged eslint_report.json
            fs.writeFileSync(path.join(repo, "eslint_report.json"), "[]\n");
            execFileSync("git", ["add", "eslint_report.json"], opts);
            const stagedReport = runHook('git commit -m "feature: add code"', repo);
            assert.equal(stagedReport.decision, "deny");
            assert.match(stagedReport.reason, /eslint_report\.json/);
            execFileSync("git", ["reset", "HEAD", "eslint_report.json"], opts);
            fs.unlinkSync(path.join(repo, "eslint_report.json"));

            // 3. Unstaged modification to tracked dist/index.js
            fs.writeFileSync(path.join(repo, "dist", "index.js"), "console.log(2);\n");

            // -a / -am / --all must be denied
            for (const cmd of [
                'git commit -a -m "feature: add code"',
                'git commit -am "feature: add code"',
                'git commit --all -m "feature: add code"',
            ]) {
                const res = runHook(cmd, repo);
                assert.equal(res.decision, "deny", `expected deny for: ${cmd}`);
                assert.match(res.reason, /dist\//);
            }

            // Regular commit and long flags containing "a" (--amend, --allow-empty) must be allowed
            assert.equal(runHook('git commit -m "feature: add code"', repo).decision, "allow");
            assert.equal(runHook("git commit --amend --no-edit", repo).decision, "allow");
            assert.equal(runHook('git commit --allow-empty -m "change: empty"', repo).decision, "allow");
        } finally {
            fs.rmSync(repo, { recursive: true, force: true });
        }
    });

    test("blocks pushing to master and destructive force-pushes, asks on --force-with-lease, and prioritizes deny over ask", () => {
        const repo = createTempRepo("feature/test");
        try {
            for (const cmd of [
                "git push origin master",
                'git push origin "master"',
                "git push origin HEAD:master",
                "git push origin 'HEAD:refs/heads/master'",
                "git push origin refs/heads/master",
                "git push origin +master",
                "git push --force-with-lease origin master",
                `git -C "${repo}" push origin master`,
            ]) {
                const res = runHook(cmd, repo);
                assert.equal(res.decision, "deny", `expected deny for: ${cmd}`);
                assert.match(res.reason, /master/);
            }

            for (const cmd of [
                "git push --force origin feature/test",
                "git push -f origin feature/test",
                "git push -uf origin feature/test",
                "git push origin +feature/test",
            ]) {
                const res = runHook(cmd, repo);
                assert.equal(res.decision, "deny", `expected deny for: ${cmd}`);
                assert.match(res.reason, /force/i);
            }

            for (const cmd of [
                "git push --force-with-lease origin feature/test",
                "git push --force-with-lease=feature/test origin feature/test",
            ]) {
                const res = runHook(cmd, repo);
                assert.equal(res.decision, "ask", `expected ask for: ${cmd}`);
                assert.match(res.reason, /--force-with-lease/);
            }

            // Chained ask + deny must still resolve to deny.
            const chained = runHook(
                'git push --force-with-lease origin feature/test && gh pr create --title "update actions" --label Maintenance',
                repo,
            );
            assert.equal(chained.decision, "deny");
            assert.match(chained.reason, /update actions/);

            assert.equal(runHook("git push --dry-run origin master", repo).decision, "allow");
            assert.equal(runHook("git push -u origin feature/test", repo).decision, "allow");
        } finally {
            fs.rmSync(repo, { recursive: true, force: true });
        }
    });

    test("asks before running gh pr merge", () => {
        const res = runHook("gh pr merge 1949 --merge");
        assert.equal(res.decision, "ask");
        assert.match(res.reason, /merging/i);
    });

    test("enforces gh pr create title and label rules without leaking across quotes or segments", () => {
        const reservedTitle = runHook('gh pr create --base master --title "update actions" --label Maintenance');
        assert.equal(reservedTitle.decision, "deny");
        assert.match(reservedTitle.reason, /update actions/);

        const reservedTitleEq = runHook('gh pr create --base master -t="update actions" -l Maintenance');
        assert.equal(reservedTitleEq.decision, "deny");
        assert.match(reservedTitleEq.reason, /update actions/);

        const missingLabel = runHook('gh pr create --base master --title "Add feature"');
        assert.equal(missingLabel.decision, "deny");
        assert.match(missingLabel.reason, /Missing --label/);

        // Earlier segment `-l` or `--body` mentioning `--label` must not satisfy missing label check.
        const chainedMissing = runHook('ls -l && gh pr create --base master --title "Add feature"');
        assert.equal(chainedMissing.decision, "deny");
        assert.match(chainedMissing.reason, /Missing --label/);

        const bodyMentionMissing = runHook(
            'gh pr create --base master --title "Add feature" --body "Mention --label Feature in body"',
        );
        assert.equal(bodyMentionMissing.decision, "deny");
        assert.match(bodyMentionMissing.reason, /Missing --label/);

        // Reserved labels in single, comma-separated, or repeated flags must be denied.
        for (const cmd of [
            'gh pr create --base master --title "Add feature" --label Action',
            'gh pr create --base master --title "Add feature" --label Question',
            'gh pr create --base master --title "Add feature" --label "Feature,Action"',
            'gh pr create --base master --title "Add feature" --label Feature --label Question',
        ]) {
            const res = runHook(cmd);
            assert.equal(res.decision, "deny", `expected deny for: ${cmd}`);
            assert.match(res.reason, /reserved/i);
        }

        // Valid commands, including --body mentioning forbidden titles/labels or heredoc subshells, must be allowed.
        for (const cmd of [
            'gh pr create --base master --head feature/x --title "Add feature" --label Feature',
            'gh pr create --base master -t "Update deps" -l "Dependencies,Development"',
            'gh pr create --base master --title "Update deps" --label=Dependencies --label=Development',
            'gh pr create --base master --title "Document hook" --label Maintenance --body "Blocks --title \\"update actions\\" and --label Action"',
            'gh pr create --base master --title "Document hook" --label Maintenance --body "$(cat <<\'EOF\'\nBlocks --title "update actions" and --label Action\nEOF\n)"',
            'gh pr create --base master --title "Document hook" --label Maintenance --body "$(cat <<\'EOF\'\nRelease impact (patch)\nExample: "gh pr create --title \'update actions\' --label Action"\nEOF\n)"',
        ]) {
            assert.equal(runHook(cmd).decision, "allow", `expected allow for: ${cmd}`);
        }
    });
});
