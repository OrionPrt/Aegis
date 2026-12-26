import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { installFakeChrome } from "../../test/fake-chrome";
import { UserFacingError } from "../shared/errors";
import { fillTab, listen, type CredentialsRequest } from "../shared/messages";
import type { Credentials } from "../shared/status";
import { fillLoginForm } from "./fill-form";

const CREDENTIALS: Credentials = { username: "octo", password: "S3cret" };
const URL_READ = "https://github.com/login";
const PAGE = { result: { url: URL_READ, origin: "https://github.com" }, documentId: "doc-1" };

let fake: ReturnType<typeof installFakeChrome>;
const vault = vi.fn<(request: CredentialsRequest) => Credentials>();

/** Vrai service worker ; Chrome et le coffre sont simulés. */
beforeEach(async () => {
    fake = installFakeChrome();
    vault.mockReset().mockReturnValue(CREDENTIALS);
    listen("offscreen", (request) => vault(request as CredentialsRequest));
    vi.resetModules();
    await import("./service-worker");
});
afterEach(() => { vi.unstubAllGlobals(); });

describe("filling a page", () => {
    test("asks the vault with the page's own address, then fills that very document", async () => {
        fake.executeScript.mockResolvedValueOnce([PAGE]).mockResolvedValueOnce([{ result: true, documentId: "doc-1" }]);
        await expect(fillTab(7, "1")).resolves.toBeUndefined();
        expect(vault).toHaveBeenCalledWith(expect.objectContaining({ type: "credentials", loginId: "1", pageUrl: URL_READ }));
        const [[read], [write]] = fake.executeScript.mock.calls;
        expect(read.target).toEqual({ tabId: 7, frameIds: [0] });
        expect(write.target).toEqual({ tabId: 7, documentIds: ["doc-1"] });
        expect(write.args).toEqual([CREDENTIALS]);
        expect(write.func.toString()).toBe(fillLoginForm.toString());
    });

    test("writes nothing when the vault refuses this site", async () => {
        fake.executeScript.mockResolvedValueOnce([PAGE]);
        vault.mockImplementation(() => { throw new UserFacingError("Cette connexion n'est pas enregistrée pour ce site."); });
        await expect(fillTab(7, "1")).rejects.toThrow("pas enregistrée pour ce site");
        expect(fake.executeScript).toHaveBeenCalledTimes(1);
    });

    test("does not ask the vault for a page Chrome protects", async () => {
        await expect(fillTab(7, "1")).rejects.toThrow("Cette page ne peut pas être remplie.");
        expect(vault).not.toHaveBeenCalled();
    });

    test("does not ask the vault for a page its own site isolates", async () => {
        fake.executeScript.mockResolvedValueOnce([{ ...PAGE, result: { url: URL_READ, origin: "null" } }]);
        await expect(fillTab(7, "1")).rejects.toThrow("Cette page ne peut pas être remplie.");
        expect(vault).not.toHaveBeenCalled();
    });

    test("says so when the page changed in the meantime", async () => {
        fake.executeScript.mockResolvedValueOnce([PAGE]).mockRejectedValueOnce(new Error("No document with id doc-1"));
        await expect(fillTab(7, "1")).rejects.toThrow("La page a changé entre-temps");
    });

    test("says so when the page has no login field", async () => {
        fake.executeScript.mockResolvedValueOnce([PAGE]).mockResolvedValueOnce([{ result: false, documentId: "doc-1" }]);
        await expect(fillTab(7, "1")).rejects.toThrow("Aucun champ de connexion");
    });
});
