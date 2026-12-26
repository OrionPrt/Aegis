import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { EXTENSION_ID, EXTENSION_URL, installFakeChrome } from "../../test/fake-chrome";
import { deriveKeys, encryptVault, generateSalt } from "../../../frontend/src/lib/crypto";
import type { VaultEntryExtended } from "../../../frontend/src/pages/vault/types";
import { askVault, listen } from "../shared/messages";
import { IDLE_LOCK_MS } from "./vault-session";

const ENTRY: VaultEntryExtended = {
    id: "e1", label: "Banque", category: "login", password: "SecretBanque", createdAt: 1, updatedAt: 1,
};

let fake: ReturnType<typeof installFakeChrome>;
let fetchMock: ReturnType<typeof vi.fn<(url: string) => Promise<Response>>>;

/** Document offscreen réel, coffre déverrouillé, serveur simulé. */
beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    fake = installFakeChrome();
    listen("background", () => null);
    const saltBase64 = generateSalt();
    const { masterKey } = await deriveKeys("secret", "me@example.com", saltBase64);
    const vault = await encryptVault({ entries: [ENTRY], folders: [] }, masterKey);
    const responses: Record<string, unknown> = {
        "/api/auth/salt":   { saltBase64, kdfVersion: 1 },
        "/api/auth/login":  { accessToken: "access", refreshToken: "refresh", sessionId: "s1" },
        "/api/vault":       { vault },
        "/api/auth/logout": { message: "ok" },
    };
    fetchMock = vi.fn(async (url: string) => Response.json(responses[new URL(url).pathname]));
    vi.stubGlobal("fetch", fetchMock);
    vi.resetModules();
    await import("./main");
    await askVault({ type: "unlock", email: "me@example.com", password: "secret" });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

test("locks by itself, without any popup being opened", () => {
    const loggedOut = () => fetchMock.mock.calls.some(([url]) => url === "https://aegis.test/api/auth/logout");
    vi.advanceTimersByTime(IDLE_LOCK_MS - 60_000);
    expect(loggedOut()).toBe(false);
    vi.advanceTimersByTime(2 * 60_000);
    expect(loggedOut()).toBe(true);
});

test("copies a password without ever sending it to the popup", async () => {
    let clipboard = "";
    document.execCommand = () => document.dispatchEvent(Object.assign(new Event("copy", { cancelable: true }), {
        clipboardData: { setData: (_type: string, value: string) => { clipboard = value; } },
    })) || true;

    const popup = { id: EXTENSION_ID, url: `${EXTENSION_URL}popup.html` };
    const reply = await fake.deliver({ target: "offscreen", type: "copy", loginId: "e1", field: "password" }, popup);
    expect(clipboard).toBe("SecretBanque");
    expect(reply).toEqual({ ok: true, value: undefined });
});
