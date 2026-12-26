import * as core from "@actions/core";
import { executeRelease, Logger } from "@meilcli/bump-release-core";
import { getOption } from "./option.js";

const actionLogger: Logger = {
    info: (message: string) => core.info(message),
    warning: (message: string) => core.warning(message),
    error: (message: string) => core.error(message),
};

export async function run(): Promise<void> {
    try {
        const option = getOption();
        const result = await executeRelease(option, { logger: actionLogger });

        core.setOutput("current_version", result.currentVersion);
        core.setOutput("next_version", result.nextVersion);
        core.setOutput("release", result.release);
    } catch (error) {
        if (error instanceof Error) {
            core.setFailed(error.message);
        }
    }
}
