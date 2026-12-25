import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { EXTENSION_ID, EXTENSION_URL, installFakeChrome } from "../../test/fake-chrome";
import { UserFacingError } from "./errors";
import { announceStatus, askVault, listen } from "./messages";

let fake: ReturnType<typeof installFakeChrome>;
beforeEach(() => { fake = installFakeChrome(); });
afterEach(() => { vi.unstubAllGlobals(); });

describe("messages", () => {
    test("each context only answers the messages meant for it", async () => {
        const background = vi.fn();
        listen("background", background);
        listen("offscreen", () => ({ state: "locked" }));
        await expect(askVault({ type: "status" })).resolves.toEqual({ state: "locked" });
        expect(background).not.toHaveBeenCalled();
    });

    test.each([
        ["a script injected in a website", { id: EXTENSION_ID, url: "https://evil.example/" }],
        ["another extension", { id: "other", url: "chrome-extension://other/popup.html" }],
        ["a site whose address mimics the extension", { id: EXTENSION_ID, url: `https://evil.example/${EXTENSION_URL}` }],
        ["an unknown sender", { id: EXTENSION_ID }],
    ])("ignores %s", async (_name, sender) => {
        const handle = vi.fn();
        listen("offscreen", handle);
        await expect(fake.deliver({ target: "offscreen", type: "status" }, sender)).rejects.toThrow();
        expect(handle).not.toHaveBeenCalled();
    });

    test("passes on a message meant for the user", async () => {
        listen("offscreen", () => { throw new UserFacingError("Identifiants incorrects."); });
        await expect(askVault({ type: "lock" })).rejects.toThrow(new UserFacingError("Identifiants incorrects."));
    });

    test("keeps the details of an unexpected error in the console", async () => {
        const log = vi.spyOn(console, "error").mockImplementation(() => {});
        listen("offscreen", () => { throw new TypeError("x is undefined"); });
        await expect(askVault({ type: "lock" })).rejects.toThrow("Une erreur inattendue est survenue.");
        expect(log).toHaveBeenCalled();
    });

    test("announcing a status with no popup open is not an error", async () => {
        announceStatus({ state: "locked" });
        await new Promise((resolve) => setTimeout(resolve)); // un rejet non géré ferait échouer la suite
    });
});
