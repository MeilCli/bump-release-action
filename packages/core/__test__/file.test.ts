import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterEach, beforeEach, describe, expect, jest, test } from "@jest/globals";
import type { Logger } from "../src/logger.js";
import { replaceVersion, replaceVersions, splitLines } from "../src/file.js";
import { createConfig, createOption } from "./helpers/fixtures.js";

const mockInfo = jest.fn<(message: string) => void>();
const mockLogger: Logger = {
    info: mockInfo,
    warning: jest.fn(),
    error: jest.fn(),
};

describe("splitLines", () => {
    test("returns an empty array for an empty string", () => {
        expect(splitLines("")).toEqual([]);
    });

    test("returns a single element when there are no line breaks", () => {
        expect(splitLines("abc")).toEqual(["abc"]);
    });

    test.each([
        ["LF with trailing newline", "a\nb\n", ["a", "\n", "b", "\n"]],
        ["LF without trailing newline", "a\nb\na", ["a", "\n", "b", "\n", "a"]],
        ["CRLF with trailing newline", "a\r\nb\r\n", ["a", "\r\n", "b", "\r\n"]],
        ["CRLF without trailing newline", "a\r\nb\r\na", ["a", "\r\n", "b", "\r\n", "a"]],
        ["CR with trailing newline", "a\rb\r", ["a", "\r", "b", "\r"]],
        ["CR without trailing newline", "a\rb\ra", ["a", "\r", "b", "\r", "a"]],
        ["mixed line endings", "abc\rab\nfk\r\nbc\n", ["abc", "\r", "ab", "\n", "fk", "\r\n", "bc", "\n"]],
        ["consecutive line breaks", "\n\r\n\r", ["", "\n", "", "\r\n", "", "\r"]],
    ])("splits %s while preserving line break tokens", (_, input, expected) => {
        expect(splitLines(input)).toEqual(expected);
    });
});

describe("replaceVersion", () => {
    const multilineLf = "\nversion name: v1.10.0\nversion code: 1.10.0\n";

    test("replaces a version on the targeted 1-indexed line", () => {
        const result = replaceVersion(multilineLf, 3, undefined, "2.0.0");

        expect(result).toBe("\nversion name: v1.10.0\nversion code: 2.0.0\n");
    });

    test("replaces a version on a single-line file without line breaks", () => {
        expect(replaceVersion("1.10.0", 1, undefined, "2.0.0")).toBe("2.0.0");
    });

    test("preserves CRLF and CR line endings", () => {
        expect(replaceVersion("a\r\nversion: 1.0.0\r\nb\r\n", 2, undefined, "1.2.0")).toBe(
            "a\r\nversion: 1.2.0\r\nb\r\n",
        );
        expect(replaceVersion("a\rversion: 1.0.0\rb\r", 2, undefined, "1.2.0")).toBe("a\rversion: 1.2.0\rb\r");
    });

    test("uses 0-indexed start offset to select among multiple versions on the same line", () => {
        const line = "min: 1.0.0, current: 1.2.3";

        expect(replaceVersion(line, 1, 0, "2.0.0")).toBe("min: 2.0.0, current: 1.2.3");
        expect(replaceVersion(line, 1, 10, "2.0.0")).toBe("min: 1.0.0, current: 2.0.0");
        expect(replaceVersion(multilineLf, 3, 14, "2.0.0")).toBe("\nversion name: v1.10.0\nversion code: 2.0.0\n");
    });

    test.each([
        ["equal version", "1.10.0"],
        ["lower version", "1.3.0"],
    ])("leaves the line unchanged when target version is %s", (_, nextVersion) => {
        expect(replaceVersion(multilineLf, 3, undefined, nextVersion)).toBe(multilineLf);
        expect(replaceVersion(multilineLf, 3, 14, nextVersion)).toBe(multilineLf);
    });

    test("throws when the target line has no semver pattern", () => {
        expect(() => replaceVersion(multilineLf, 1, undefined, "2.0.0")).toThrow("cannot find replace version");
    });

    test("throws when start offset skips past the version pattern", () => {
        expect(() => replaceVersion("1.10.0", 1, 1, "2.0.0")).toThrow("cannot find replace version");
    });

    test("replaces full prerelease version strings cleanly when promoting to stable or higher version", () => {
        expect(replaceVersion('  "version": "2.0.0-beta.1",', 1, undefined, "2.0.0")).toBe('  "version": "2.0.0",');
        expect(replaceVersion('  "version": "2.0.0-beta.1",', 1, undefined, "2.0.1")).toBe('  "version": "2.0.1",');
        expect(replaceVersion('  "version": "2.0.0-beta.1",', 1, undefined, "2.0.0-beta.2")).toBe(
            '  "version": "2.0.0-beta.2",',
        );
        expect(replaceVersion('  "version": "2.0.0",', 1, undefined, "2.0.0-beta.1")).toBe('  "version": "2.0.0",');
    });

    test.each([0, 4])("throws when line %i is out of range", (line) => {
        expect(() => replaceVersion(multilineLf, line, undefined, "2.0.0")).toThrow("did not replaced version");
    });
});

describe("replaceVersions", () => {
    let tempDir: string;

    beforeEach(() => {
        tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "bump-release-file-"));
    });

    afterEach(() => {
        fs.rmSync(tempDir, { recursive: true, force: true });
    });

    test("writes updated versions across multiple files and multiple lines in the same file", () => {
        const fileA = path.join(tempDir, "a.txt");
        const fileB = path.join(tempDir, "b.txt");
        fs.writeFileSync(fileA, "first: 1.0.0\nsecond: 1.0.0\n", "utf8");
        fs.writeFileSync(fileB, "pkg: 1.0.0\n", "utf8");

        const option = createOption({ dryRun: false });
        const config = createConfig({
            files: [
                { filePath: fileA, line: 1, start: undefined },
                { filePath: fileA, line: 2, start: 8 },
                { filePath: fileB, line: 1, start: undefined },
            ],
        });

        const changed = replaceVersions(option, config, "1.1.0", mockLogger);

        expect(changed).toBe(true);
        expect(fs.readFileSync(fileA, "utf8")).toBe("first: 1.1.0\nsecond: 1.1.0\n");
        expect(fs.readFileSync(fileB, "utf8")).toBe("pkg: 1.1.0\n");
        expect(mockInfo).not.toHaveBeenCalled();
    });

    test("returns true when at least one file changes and leaves up-to-date files intact", () => {
        const changedFile = path.join(tempDir, "changed.txt");
        const unchangedFile = path.join(tempDir, "unchanged.txt");
        fs.writeFileSync(changedFile, "version: 1.0.0\n", "utf8");
        fs.writeFileSync(unchangedFile, "version: 2.0.0\n", "utf8");

        const option = createOption({ dryRun: false });
        const config = createConfig({
            files: [
                { filePath: changedFile, line: 1, start: undefined },
                { filePath: unchangedFile, line: 1, start: undefined },
            ],
        });

        const changed = replaceVersions(option, config, "1.2.0", mockLogger);

        expect(changed).toBe(true);
        expect(fs.readFileSync(changedFile, "utf8")).toBe("version: 1.2.0\n");
        expect(fs.readFileSync(unchangedFile, "utf8")).toBe("version: 2.0.0\n");
    });

    test("returns false when configured files already have equal or newer versions", () => {
        const filePath = path.join(tempDir, "version.txt");
        fs.writeFileSync(filePath, "version: 2.0.0\n", "utf8");

        const option = createOption({ dryRun: false });
        const config = createConfig({
            files: [{ filePath, line: 1, start: undefined }],
        });

        const changed = replaceVersions(option, config, "1.5.0", mockLogger);

        expect(changed).toBe(false);
        expect(fs.readFileSync(filePath, "utf8")).toBe("version: 2.0.0\n");
    });

    test("returns false when no files are configured", () => {
        const changed = replaceVersions(
            createOption({ dryRun: false }),
            createConfig({ files: [] }),
            "1.1.0",
            mockLogger,
        );

        expect(changed).toBe(false);
    });

    test("logs planned diffs and does not modify disk when dryRun is true", () => {
        const changedFile = path.join(tempDir, "changed.txt");
        const unchangedFile = path.join(tempDir, "unchanged.txt");
        fs.writeFileSync(changedFile, "name: demo\nversion: 1.0.0\n", "utf8");
        fs.writeFileSync(unchangedFile, "version: 2.0.0\n", "utf8");

        const option = createOption({ dryRun: true });
        const config = createConfig({
            files: [
                { filePath: changedFile, line: 2, start: undefined },
                { filePath: unchangedFile, line: 1, start: undefined },
            ],
        });

        const changed = replaceVersions(option, config, "1.2.0", mockLogger);

        expect(changed).toBe(false);
        expect(fs.readFileSync(changedFile, "utf8")).toBe("name: demo\nversion: 1.0.0\n");
        expect(fs.readFileSync(unchangedFile, "utf8")).toBe("version: 2.0.0\n");
        expect(mockInfo).toHaveBeenCalledWith("--- Dry Run Change Version ---");
        expect(mockInfo).toHaveBeenCalledWith(`will change ${changedFile}:2`);
        expect(mockInfo).toHaveBeenCalledWith("before: version: 1.0.0");
        expect(mockInfo).toHaveBeenCalledWith("after: version: 1.2.0");
        expect(mockInfo).toHaveBeenCalledWith(`will not change ${unchangedFile}`);
    });
});
