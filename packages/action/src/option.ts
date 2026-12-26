import * as core from "@actions/core";
import { Option, ReleaseMode, releaseModeList, Version, versionList } from "@meilcli/bump-release-core";

export function getOption(): Option {
    const validateOnly = getInputOrNull("validate_only") == "true";

    return {
        repository: validateOnly ? (getInputOrNull("repository") ?? "") : getInput("repository"),
        baseURL: getInputOrNull("base_url") ?? "github.com",
        githubToken: validateOnly ? (getInputOrNull("github_token") ?? "") : getInput("github_token"),
        commitUser: validateOnly ? (getInputOrNull("commit_user") ?? "") : getInput("commit_user"),
        commitEmail: validateOnly ? (getInputOrNull("commit_email") ?? "") : getInput("commit_email"),
        configPath: getInput("config_path"),
        bump: getVersionOrNull("bump"),
        version: getInputOrNull("version"),
        dryRun: getInputOrNull("dry_run") == "true",
        preRelease: getInputOrNull("pre_release") == "true",
        draft: getInputOrNull("draft") == "true",
        validateOnly,
        expectedVersion: getInputOrNull("expected_version"),
        skipBranchCheck: getInputOrNull("skip_branch_check") == "true",
        skipFileUpdate: getInputOrNull("skip_file_update") == "true",
        skipGitPush: getInputOrNull("skip_git_push") == "true",
        skipVersionBranch: getInputOrNull("skip_version_branch") == "true",
        skipRelease: getInputOrNull("skip_release") == "true",
        releaseMode: getReleaseMode("release_mode"),
        targetTag: getInputOrNull("target_tag"),
        baseBranch: getInputOrNull("base_branch"),
    };
}

function getInput(key: string): string {
    return core.getInput(key, { required: true });
}

function getInputOrNull(key: string): string | null {
    const result = core.getInput(key, { required: false });
    if (result.length == 0) {
        return null;
    }
    return result;
}

function getVersionOrNull(key: string): Version | null {
    const value = getInputOrNull(key);
    for (const version of versionList) {
        if (version == value) {
            return version;
        }
    }
    return null;
}

function getReleaseMode(key: string): ReleaseMode {
    const value = getInputOrNull(key);
    if (value == null) {
        return "create";
    }
    for (const mode of releaseModeList) {
        if (mode == value) {
            return mode;
        }
    }
    throw new Error(`Invalid release_mode value "${value}". Expected one of: ${releaseModeList.join(", ")}.`);
}
