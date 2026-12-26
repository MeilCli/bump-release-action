import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import { formatValidationResult, validateConfigAndFiles } from "../src/validate.js";

describe("validateConfigAndFiles", () => {
    let tempDir: string;

    beforeEach(() => {
        tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "bump-release-validate-"));
    });

    afterEach(() => {
        fs.rmSync(tempDir, { recursive: true, force: true });
    });

    test("passes when configured file targets are valid with omitted, whitespace, or matching expectedVersion (LF, CRLF, CR, start 0 and non-zero)", () => {
        const crlfFile = path.join(tempDir, "app.txt");
        const crFile = path.join(tempDir, "legacy.txt");
        const configFile = path.join(tempDir, "bump.yml");
        fs.writeFileSync(crlfFile, "name: demo\r\nmin: 1.0.0, current: 2.3.4\r\n", "utf8");
        fs.writeFileSync(crFile, "line1\rversion: 2.3.4", "utf8");
        fs.writeFileSync(
            configFile,
            [
                "files:",
                `  - file-path: '${crlfFile}'`,
                "    line: 2",
                "    start: 12",
                `  - file-path: '${crFile}'`,
                "    line: 2",
                "    start: 0",
            ].join("\n"),
            "utf8",
        );

        expect(validateConfigAndFiles(configFile)).toEqual({
            valid: true,
            configPath: configFile,
            checkedFiles: 2,
            issues: [],
        });
        expect(validateConfigAndFiles(configFile, { expectedVersion: "   " }).valid).toBe(true);

        const result = validateConfigAndFiles(configFile, { expectedVersion: "v2.3.4" });
        expect(result.valid).toBe(true);
        expect(formatValidationResult(result)).toEqual([
            `Validation passed for ${configFile} (2 file target(s) checked).`,
        ]);

        // Also validates SemVer prerelease versions cleanly
        const preFile = path.join(tempDir, "pre.json");
        fs.writeFileSync(preFile, '{\n  "version": "2.0.0-beta.1"\n}\n', "utf8");
        const preConfig = path.join(tempDir, "pre.yml");
        fs.writeFileSync(preConfig, `files:\n  - file-path: '${preFile}'\n    line: 2\n`, "utf8");
        expect(validateConfigAndFiles(preConfig, { expectedVersion: "2.0.0-beta.1" }).valid).toBe(true);
        expect(validateConfigAndFiles(preConfig, { expectedVersion: "2.0.0" })).toMatchObject({
            valid: false,
            issues: [expect.objectContaining({ kind: "version_mismatch", foundVersion: "2.0.0-beta.1" })],
        });
    });

    test("passes for empty config, null YAML, or valid config without files entries", () => {
        const emptyConfig = path.join(tempDir, "empty.yml");
        const nullConfig = path.join(tempDir, "null.yml");
        const noFilesConfig = path.join(tempDir, "no-files.yml");
        fs.writeFileSync(emptyConfig, "", "utf8");
        fs.writeFileSync(nullConfig, "null\n", "utf8");
        fs.writeFileSync(noFilesConfig, "release:\n  tag-prefix: 'v'\n", "utf8");

        expect(validateConfigAndFiles(emptyConfig)).toEqual({
            valid: true,
            configPath: emptyConfig,
            checkedFiles: 0,
            issues: [],
        });
        expect(validateConfigAndFiles(nullConfig).valid).toBe(true);
        expect(validateConfigAndFiles(noFilesConfig)).toEqual({
            valid: true,
            configPath: noFilesConfig,
            checkedFiles: 0,
            issues: [],
        });
    });

    test("reports config_error when config file is missing, unreadable, comment-only, invalid YAML, non-mapping root, non-array files, or malformed config sections", () => {
        const commentOnlyConfig = path.join(tempDir, "comment.yml");
        fs.writeFileSync(commentOnlyConfig, "# only comments\n", "utf8");
        expect(validateConfigAndFiles(commentOnlyConfig)).toMatchObject({
            valid: false,
            issues: [expect.objectContaining({ kind: "config_error" })],
        });

        const missing = validateConfigAndFiles(path.join(tempDir, "missing.yml"));
        expect(missing.valid).toBe(false);
        expect(missing.issues[0].kind).toBe("config_error");

        // Directory path triggers fs.readFileSync error
        const dirAsConfig = validateConfigAndFiles(tempDir);
        expect(dirAsConfig.valid).toBe(false);
        expect(dirAsConfig.issues[0].kind).toBe("config_error");

        const invalidYaml = path.join(tempDir, "invalid.yml");
        fs.writeFileSync(invalidYaml, "release: [unclosed", "utf8");
        expect(validateConfigAndFiles(invalidYaml).issues[0].kind).toBe("config_error");

        const arrayRoot = path.join(tempDir, "array.yml");
        fs.writeFileSync(arrayRoot, "- item1\n- item2\n", "utf8");
        expect(validateConfigAndFiles(arrayRoot).issues[0].kind).toBe("config_error");

        const scalarRoot = path.join(tempDir, "scalar.yml");
        fs.writeFileSync(scalarRoot, "hello\n", "utf8");
        expect(validateConfigAndFiles(scalarRoot).issues[0].kind).toBe("config_error");

        const stringFiles = path.join(tempDir, "string-files.yml");
        fs.writeFileSync(stringFiles, "files: 'not-a-list'\n", "utf8");
        expect(validateConfigAndFiles(stringFiles)).toMatchObject({
            valid: false,
            checkedFiles: 0,
            issues: [expect.objectContaining({ kind: "config_error" })],
        });

        const objectFiles = path.join(tempDir, "object-files.yml");
        fs.writeFileSync(objectFiles, "files:\n  file-path: 'a.txt'\n  line: 1\n", "utf8");
        expect(validateConfigAndFiles(objectFiles).issues[0].kind).toBe("config_error");

        const badCategories = path.join(tempDir, "bad-categories.yml");
        fs.writeFileSync(badCategories, "categories:\n  title: 'Changes'\n", "utf8");
        expect(validateConfigAndFiles(badCategories)).toMatchObject({
            valid: false,
            issues: [expect.objectContaining({ kind: "config_error" })],
        });
    });

    test("reports config_error for null, whitespace, missing, non-integer, or out-of-bounds files entries without throwing", () => {
        const badEntries = path.join(tempDir, "bad-entries.yml");
        fs.writeFileSync(
            badEntries,
            [
                "files:",
                "  - null",
                "  - 'not-an-object'",
                "  - line: 1",
                "  - file-path: '   '",
                "    line: 1",
                "  - file-path: 'a.txt'",
                "  - file-path: 'a.txt'",
                "    line: 0",
                "  - file-path: 'a.txt'",
                "    line: 1.5",
                "  - file-path: 'b.txt'",
                "    line: 1",
                "    start: -1",
                "  - file-path: 'b.txt'",
                "    line: 1",
                "    start: 1.5",
            ].join("\n"),
            "utf8",
        );

        const result = validateConfigAndFiles(badEntries);

        expect(result.valid).toBe(false);
        expect(result.checkedFiles).toBe(0);
        expect(result.issues).toHaveLength(9);
        expect(result.issues.every((i) => i.kind === "config_error")).toBe(true);
    });

    test("reports missing_file, unreadable directory target, empty file line_out_of_range, off-by-one line, start past version, invalid SemVer triplet, and version_mismatch", () => {
        const existingFile = path.join(tempDir, "pkg.txt");
        const emptyFile = path.join(tempDir, "empty.txt");
        const configFile = path.join(tempDir, "bump.yml");
        fs.writeFileSync(existingFile, "no version here\nversion: 1.2.3\nleading: 01.02.03\n", "utf8");
        fs.writeFileSync(emptyFile, "", "utf8");
        fs.writeFileSync(
            configFile,
            [
                "files:",
                `  - file-path: '${path.join(tempDir, "nope.txt")}'`,
                "    line: 1",
                `  - file-path: '${tempDir}'`,
                "    line: 1",
                `  - file-path: '${emptyFile}'`,
                "    line: 1",
                `  - file-path: '${existingFile}'`,
                "    line: 4",
                `  - file-path: '${existingFile}'`,
                "    line: 1",
                `  - file-path: '${existingFile}'`,
                "    line: 2",
                "    start: 12",
                `  - file-path: '${existingFile}'`,
                "    line: 3",
                `  - file-path: '${existingFile}'`,
                "    line: 2",
            ].join("\n"),
            "utf8",
        );

        const result = validateConfigAndFiles(configFile, { expectedVersion: "2.0.0" });

        expect(result.valid).toBe(false);
        expect(result.checkedFiles).toBe(8);
        expect(result.issues.map((x) => x.kind)).toEqual([
            "missing_file",
            "missing_file",
            "line_out_of_range",
            "line_out_of_range",
            "version_not_found",
            "version_not_found",
            "version_not_found",
            "version_mismatch",
        ]);
        expect(result.issues[6]).toMatchObject({ foundVersion: "01.02.03" });
        expect(result.issues[7]).toMatchObject({
            foundVersion: "1.2.3",
            expectedVersion: "2.0.0",
        });

        const formatted = formatValidationResult(result);
        expect(formatted[0]).toContain("Validation failed");
        expect(formatted.slice(1)).toHaveLength(8);
    });

    test("reports config_error for invalid expectedVersion while still checking files without spurious version_mismatch", () => {
        const versionFile = path.join(tempDir, "v.txt");
        const configFile = path.join(tempDir, "bump.yml");
        fs.writeFileSync(versionFile, "1.0.0\n", "utf8");
        fs.writeFileSync(configFile, `files:\n  - file-path: '${versionFile}'\n    line: 1\n`, "utf8");

        const result = validateConfigAndFiles(configFile, { expectedVersion: "not-a-version" });

        expect(result.valid).toBe(false);
        expect(result.checkedFiles).toBe(1);
        expect(result.issues).toHaveLength(1);
        expect(result.issues[0]).toMatchObject({
            kind: "config_error",
            expectedVersion: "not-a-version",
        });
    });
});
