import { describe, expect, test } from "vitest";
import { buildManifest, checkOrigin, PRODUCTION_ORIGIN } from "../manifest";

describe("manifest", () => {
    const manifest = buildManifest(PRODUCTION_ORIGIN, "1.2.3");

    // Toute permission de plus doit être un choix : elle s'affiche à
    // l'installation et Chrome désactive l'extension jusqu'à son acceptation.
    test("asks for the strict minimum", () => {
        expect(manifest.permissions).toEqual(["storage", "offscreen", "idle", "clipboardWrite", "activeTab", "scripting"]);
        expect(manifest.host_permissions).toEqual(["https://www.aegis-protect.fr/*"]);
        expect(manifest).not.toHaveProperty("content_scripts");
        expect(manifest).not.toHaveProperty("externally_connectable");
        expect(manifest).not.toHaveProperty("web_accessible_resources");
    });

    test("fits the Chrome Web Store limits", () => {
        expect(manifest.description?.length).toBeLessThanOrEqual(132);
        expect(manifest.version).toMatch(/^\d+(\.\d+){0,3}$/);
    });

    test("only lets its pages run their own code and talk to Aegis", () => {
        const csp = manifest.content_security_policy?.extension_pages ?? "";
        expect(csp).toContain("default-src 'none'");
        expect(csp).toContain("script-src 'self' 'wasm-unsafe-eval';");
        expect(csp).toContain("connect-src https://www.aegis-protect.fr;");
        expect(csp).not.toContain("unsafe-inline");
    });

    test.each(["http://aegis-protect.fr", "https://aegis-protect.fr/", "https://aegis-protect.fr/api", "aegis"])(
        "refuses to be built for %s", (origin) => { expect(() => checkOrigin(origin)).toThrow(); });
    test.each([PRODUCTION_ORIGIN, "http://localhost:3000"])("can be built for %s", (origin) => {
        expect(checkOrigin(origin)).toBe(origin);
    });
});
