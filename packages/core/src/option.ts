import { Version } from "./version.js";

export interface Option {
    githubToken: string;
    commitUser: string;
    commitEmail: string;
    repository: string;
    baseURL: string;
    configPath: string;
    bump: Version | null;
    dryRun: boolean;
    preRelease: boolean;
    draft: boolean;
    validateOnly?: boolean;
    expectedVersion?: string | null;
    skipBranchCheck?: boolean;
}
