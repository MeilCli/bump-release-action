import * as fs from "fs";
import * as yaml from "js-yaml";
import * as semver from "semver";
import { getConfigFromYaml } from "./config.js";
import { splitLines } from "./file.js";

export type ValidationIssueKind =
    "config_error" | "missing_file" | "line_out_of_range" | "version_not_found" | "version_mismatch";

export interface ValidationIssue {
    kind: ValidationIssueKind;
    filePath?: string;
    line?: number;
    start?: number;
    foundVersion?: string;
    expectedVersion?: string;
    message: string;
}

export interface ValidateOptions {
    expectedVersion?: string;
}

export interface ValidationResult {
    valid: boolean;
    configPath: string;
    checkedFiles: number;
    issues: ValidationIssue[];
}

interface RawYamlFileEntry {
    "file-path"?: unknown;
    line?: unknown;
    start?: unknown;
}

interface RawYamlRoot {
    files?: unknown;
}

function getLogicalLines(text: string): string[] {
    if (text.length === 0) {
        return [];
    }
    const tokens = splitLines(text);
    const logicalLines: string[] = [];
    for (let i = 0; i < tokens.length; i += 2) {
        logicalLines.push(tokens[i]);
    }
    return logicalLines;
}

export function validateConfigAndFiles(configPath: string, options: ValidateOptions = {}): ValidationResult {
    const issues: ValidationIssue[] = [];

    let expectedVersion: string | undefined;
    if (options.expectedVersion != undefined && options.expectedVersion.trim().length > 0) {
        const cleaned = semver.clean(options.expectedVersion.trim());
        if (cleaned == null) {
            issues.push({
                kind: "config_error",
                expectedVersion: options.expectedVersion,
                message: `Invalid expected version "${options.expectedVersion}". Expected a valid semantic version (e.g. 1.2.3).`,
            });
        } else {
            expectedVersion = cleaned;
        }
    }

    if (!fs.existsSync(configPath)) {
        issues.push({
            kind: "config_error",
            filePath: configPath,
            message: `Config file does not exist: ${configPath}`,
        });
        return { valid: false, configPath, checkedFiles: 0, issues };
    }

    let rawText: string;
    try {
        rawText = fs.readFileSync(configPath, "utf8");
    } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        issues.push({
            kind: "config_error",
            filePath: configPath,
            message: `Cannot read config file ${configPath}: ${detail}`,
        });
        return { valid: false, configPath, checkedFiles: 0, issues };
    }

    let parsedYaml: unknown;
    try {
        parsedYaml = rawText.trim() !== "" ? yaml.load(rawText) : {};
    } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        issues.push({
            kind: "config_error",
            filePath: configPath,
            message: `Invalid YAML in ${configPath}: ${detail}`,
        });
        return { valid: false, configPath, checkedFiles: 0, issues };
    }

    if (parsedYaml != null && (typeof parsedYaml !== "object" || Array.isArray(parsedYaml))) {
        issues.push({
            kind: "config_error",
            filePath: configPath,
            message: `Config file ${configPath} must contain a YAML mapping at the root.`,
        });
        return { valid: false, configPath, checkedFiles: 0, issues };
    }

    const rawRoot = (parsedYaml ?? {}) as RawYamlRoot;
    if (rawRoot.files !== undefined && !Array.isArray(rawRoot.files)) {
        issues.push({
            kind: "config_error",
            filePath: configPath,
            message: `Field "files" in ${configPath} must be a list.`,
        });
        return { valid: false, configPath, checkedFiles: 0, issues };
    }

    const validEntries: { filePath: string; line: number; start: number | undefined }[] = [];
    if (Array.isArray(rawRoot.files)) {
        rawRoot.files.forEach((entry, index) => {
            if (entry == null || typeof entry !== "object" || Array.isArray(entry)) {
                issues.push({
                    kind: "config_error",
                    filePath: configPath,
                    message: `files[${index}] in ${configPath} must be a mapping with file-path and line.`,
                });
                return;
            }
            const rawEntry = entry as RawYamlFileEntry;
            const filePath = rawEntry["file-path"];
            const line = rawEntry.line;
            const start = rawEntry.start;

            if (typeof filePath !== "string" || filePath.trim().length === 0) {
                issues.push({
                    kind: "config_error",
                    filePath: configPath,
                    message: `files[${index}].file-path in ${configPath} must be a non-empty string.`,
                });
                return;
            }
            if (typeof line !== "number" || !Number.isInteger(line) || line < 1) {
                issues.push({
                    kind: "config_error",
                    filePath,
                    message: `files[${index}].line for ${filePath} must be a positive integer (>= 1).`,
                });
                return;
            }
            if (start !== undefined && (typeof start !== "number" || !Number.isInteger(start) || start < 0)) {
                issues.push({
                    kind: "config_error",
                    filePath,
                    line,
                    message: `files[${index}].start for ${filePath}:${line} must be a non-negative integer (>= 0).`,
                });
                return;
            }

            validEntries.push({ filePath, line, start });
        });
    }

    // Run standard config parser inside try/catch so malformed sections (e.g. non-array categories) report structured errors
    try {
        getConfigFromYaml(rawText);
    } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        issues.push({
            kind: "config_error",
            filePath: configPath,
            message: `Invalid config structure in ${configPath}: ${detail}`,
        });
        return { valid: false, configPath, checkedFiles: 0, issues };
    }

    const fileCache = new Map<string, { lines: string[] } | { error: string }>();
    let checkedFiles = 0;

    for (const entry of validEntries) {
        checkedFiles += 1;
        let cached = fileCache.get(entry.filePath);
        if (cached === undefined) {
            if (!fs.existsSync(entry.filePath)) {
                cached = { error: `Configured file does not exist: ${entry.filePath}` };
            } else {
                try {
                    const content = fs.readFileSync(entry.filePath, "utf8");
                    cached = { lines: getLogicalLines(content) };
                } catch (error) {
                    const detail = error instanceof Error ? error.message : String(error);
                    cached = { error: `Cannot read configured file ${entry.filePath}: ${detail}` };
                }
            }
            fileCache.set(entry.filePath, cached);
        }

        if ("error" in cached) {
            issues.push({
                kind: "missing_file",
                filePath: entry.filePath,
                line: entry.line,
                start: entry.start,
                message: cached.error,
            });
            continue;
        }

        const { lines } = cached;
        if (entry.line > lines.length) {
            issues.push({
                kind: "line_out_of_range",
                filePath: entry.filePath,
                line: entry.line,
                start: entry.start,
                message: `Line ${entry.line} is out of range for ${entry.filePath} (file has ${lines.length} line(s)).`,
            });
            continue;
        }

        const targetLine = lines[entry.line - 1];
        const searchStart = entry.start ?? 0;
        const searchText = targetLine.slice(searchStart);
        const match = searchText.match(/\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?/);

        if (match == null) {
            issues.push({
                kind: "version_not_found",
                filePath: entry.filePath,
                line: entry.line,
                start: entry.start,
                message: `No X.Y.Z version found at ${entry.filePath}:${entry.line} (start: ${searchStart}).`,
            });
            continue;
        }

        const foundVersion = match[0];
        if (semver.valid(foundVersion) == null) {
            issues.push({
                kind: "version_not_found",
                filePath: entry.filePath,
                line: entry.line,
                start: entry.start,
                foundVersion,
                message: `Matched version "${foundVersion}" at ${entry.filePath}:${entry.line} (start: ${searchStart}) is not valid SemVer.`,
            });
            continue;
        }

        if (expectedVersion != undefined && foundVersion !== expectedVersion) {
            issues.push({
                kind: "version_mismatch",
                filePath: entry.filePath,
                line: entry.line,
                start: entry.start,
                foundVersion,
                expectedVersion,
                message: `Version mismatch at ${entry.filePath}:${entry.line}: found ${foundVersion}, expected ${expectedVersion}.`,
            });
        }
    }

    return {
        valid: issues.length === 0,
        configPath,
        checkedFiles,
        issues,
    };
}

export function formatValidationResult(result: ValidationResult): string[] {
    if (result.valid) {
        return [`Validation passed for ${result.configPath} (${result.checkedFiles} file target(s) checked).`];
    }
    const lines = [
        `Validation failed for ${result.configPath} (${result.issues.length} issue(s) across ${result.checkedFiles} file target(s)):`,
    ];
    for (const issue of result.issues) {
        lines.push(`- [${issue.kind}] ${issue.message}`);
    }
    return lines;
}
