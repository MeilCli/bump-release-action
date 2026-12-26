import { defineConfig } from "tsdown";

export default defineConfig({
    entry: {
        index: "src/main.ts",
    },
    outDir: "../../dist",
    format: "esm",
    platform: "node",
    target: "node24",
    dts: false,
    // Keep tracked dist/package.json intact when regenerating dist/index.js
    clean: false,
    // Emit dist/index.js (matching action.yml runs.main) rather than .mjs
    fixedExtension: false,
    outputOptions: {
        codeSplitting: false,
    },
    deps: {
        alwaysBundle: [/.*/],
        onlyBundle: false,
    },
});
