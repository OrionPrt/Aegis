import { fileURLToPath } from "node:url";
import { test as base, chromium, type BrowserContext, type Page, type Worker } from "@playwright/test";
import { clickExtensionIcon, type IconPopup } from "./icon-popup.js";

const EXTENSION_DIR = fileURLToPath(new URL("../dist-e2e", import.meta.url));

interface Fixtures {
    context: BrowserContext;
    worker: Worker;
    /** Ouvre le popup dans un onglet : même page que derrière l'icône. */
    openPopup: () => Promise<Page>;
    /** Clique sur l'icône de l'extension depuis cette page, ce qui lui en donne l'accès. */
    clickIcon: (page: Page) => Promise<IconPopup>;
}

export const test = base.extend<Fixtures>({
    // eslint-disable-next-line no-empty-pattern
    context: async ({}, provide) => {
        const context = await chromium.launchPersistentContext("", {
            channel: "chromium", // le « headless shell » par défaut ne charge pas d'extension
            baseURL: "http://localhost:5173",
            args:    [`--disable-extensions-except=${EXTENSION_DIR}`, `--load-extension=${EXTENSION_DIR}`,
                // Pour simuler le clic sur l'icône (voir icon-popup.ts)
                "--enable-unsafe-extension-debugging"],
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
    clickIcon: async ({ context, worker }, provide) => {
        const popupUrl = new URL("/popup.html", worker.url()).href;
        await provide((page) => clickExtensionIcon(context, page, popupUrl));
    },
});

export { expect } from "@playwright/test";
