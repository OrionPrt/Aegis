import { defineConfig } from "@playwright/test";
import frontendConfig from "../frontend/playwright.config.ts";

/**
 * La vraie extension, dans Chromium, contre les mêmes serveurs que les tests
 * E2E du site. Elle appelle le backend directement (localhost:3000), donc
 * d'une autre origine, comme en production.
 */
export default defineConfig({
    testDir:       "./e2e",
    fullyParallel: false,
    workers:       1,
    retries:       frontendConfig.retries,
    reporter:      frontendConfig.reporter,
    timeout:       60_000,
    webServer:     frontendConfig.webServer,
});
