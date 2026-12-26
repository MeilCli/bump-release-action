import { describe, expect, test } from "@jest/globals";
import { Changes } from "../src/calculate.js";
import { Config } from "../src/config.js";
import { calculateCurrentVersion, calculateNextVersion, cleanTagName, Version } from "../src/version.js";
import {
    createCommitChange,
    createConfig,
    createOption,
    createPullRequestChange,
    createRelease,
} from "./helpers/fixtures.js";

function createBumpConfig(options?: {
    tagPrefix?: string;
    tagPostfix?: string;
    initialVersion?: string;
    defaultBump?: Version;
}): Config {
    return createConfig({
        release: {
            initialVersion: options?.initialVersion ?? "1.0.0",
            tagPrefix: options?.tagPrefix,
            tagPostfix: options?.tagPostfix,
        },
        bump: {
            default: options?.defaultBump ?? "patch",
            major: { labels: ["major"], commits: ["major:"] },
            minor: { labels: ["minor"], commits: ["minor:"] },
            patch: { labels: ["patch"], commits: ["patch:"] },
        },
    });
}

function createChanges(items: Array<string | string[]>): Changes[] {
    return items.map((item) => {
        if (typeof item === "string") {
            return createCommitChange({ message: item });
        }
        return createPullRequestChange({
            labels: item.map((name) => ({ name })),
        });
    });
}

describe("cleanTagName", () => {
    test.each([
        ["standard v-prefixed semver", undefined, undefined, "v2.1.0", "2.1.0"],
        ["plain semver", undefined, undefined, "2.1.0", "2.1.0"],
        ["prerelease semver without matching postfix", "v", undefined, "v2.1.0-rc.1", "2.1.0-rc.1"],
        ["major.minor shorthand", undefined, undefined, "v2.1", "2.1.0"],
        ["major-only shorthand", undefined, undefined, "v2", "2.0.0"],
        ["configured tag prefix", "release-", undefined, "release-2.1.0", "2.1.0"],
        ["configured tag prefix containing digits", "pkg2-", undefined, "pkg2-2.1.0", "2.1.0"],
        ["configured tag postfix", undefined, "-stable", "v2.1.0-stable", "2.1.0"],
        ["configured tag postfix containing digits", undefined, "-rc1", "v2.1.0-rc1", "2.1.0"],
        ["configured tag prefix and postfix", "release-", "-stable", "release-2.1.0-stable", "2.1.0"],
        [
            "tag not matching configured prefix falls back to loose digit extraction",
            "pkg-",
            undefined,
            "release-1.2.3",
            "1.2.3",
        ],
    ])("cleans %s", (_, tagPrefix, tagPostfix, tagName, expected) => {
        const config = createBumpConfig({ tagPrefix, tagPostfix });

        expect(cleanTagName(config, tagName)).toBe(expected);
    });

    test.each(["", "v", "v.0", "v1.", "1..2", "1.2.3.4"])("throws for unresolvable tag '%s'", (tagName) => {
        const config = createBumpConfig();

        expect(() => cleanTagName(config, tagName)).toThrow(`unresolve tag: ${tagName}`);
    });
});

describe("calculateCurrentVersion", () => {
    test("returns initialVersion when latest release is null", () => {
        const config = createBumpConfig({ initialVersion: "0.1.0" });

        expect(calculateCurrentVersion(config, null)).toBe("0.1.0");
    });

    test("returns cleaned version from the latest release tag", () => {
        const config = createBumpConfig({ tagPrefix: "release-", tagPostfix: "-stable" });
        const release = createRelease({ tagName: "release-2.3.4-stable" });

        expect(calculateCurrentVersion(config, release)).toBe("2.3.4");
    });
});

describe("calculateNextVersion", () => {
    describe("initial release", () => {
        test("returns initialVersion without bumping when release is null, even with option.bump and changes", () => {
            const option = createOption({ bump: "major" });
            const config = createBumpConfig({ initialVersion: "0.0.1", defaultBump: "minor" });
            const changes = createChanges([["major"], "minor: feature"]);

            expect(calculateNextVersion(option, config, null, changes)).toBe("0.0.1");
        });
    });

    describe("option.bump override", () => {
        test.each<[Version, string]>([
            ["patch", "2.1.2"],
            ["minor", "2.2.0"],
            ["major", "3.0.0"],
        ])("applies explicit option.bump '%s' when there are no changes", (bump, expected) => {
            const option = createOption({ bump });
            const config = createBumpConfig();
            const release = createRelease({ tagName: "v2.1.1" });

            expect(calculateNextVersion(option, config, release, [])).toBe(expected);
        });

        test("overrides higher-priority detected changes when option.bump is specified", () => {
            const option = createOption({ bump: "patch" });
            const config = createBumpConfig();
            const release = createRelease({ tagName: "v2.1.1" });
            const changes = createChanges([["major"], "minor: feature"]);

            expect(calculateNextVersion(option, config, release, changes)).toBe("2.1.2");
        });

        test("handles configured tag prefix and postfix", () => {
            const option = createOption({ bump: "patch" });
            const config = createBumpConfig({ tagPrefix: "release-", tagPostfix: "-stable" });
            const release = createRelease({ tagName: "release-2.1.1-stable" });

            expect(calculateNextVersion(option, config, release, [])).toBe("2.1.2");
        });
    });

    describe("change-based bump precedence", () => {
        test.each<[string, Array<string | string[]>, string]>([
            ["patch PR label", ["fix", ["skip"], ["patch"]], "2.1.2"],
            ["patch commit prefix", ["patch: fix bug"], "2.1.2"],
            ["minor PR label", ["fix", ["skip"], ["minor"]], "2.2.0"],
            ["minor commit prefix followed by patch PR", ["minor: add api", ["skip"], ["patch"]], "2.2.0"],
            ["minor PR followed by patch commit (does not downgrade)", [["minor"], "patch: tweak"], "2.2.0"],
            ["patch commit followed by minor PR", ["patch: fix", ["skip"], ["minor"]], "2.2.0"],
            ["patch commit followed by minor commit", ["patch: fix", ["skip"], "minor: add api"], "2.2.0"],
            ["major PR label", ["fix", ["skip"], ["major"]], "3.0.0"],
            ["major commit prefix followed by minor and patch PRs", ["major: break", ["minor"], ["patch"]], "3.0.0"],
            ["patch commit and minor PR followed by major PR", ["patch: fix", ["minor"], ["major"]], "3.0.0"],
            ["patch commit and minor PR followed by major commit", ["patch: fix", ["minor"], "major: break"], "3.0.0"],
        ])("selects highest bump for %s", (_, items, expected) => {
            const option = createOption({ bump: null });
            const config = createBumpConfig();
            const release = createRelease({ tagName: "v2.1.1" });

            expect(calculateNextVersion(option, config, release, createChanges(items))).toBe(expected);
        });

        test.each<[string[], string]>([
            [["patch", "minor"], "2.2.0"],
            [["patch", "major"], "3.0.0"],
            [["minor", "major"], "3.0.0"],
            [["minor", "patch"], "2.2.0"],
            [["major", "minor"], "3.0.0"],
            [["major", "patch"], "3.0.0"],
        ])("prioritizes highest bump among multiple labels %j on a single PR", (labels, expected) => {
            const option = createOption({ bump: null });
            const config = createBumpConfig({ defaultBump: "patch" });
            const release = createRelease({ tagName: "v2.1.1" });

            expect(calculateNextVersion(option, config, release, createChanges([labels]))).toBe(expected);
        });

        test("upgrades from minor to major when a subsequent PR has patch before major", () => {
            const option = createOption({ bump: null });
            const config = createBumpConfig({ defaultBump: "patch" });
            const release = createRelease({ tagName: "v2.1.1" });

            expect(calculateNextVersion(option, config, release, createChanges([["minor"], ["patch", "major"]]))).toBe(
                "3.0.0",
            );
        });
    });

    describe("default bump fallback", () => {
        test.each<[Version, string]>([
            ["patch", "2.1.2"],
            ["minor", "2.2.0"],
            ["major", "3.0.0"],
        ])("falls back to config.bump.default '%s' when no changes match", (defaultBump, expected) => {
            const option = createOption({ bump: null });
            const config = createBumpConfig({ defaultBump });
            const release = createRelease({ tagName: "v2.1.1" });

            expect(calculateNextVersion(option, config, release, createChanges(["unmatched", ["other"]]))).toBe(
                expected,
            );
        });

        test("falls back to config.bump.default when changes array is empty", () => {
            const option = createOption({ bump: null });
            const config = createBumpConfig({ defaultBump: "minor" });
            const release = createRelease({ tagName: "v2.1.1" });

            expect(calculateNextVersion(option, config, release, [])).toBe("2.2.0");
        });

        test("does not match commit bump keywords that appear after index 0", () => {
            const option = createOption({ bump: null });
            const config = createBumpConfig({ defaultBump: "patch" });
            const release = createRelease({ tagName: "v2.1.1" });

            expect(calculateNextVersion(option, config, release, createChanges(["chore: major: not a prefix"]))).toBe(
                "2.1.2",
            );
        });

        test("uses matched patch change instead of higher config.bump.default", () => {
            const option = createOption({ bump: null });
            const config = createBumpConfig({ defaultBump: "major" });
            const release = createRelease({ tagName: "v2.1.1" });

            expect(calculateNextVersion(option, config, release, createChanges(["patch: fix"]))).toBe("2.1.2");
        });

        test("uses matched minor change instead of higher config.bump.default", () => {
            const option = createOption({ bump: null });
            const config = createBumpConfig({ defaultBump: "major" });
            const release = createRelease({ tagName: "v2.1.1" });

            expect(calculateNextVersion(option, config, release, createChanges(["patch: fix", ["minor"]]))).toBe(
                "2.2.0",
            );
        });
    });

    describe("explicit version override", () => {
        test("returns cleaned option.version directly, overriding change bumps, manual bump, and initial release", () => {
            const config = createConfig({
                release: { initialVersion: "0.0.1", tagPrefix: "v", tagPostfix: "-rc" },
                bump: { major: { labels: ["major"], commits: [] } },
            });

            expect(calculateNextVersion(createOption({ version: "2.3.4", bump: "major" }), config, null, [])).toBe(
                "2.3.4",
            );
            expect(
                calculateNextVersion(
                    createOption({ version: "  v3.0.0-rc  ", bump: "minor" }),
                    config,
                    createRelease({ tagName: "v1.0.0-rc" }),
                    createChanges([["major"]]),
                ),
            ).toBe("3.0.0");
        });

        test("ignores null, empty, or whitespace-only option.version and throws for unresolvable version", () => {
            const config = createBumpConfig();
            const release = createRelease({ tagName: "v1.0.0" });

            expect(calculateNextVersion(createOption({ version: null }), config, release, [])).toBe("1.0.1");
            expect(calculateNextVersion(createOption({ version: "" }), config, release, [])).toBe("1.0.1");
            expect(calculateNextVersion(createOption({ version: "   " }), config, release, [])).toBe("1.0.1");
            expect(() => calculateNextVersion(createOption({ version: "not-a-version" }), config, release, [])).toThrow(
                "unresolve tag: not-a-version",
            );
        });
    });
});
