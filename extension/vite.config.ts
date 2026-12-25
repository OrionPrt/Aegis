import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { buildManifest, checkOrigin, PRODUCTION_ORIGIN } from "./manifest.ts";

const origin = checkOrigin(process.env.AEGIS_ORIGIN ?? PRODUCTION_ORIGIN);
const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string };
const fontsDir = fileURLToPath(new URL("../frontend/public/fonts", import.meta.url));

function extensionFiles(): Plugin {
    return {
        name: "aegis-extension-files",
        generateBundle() {
            this.emitFile({
                type: "asset", fileName: "manifest.json",
                source: JSON.stringify(buildManifest(origin, version), null, 2),
            });
            // Licence SIL OFL : doit accompagner les polices distribuées.
            for (const name of ["OFL-Inter.txt", "OFL-IBMPlexMono.txt"]) {
                this.emitFile({ type: "asset", fileName: `licenses/${name}`, source: readFileSync(`${fontsDir}/${name}`) });
            }
        },
    };
}

export default defineConfig({
    plugins: [react(), extensionFiles()],
    define:  { __AEGIS_ORIGIN__: JSON.stringify(origin) },
    // Les styles du site désignent ses polices par /fonts/...
    resolve: { alias: { "/fonts": fontsDir } },
    build: {
        outDir:        process.env.AEGIS_OUT_DIR ?? "dist",
        target:        "chrome116",
        modulePreload: { polyfill: false },
        rolldownOptions: {
            input: {
                popup:            "popup.html",
                offscreen:        "offscreen.html",
                "service-worker": "src/background/service-worker.ts",
            },
            output: {
                // Nom fixe : le manifeste le désigne.
                entryFileNames: (chunk) => chunk.name === "service-worker" ? "[name].js" : "assets/[name]-[hash].js",
            },
        },
    },
});
