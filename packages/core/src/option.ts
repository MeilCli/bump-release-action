import { Version } from "./version.js";

export interface Option {
    githubToken: string;
    commitUser: string;
    commitEmail: string;
    repository: string;
    baseURL: string;
    configPath: string;
    bump: Version | null;
    version?: string | null;
    dryRun: boolean;
    preRelease: boolean;
    draft: boolean;
    validateOnly?: boolean;
    expectedVersion?: string | null;
    skipBranchCheck?: boolean;
    skipFileUpdate?: boolean;
    skipGitPush?: boolean;
    skipVersionBranch?: boolean;
    skipRelease?: boolean;
}
