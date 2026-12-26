import { beforeEach, describe, expect, jest, test } from "@jest/globals";
import type { Option, RunDependencies, RunResult } from "@meilcli/bump-release-core";

const mockInfo = jest.fn<(message: string) => void>();
const mockWarning = jest.fn<(message: string) => void>();
const mockError = jest.fn<(message: string) => void>();
const mockSetOutput = jest.fn<(name: string, value: unknown) => void>();
const mockSetFailed = jest.fn<(message: string | Error) => void>();
const mockGetOption = jest.fn<() => Option>();
const mockExecuteRelease = jest.fn<(option: Option, deps?: RunDependencies) => Promise<RunResult>>();

jest.unstable_mockModule("@actions/core", () => ({
    info: mockInfo,
    warning: mockWarning,
    error: mockError,
    setOutput: mockSetOutput,
    setFailed: mockSetFailed,
}));

jest.unstable_mockModule("@meilcli/bump-release-core", () => ({
    executeRelease: mockExecuteRelease,
}));

jest.unstable_mockModule("../src/option.js", () => ({
    getOption: mockGetOption,
}));

const { run } = await import("../src/runner.js");

function makeOption(): Option {
    return {
        githubToken: "test-token",
        commitUser: "github-action",
        commitEmail: "github-action@example.com",
        repository: "MeilCli/bump-release-action",
        baseURL: "github.com",
        configPath: ".github/bump.yml",
        bump: null,
        dryRun: false,
        preRelease: false,
        draft: false,
    };
}

describe("action runner", () => {
    beforeEach(() => {
        mockInfo.mockReset();
        mockWarning.mockReset();
        mockError.mockReset();
        mockSetOutput.mockReset();
        mockSetFailed.mockReset();
        mockGetOption.mockReset().mockReturnValue(makeOption());
        mockExecuteRelease.mockReset().mockResolvedValue({
            currentVersion: "1.0.0",
            nextVersion: "1.1.0",
            release: '{"id":1}',
        });
    });

    test("invokes executeRelease with action logger and sets GitHub Action outputs", async () => {
        const option = makeOption();
        mockGetOption.mockReturnValueOnce(option);
        mockExecuteRelease.mockImplementationOnce(async (_opt, deps) => {
            deps?.logger?.info("hello");
            deps?.logger?.warning("warn");
            deps?.logger?.error("err");
            return {
                currentVersion: "1.0.0",
                nextVersion: "1.1.0",
                release: '{"id":1}',
            };
        });

        await run();

        expect(mockExecuteRelease).toHaveBeenCalledWith(option, {
            logger: expect.objectContaining({
                info: expect.any(Function),
                warning: expect.any(Function),
                error: expect.any(Function),
            }),
        });
        expect(mockInfo).toHaveBeenCalledWith("hello");
        expect(mockWarning).toHaveBeenCalledWith("warn");
        expect(mockError).toHaveBeenCalledWith("err");
        expect(mockSetOutput).toHaveBeenCalledWith("current_version", "1.0.0");
        expect(mockSetOutput).toHaveBeenCalledWith("next_version", "1.1.0");
        expect(mockSetOutput).toHaveBeenCalledWith("release", '{"id":1}');
        expect(mockSetFailed).not.toHaveBeenCalled();
    });

    test("catches Error and non-Error thrown values (including synchronous getOption errors) and reports them via core.setFailed", async () => {
        mockExecuteRelease.mockRejectedValueOnce(new Error("cannot create release"));
        await run();
        expect(mockSetFailed).toHaveBeenLastCalledWith("cannot create release");
        expect(mockSetOutput).not.toHaveBeenCalled();

        mockExecuteRelease.mockRejectedValueOnce("string failure");
        await run();
        expect(mockSetFailed).toHaveBeenLastCalledWith("string failure");
        expect(mockSetOutput).not.toHaveBeenCalled();

        mockGetOption.mockImplementationOnce(() => {
            throw new Error("missing config_path");
        });
        await run();
        expect(mockSetFailed).toHaveBeenLastCalledWith("missing config_path");
        expect(mockSetOutput).not.toHaveBeenCalled();
    });
});
