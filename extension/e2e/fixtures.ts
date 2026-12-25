import { fileURLToPath } from "node:url";
import { test as base, chromium, type BrowserContext, type Page, type Worker } from "@playwright/test";

const EXTENSION_DIR = fileURLToPath(new URL("../dist-e2e", import.meta.url));

interface Fixtures {
    context: BrowserContext;
    worker: Worker;
    /** Ouvre le popup dans un onglet : même page que derrière l'icône. */
    openPopup: () => Promise<Page>;
}

export const test = base.extend<Fixtures>({
    // eslint-disable-next-line no-empty-pattern
    context: async ({}, provide) => {
        const context = await chromium.launchPersistentContext("", {
            channel: "chromium", // le « headless shell » par défaut ne charge pas d'extension
            baseURL: "http://localhost:5173",
            args:    [`--disable-extensions-except=${EXTENSION_DIR}`, `--load-extension=${EXTENSION_DIR}`],
        });
        await provide(context);
        await context.close();
    },
    worker: async ({ context }, provide) => {
        await provide(context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker"));
    },
    openPopup: async ({ context, worker }, provide) => {
        const popupUrl = new URL("/popup.html", worker.url()).href;
        await provide(async () => {
            const page = await context.newPage();
            await page.goto(popupUrl);
            return page;
        });
    },
});

export { expect } from "@playwright/test";
