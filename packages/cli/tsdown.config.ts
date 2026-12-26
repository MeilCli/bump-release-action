import { defineConfig } from "tsdown";

export default defineConfig({
    entry: {
        index: "src/main.ts",
    },
    outDir: "dist",
    format: "esm",
    platform: "node",
    target: "node24",
    dts: false,
    clean: true,
    fixedExtension: true,
    banner: {
        js: "#!/usr/bin/env node",
    },
    outputOptions: {
        codeSplitting: false,
    },
    deps: {
        alwaysBundle: [/.*/],
        onlyBundle: false,
    },
});
